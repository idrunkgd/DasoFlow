/** Démarrage du serveur Node : planification des sauvegardes automatiques. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startBackupScheduler } = await import("./server/backup");
    startBackupScheduler();
  }
}
