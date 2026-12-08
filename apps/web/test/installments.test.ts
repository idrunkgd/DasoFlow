import { describe, expect, it } from "vitest";
import type { PurchaseDTO } from "@/lib/model";
import { applyOps, DEFAULT_PURCHASE, invertOps, OpError } from "@/lib/ops";
import { installmentLines, purchaseOutflows, summarizePurchases, unallocatedPercent } from "@/lib/purchases";
import { emptySnapshot } from "./fixtures";

const P = (over: Partial<PurchaseDTO>): PurchaseDTO => ({ ...DEFAULT_PURCHASE, id: "p", name: "Robot", amount: 46500, date: "2027-03-01", ...over });
const tr = (id: string, percent: number, date: string | null, invoiced = false) => ({ id, label: id, percent, date, invoiced });

describe("Tranches de facturation", () => {
  it("montants calculés depuis les pourcentages, arrondi absorbé par la dernière tranche", () => {
    const p = P({ amount: 1000, installments: [tr("a", 33.33, null), tr("b", 33.33, null), tr("c", 33.34, null)] });
    const l = installmentLines(p);
    expect(l.map((x) => x.amount)).toEqual([333.3, 333.3, 333.4]);
    expect(l.reduce((s, x) => s + x.amount, 0)).toBe(1000);
    expect(unallocatedPercent(p)).toBe(0);
  });

  it("trésorerie : chaque tranche sort à sa date, la part non répartie à la date de l'achat", () => {
    const p = P({ installments: [tr("acompte", 30, "2027-01-15", true), tr("livraison", 40, "2027-04-10")] });
    expect(unallocatedPercent(p)).toBe(30);
    expect(purchaseOutflows(p)).toEqual([
      { date: "2027-01-15", amount: 13950, invoiced: true },
      { date: "2027-04-10", amount: 18600, invoiced: false },
      { date: "2027-03-01", amount: 13950, invoiced: false },
    ]);
    const s = summarizePurchases([p, P({ id: "q", amount: 5000, date: "2027-02-01", status: "INVOICED" })], 60000);
    expect(s.total).toBe(51500);
    expect(s.invoiced).toBe(18950);
    expect(s.months.map((m) => [m.month, m.amount])).toEqual([
      ["2027-01", 13950],
      ["2027-02", 5000],
      ["2027-03", 13950],
      ["2027-04", 18600],
    ]);
    expect(s.months.at(-1)!.cumulative).toBe(51500);
  });

  it("tranche sans date : à la date de l'achat, sinon « non daté »", () => {
    expect(purchaseOutflows(P({ installments: [tr("a", 100, null)] }))[0]!.date).toBe("2027-03-01");
    const s = summarizePurchases([P({ date: null, installments: [tr("a", 50, "2027-05-01"), tr("b", 50, null)] })], null);
    expect(s.undated).toBe(23250);
  });

  it("opération : validation (0–100 %, total ≤ 100 %, dates) et annulation", () => {
    const s0 = applyOps(emptySnapshot(), [{ op: "purchase.create", purchase: { id: "p", name: "Robot", amount: 1000 } }]);
    const ops = [{ op: "purchase.update" as const, id: "p", patch: { installments: [tr("a", 30, "2027-01-15"), tr("b", 70, "2027-04-10")] } }];
    const s1 = applyOps(s0, ops);
    expect(s1.purchases[0]!.installments.map((i) => i.percent)).toEqual([30, 70]);
    expect(applyOps(s1, invertOps(s0, ops)).purchases[0]!.installments).toEqual([]);
    expect(() => applyOps(s0, [{ op: "purchase.update", id: "p", patch: { installments: [tr("a", 60, null), tr("b", 50, null)] } }])).toThrow(/dépassent 100 %/);
    expect(() => applyOps(s0, [{ op: "purchase.update", id: "p", patch: { installments: [tr("a", -5, null)] } }])).toThrow(OpError);
    expect(() => applyOps(s0, [{ op: "purchase.update", id: "p", patch: { installments: [tr("a", 50, "15/01/2027")] } }])).toThrow(/Date de tranche/);
  });
});

describe("Achat annulé", () => {
  it("sort des totaux, du budget et de la trésorerie ; les tranches déjà facturées restent comptées", () => {
    const robot = P({ id: "r", amount: 46500, status: "CANCELLED", installments: [tr("acompte", 30, "2027-01-15", true), tr("solde", 70, "2027-04-10")] });
    const pince = P({ id: "g", amount: 6900, status: "CANCELLED", date: "2027-02-01" });
    const autre = P({ id: "o", amount: 10000, status: "ORDERED", date: "2027-03-01" });
    const s = summarizePurchases([robot, pince, autre], 50000);
    expect(s.total).toBe(23950);
    expect(s.committed).toBe(23950);
    expect(s.cancelled).toEqual({ count: 2, amount: 39450 });
    expect(s.months.map((m) => [m.month, m.amount])).toEqual([
      ["2027-01", 13950],
      ["2027-02", 0],
      ["2027-03", 10000],
    ]);
    expect(purchaseOutflows(pince)).toEqual([]);
    expect(s.overBudget).toBe(false);
  });

  it("statut accepté par les opérations, annulation réversible", () => {
    const s0 = applyOps(emptySnapshot(), [{ op: "purchase.create", purchase: { id: "p", name: "Robot", amount: 1000, status: "ORDERED" } }]);
    const ops = [{ op: "purchase.update" as const, id: "p", patch: { status: "CANCELLED" as const } }];
    const s1 = applyOps(s0, ops);
    expect(s1.purchases[0]!.status).toBe("CANCELLED");
    expect(applyOps(s1, invertOps(s0, ops)).purchases[0]!.status).toBe("ORDERED");
  });
});
