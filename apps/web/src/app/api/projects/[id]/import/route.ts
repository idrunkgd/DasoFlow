import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, schema } from "@/db";
import { handle } from "@/server/api";
import { assertSameOrigin, requireUser } from "@/server/auth";
import { emitProjectChange } from "@/server/events";
import { projectAccess, requireCap } from "@/server/permissions";
import { commitOps, loadSnapshot } from "@/server/project-store";
import { importToOps, parseCsvRows, parseFreeMind, parseMspdi, parseOpml, parseTable, parseXmind, type ImportedProject } from "@/lib/interop";
import { initialsOf } from "@/lib/utils";

const MAX_BYTES = 15 * 1024 * 1024;

/** Import d'un fichier (MS Project XML, CSV, Excel, OPML, FreeMind, XMind) : tâches ajoutées à la fin du projet ou sous `parentId`. */
export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  await assertSameOrigin();
  const { id } = await params;
  const user = await requireUser();
  const access = await projectAccess(user, id);
  requireCap(access, "plan");
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Fichier manquant" }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "Fichier trop volumineux (15 Mo max.)" }, { status: 413 });
  const name = file.name.toLowerCase();
  let imp: ImportedProject;
  try {
    if (name.endsWith(".mpp")) {
      return NextResponse.json({ error: "Le format binaire .mpp n'est pas pris en charge. Dans MS Project : Fichier › Enregistrer sous › XML." }, { status: 415 });
    } else if (name.endsWith(".xml")) imp = parseMspdi(await file.text());
    else if (name.endsWith(".csv") || name.endsWith(".txt")) imp = parseTable(parseCsvRows(await file.text()));
    else if (name.endsWith(".opml")) imp = parseOpml(await file.text());
    else if (name.endsWith(".mm")) imp = parseFreeMind(await file.text());
    else if (name.endsWith(".xmind")) imp = await parseXmind(await file.arrayBuffer());
    else if (name.endsWith(".xlsx")) {
      const ExcelJS = (await import("exceljs")).default;
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await file.arrayBuffer());
      const ws = wb.worksheets[0];
      if (!ws) throw new Error("Classeur vide");
      const rows: string[][] = [];
      ws.eachRow((row) => {
        const vals = (row.values as unknown[]).slice(1).map((v) => (v === null || v === undefined ? "" : typeof v === "object" && "text" in (v as object) ? String((v as { text: unknown }).text) : String(v)));
        rows.push(vals.map((v) => v.trim()));
      });
      imp = parseTable(rows);
    } else return NextResponse.json({ error: "Format non reconnu (.xml, .csv, .xlsx, .opml, .mm, .xmind)" }, { status: 415 });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 422 });
  }
  if (imp.tasks.length === 0) return NextResponse.json({ error: "Aucune tâche trouvée dans le fichier" }, { status: 422 });
  if (imp.tasks.length > 10_000) return NextResponse.json({ error: "Import limité à 10 000 tâches" }, { status: 413 });

  // Ressources : réutilise celles du pool par nom, crée les manquantes.
  const resourceIds = new Map<string, string>();
  for (const r of imp.resources) {
    const [found] = await db.select({ id: schema.resources.id }).from(schema.resources).where(and(eq(schema.resources.orgId, user.orgId), eq(schema.resources.name, r.name)));
    const rid =
      found?.id ??
      (
        await db
          .insert(schema.resources)
          .values({ orgId: user.orgId, name: r.name, initials: initialsOf(r.name), maxUnits: r.maxUnits, costPerHour: r.costPerHour ? String(r.costPerHour) : null, type: r.type ?? "WORK" })
          .returning()
      )[0]!.id;
    resourceIds.set(r.key, rid);
  }

  const snap = await loadSnapshot(id);
  // Raccrochage facultatif sous une tâche existante (import depuis le Mind Map).
  const parentId = typeof form.get("parentId") === "string" && form.get("parentId") ? String(form.get("parentId")) : null;
  if (parentId && !snap.tasks.some((t) => t.id === parentId)) return NextResponse.json({ error: "Tâche de rattachement introuvable" }, { status: 404 });
  const ops = importToOps(snap, imp, resourceIds, parentId);
  const r = await commitOps({ projectId: id, userId: user.id, orgId: user.orgId, ops });
  emitProjectChange({ projectId: id, version: r.version, userId: user.id, clientId: "import" });
  return NextResponse.json({ snapshot: r.snapshot, imported: imp.tasks.length, links: imp.links.length, warnings: imp.warnings.slice(0, 50) });
});
