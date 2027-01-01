/**
 * Owner reads for the Loom. USER-SCOPED client (RLS) plus an owner re-check on
 * every row, the same two layers as lib/team/queries.ts. Read-only.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import type { ThreadLinkUser } from "@/lib/auth/provision";
import { OwnershipViolationError } from "@/lib/connections/model";
import { jobIdSchema } from "@/lib/team/model";

import type { LoomRecords } from "./weave";

const provider = z.enum(["claude-code", "codex", "threadlink"]);
const agent = z.enum(["claude-code", "codex"]);
const owned = { owner_user_id: z.string() };

const jobRow = z.object({
  ...owned,
  id: z.string(),
  goal: z.string(),
  status: z.string(),
  verdict: z.string().nullable(),
  summary: z.string().nullable(),
  created_at: z.string(),
  finished_at: z.string().nullable(),
});
const nodeRow = z.object({
  ...owned,
  id: z.string(),
  title: z.string(),
  owner_provider: agent,
  reviewer_provider: agent.nullable(),
  status: z.string(),
});
const messageRow = z.object({
  ...owned,
  sender: provider,
  receiver: provider.nullable(),
  message_type: z.string(),
  body: z.string(),
  created_at: z.string(),
});
const findingRow = z.object({
  ...owned,
  id: z.string(),
  node_id: z.string().nullable(),
  severity: z.string(),
  title: z.string(),
  raised_by: provider,
  status: z.string(),
  resolution: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});
const decisionRow = z.object({
  ...owned,
  title: z.string(),
  resolution: z.string().nullable(),
  requires_user: z.boolean(),
  created_at: z.string(),
});
const runRow = z.object({
  ...owned,
  provider: z.string(),
  role: z.string(),
  requested_model: z.string().nullable(),
  observed_model: z.string().nullable(),
  status: z.string(),
  started_at: z.string().nullable(),
  finished_at: z.string().nullable(),
});

/** Per table. A job that reaches it is marked as partial, never silently cut. */
export const ROW_LIMIT = 1000;

const columns = (shape: z.ZodObject) => Object.keys(shape.shape).join(", ");

function assertOwned(user: ThreadLinkUser, rows: { owner_user_id: string }[]) {
  if (rows.some((r) => r.owner_user_id !== user.id)) throw new OwnershipViolationError();
}

export type LoomJob = { jobId: string; goal: string; verdict: string | null; startedAt: string };

export async function listLoomJobsFor(
  db: SupabaseClient,
  user: ThreadLinkUser,
): Promise<LoomJob[]> {
  const { data, error } = await db
    .from("team_jobs")
    .select(columns(jobRow))
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) throw new Error("Failed to load jobs");
  const rows = z.array(jobRow).parse(data);
  assertOwned(user, rows);
  return rows.map((j) => ({
    jobId: j.id,
    goal: j.goal.slice(0, 160),
    verdict: j.verdict,
    startedAt: j.created_at,
  }));
}

/** Null when the job does not exist or is not yours: the two read the same. */
export async function getLoomRecordsFor(
  db: SupabaseClient,
  user: ThreadLinkUser,
  rawJobId: unknown,
): Promise<LoomRecords | null> {
  const parsedId = jobIdSchema.safeParse(rawJobId);
  if (!parsedId.success) return null;
  const jobId = parsedId.data;

  const found = await db.from("team_jobs").select(columns(jobRow)).eq("id", jobId).maybeSingle();
  if (found.error) throw new Error("Failed to load the job");
  if (!found.data) return null;
  const job = jobRow.parse(found.data);
  assertOwned(user, [job]);

  let truncated = false;
  const read = async <T extends z.ZodObject>(table: string, shape: T) => {
    const { data, error } = await db
      .from(table)
      .select(columns(shape))
      .eq("job_id", jobId)
      .order("created_at", { ascending: true })
      .limit(ROW_LIMIT);
    if (error) throw new Error("Failed to load the job");
    const rows = z.array(shape).parse(data);
    assertOwned(user, rows as { owner_user_id: string }[]);
    if (rows.length >= ROW_LIMIT) truncated = true;
    return rows;
  };

  const [nodes, messages, findings, decisions, runs] = await Promise.all([
    read("team_nodes", nodeRow),
    read("team_messages", messageRow),
    read("team_findings", findingRow),
    read("team_decisions", decisionRow),
    read("agent_runs", runRow),
  ]);

  return {
    truncated,
    job: {
      goal: job.goal,
      status: job.status,
      verdict: job.verdict,
      summary: job.summary,
      createdAt: job.created_at,
      finishedAt: job.finished_at,
    },
    nodes: nodes.map((n) => ({
      id: n.id,
      title: n.title,
      owner: n.owner_provider,
      reviewer: n.reviewer_provider,
      status: n.status,
    })),
    messages: messages.map((m) => ({
      sender: m.sender,
      receiver: m.receiver,
      type: m.message_type,
      body: m.body,
      at: m.created_at,
    })),
    findings: findings.map((f) => ({
      id: f.id,
      nodeId: f.node_id,
      severity: f.severity,
      title: f.title,
      raisedBy: f.raised_by,
      status: f.status,
      resolution: f.resolution,
      at: f.created_at,
      updatedAt: f.updated_at,
    })),
    decisions: decisions.map((d) => ({
      title: d.title,
      resolution: d.resolution,
      requiresUser: d.requires_user,
      at: d.created_at,
    })),
    runs: runs.map((r) => ({
      provider: r.provider,
      role: r.role,
      model: r.observed_model ?? r.requested_model,
      status: r.status,
      startedAt: r.started_at,
      finishedAt: r.finished_at,
    })),
  };
}
