import { handle } from "@/server/api";
import { requireUser } from "@/server/auth";
import { projectAccess } from "@/server/permissions";
import { loadSnapshot } from "@/server/project-store";
import { toCsv, toMspdi, toOpml } from "@/lib/interop";
import { formatPredecessors } from "@dasoflow/engine";

/** Export : json | csv | xml (MS Project) | opml | xlsx */
export const GET = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const user = await requireUser();
  await projectAccess(user, id);
  const snap = await loadSnapshot(id);
  const format = new URL(req.url).searchParams.get("format") ?? "json";
  const base = `${snap.project.code}-${new Date().toISOString().slice(0, 10)}`.replace(/[^\w.-]+/g, "_");
  const num = new Map(snap.tasks.map((t) => [t.id, t.num]));
  const preds = (tid: string) =>
    formatPredecessors(snap.dependencies.filter((d) => d.successorId === tid).map((d) => ({ num: num.get(d.predecessorId)!, type: d.type, lagMin: d.lagMin })));
  const res = (tid: string) =>
    snap.assignments
      .filter((a) => a.taskId === tid)
      .map((a) => `${snap.resources.find((r) => r.id === a.resourceId)?.name ?? "?"}${a.units !== 1 ? `[${Math.round(a.units * 100)}%]` : ""}`)
      .join("; ");
  const file = (body: BodyInit, type: string, ext: string) =>
    new Response(body, { headers: { "Content-Type": type, "Content-Disposition": `attachment; filename="${base}.${ext}"` } });

  switch (format) {
    case "csv":
      return file(toCsv(snap, preds, res), "text/csv; charset=utf-8", "csv");
    case "xml":
      return file(toMspdi(snap), "application/xml; charset=utf-8", "xml");
    case "opml":
      return file(toOpml(snap), "text/x-opml; charset=utf-8", "opml");
    case "xlsx": {
      const ExcelJS = (await import("exceljs")).default;
      const wb = new ExcelJS.Workbook();
      wb.creator = "DasoFlow";
      const ws = wb.addWorksheet("Tâches", { views: [{ state: "frozen", ySplit: 1 }] });
      ws.columns = [
        { header: "ID", key: "num", width: 6 },
        { header: "WBS", key: "wbs", width: 9 },
        { header: "Nom", key: "name", width: 48 },
        { header: "Niveau", key: "level", width: 7 },
        { header: "Durée (j)", key: "dur", width: 10 },
        { header: "Travail (h)", key: "work", width: 11 },
        { header: "Début", key: "start", width: 17 },
        { header: "Fin", key: "finish", width: 17 },
        { header: "Prédécesseurs", key: "pred", width: 16 },
        { header: "Ressources", key: "res", width: 32 },
        { header: "% achevé", key: "pct", width: 9 },
        { header: "Critique", key: "crit", width: 9 },
      ];
      for (const t of snap.tasks) {
        const row = ws.addRow({
          num: t.num,
          wbs: t.wbs,
          name: `${"   ".repeat(t.outlineLevel - 1)}${t.name}`,
          level: t.outlineLevel,
          dur: Math.round(((t.isSummary ? t.computedDurationMin : t.durationMin) / 480) * 100) / 100,
          work: Math.round((t.computedWorkMin / 60) * 10) / 10,
          start: t.start?.replace("T", " ") ?? "",
          finish: t.finish?.replace("T", " ") ?? "",
          pred: preds(t.id),
          res: res(t.id),
          pct: Math.round(t.isSummary ? t.rolledPercent : t.percentComplete),
          crit: t.critical ? "Oui" : "",
        });
        if (t.isSummary) row.font = { bold: true };
      }
      ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
      ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF202037" } };
      const buf = await wb.xlsx.writeBuffer();
      return file(new Uint8Array(buf as ArrayBuffer), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx");
    }
    default: {
      const { members: _m, ...rest } = snap;
      return file(JSON.stringify({ format: "dasoflow/v1", exportedAt: new Date().toISOString(), ...rest }, null, 2), "application/json", "json");
    }
  }
});
