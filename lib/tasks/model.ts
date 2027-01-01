import { z } from "zod";

import { idPattern } from "@/lib/ids";
import { linkIdSchema } from "@/lib/pairing/model";
import { sessionIdSchema } from "@/lib/sessions/model";

/**
 * Tasks, routing messages and artifact references. Mirrors
 * supabase/migrations/*_tasks_and_routing.sql. Limits are checked here first
 * (so oversized requests never reach the database) and again by CHECK constraints.
 */

export const TASK_LIMITS = {
  titleChars: 255,
  contentBytes: 64 * 1024,
  resultBytes: 256 * 1024,
  messageBytes: 64 * 1024,
  artifactsPerTask: 20,
  artifactReferenceChars: 1024,
  artifactMetadataBytes: 4 * 1024,
  /** Request body caps (payload + JSON envelope overhead). */
  createBodyBytes: 80 * 1024,
  completeBodyBytes: 320 * 1024,
  smallBodyBytes: 80 * 1024,
} as const;

export const TASK_STATUSES = [
  "queued",
  "claimed",
  "working",
  "completed",
  "failed",
  "cancelled",
  "expired",
] as const;
export const TERMINAL_TASK_STATUSES = ["completed", "failed", "cancelled", "expired"] as const;
export const ARTIFACT_TYPES = [
  "git_commit",
  "pull_request",
  "file_path",
  "deployment",
  "test_report",
  "url",
  "other",
] as const;

export const PRIORITY_PATTERN = /^(A[1-3]?|[B-E])$/;
const REF_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;

const encoder = new TextEncoder();
const byteLength = (value: string) => encoder.encode(value).length;
const boundedText = (maxBytes: number) =>
  z
    .string()
    .min(1)
    .refine((v) => byteLength(v) <= maxBytes, `must be at most ${maxBytes} bytes`);

export const taskIdSchema = z.string().regex(idPattern("task"));
export const claimRefSchema = z.string().regex(REF_PATTERN);

/** Controller request. Target session/connection/owner are never accepted: the link decides. */
export const createTaskInputSchema = z
  .object({
    originSessionId: sessionIdSchema,
    threadLinkId: linkIdSchema,
    title: z.string().trim().min(1).max(TASK_LIMITS.titleChars),
    content: boundedText(TASK_LIMITS.contentBytes),
    priority: z.string().regex(PRIORITY_PATTERN).optional(),
    taskType: z
      .string()
      .regex(/^[a-z][a-z0-9_.-]{0,63}$/)
      // "team" is reserved: a team job is created only by start_team_job, with
      // a job record behind it. A task merely labelled "team" would reach the
      // Runtime's Team Mode with nothing real to report to.
      .refine((t) => t !== "team", "The task type 'team' is reserved for team jobs.")
      .optional(),
    idempotencyKey: z.string().regex(REF_PATTERN).optional(),
    expiresInSeconds: z.number().int().min(60).max(604_800).optional(),
  })
  .strict();

/** Agent requests: the caller's own agent session plus the worker's claim ref. */
export const agentTaskInputSchema = z
  .object({ sessionId: sessionIdSchema, claimRef: claimRefSchema })
  .strict();

export const progressInputSchema = agentTaskInputSchema
  .extend({ content: boundedText(TASK_LIMITS.messageBytes) })
  .strict();

