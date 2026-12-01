import { describe, expect, it } from "vitest";
import { importToOps, parseCsvRows, parseFreeMind, parseMspdi, parseOpml, parseTable, toMspdi, toOpml } from "@/lib/interop";
import { applyOps, type Op } from "@/lib/ops";
import { recompute } from "@/lib/schedule";
import { emptySnapshot } from "./fixtures";

function demo() {
  const ops: Op[] = [
    { op: "task.create", task: { id: "A", parentId: null, order: 1, name: "Études & <analyse>" } },
    { op: "task.create", task: { id: "A1", parentId: "A", order: 1, name: "Analyse", durationMin: 2400 } },
    { op: "task.create", task: { id: "A2", parentId: "A", order: 2, name: "Architecture", durationMin: 960 } },
    { op: "task.create", task: { id: "M", parentId: null, order: 2, name: "Jalon", isMilestone: true, durationMin: 0 } },
    { op: "dep.create", dep: { id: "d1", predecessorId: "A1", successorId: "A2", type: "SS", lagMin: 960 } },
    { op: "dep.create", dep: { id: "d2", predecessorId: "A2", successorId: "M", type: "FS", lagMin: 0 } },
    { op: "assign.set", taskId: "A1", resourceId: "r1", units: 1 },
  ];
  return recompute(applyOps(emptySnapshot(), ops));
}

describe("MS Project XML", () => {
  it("aller-retour : hiérarchie, durées, liens, jalons, affectations", () => {
    const src = demo();
    const xml = toMspdi(src);
    expect(xml).toContain("<Project xmlns=\"http://schemas.microsoft.com/project\">");
    const imp = parseMspdi(xml);
    expect(imp.tasks.map((t) => [t.name, t.parentKey !== null])).toEqual([
      ["Études & <analyse>", false],
      ["Analyse", true],
      ["Architecture", true],
      ["Jalon", false],
    ]);
    expect(imp.links).toContainEqual({ predKey: "2", succKey: "3", type: "SS", lagMin: 960 });
    expect(imp.tasks.find((t) => t.name === "Jalon")!.isMilestone).toBe(true);
    const back = recompute(applyOps(emptySnapshot(), importToOps(emptySnapshot(), imp, new Map([[imp.resources[0]!.key, "r1"]]))));
    expect(back.tasks.map((t) => `${t.wbs} ${t.name} ${t.start} ${t.finish}`)).toEqual(src.tasks.map((t) => `${t.wbs} ${t.name} ${t.start} ${t.finish}`));
    expect(back.assignments).toHaveLength(1);
  });
});

describe("CSV / Excel", () => {
  it("hiérarchie par WBS, durées et prédécesseurs par ID", () => {
    const csv = "ID;WBS;Nom;Durée (j);Prédécesseurs\n1;1;Lot A;;\n2;1.1;Tâche 1;3;\n3;1.2;Tâche 2;2;2FS+1\n4;2;Fin;0;3";
    const imp = parseTable(parseCsvRows(csv));
    expect(imp.tasks).toHaveLength(4);
    expect(imp.tasks[1]!.parentKey).toBe(imp.tasks[0]!.key);
    expect(imp.links).toEqual([
      { predKey: imp.tasks[1]!.key, succKey: imp.tasks[2]!.key, type: "FS", lagMin: 480 },
      { predKey: imp.tasks[2]!.key, succKey: imp.tasks[3]!.key, type: "FS", lagMin: 0 },
    ]);
    expect(imp.tasks[3]!.isMilestone).toBe(true);
  });
  it("gère les guillemets et le séparateur virgule", () => {
    expect(parseCsvRows('Nom,Durée\n"Tâche, avec ""virgule""",2')).toEqual([["Nom", "Durée"], ['Tâche, avec "virgule"', "2"]]);
  });
});

describe("OPML / FreeMind", () => {
  it("OPML aller-retour", () => {
    const imp = parseOpml(toOpml(demo()));
    expect(imp.tasks.map((t) => t.name)).toEqual(["Études & <analyse>", "Analyse", "Architecture", "Jalon"]);
  });
  it("FreeMind", () => {
    const imp = parseFreeMind('<map version="1.0.1"><node TEXT="Projet"><node TEXT="A"><node TEXT="A.1"/></node><node TEXT="B"/></node></map>');
    expect(imp.name).toBe("Projet");
    expect(imp.tasks.map((t) => t.name)).toEqual(["A", "A.1", "B"]);
    expect(imp.tasks[1]!.parentKey).toBe(imp.tasks[0]!.key);
  });
});
