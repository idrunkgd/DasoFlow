import { describe, expect, it } from "vitest";
import type { EngineDependency, EngineTask } from "../src/types";
import { dep, run, task } from "./helpers";

function bigProject(groups: number, perGroup: number) {
  const tasks: EngineTask[] = [];
  const deps: EngineDependency[] = [];
  for (let g = 0; g < groups; g++) {
    const gid = `g${g}`;
    tasks.push(task(gid));
    for (let i = 0; i < perGroup; i++) {
      const id = `${gid}-${i}`;
      tasks.push(task(id, { parentId: gid, durationMin: 240 + ((i * 37) % 5) * 480 }));
      if (i > 0 && i % 3 !== 0) deps.push(dep(`${gid}-${i - 1}`, id));
      if (g > 0 && i % 10 === 0) deps.push(dep(`g${g - 1}-${i}`, id, i % 20 === 0 ? "SS" : "FS", 480));
    }
  }
  return { tasks, deps };
}

describe("Performance", () => {
  it.each([1000, 5000])("planifie %i tâches en moins de 2 s", (n) => {
    const { tasks, deps } = bigProject(n / 100, 99);
    const t0 = Date.now();
    const r = run(tasks, deps);
    const ms = Date.now() - t0;
    expect(r.tasks.size).toBe(tasks.length);
    expect(r.conflicts.filter((c) => c.code === "CYCLE")).toHaveLength(0);
    expect(ms).toBeLessThan(2000);
  });
});
