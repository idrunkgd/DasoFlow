import { describe, expect, it } from "vitest";
import { buildCalendars, CONTINUOUS_WEEK, STANDARD_WEEK, WorkCalendar } from "../src/calendar";
import { belgianHolidays, easterSunday } from "../src/holidays";
import { at, CAL, D, fmt } from "./helpers";

const cal = buildCalendars([CAL]).get("be")!;

describe("Calendrier standard belge", () => {
  it("1 jour depuis lundi 08:00 finit lundi 17:00 (pause de midi exclue)", () => {
    expect(fmt(cal.addWorking(at("2026-03-02T08:00"), D))).toBe("2026-03-02T17:00");
    expect(fmt(cal.addWorking(at("2026-03-02T08:00"), 240))).toBe("2026-03-02T12:00");
    expect(fmt(cal.addWorking(at("2026-03-02T08:00"), 241))).toBe("2026-03-02T13:01");
  });

  it("enjambe le week-end", () => {
    expect(fmt(cal.addWorking(at("2026-03-06T08:00"), 2 * D))).toBe("2026-03-09T17:00");
    expect(fmt(cal.nextWorkingTime(at("2026-03-06T17:00")))).toBe("2026-03-09T08:00");
    expect(fmt(cal.prevWorkingEnd(at("2026-03-09T08:00")))).toBe("2026-03-06T17:00");
  });

  it("saute les jours fériés (1er mai 2026 est un vendredi)", () => {
    expect(fmt(cal.addWorking(at("2026-04-30T08:00"), 2 * D))).toBe("2026-05-04T17:00");
  });

  it("calcule Pâques et les 10 fériés légaux", () => {
    expect(easterSunday(2026)).toBe("2026-04-05");
    expect(easterSunday(2027)).toBe("2027-03-28");
    const h = belgianHolidays(2026).map((x) => x.start);
    expect(h).toHaveLength(10);
    expect(h).toContain("2026-04-06"); // lundi de Pâques
    expect(h).toContain("2026-05-14"); // Ascension
    expect(h).toContain("2026-05-25"); // Pentecôte
  });

  it("le calcul à rebours est l'inverse de l'ajout", () => {
    const s = at("2026-03-02T08:00");
    for (const m of [1, 60, 240, 480, 1000, 2400, 9600]) {
      const f = cal.addWorking(s, m);
      expect(cal.subtractWorking(f, m)).toBe(s);
      expect(cal.workingBetween(s, f)).toBe(m);
    }
  });

  it("workingBetween est négatif à rebours", () => {
    expect(cal.workingBetween(at("2026-03-09T08:00"), at("2026-03-06T08:00"))).toBe(-D);
  });
});

describe("Calendriers ressources et exceptions", () => {
  it("un calendrier ressource hérite du projet et ajoute des congés", () => {
    const cals = buildCalendars([
      CAL,
      { id: "alice", name: "Alice", week: null, baseId: "be", exceptions: [{ start: "2026-03-03", end: "2026-03-04", working: false, name: "Congé" }] },
    ]);
    const a = cals.get("alice")!;
    expect(fmt(a.addWorking(at("2026-03-02T08:00"), 2 * D))).toBe("2026-03-05T17:00");
    // Les fériés du calendrier de base sont conservés.
    expect(a.isWorkingDay(Math.floor(at("2026-05-01") / 1440))).toBe(false);
  });

  it("temps partiel : 4 h par jour", () => {
    const half = new WorkCalendar("half", STANDARD_WEEK.map((d) => (d.length ? [[480, 720] as const] : [])), []);
    expect(fmt(half.addWorking(at("2026-03-02T08:00"), D))).toBe("2026-03-03T12:00");
  });

  it("travail de nuit 22:00–06:00 découpé sur deux jours", () => {
    const week = Array.from({ length: 7 }, () => [[0, 360] as const, [1320, 1440] as const]);
    const night = new WorkCalendar("night", week, []);
    expect(fmt(night.addWorking(at("2026-03-02T22:00"), D))).toBe("2026-03-03T06:00");
  });

  it("journée de travail exceptionnelle un samedi", () => {
    const c = new WorkCalendar("x", STANDARD_WEEK, [{ start: "2026-03-07", end: "2026-03-07", working: true, intervals: [[480, 720]] }]);
    expect(fmt(c.addWorking(at("2026-03-06T13:00"), 480))).toBe("2026-03-07T12:00");
  });

  it("intersection calendrier tâche × ressource", () => {
    const equip = new WorkCalendar("24/7", CONTINUOUS_WEEK, []);
    const both = WorkCalendar.intersect("i", cal, equip);
    expect(fmt(both.addWorking(at("2026-03-02T08:00"), D))).toBe("2026-03-02T17:00");
  });

  it("refuse un calendrier sans aucune période ouvrée", () => {
    expect(() => new WorkCalendar("void", [], [])).toThrow();
  });
});
