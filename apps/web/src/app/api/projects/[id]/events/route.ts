import { requireUser } from "@/server/auth";
import { bus, type ProjectEvent } from "@/server/events";
import { projectAccess } from "@/server/permissions";
import { handle } from "@/server/api";

export const dynamic = "force-dynamic";

/** Flux SSE : notifie les autres utilisateurs ouverts sur le projet à chaque nouvelle version. */
export const GET = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const user = await requireUser();
  await projectAccess(user, id);
  const encoder = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream({
    start(controller) {
      const send = (data: string) => {
        try {
          controller.enqueue(encoder.encode(data));
        } catch {
          cleanup();
        }
      };
      const onChange = (e: ProjectEvent) => send(`event: change\ndata: ${JSON.stringify({ version: e.version, clientId: e.clientId, userId: e.userId })}\n\n`);
      bus.on(`project:${id}`, onChange);
      const ping = setInterval(() => send(`: ping\n\n`), 25_000);
      send(`retry: 3000\n\n`);
      cleanup = () => {
        clearInterval(ping);
        bus.off(`project:${id}`, onChange);
      };
      req.signal.addEventListener("abort", () => {
        cleanup();
        try {
          controller.close();
        } catch {
          /* déjà fermé */
        }
      });
    },
    cancel() {
      cleanup();
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" },
  });
});
