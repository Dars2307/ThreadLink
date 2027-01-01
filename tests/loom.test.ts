import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import { OwnershipViolationError } from "@/lib/connections/model";
import { buildReplayHtml } from "@/lib/loom/export";
import { getLoomRecordsFor, listLoomJobsFor } from "@/lib/loom/queries";
import { sampleRecords } from "@/lib/loom/sample";
import { buildWeave, withoutWords, type Weave } from "@/lib/loom/weave";

const source = readFileSync(join(process.cwd(), "public/loom/player.js"), "utf8");
new Function(source)();
const loom = (globalThis as unknown as { ThreadLinkLoom: Loom }).ThreadLinkLoom;

type Sealed = { alg: string; links: string[]; head: string };
type Loom = {
  seal: (w: Weave) => Promise<Sealed>;
  verify: (w: Weave, s: Sealed) => Promise<{ ok: boolean; brokenAt: string | null }>;
  timeline: (w: Weave) => {
    toPlay: (ms: number) => number;
    toReal: (s: number) => number;
    braidEnd: number;
    total: number;
  };
};

const weave = () => buildWeave(sampleRecords());

describe("the weave", () => {
  it("is deterministic and in time order", () => {
    expect(weave()).toEqual(weave());
    const times = weave().beats.map((b) => b.t);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it("counts only what the records say", () => {
    const { stats } = weave();
    expect(stats.findings).toBe(3);
    expect(stats.fixed).toBe(3);
    // Each sample finding was raised by the agent that did not own the unit.
    expect(stats.caughtByOther).toBe(3);
    expect(stats.workMs).toBeGreaterThan(stats.wallMs);
  });

  it("ties every fix to a finding, and only for resolved findings", () => {
    const records = sampleRecords();
    records.findings[0]!.status = "open";
    const { beats } = buildWeave(records);
    const found = beats.filter((b) => b.kind === "finding").map((b) => b.ref);
    const fixes = beats.filter((b) => b.kind === "fix");
    expect(fixes).toHaveLength(2);
    for (const f of fixes) expect(found).toContain(f.ref);
  });

  it("claims no pass, saving or catch the records do not support", () => {
    const records = sampleRecords();
    records.job = { ...records.job, verdict: null, finishedAt: null };
    records.findings = [];
    records.runs = records.runs.slice(0, 1);
    const built = buildWeave(records);
    expect(built.verdict).toBeNull();
    expect(built.beats.some((b) => b.kind === "done")).toBe(false);
    expect(built.story.join(" ")).not.toMatch(/saved|caught|fixed/);
  });

  it("says so when a job was too large to read in full", () => {
    const built = buildWeave({ ...sampleRecords(), truncated: true });
    expect(built.story[0]).toMatch(/partial/);
  });

  it("strips control and direction characters from recorded text", () => {
    const records = sampleRecords();
    records.findings[0]!.title = "safe‮evil\u0007\nname";
    const label = buildWeave(records).beats.find((b) => b.kind === "finding")!.label;
    expect(label).toBe("safe evil name");
  });

  it("can drop every word while keeping the shape", () => {
    const full = weave();
    const bare = withoutWords(full);
    expect(bare.beats.map((b) => b.t)).toEqual(full.beats.map((b) => b.t));
    const text = JSON.stringify(bare);
    for (const secret of [
      full.goal,
      ...full.units.map((u) => u.title),
      ...full.beats.flatMap((b) => [b.detail]),
    ]) {
      if (secret && secret.length > 25) expect(text).not.toContain(secret);
    }
    expect(text).not.toContain("sign you out");
  });
});

describe("the seal", () => {
  it("verifies an untouched weave, including after a JSON round trip", async () => {
    const sealed = await loom.seal(weave());
    const reread = JSON.parse(JSON.stringify(weave())) as Weave;
    await expect(loom.verify(reread, sealed)).resolves.toEqual({ ok: true, brokenAt: null });
  });

  it("names the moment that was altered", async () => {
    const sealed = await loom.seal(weave());
    const tampered = weave();
    const finding = tampered.beats.find((b) => b.kind === "finding")!;
    finding.label = "Nothing to see here";
    const result = await loom.verify(tampered, sealed);
    expect(result).toEqual({ ok: false, brokenAt: "Nothing to see here" });
  });

  it("catches a removed moment and a changed verdict", async () => {
    const sealed = await loom.seal(weave());
    const shorter = weave();
    shorter.beats.splice(3, 1);
    expect((await loom.verify(shorter, sealed)).ok).toBe(false);
    const upgraded = { ...weave(), verdict: "NEEDS_FIX" };
    expect((await loom.verify(upgraded, sealed)).ok).toBe(false);
  });
});

describe("the timeline", () => {
  it("compresses long silences, keeps order and maps back", () => {
    const time = loom.timeline(weave());
    const marks = weave().beats.map((b) => time.toPlay(b.t));
    expect(marks).toEqual([...marks].sort((a, b) => a - b));
    expect(time.toReal(time.toPlay(358_000))).toBeCloseTo(358_000, 0);
    expect(time.total).toBeLessThan(90);
    expect(time.braidEnd).toBeLessThan(time.total);
  });
});

describe("the exported replay", () => {
  it("forbids the network and cannot be broken out of by recorded text", async () => {
    const records = sampleRecords();
    records.job.goal = "</script><img src=x onerror=alert(1)>";
    const built = buildWeave(records);
    const html = buildReplayHtml(source, built, await loom.seal(built));
    expect(html).toContain("default-src 'none'");
    expect(html).not.toContain("<img");
    expect(html.match(/<\/script>/g)).toHaveLength(2);
  });

  it("the player never writes HTML", () => {
    expect(source).not.toMatch(/innerHTML|insertAdjacentHTML|document\.write|eval\(/);
    expect(source).not.toMatch(/https?:\/\//);
  });
});

describe("owner isolation", () => {
  const job = (owner: string) => ({
    owner_user_id: owner,
    id: `tljob_${"a".repeat(32)}`,
    goal: "g",
    status: "completed",
    verdict: "PASS",
    summary: null,
    created_at: "2027-01-01T00:00:00Z",
    finished_at: null,
  });
  const db = (row: unknown) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      order: () => chain,
      limit: () => Promise.resolve({ data: row ? [row] : [], error: null }),
      maybeSingle: () => Promise.resolve({ data: row, error: null }),
    };
    return { from: () => chain } as unknown as SupabaseClient;
  };
  const me = { id: "tlusr_me" } as never;

  it("refuses another owner's row even if the database returned one", async () => {
    await expect(listLoomJobsFor(db(job("tlusr_them")), me)).rejects.toThrow(
      OwnershipViolationError,
    );
    await expect(getLoomRecordsFor(db(job("tlusr_them")), me, job("x").id)).rejects.toThrow(
      OwnershipViolationError,
    );
  });

  it("reads a missing or malformed job as not found", async () => {
    await expect(getLoomRecordsFor(db(null), me, job("x").id)).resolves.toBeNull();
    await expect(getLoomRecordsFor(db(null), me, "../../etc")).resolves.toBeNull();
  });
});
