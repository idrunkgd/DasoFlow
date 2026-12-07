import "server-only";
import { spawn } from "node:child_process";
import { createReadStream, existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Sauvegardes automatiques de la base (pg_dump, format custom) et des pièces jointes (tar.gz),
 * faites par l'application elle-même : une fois par jour à l'heure choisie, avec rotation.
 *   BACKUP_ENABLED   true en production, false en développement (par défaut)
 *   BACKUP_DIR       /data/backups (à monter en volume persistant)
 *   BACKUP_HOUR      heure de Bruxelles (0–23), défaut 2
 *   BACKUP_KEEP      nombre de sauvegardes conservées, défaut 14
 */
export const BACKUP_DIR = process.env.BACKUP_DIR ?? (process.env.NODE_ENV === "production" ? "/data/backups" : path.join(process.cwd(), "data", "backups"));
const UPLOAD_DIR = process.env.UPLOAD_DIR ?? path.join(process.cwd(), "data", "uploads");
const KEEP = Math.max(1, Number(process.env.BACKUP_KEEP ?? 14) || 14);
const HOUR = Math.min(23, Math.max(0, Number(process.env.BACKUP_HOUR ?? 2) || 0));
export const backupEnabled = () => (process.env.BACKUP_ENABLED ?? (process.env.NODE_ENV === "production" ? "true" : "false")) === "true";

const NAME = /^(dasoflow|uploads)-(\d{8}-\d{6})\.(dump|tar\.gz)$/;
const STATUS = () => path.join(BACKUP_DIR, "backup-status.json");

export interface BackupFile {
  name: string;
  kind: "database" | "uploads";
  size: number;
  createdAt: string;
}
export interface BackupStatus {
  lastRunAt: string | null;
  lastOk: boolean | null;
  lastError: string | null;
  lastTrigger: string | null;
}

const g = globalThis as unknown as { __dfBackupRunning?: Promise<BackupStatus>; __dfBackupTimer?: NodeJS.Timeout };

function stamp(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
}

function run(cmd: string, args: string[], env: NodeJS.ProcessEnv = process.env): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { env, stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    child.stderr.on("data", (d) => (err = (err + String(d)).slice(-2000)));
    child.on("error", (e) => reject(new Error(`${cmd} introuvable ou impossible à lancer : ${e.message}`)));
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} a échoué (code ${code}) : ${err.trim() || "sans détail"}`))));
  });
}

export async function readStatus(): Promise<BackupStatus> {
  try {
    return JSON.parse(await readFile(STATUS(), "utf8")) as BackupStatus;
  } catch {
    return { lastRunAt: null, lastOk: null, lastError: null, lastTrigger: null };
  }
}

export async function listBackups(): Promise<BackupFile[]> {
  if (!existsSync(BACKUP_DIR)) return [];
  const out: BackupFile[] = [];
  for (const name of await readdir(BACKUP_DIR)) {
    const m = NAME.exec(name);
    if (!m) continue;
    const st = await stat(path.join(BACKUP_DIR, name));
    const s = m[2]!;
    out.push({
      name,
      kind: m[1] === "dasoflow" ? "database" : "uploads",
      size: st.size,
      createdAt: `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${s.slice(9, 11)}:${s.slice(11, 13)}:${s.slice(13, 15)}Z`,
    });
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Chemin d'un fichier de sauvegarde (nom strictement contrôlé : pas de traversée de dossier). */
export function backupFilePath(name: string): string | null {
  if (!NAME.test(name)) return null;
  const p = path.join(BACKUP_DIR, name);
  return existsSync(p) ? p : null;
}
export const openBackup = (p: string) => createReadStream(p);

async function rotate() {
  const files = await listBackups();
  for (const kind of ["database", "uploads"] as const) {
    for (const f of files.filter((x) => x.kind === kind).slice(KEEP)) await rm(path.join(BACKUP_DIR, f.name), { force: true });
  }
}

async function doBackup(trigger: string): Promise<BackupStatus> {
  await mkdir(BACKUP_DIR, { recursive: true });
  const s = stamp();
  const status: BackupStatus = { lastRunAt: new Date().toISOString(), lastOk: false, lastError: null, lastTrigger: trigger };
  try {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL non défini");
    const dump = path.join(BACKUP_DIR, `dasoflow-${s}.dump`);
    await run("pg_dump", ["--format=custom", "--no-owner", "--no-privileges", `--file=${dump}.part`, `--dbname=${url}`]);
    await rename(`${dump}.part`, dump);
    if (existsSync(UPLOAD_DIR) && (await readdir(UPLOAD_DIR)).length) {
      const tgz = path.join(BACKUP_DIR, `uploads-${s}.tar.gz`);
      await run("tar", ["-czf", `${tgz}.part`, "-C", path.dirname(UPLOAD_DIR), path.basename(UPLOAD_DIR)]);
      await rename(`${tgz}.part`, tgz);
    }
    await rotate();
    status.lastOk = true;
  } catch (e) {
    status.lastError = e instanceof Error ? e.message : String(e);
    console.error("[sauvegarde]", status.lastError);
    for (const f of await readdir(BACKUP_DIR).catch(() => [] as string[])) if (f.endsWith(".part")) await rm(path.join(BACKUP_DIR, f), { force: true });
  }
  await writeFile(STATUS(), JSON.stringify(status, null, 2)).catch(() => undefined);
  return status;
}

/** Lance une sauvegarde (une seule à la fois). */
export function runBackup(trigger: string): Promise<BackupStatus> {
  g.__dfBackupRunning ??= doBackup(trigger).finally(() => (g.__dfBackupRunning = undefined));
  return g.__dfBackupRunning;
}

const brusselsHour = () => Number(new Intl.DateTimeFormat("fr-BE", { hour: "numeric", hourCycle: "h23", timeZone: "Europe/Brussels" }).format(new Date()));

/** Planificateur : toutes les 10 min ; sauvegarde dans les 3 h qui suivent l'heure prévue (rattrapage si plus de 36 h sans sauvegarde). */
export function startBackupScheduler() {
  if (!backupEnabled() || g.__dfBackupTimer) return;
  const tick = async () => {
    try {
      const last = (await listBackups()).find((f) => f.kind === "database");
      const age = last ? Date.now() - Date.parse(last.createdAt) : Infinity;
      // Première sauvegarde dès le démarrage si aucune n'existe, puis une par jour à l'heure prévue.
      const inWindow = (brusselsHour() - HOUR + 24) % 24 < 3;
      if (age === Infinity || (age > 20 * 3600_000 && inWindow) || age > 36 * 3600_000) await runBackup(last ? "planifiée" : "premier démarrage");
    } catch (e) {
      console.error("[sauvegarde] planificateur", e);
    }
  };
  setTimeout(() => void tick(), 60_000);
  g.__dfBackupTimer = setInterval(() => void tick(), 10 * 60_000);
  g.__dfBackupTimer.unref?.();
  console.log(`[sauvegarde] planifiée chaque jour vers ${HOUR} h (Bruxelles) dans ${BACKUP_DIR}, ${KEEP} conservées`);
}
