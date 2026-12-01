import { describe, expect, it } from "vitest";
import { formatDuration, formatLag, parseDuration } from "../src/duration";
import { formatPredecessors, parsePredecessors, PredecessorSyntaxError } from "../src/predecessors";

describe("Durées", () => {
  it.each([
    ["5j", 2400],
    ["5 jours", 2400],
    ["3,5h", 210],
    ["2 sem", 4800],
    ["1mo", 9600],
    ["45min", 45],
    ["10", 4800],
    ["0", 0],
  ])("%s → %i min", (input, expected) => {
    expect(parseDuration(input)?.minutes).toBe(expected);
  });

  it("repère les durées estimées et rejette les saisies invalides", () => {
    expect(parseDuration("5j?")?.estimated).toBe(true);
    expect(parseDuration("abc")).toBeNull();
    expect(parseDuration("5 lunes")).toBeNull();
  });

  it("formate", () => {
    expect(formatDuration(2400)).toBe("5 j");
    expect(formatDuration(2400, "d", undefined, "en")).toBe("5 d");
    expect(formatDuration(720)).toBe("1.5 j");
    expect(formatLag(1440)).toBe("+3j");
    expect(formatLag(-960)).toBe("-2j");
    expect(formatLag(2400)).toBe("+1sem");
  });
});

describe("Syntaxe des prédécesseurs", () => {
  it("analyse les formes MS Project", () => {
    expect(parsePredecessors("12")).toEqual([{ num: 12, type: "FS", lagMin: 0 }]);
    expect(parsePredecessors("12FS+3j")).toEqual([{ num: 12, type: "FS", lagMin: 1440 }]);
    expect(parsePredecessors("15SS-2j")).toEqual([{ num: 15, type: "SS", lagMin: -960 }]);
    expect(parsePredecessors("12FS;15FF+1j")).toEqual([
      { num: 12, type: "FS", lagMin: 0 },
      { num: 15, type: "FF", lagMin: 480 },
    ]);
    expect(parsePredecessors("4DD+2h, 7DF")).toEqual([
      { num: 4, type: "SS", lagMin: 120 },
      { num: 7, type: "SF", lagMin: 0 },
    ]);
    expect(parsePredecessors("3fs+1sem")).toEqual([{ num: 3, type: "FS", lagMin: 2400 }]);
  });

  it("rejette les erreurs", () => {
    expect(() => parsePredecessors("12XX")).toThrow(PredecessorSyntaxError);
    expect(() => parsePredecessors("abc")).toThrow(PredecessorSyntaxError);
    expect(() => parsePredecessors("12FS+")).toThrow(PredecessorSyntaxError);
    expect(() => parsePredecessors("3;3SS")).toThrow(/plusieurs fois/);
  });

  it("formate en aller-retour", () => {
    const s = "12;15FF+1j;20SS-2j";
    expect(formatPredecessors(parsePredecessors(s))).toBe(s);
  });
});
