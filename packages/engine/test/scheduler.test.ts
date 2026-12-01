import { describe, expect, it } from "vitest";
import { findCycle } from "../src/hierarchy";
import { at, CAL, D, dates, dep, run, task } from "./helpers";

describe("Dépendances — quatre types et décalages", () => {
  it("FS : le successeur commence le jour ouvré suivant", () => {
    const r = run([task("A"), task("B")], [dep("A", "B")]);
    expect(dates(r, "A")).toEqual(["2026-03-02T08:00", "2026-03-02T17:00"]);
    expect(dates(r, "B")).toEqual(["2026-03-03T08:00", "2026-03-03T17:00"]);
  });

  it("FS+1j et FS-0,5j", () => {
    expect(dates(run([task("A"), task("B")], [dep("A", "B", "FS", D)]), "B")).toEqual(["2026-03-04T08:00", "2026-03-04T17:00"]);
    expect(dates(run([task("A"), task("B")], [dep("A", "B", "FS", -240)]), "B")).toEqual(["2026-03-02T13:00", "2026-03-03T12:00"]);
  });

  it("SS+2h", () => {
    const r = run([task("A", { durationMin: 3 * D }), task("B")], [dep("A", "B", "SS", 120)]);
    expect(dates(r, "B")).toEqual(["2026-03-02T10:00", "2026-03-03T10:00"]);
  });

  it("FF : les fins sont alignées", () => {
    const r = run([task("A", { durationMin: 3 * D }), task("B")], [dep("A", "B", "FF")]);
    expect(dates(r, "B")).toEqual(["2026-03-04T08:00", "2026-03-04T17:00"]);
  });

  it("SF+2j : la fin du successeur suit le début du prédécesseur", () => {
    const r = run([task("A", { durationMin: 3 * D }), task("B")], [dep("A", "B", "SF", 2 * D)]);
    expect(dates(r, "B")).toEqual(["2026-03-03T08:00", "2026-03-03T17:00"]);
  });

  it("plusieurs prédécesseurs : le plus contraignant l'emporte", () => {
    const r = run([task("A"), task("B", { durationMin: 3 * D }), task("C")], [dep("A", "C"), dep("B", "C")]);
    expect(dates(r, "C")).toEqual(["2026-03-05T08:00", "2026-03-05T17:00"]);
  });

  it("le décalage respecte le calendrier (week-end)", () => {
    const r = run([task("A", { durationMin: 5 * D }), task("B")], [dep("A", "B", "FS", D)]);
    expect(dates(r, "B")).toEqual(["2026-03-10T08:00", "2026-03-10T17:00"]);
  });
});

describe("Jalons et récapitulatives", () => {
  it("un jalon de durée nulle reste à la fin de son prédécesseur", () => {
    const r = run([task("A"), task("M", { isMilestone: true, durationMin: 0 }), task("C")], [dep("A", "M"), dep("M", "C")]);
    expect(dates(r, "M")).toEqual(["2026-03-02T17:00", "2026-03-02T17:00"]);
    expect(dates(r, "C")).toEqual(["2026-03-03T08:00", "2026-03-03T17:00"]);
    expect(r.tasks.get("M")!.durationMin).toBe(0);
  });

  it("récapitulative : début min, fin max, durée ouvrée (pas la somme)", () => {
    const tasks = [
      task("P", { durationMin: 0 }),
      task("A", { parentId: "P", durationMin: 2 * D }),
      task("B", { parentId: "P", durationMin: 3 * D }),
      task("C", { parentId: "P", durationMin: 1 * D }),
    ];
    const r = run(tasks, [dep("A", "B")]);
    const p = r.tasks.get("P")!;
    expect(dates(r, "P")).toEqual(["2026-03-02T08:00", "2026-03-06T17:00"]);
    expect(p.durationMin).toBe(5 * D);
    expect(p.isSummary).toBe(true);
    expect(r.tasks.get("B")!.wbs).toBe("1.2");
  });

  it("avancement pondéré par la durée et travail agrégé", () => {
    const tasks = [
      task("P"),
      task("A", { parentId: "P", durationMin: 2 * D, percentComplete: 100, workMin: 960 }),
      task("B", { parentId: "P", durationMin: 2 * D, percentComplete: 0, workMin: 960 }),
    ];
    const r = run(tasks);
    const p = r.tasks.get("P")!;
    expect(p.percentComplete).toBe(50);
    expect(p.workMin).toBe(1920);
    expect(p.actualWorkMin).toBe(960);
    expect(p.remainingWorkMin).toBe(960);
  });

  it("un lien depuis une récapitulative part de sa fin", () => {
    const tasks = [task("S"), task("a1", { parentId: "S", durationMin: 2 * D }), task("X")];
    const r = run(tasks, [dep("S", "X")]);
    expect(dates(r, "X")).toEqual(["2026-03-04T08:00", "2026-03-04T17:00"]);
  });

  it("un lien vers une récapitulative s'applique à ses sous-tâches", () => {
    const tasks = [task("Y", { durationMin: 3 * D }), task("S"), task("b1", { parentId: "S" }), task("b2", { parentId: "S" })];
    const r = run(tasks, [dep("Y", "S")]);
    expect(dates(r, "b1")?.[0]).toBe("2026-03-05T08:00");
    expect(dates(r, "b2")?.[0]).toBe("2026-03-05T08:00");
    expect(dates(r, "S")?.[0]).toBe("2026-03-05T08:00");
  });

  it("WBS hiérarchique multi-niveaux", () => {
    const tasks = [task("1"), task("1.1", { parentId: "1" }), task("1.1.1", { parentId: "1.1" }), task("1.2", { parentId: "1" }), task("2")];
    const r = run(tasks);
    for (const id of ["1", "1.1", "1.1.1", "1.2", "2"]) expect(r.tasks.get(id)!.wbs).toBe(id);
    expect(r.tasks.get("1.1.1")!.outlineLevel).toBe(3);
  });
});

