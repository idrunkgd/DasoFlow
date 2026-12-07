import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { db, schema } from "@/db";
import { handle } from "@/server/api";
import { assertSameOrigin, AuthError, requireUser } from "@/server/auth";
import { BACKUP_DIR, backupEnabled, backupFilePath, listBackups, openBackup, readStatus, runBackup } from "@/server/backup";

async function requireAdmin() {
  const u = await requireUser();
  if (u.role !== "ADMIN") throw new AuthError(403, "Réservé aux administrateurs");
  return u;
}

/** Liste des sauvegardes, ou téléchargement d'un fichier (?file=…). */
export const GET = handle(async (req: Request) => {
  await requireAdmin();
  const file = new URL(req.url).searchParams.get("file");
  if (file) {
    const p = backupFilePath(file);
    if (!p) return NextResponse.json({ error: "Sauvegarde introuvable" }, { status: 404 });
    const st = await stat(p);
    return new Response(Readable.toWeb(openBackup(p)) as ReadableStream, {
      headers: {
        "Content-Type": file.endsWith(".dump") ? "application/octet-stream" : "application/gzip",
        "Content-Length": String(st.size),
        "Content-Disposition": `attachment; filename="${file}"`,
        "Cache-Control": "no-store",
      },
    });
  }
  return NextResponse.json({ enabled: backupEnabled(), dir: BACKUP_DIR, status: await readStatus(), files: await listBackups() });
});

/** Sauvegarde immédiate. */
export const POST = handle(async () => {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const status = await runBackup("manuelle");
  await db.insert(schema.activityLogs).values({ orgId: admin.orgId, userId: admin.id, entity: "backup", entityId: admin.id, action: status.lastOk ? "backup.run" : "backup.fail", diff: { error: status.lastError } });
  if (!status.lastOk) return NextResponse.json({ error: status.lastError ?? "Échec de la sauvegarde", status }, { status: 500 });
  return NextResponse.json({ status, files: await listBackups() });
});
