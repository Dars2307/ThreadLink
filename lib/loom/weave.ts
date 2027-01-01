/**
 * The Loom engine: turns a Team job's recorded facts into a "weave" the player
 * can draw. Pure and deterministic (no I/O, no clock), so the same records
 * always produce the same cloth and the same seal.
 *
 * It only restates what was recorded. Every sentence in `story` is counted
 * from rows, never generated.
 */

export type StrandId = "you" | "threadlink" | "claude-code" | "codex";

export type Beat = {
  /** Milliseconds after the job started. */
  t: number;
  from: StrandId;
  to: StrandId | null;
  kind: "goal" | "message" | "finding" | "fix" | "decision" | "done";
  label: string;
  detail: string | null;
  severity?: string;
  /** Ties a fix to the finding it unties. */
  ref?: string;
};

export type Weave = {
  v: 1;
  goal: string;
  status: string;
  verdict: string | null;
  startedAt: string;
  durationMs: number;
  strands: { id: StrandId; name: string }[];
  beats: Beat[];
  runs: {
    strand: StrandId;
    role: string;
    t0: number;
    t1: number;
    model: string | null;
    status: string;
  }[];
  units: { title: string; owner: StrandId; reviewer: StrandId | null; status: string }[];
  stats: {
    messages: number;
    findings: number;
    fixed: number;
    caughtByOther: number;
    workMs: number;
    wallMs: number;
    models: string[];
  };
  story: string[];
};

type Provider = "claude-code" | "codex" | "threadlink";

export type LoomRecords = {
  /** True when a job had more rows than were read, so counts are partial. */
  truncated?: boolean;
  job: {
    goal: string;
    status: string;
    verdict: string | null;
    summary: string | null;
    createdAt: string;
    finishedAt: string | null;
  };
  nodes: {
    id: string;
    title: string;
    owner: "claude-code" | "codex";
    reviewer: "claude-code" | "codex" | null;
    status: string;
  }[];
  messages: {
    sender: Provider;
    receiver: Provider | null;
    type: string;
    body: string;
    at: string;
  }[];
  findings: {
    id: string;
    nodeId: string | null;
    severity: string;
    title: string;
    raisedBy: Provider;
    status: string;
    resolution: string | null;
    at: string;
    updatedAt: string;
  }[];
  decisions: { title: string; resolution: string | null; requiresUser: boolean; at: string }[];
  runs: {
    provider: string;
    role: string;
    model: string | null;
    status: string;
    startedAt: string | null;
    finishedAt: string | null;
  }[];
};

const NAMES: Record<StrandId, string> = {
  you: "You",
  threadlink: "ThreadLink",
  "claude-code": "Claude",
  codex: "Codex",
};