/** Speakers a runtime may write as; `user` and `chatgpt` are never its to claim. */
export const taskEventInputSchema = agentTaskInputSchema
  .extend({
    speaker: z.enum(["claude_code", "system"]),
    event_type: z.string().min(1).max(80),
    content: z.string().max(4096).optional(),
    payload: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export const artifactInputSchema = z
  .object({
    type: z.enum(ARTIFACT_TYPES),
    reference: z.string().min(1).max(TASK_LIMITS.artifactReferenceChars),
    metadata: z
      .record(z.string(), z.unknown())
      .refine((m) => byteLength(JSON.stringify(m)) <= TASK_LIMITS.artifactMetadataBytes)
      .optional(),
  })
  .strict();

export const completeInputSchema = agentTaskInputSchema
  .extend({
    result: boundedText(TASK_LIMITS.resultBytes),
    artifacts: z.array(artifactInputSchema).max(TASK_LIMITS.artifactsPerTask).optional(),
  })
  .strict();

/** Failure reasons an agent may report (system reasons such as lease_exhausted are DB-only). */
export const AGENT_FAILURE_REASONS = [
  "session_busy",
  "native_session_unavailable",
  "background_mode_unsupported",
] as const;
export const FAILURE_REASONS = ["lease_exhausted", ...AGENT_FAILURE_REASONS] as const;
export type FailureReason = (typeof FAILURE_REASONS)[number];

export const failInputSchema = agentTaskInputSchema
  .extend({
    error: boundedText(TASK_LIMITS.messageBytes),
    failureReason: z.enum(AGENT_FAILURE_REASONS).optional(),
  })
  .strict();

// ---------------------------------------------------------------------------
// Database envelopes -> client views
// ---------------------------------------------------------------------------
export const taskEnvelopeSchema = z.object({
  task_id: taskIdSchema,
  message_id: z.string().regex(idPattern("message")).nullable(),
  thread_link_id: linkIdSchema,
  origin_session_id: sessionIdSchema,
  target_session_id: sessionIdSchema,
  type: z.literal("task"),
  task_type: z.string(),
  priority: z.string().regex(PRIORITY_PATTERN),
  title: z.string(),
  content: z.string().nullable(),
  status: z.enum(TASK_STATUSES),
  cancel_reason: z.enum(["link_revoked", "route_invalid"]).nullable(),
  failure_reason: z.enum(FAILURE_REASONS).nullable().optional(),
  attempt_count: z.number().int().optional(),
  max_attempts: z.number().int().optional(),
  claimed_until: z.string().nullable().optional(),
  created_at: z.string(),
  claimed_at: z.string().nullable(),
  started_at: z.string().nullable(),
  completed_at: z.string().nullable(),
  failed_at: z.string().nullable(),
  cancelled_at: z.string().nullable(),
  expired_at: z.string().nullable(),
  expires_at: z.string(),
  created: z.boolean().optional(),
  claim_ref: z.string().nullable().optional(),
});

export const taskResultSchema = taskEnvelopeSchema.extend({
  result: z.string().nullable(),
  error: z.string().nullable(),
  progress: z.array(
    z.object({ message_id: z.string(), content: z.string(), created_at: z.string() }),
  ),
  artifacts: z.array(
    z.object({
      artifact_id: z.string().regex(idPattern("artifact")),
      type: z.enum(ARTIFACT_TYPES),
      reference: z.string(),
      metadata: z.record(z.string(), z.unknown()),
    }),
  ),
});

export type TaskEnvelope = {
  taskId: string;
  messageId: string | null;
  threadLinkId: string;
  originSessionId: string;
  targetSessionId: string;
  type: "task";
  taskType: string;
  priority: string;
  title: string;
  content: string | null;
  status: (typeof TASK_STATUSES)[number];
  cancelReason: "link_revoked" | "route_invalid" | null;
  failureReason: FailureReason | null;
  attemptCount: number;
  maxAttempts: number;
  /** Lease expiry while claimed/working; null otherwise. */
  claimedUntil: string | null;
  createdAt: string;
  claimedAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  failedAt: string | null;
  cancelledAt: string | null;
  expiredAt: string | null;
  expiresAt: string;
};

export function toTaskEnvelope(row: z.infer<typeof taskEnvelopeSchema>): TaskEnvelope {
  return {
    taskId: row.task_id,
    messageId: row.message_id,
    threadLinkId: row.thread_link_id,
    originSessionId: row.origin_session_id,
    targetSessionId: row.target_session_id,
    type: row.type,
    taskType: row.task_type,
    priority: row.priority,
    title: row.title,
    content: row.content,
    status: row.status,
    cancelReason: row.cancel_reason,
    failureReason: row.failure_reason ?? null,
    attemptCount: row.attempt_count ?? 0,
    maxAttempts: row.max_attempts ?? 3,
    claimedUntil: row.claimed_until ?? null,
    createdAt: row.created_at,
    claimedAt: row.claimed_at,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    failedAt: row.failed_at,
    cancelledAt: row.cancelled_at,
    expiredAt: row.expired_at,
    expiresAt: row.expires_at,
  };
}

export type TaskResult = TaskEnvelope & {
  result: string | null;
  error: string | null;
  progress: { messageId: string; content: string; createdAt: string }[];
  artifacts: {
    artifactId: string;
    type: (typeof ARTIFACT_TYPES)[number];
    reference: string;
    metadata: Record<string, unknown>;
  }[];
};

export function toTaskResult(row: z.infer<typeof taskResultSchema>): TaskResult {
  return {
    ...toTaskEnvelope(row),
    result: row.result,
    error: row.error,
    progress: row.progress.map((p) => ({
      messageId: p.message_id,
      content: p.content,
      createdAt: p.created_at,
    })),
    artifacts: row.artifacts.map((a) => ({
      artifactId: a.artifact_id,
      type: a.type,
      reference: a.reference,
      metadata: a.metadata,
    })),
  };
}

/** Why a claimed task is alive but not progressing. */
export const BLOCKED_REASONS = ["plan_mode", "approval_required", "user_input_required"] as const;
export type BlockedReason = (typeof BLOCKED_REASONS)[number];

export const blockedInputSchema = agentTaskInputSchema
  .extend({ taskId: taskIdSchema, reason: z.enum(BLOCKED_REASONS) })
  .strict();
