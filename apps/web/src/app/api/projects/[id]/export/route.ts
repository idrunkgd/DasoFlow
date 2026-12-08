import { handle } from "@/server/api";
import { requireUser } from "@/server/auth";
import { projectAccess } from "@/server/permissions";
import { loadSnapshot } from "@/server/project-store";
import { toCsv, toMspdi, toOpml } from "@/lib/interop";
import { PURCHASE_STATUS } from "@/lib/model";
import { effectiveAmount, installmentLines, purchaseOutflows, unallocatedPercent } from "@/lib/purchases";
import { formatPredecessors } from "@dasoflow/engine";

/** Export : json | csv | xml (MS Project) | opml | xlsx */
export const GET = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const user = await requireUser();
  const access = await projectAccess(user, id);
  const snap = await loadSnapshot(id);
  // Clients externes : ni achats ni budgets.
  if (access.role === "EXTERNAL") {
    snap.purchases = [];
    snap.project.budget = null;
    snap.project.purchaseBudget = null;
  }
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

  const taskById = new Map(snap.tasks.map((t) => [t.id, t]));
  const lotOf = (tid: string | null) => {
    let t = tid ? taskById.get(tid) : undefined;
    while (t?.parentId) t = taskById.get(t.parentId);
    return t ? `${t.wbs} ${t.name}` : "Projet";
  };
  const statusLabel = (v: string) => PURCHASE_STATUS.find((s) => s.v === v)?.label ?? v;
  const sortedPurchases = [...snap.purchases].sort((a, b) => (a.date ?? "9999").localeCompare(b.date ?? "9999") || a.order - b.order);

  switch (format) {
    case "purchases-csv": {
      const esc = (v: string | number) => {
        const s = String(v);
        return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const lines = [
        ["Date", "Libellé", "Fournisseur", "Référence", "WBS", "Tâche", "Lot", "Statut", "Montant HT"].join(";"),
        ...sortedPurchases.map((p) => {
          const t = p.taskId ? taskById.get(p.taskId) : undefined;
          return [p.date ?? "", p.name, p.supplier, p.reference, t?.wbs ?? "", t?.name ?? "Projet", lotOf(p.taskId), statusLabel(p.status), effectiveAmount(p).toFixed(2).replace(".", ",")].map(esc).join(";");
        }),
      ];
      // BOM UTF-8 + séparateur « ; » : ouverture directe dans Excel (paramètres belges/français).
      return new Response(`\ufeff${lines.join("\r\n")}`, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${base}-achats.csv"` } });
    }
    case "purchases-xlsx": {
      const ExcelJS = (await import("exceljs")).default;
      const wb = new ExcelJS.Workbook();
      wb.creator = "DasoFlow";
      const money = '#,##0.00 "€"';
      const head = (ws: import("exceljs").Worksheet) => {
        ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
        ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF202037" } };
      };
      const ws = wb.addWorksheet("Achats", { views: [{ state: "frozen", ySplit: 1 }] });
      ws.columns = [
        { header: "Date", key: "date", width: 12 },
        { header: "Libellé", key: "name", width: 40 },
        { header: "Fournisseur", key: "supplier", width: 24 },
        { header: "Référence", key: "reference", width: 18 },
        { header: "WBS", key: "wbs", width: 8 },
        { header: "Tâche", key: "task", width: 34 },
        { header: "Lot", key: "lot", width: 30 },
        { header: "Statut", key: "status", width: 12 },
        { header: "Montant HT", key: "amount", width: 15 },
        { header: "Cumul", key: "cum", width: 15 },
        { header: "Montant de l'offre", key: "offer", width: 17 },
      ];
      sortedPurchases.forEach((p, i) => {
        const t = p.taskId ? taskById.get(p.taskId) : undefined;
        const r = i + 2;
        ws.addRow({
          date: p.date ? new Date(`${p.date}T12:00:00Z`) : null,
          name: p.name,
          supplier: p.supplier,
          reference: p.reference,
          wbs: t?.wbs ?? "",
          task: t?.name ?? "Projet",
          lot: lotOf(p.taskId),
          status: statusLabel(p.status),
          // Achat annulé : seule la part déjà facturée est retenue ; le prix de l'offre reste visible en colonne K.
          amount: effectiveAmount(p),
          offer: p.amount,
          cum: { formula: r === 2 ? `I${r}` : `J${r - 1}+I${r}` },
        });
      });
      const last = sortedPurchases.length + 1;
      const totalRow = ws.addRow({ name: "Total", amount: { formula: sortedPurchases.length ? `SUM(I2:I${last})` : "0" } });
      totalRow.font = { bold: true };
      ws.getColumn("date").numFmt = "dd/mm/yyyy";
      ws.getColumn("amount").numFmt = money;
      ws.getColumn("cum").numFmt = money;
      ws.getColumn("offer").numFmt = money;
      ws.autoFilter = { from: "A1", to: `K${last}` };
      head(ws);

      const sum = wb.addWorksheet("Synthèse");
      sum.columns = [{ header: "Indicateur", key: "k", width: 40 }, { header: "Montant", key: "v", width: 18 }];
      const committed = ["Commandé", "Reçu", "Facturé", "Annulé"].map((s) => `SUMIF(Achats!H2:H${last},"${s}",Achats!I2:I${last})`).join("+");
      sum.addRow({ k: `Projet ${snap.project.code} — ${snap.project.name}`, v: null });
      sum.addRow({ k: "Budget achats", v: snap.project.purchaseBudget });
      sum.addRow({ k: "Total des achats saisis", v: { formula: sortedPurchases.length ? `SUM(Achats!I2:I${last})` : "0" } });
      sum.addRow({ k: "Engagé (commandé, reçu, facturé)", v: { formula: sortedPurchases.length ? committed : "0" } });
      sum.addRow({ k: "Prévu", v: { formula: "B4-B5" } });
      sum.addRow({ k: "Reste disponible (négatif = dépassement)", v: snap.project.purchaseBudget === null ? null : { formula: "B3-B4" } });
      for (let r = 3; r <= 7; r++) sum.getCell(`B${r}`).numFmt = money;
      sum.getRow(2).font = { bold: true };
      head(sum);
      // Dépenses par mois : chaque tranche de facturation à sa date de sortie.
      const byMonth = new Map<string, number>();
      for (const p of sortedPurchases) for (const o of purchaseOutflows(p)) if (o.date) byMonth.set(o.date.slice(0, 7), (byMonth.get(o.date.slice(0, 7)) ?? 0) + o.amount);

      // Tranches de facturation
      const withTr = sortedPurchases.filter((p) => p.installments?.length);
      if (withTr.length) {
        const tr = wb.addWorksheet("Tranches", { views: [{ state: "frozen", ySplit: 1 }] });
        tr.columns = [
          { header: "Achat", key: "name", width: 40 },
          { header: "Fournisseur", key: "supplier", width: 24 },
          { header: "Montant de l'offre", key: "total", width: 17 },
          { header: "Tranche", key: "label", width: 26 },
          { header: "%", key: "pct", width: 8 },
          { header: "Montant", key: "amount", width: 15 },
          { header: "Date de sortie", key: "date", width: 14 },
          { header: "Facturée", key: "inv", width: 10 },
        ];
        for (const p of withTr) {
          for (const l of installmentLines(p)) {
            const row = tr.addRow({ name: p.name, supplier: p.supplier, total: p.amount, label: l.label, pct: l.percent / 100, date: l.date ? new Date(`${l.date}T12:00:00Z`) : null, inv: l.invoiced ? "Oui" : "Non" });
            row.getCell("amount").value = { formula: `C${row.number}*E${row.number}`, result: l.amount };
          }
          const rest = unallocatedPercent(p);
          if (rest > 0.004) tr.addRow({ name: p.name, supplier: p.supplier, total: p.amount, label: "Non réparti", pct: rest / 100, amount: Math.round(p.amount * rest) / 100, inv: "Non" }).font = { italic: true, color: { argb: "FFB45309" } };
        }
        tr.getColumn("total").numFmt = money;
        tr.getColumn("amount").numFmt = money;
        tr.getColumn("pct").numFmt = "0.##%";
        tr.getColumn("date").numFmt = "dd/mm/yyyy";
        head(tr);
      }
      if (byMonth.size) {
        sum.addRow({});
        const h = sum.addRow({ k: "Mois", v: "Dépenses (par date de sortie)" });
        h.font = { bold: true };
        for (const [m, v] of [...byMonth.entries()].sort()) {
          const row = sum.addRow({ k: m, v });
          row.getCell(2).numFmt = money;
        }
      }
      const buf = await wb.xlsx.writeBuffer();
      return new Response(new Uint8Array(buf as ArrayBuffer), {
        headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${base}-achats.xlsx"` },
      });
    }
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
