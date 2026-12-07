import { describe, expect, it } from "vitest";
import { buildSlides } from "@/components/report/slides";
import { applyOps, type Op } from "@/lib/ops";
import { autoRag, buildReport, defaultReportOptions } from "@/lib/report";
import { recompute } from "@/lib/schedule";
import { emptySnapshot } from "./fixtures";

const run = (ops: Op[], base = emptySnapshot()) => recompute(applyOps(base, ops));
const task = (id: string, parentId: string | null, order: number, extra: Record<string, unknown> = {}): Op => ({ op: "task.create", task: { id, parentId, order, name: id, durationMin: 2400, ...extra } });

/** WP1 (A1 → A2 critique, B1 parallèle plus court) et WP2 (C1 après WP1), plus un jalon final. */
function project() {
  let s = run([
    task("WP1", null, 1),
    task("A1", "WP1", 1),
    task("A2", "WP1", 2),
    task("B1", "WP1", 3, { durationMin: 480 }),
    task("WP2", null, 2),
    task("C1", "WP2", 1),
    task("M", "WP2", 2, { durationMin: 0, isMilestone: true }),
    { op: "dep.create", dep: { id: "d1", predecessorId: "A1", successorId: "A2", type: "FS", lagMin: 0 } },
    { op: "dep.create", dep: { id: "d2", predecessorId: "A2", successorId: "C1", type: "FS", lagMin: 0 } },
    { op: "dep.create", dep: { id: "d3", predecessorId: "C1", successorId: "M", type: "FS", lagMin: 0 } },
  ]);
  s = { ...s, statuses: [{ id: "blk", name: "Bloqué", category: "BLOCKED", color: "#E5484D", order: 1 }] };
  return s;
}