describe("Chemin critique et marges", () => {
  it("identifie le chemin critique et la marge totale", () => {
    const tasks = [task("A", { durationMin: 2 * D }), task("B", { durationMin: 3 * D }), task("C")];
    const r = run(tasks, [dep("A", "B")]);
    expect(r.tasks.get("A")!.critical).toBe(true);
    expect(r.tasks.get("B")!.critical).toBe(true);
    expect(r.tasks.get("C")!.critical).toBe(false);
    expect(r.tasks.get("C")!.totalSlackMin).toBe(4 * D);
    expect(r.tasks.get("C")!.freeSlackMin).toBe(4 * D);
    expect(r.criticalPath).toEqual(["A", "B"]);
  });

  it("marge libre vs marge totale", () => {
    const tasks = [task("A"), task("B", { durationMin: 3 * D }), task("C"), task("E", { durationMin: 1 * D })];
    // A → C et A → E ; B (3 j) → C. E suit A immédiatement : marge libre de A nulle.
    const r = run(tasks, [dep("A", "C"), dep("B", "C"), dep("A", "E")]);
    const a = r.tasks.get("A")!;
    expect(a.freeSlackMin).toBe(0); // E démarre immédiatement après A
    expect(a.totalSlackMin).toBe(2 * D);
    expect(r.tasks.get("E")!.freeSlackMin).toBe(2 * D);
  });

  it("proche du critique : marge ≤ 2 j", () => {
    const r = run([task("A", { durationMin: 3 * D }), task("B", { durationMin: 2 * D }), task("C", { durationMin: 0.5 * D })]);
    expect(r.tasks.get("B")!.totalSlackMin).toBe(D);
    expect(r.tasks.get("B")!.nearCritical).toBe(true);
    expect(r.tasks.get("C")!.nearCritical).toBe(false);
  });

  it("une tâche terminée n'est plus critique", () => {
    const r = run([task("A", { percentComplete: 100, actualStart: at("2026-03-02T08:00"), actualFinish: at("2026-03-02T17:00") })]);
    expect(r.tasks.get("A")!.critical).toBe(false);
  });
});

describe("Contraintes et échéances", () => {
  it("Début au plus tôt le (SNET)", () => {
    const r = run([task("A", { constraintType: "SNET", constraintDate: at("2026-03-05T08:00") })]);
    expect(dates(r, "A")).toEqual(["2026-03-05T08:00", "2026-03-05T17:00"]);
  });

  it("Doit commencer le (MSO) en conflit avec une dépendance", () => {
    const r = run(
      [task("A", { durationMin: 5 * D }), task("B", { constraintType: "MSO", constraintDate: at("2026-03-04T08:00") })],
      [dep("A", "B")],
    );
    expect(dates(r, "B")?.[0]).toBe("2026-03-04T08:00");
    expect(r.tasks.get("B")!.conflicts.map((c) => c.code)).toContain("CONSTRAINT_CONFLICT");
  });

  it("Doit finir le (MFO)", () => {
    const r = run([task("A", { durationMin: 2 * D, constraintType: "MFO", constraintDate: at("2026-03-10T17:00") })]);
    expect(dates(r, "A")).toEqual(["2026-03-09T08:00", "2026-03-10T17:00"]);
  });

  it("Fin au plus tard le (FNLT) impossible → conflit et marge négative", () => {
    const r = run([task("A", { durationMin: 5 * D, constraintType: "FNLT", constraintDate: at("2026-03-03T17:00") })]);
    const codes = r.tasks.get("A")!.conflicts.map((c) => c.code);
    expect(codes).toContain("CONSTRAINT_CONFLICT");
  });

  it("une échéance ne déplace pas la tâche mais crée une marge négative", () => {
    const r = run([task("A", { durationMin: 5 * D, deadline: at("2026-03-04T17:00") })]);
    const a = r.tasks.get("A")!;
    expect(dates(r, "A")).toEqual(["2026-03-02T08:00", "2026-03-06T17:00"]);
    expect(a.totalSlackMin).toBe(-2 * D);
    expect(a.critical).toBe(true);
    expect(a.conflicts.map((c) => c.code)).toContain("DEADLINE_MISSED");
  });

  it("Le plus tard possible (ALAP)", () => {
    const r = run([task("A", { durationMin: 3 * D }), task("B"), task("C", { constraintType: "ALAP" })], [dep("A", "B")]);
    expect(dates(r, "C")).toEqual(["2026-03-05T08:00", "2026-03-05T17:00"]);
  });
});

