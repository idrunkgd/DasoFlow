import { describe, expect, it } from "vitest";
import { describeDep } from "../src/lib/deps";

describe("describeDep", () => {
  it("formule les liens en clair", () => {
    expect(describeDep("FS", 0, "Étude", "Réalisation")).toBe("Réalisation commence après la fin de Étude");
    expect(describeDep("FS", 2400, "Étude", "Réalisation")).toBe("Réalisation commence 5 j après la fin de Étude");
    expect(describeDep("SS", 2400, "Étude", "Réalisation")).toBe("Réalisation commence 5 j après le début de Étude");
    expect(describeDep("SS", 0, "A", "B")).toBe("B commence en même temps que A");
    expect(describeDep("FF", -960, "A", "B")).toBe("B finit 2 j avant la fin de A");
    expect(describeDep("FS", 240, "A", "B")).toBe("B commence 0,5 j après la fin de A");
  });
});