describe("Rapport de statut", () => {
  it("météo automatique : règles et raisons", () => {
    expect(autoRag({ progress: 50, expected: 52, varianceDays: 0, late: 0, lateCritical: 0, blocked: 0 }).rag).toBe("GREEN");
    expect(autoRag({ progress: 50, expected: 52, varianceDays: null, late: 1, lateCritical: 0, blocked: 0 }).rag).toBe("AMBER");
    expect(autoRag({ progress: 50, expected: 52, varianceDays: 3, late: 0, lateCritical: 0, blocked: 0 })).toMatchObject({ rag: "AMBER", reasons: ["Fin glissée de 3 j vs baseline"] });
    expect(autoRag({ progress: 50, expected: 52, varianceDays: null, late: 2, lateCritical: 1, blocked: 0 }).rag).toBe("RED");
    expect(autoRag({ progress: 10, expected: 40, varianceDays: null, late: 0, lateCritical: 0, blocked: 0 }).rag).toBe("RED");
    expect(autoRag({ progress: 50, expected: 50, varianceDays: null, late: 0, lateCritical: 0, blocked: 0, overBudget: true }).reasons).toContain("Budget achats dépassé");
  });

  it("à date : retards, critiques, bloquants, workpackages et échéances", () => {
    const s0 = project();
    const s = run(
      [
        { op: "task.update", id: "A1", patch: { percentComplete: 100 } },
        { op: "task.update", id: "B1", patch: { statusId: "blk" } },
        { op: "task.update", id: "C1", patch: { blockers: "Attente livraison fournisseur" } },
      ],
      s0,
    );
    // A1 : 02/03 → 06/03 (fait) ; A2 : 09/03 → 13/03 (critique) ; B1 : 02/03 (1 j) ; C1 : 16/03 → 20/03.
    const opts = { ...defaultReportOptions("2026-03-17"), horizonDays: 14 };
    const r = buildReport(s, opts, { baseline: null, risks: [], now: new Date(2026, 5, 1) });
    expect(r.asOf).toBe("2026-03-17T23:59");
    expect(r.allWorkpackages.map((w) => w.id)).toEqual(["WP1", "WP2"]);
    expect(r.late.map((t) => t.id).sort()).toEqual(["A2", "B1"]);
    expect(r.late.find((t) => t.id === "A2")).toMatchObject({ critical: true, daysLate: 4, wp: "WP1" });
    expect(r.blockers.map((t) => t.id).sort()).toEqual(["B1", "C1"]);
    expect(r.blockers.find((t) => t.id === "C1")!.blocker).toBe("Attente livraison fournisseur");
    expect(r.critical.map((t) => t.id)).toEqual(["A2", "C1", "M"]);
    expect(r.global.rag).toBe("RED");
    const wp1 = r.allWorkpackages[0]!;
    expect(wp1).toMatchObject({ late: 2, lateCritical: 1, blocked: 1, total: 3, done: 1, rag: "RED" });
    expect(wp1.deliverables.map((d) => d.id)).toEqual(["A1", "A2", "B1"]);
    expect(r.upcoming.map((t) => t.id)).toEqual(["C1", "M"]);
    expect(r.milestones.map((m) => m.id)).toEqual(["M"]);
  });

  it("météo imposée, sélection des WP, baseline et slides", () => {
    const s = project();
    const finishes = new Map(s.tasks.map((t) => [t.id, t.finish]));
    // Baseline 3 jours plus tôt pour WP2 et le jalon.
    finishes.set("WP2", "2026-03-17T17:00");
    finishes.set("M", "2026-03-17T17:00");
    const opts = { ...defaultReportOptions("2026-03-02"), wpIds: ["WP2"], rag: { project: "GREEN" as const, WP2: "AMBER" as const }, comments: { highlights: "Réception du lot 1", WP2: "RAS" } };
    const r = buildReport(s, opts, { baseline: finishes, risks: [{ code: "R-01", title: "Retard fournisseur", probability: 4, impact: 4, status: "OPEN", ownerName: null, mitigation: "" }, { code: "R-02", title: "Clos", probability: 5, impact: 5, status: "CLOSED", ownerName: null, mitigation: "" }], now: new Date(2026, 2, 2, 9, 0) });
    expect(r.asOf).toBe("2026-03-02T09:00");
    expect(r.global.rag).toBe("GREEN");
    expect(r.workpackages.map((w) => w.id)).toEqual(["WP2"]);
    expect(r.workpackages[0]).toMatchObject({ rag: "AMBER", comment: "RAS", varianceDays: 3 });
    expect(r.milestones[0]!.baselineFinish).toBe("2026-03-17T17:00");
    expect(r.risks.map((x) => x.code)).toEqual(["R-01"]);

    const slides = buildSlides(r, opts);
    const keys = slides.map((x) => x.key);
    expect(keys[0]).toBe("title");
    expect(keys).toContain("wp-WP2");
    expect(keys).not.toContain("wp-WP1");
    expect(keys).toContain("milestones-0");
    // Pied de page numéroté sur toutes les slides sauf la page de titre
    const last = slides[slides.length - 1]!;
    expect(last.prims.some((p) => p.t === "text" && p.text === `${slides.length} / ${slides.length}`)).toBe(true);
    // Sections désactivées
    const none = buildSlides(r, { ...opts, sections: { ...opts.sections, title: false, critical: false, risks: false, budget: false } });
    expect(none.map((x) => x.key)).not.toContain("title");
    expect(none.some((x) => x.key.startsWith("critical") || x.key.startsWith("risks") || x.key === "budget")).toBe(false);
  });

  it("tableaux paginés : 30 tâches en retard → 3 slides", () => {
    const ops: Op[] = [task("WP", null, 1)];
    for (let i = 0; i < 30; i++) ops.push(task(`T${i}`, "WP", i + 1, { durationMin: 480 }));
    const s = run(ops);
    const opts = defaultReportOptions("2026-06-01");
    const r = buildReport(s, opts, { baseline: null, risks: [], now: new Date(2026, 0, 1) });
    expect(r.late).toHaveLength(30);
    const late = buildSlides(r, opts).filter((x) => x.key.startsWith("late-"));
    expect(late.map((x) => x.title)).toEqual(["Tâches en retard (1/3)", "Tâches en retard (2/3)", "Tâches en retard (3/3)"]);
  });
});