describe("Modes de planification et réel", () => {
  it("mode manuel : dates saisies conservées malgré les dépendances", () => {
    const r = run(
      [task("A", { durationMin: 5 * D }), task("B", { mode: "MANUAL", manualStart: at("2026-03-03T08:00"), manualFinish: at("2026-03-04T17:00") })],
      [dep("A", "B")],
    );
    expect(dates(r, "B")).toEqual(["2026-03-03T08:00", "2026-03-04T17:00"]);
  });

  it("non planifiée : pas de dates, liens ignorés avec avertissement", () => {
    const r = run([task("A"), task("U", { mode: "UNSCHEDULED" })], [dep("A", "U")]);
    expect(dates(r, "U")).toEqual([null, null]);
    expect(r.conflicts.map((c) => c.code)).toContain("LINK_TO_UNSCHEDULED");
  });

  it("le début réel prime sur le calcul", () => {
    const r = run([task("A", { actualStart: at("2026-03-03T08:00"), percentComplete: 50 })]);
    expect(dates(r, "A")).toEqual(["2026-03-03T08:00", "2026-03-03T17:00"]);
  });
});

describe("Cycles", () => {
  it("findCycle détecte une boucle directe et une boucle via la hiérarchie", () => {
    const tasks = [task("P"), task("c", { parentId: "P" }), task("A"), task("B")];
    expect(findCycle(tasks, [dep("A", "B")], { predecessorId: "B", successorId: "A" })).not.toBeNull();
    expect(findCycle(tasks, [], { predecessorId: "P", successorId: "c" })).not.toBeNull();
    expect(findCycle(tasks, [dep("A", "B")], { predecessorId: "B", successorId: "c" })).toBeNull();
  });

  it("le moteur ignore un lien circulaire au lieu de planter", () => {
    const r = run([task("A"), task("B"), task("C")], [dep("A", "B"), dep("B", "C"), dep("C", "A")]);
    expect(r.conflicts.filter((c) => c.code === "CYCLE")).toHaveLength(1);
    expect(r.tasks.get("C")!.start).not.toBeNull();
  });

  it("lien vers sa propre récapitulative refusé", () => {
    const r = run([task("P"), task("c", { parentId: "P" })], [dep("P", "c")]);
    expect(r.conflicts.map((c) => c.code)).toContain("LINK_TO_ANCESTOR");
  });
});

describe("Affectations et calendriers de ressources", () => {
  it("deux ressources à 100 % sur 80 h : 5 jours", () => {
    const r = run([task("T", { durationMin: 5 * D })], [], {
      resources: [
        { id: "r1", calendarId: null, maxUnits: 1 },
        { id: "r2", calendarId: null, maxUnits: 1 },
      ],
      assignments: [
        { id: "a1", taskId: "T", resourceId: "r1", units: 1, workMin: 2400 },
        { id: "a2", taskId: "T", resourceId: "r2", units: 1, workMin: 2400 },
      ],
    });
    expect(dates(r, "T")).toEqual(["2026-03-02T08:00", "2026-03-06T17:00"]);
    expect(r.tasks.get("T")!.workMin).toBe(4800);
  });

  it("une ressource en congé décale la tâche", () => {
    const r = run([task("T")], [], {
      calendars: [
        CAL,
        { id: "alice", name: "Alice", week: null, baseId: "be", exceptions: [{ start: "2026-03-02", end: "2026-03-02", working: false }] },
      ],
      resources: [{ id: "alice", calendarId: "alice", maxUnits: 1 }],
      assignments: [{ id: "a", taskId: "T", resourceId: "alice", units: 1, workMin: D }],
    });
    expect(dates(r, "T")).toEqual(["2026-03-03T08:00", "2026-03-03T17:00"]);
  });

  it("affectation à 50 % : durée doublée", () => {
    const r = run([task("T", { durationMin: 2 * D })], [], {
      resources: [{ id: "r", calendarId: null, maxUnits: 1 }],
      assignments: [{ id: "a", taskId: "T", resourceId: "r", units: 0.5, workMin: D }],
    });
    expect(dates(r, "T")).toEqual(["2026-03-02T08:00", "2026-03-03T17:00"]);
  });
});