const clip = (text: string | null | undefined, max: number): string => {
  const one = (text ?? "")
    // Control and bidi characters never reach the canvas.
    .replace(/[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return one.length > max ? `${one.slice(0, max - 1).trimEnd()}…` : one;
};

const strand = (provider: string): StrandId =>
  provider === "claude-code" || provider === "codex" ? provider : "threadlink";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function span(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return plural(s, "second");
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

/** Total time covered by at least one interval (overlaps counted once). */
function covered(intervals: [number, number][]): number {
  let total = 0;
  let end = -Infinity;
  for (const [a, b] of [...intervals].sort((x, y) => x[0] - y[0])) {
    if (b > end) {
      total += b - Math.max(a, end);
      end = b;
    }
  }
  return total;
}

export function buildWeave(records: LoomRecords): Weave {
  const { job } = records;
  const start = Date.parse(job.createdAt);
  const at = (iso: string | null | undefined): number => {
    const ms = iso ? Date.parse(iso) - start : NaN;
    return Number.isFinite(ms) ? Math.max(0, ms) : 0;
  };

  const owner = new Map(records.nodes.map((n) => [n.id, n.owner]));
  const beats: Beat[] = [
    {
      t: 0,
      from: "you",
      to: "threadlink",
      kind: "goal",
      label: "The goal arrives",
      detail: clip(job.goal, 240),
    },
  ];

  for (const m of records.messages) {
    // Findings and decisions are drawn from their own records below.
    if (m.type === "finding" || m.type === "decision") continue;
    beats.push({
      t: at(m.at),
      from: strand(m.sender),
      to: m.receiver ? strand(m.receiver) : null,
      kind: "message",
      label: m.type.charAt(0).toUpperCase() + m.type.slice(1).replace(/_/g, " "),
      detail: clip(m.body, 240),
    });
  }

  let caughtByOther = 0;
  let fixed = 0;
  records.findings.forEach((f, i) => {
    const target = f.nodeId ? owner.get(f.nodeId) : undefined;
    const by = strand(f.raisedBy);
    if (target && by !== "threadlink" && by !== target) caughtByOther++;
    const ref = `k${i}`;
    beats.push({
      t: at(f.at),
      from: by,
      to: target ?? null,
      kind: "finding",
      label: clip(f.title, 120),
      detail: `${f.severity.replace(/_/g, "-")} finding`,
      severity: f.severity,
      ref,
    });
    if (f.status === "resolved") {
      fixed++;
      beats.push({
        t: Math.max(at(f.updatedAt), at(f.at) + 1),
        from: target ?? by,
        to: by,
        kind: "fix",
        label: `Fixed: ${clip(f.title, 110)}`,
        detail: clip(f.resolution, 240) || null,
        ref,
      });
    }
  });

  for (const d of records.decisions) {
    beats.push({
      t: at(d.at),
      from: "threadlink",
      to: d.requiresUser && !d.resolution ? "you" : null,
      kind: "decision",
      label: clip(d.title, 120),
      detail: clip(d.resolution, 240) || (d.requiresUser ? "Needs your decision" : null),
    });
  }

  const runs: Weave["runs"] = records.runs
    .filter((r) => r.startedAt)
    .map((r) => ({
      strand: strand(r.provider),
      role: r.role.replace(/_/g, " "),
      t0: at(r.startedAt),
      t1: Math.max(at(r.startedAt), at(r.finishedAt ?? r.startedAt)),
      model: r.model,
      status: r.status,
    }));

  const latest = Math.max(0, ...beats.map((b) => b.t), ...runs.map((r) => r.t1));
  const durationMs = Math.max(latest, at(job.finishedAt));
  if (job.finishedAt) {
    beats.push({
      t: durationMs,
      from: "threadlink",
      to: "you",
      kind: "done",
      label: job.verdict === "PASS" ? "Passed" : "Finished",
      detail: clip(job.summary, 240) || null,
    });
  }
  beats.sort((a, b) => a.t - b.t);

  const workMs = runs.reduce((sum, r) => sum + (r.t1 - r.t0), 0);
  const wallMs = covered(runs.map((r) => [r.t0, r.t1]));
  const models = [...new Set(runs.flatMap((r) => (r.model ? [r.model] : [])))].sort();
  const messages = beats.filter((b) => b.kind === "message").length;
  const findings = records.findings.length;

  const story: string[] = [];
  if (records.truncated) {
    story.push("This job is too large to show in full: the numbers below are partial.");
  }
  const agents = [...new Set(runs.map((r) => r.strand))]
    .filter((s) => s !== "threadlink")
    .map((s) => NAMES[s]);
  if (agents.length) {
    story.push(
      `${agents.join(" and ")} made ${plural(runs.length, "run")} over ${span(durationMs)}.`,
    );
  }
  if (findings) {
    story.push(
      `${plural(findings, "problem was", "problems were")} raised in review; ${fixed} fixed.`,
    );
  }
  if (caughtByOther) {
    story.push(
      caughtByOther === 1
        ? "1 problem was caught by the agent that did not write the work."
        : `${caughtByOther} problems were caught by the agent that did not write the work.`,
    );
  }
  if (workMs - wallMs >= 1000) {
    story.push(`Working side by side saved ${span(workMs - wallMs)} of waiting.`);
  }
  if (models.length) story.push(`Models recorded: ${models.join(", ")}.`);
  if (!story.length) story.push(`${plural(beats.length, "moment")} recorded so far.`);

  const present = new Set<StrandId>(["you", "threadlink"]);
  for (const b of beats) {
    present.add(b.from);
    if (b.to) present.add(b.to);
  }
  for (const r of runs) present.add(r.strand);

  return {
    v: 1,
    goal: clip(job.goal, 160),
    status: job.status,
    verdict: job.verdict,
    startedAt: job.createdAt,
    durationMs,
    strands: (["you", "claude-code", "threadlink", "codex"] as const)
      .filter((id) => present.has(id))
      .map((id) => ({ id, name: NAMES[id] })),
    beats,
    runs,
    units: records.nodes.map((n) => ({
      title: clip(n.title, 120),
      owner: n.owner,
      reviewer: n.reviewer,
      status: n.status,
    })),
    stats: { messages, findings, fixed, caughtByOther, workMs, wallMs, models },
    story,
  };
}

/**
 * The shareable version: same shape, rhythm and counts, none of the words.
 * Everything free-text is replaced, so nothing about the project leaks.
 */
export function withoutWords(weave: Weave): Weave {
  const generic: Record<Beat["kind"], string> = {
    goal: "The goal arrives",
    message: "A message",
    finding: "A problem is found",
    fix: "It is fixed",
    decision: "A decision",
    done: "Finished",
  };
  return {
    ...weave,
    goal: "A ThreadLink job",
    beats: weave.beats.map((b) => ({ ...b, label: generic[b.kind], detail: null })),
    units: weave.units.map((u, i) => ({ ...u, title: `Unit ${i + 1}` })),
  };
}
