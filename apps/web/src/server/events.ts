import "server-only";
import { EventEmitter } from "node:events";

/**
 * Bus d'événements en mémoire pour la synchronisation temps réel entre utilisateurs (SSE).
 * DasoFlow tourne en un seul processus Node sur le VPS : un EventEmitter suffit.
 * Pour plusieurs instances, remplacer par PostgreSQL LISTEN/NOTIFY (voir ARCHITECTURE.md).
 */
export interface ProjectEvent {
  projectId: string;
  version: number;
  userId: string;
  clientId: string;
}

const g = globalThis as unknown as { __dfBus?: EventEmitter };
export const bus = g.__dfBus ?? (g.__dfBus = new EventEmitter());
bus.setMaxListeners(1000);

export function emitProjectChange(e: ProjectEvent) {
  bus.emit(`project:${e.projectId}`, e);
}
