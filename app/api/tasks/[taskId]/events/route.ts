import { handleClientRequest, readJsonBody } from "@/lib/client-api/handler";
import { recordTaskEvent } from "@/lib/client-api/tasks";
import { TASK_LIMITS } from "@/lib/tasks/model";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Claiming worker: append one lifecycle event (`{ sessionId, claimRef, speaker, event_type }`). */
export async function POST(
  request: Request,
  ctx: RouteContext<"/api/tasks/[taskId]/events">,
): Promise<Response> {
  return handleClientRequest(request, async ({ db, credentialHash }) =>
    recordTaskEvent(
      db,
      credentialHash,
      (await ctx.params).taskId,
      await readJsonBody(request, TASK_LIMITS.smallBodyBytes),
    ),
  );
}
