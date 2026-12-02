import { describe, expect, it } from "vitest";
import { summarizePurchases } from "@/lib/purchases";
import { applyOps, invertOps, OpError, type Op } from "@/lib/ops";
import { recompute } from "@/lib/schedule";
import { emptySnapshot } from "./fixtures";

const run = (ops: Op[], base = emptySnapshot()) => recompute(applyOps(base, ops));
const task = (id: string, parentId: string | null, order: number): Op => ({ op: "task.create", task: { id, parentId, order, name: id, durationMin: 2400 } });
const buy = (id: string, taskId: string | null, amount: number, date: string | null = null, extra: Record<string, unknown> = {}): Op => ({
  op: "purchase.create",
  purchase: { id, taskId, name: id, amount, date, ...extra },
});

describe("Achats", () => {
  it("création sous une tâche : la tâche reste une tâche simple (pas de récapitulative), le planning ne bouge pas", () => {
    const base = run([task("T", null, 1)]);
    const s = run([buy("P1", "T", 1250.456, "2027-03-02", { supplier: "ABB", reference: "PO-1" })], base);
    expect(s.purchases).toHaveLength(1);
    expect(s.purchases[0]).toMatchObject({ taskId: "T", amount: 1250.46, date: "2027-03-02", supplier: "ABB", reference: "PO-1", status: "PLANNED" });
    const t = s.tasks.find((x) => x.id === "T")!;
    expect(t.isSummary).toBe(false);
    expect(t.finish).toBe(base.tasks[0]!.finish);
  });

  it("achat rattaché directement au projet (racine)", () => {
    const s = run([buy("P", null, 100)]);
    expect(s.purchases[0]!.taskId).toBeNull();
  });

  it("validation : tâche inconnue, montant, date, statut", () => {
    const s = run([task("T", null, 1)]);
    expect(() => applyOps(s, [buy("P", "X", 1)])).toThrow(OpError);
    expect(() => applyOps(s, [buy("P", "T", Number.NaN)])).toThrow(OpError);
    expect(() => applyOps(s, [buy("P", "T", 1, "02/03/2027")])).toThrow(OpError);
    expect(() => applyOps(s, [buy("P", "T", 1, null, { status: "LOST" })])).toThrow(OpError);
    expect(() => applyOps(s, [buy("P", "T", 1), buy("P", "T", 2)])).toThrow(OpError);
  });

  it("modifier, déplacer vers une autre tâche, supprimer — avec annulation exacte", () => {
    let s = run([task("A", null, 1), task("B", null, 2), buy("P", "A", 500, "2027-01-10")]);
    const ops: Op[] = [{ op: "purchase.update", id: "P", patch: { amount: 750, taskId: "B", status: "ORDERED" } }];
    const inv = invertOps(s, ops);
    const after = run(ops, s);
    expect(after.purchases[0]).toMatchObject({ amount: 750, taskId: "B", status: "ORDERED" });
    expect(run(inv, after).purchases[0]).toMatchObject({ amount: 500, taskId: "A", status: "PLANNED" });

    const del: Op[] = [{ op: "purchase.delete", id: "P" }];
    const invDel = invertOps(s, del);
    s = run(del, s);
    expect(s.purchases).toHaveLength(0);
    expect(run(invDel, s).purchases[0]).toMatchObject({ id: "P", amount: 500, date: "2027-01-10" });
  });

  it("supprimer une tâche supprime ses achats et ceux de ses sous-tâches ; annuler les restaure", () => {
    const s = run([task("WP", null, 1), task("T", "WP", 1), task("Z", null, 2), buy("P1", "WP", 10), buy("P2", "T", 20), buy("P3", "Z", 30)]);
    const del: Op[] = [{ op: "task.delete", id: "WP" }];
    const inv = invertOps(s, del);
    const after = run(del, s);
    expect(after.purchases.map((p) => p.id)).toEqual(["P3"]);
    const back = run(inv, after);
    expect(back.purchases.map((p) => p.id).sort()).toEqual(["P1", "P2", "P3"]);
  });
});

describe("Synthèse budgétaire des achats", () => {
  it("totaux, reste, dépassement, cumul mensuel", () => {
    const s = run([
      task("T", null, 1),
      buy("a", "T", 1000, "2027-01-15", { status: "INVOICED" }),
      buy("b", "T", 2500, "2027-01-20", { status: "ORDERED" }),
      buy("c", "T", 4000, "2027-03-05"),
      buy("d", "T", 300, null),
    ]);
    const sum = summarizePurchases(s.purchases, 7000);
    expect(sum.total).toBe(7800);
    expect(sum.committed).toBe(3500);
    expect(sum.planned).toBe(4300);
    expect(sum.remaining).toBe(-800);
    expect(sum.overBudget).toBe(true);
    expect(sum.undated).toBe(300);
    expect(sum.months.map((m) => [m.month, m.amount, m.cumulative])).toEqual([
      ["2027-01", 3500, 3500],
      ["2027-02", 0, 3500],
      ["2027-03", 4000, 7500],
    ]);
  });
});
