import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { LoadError, PageHeader, Shell } from "@/components/dashboard/shell";
import { LoomStage } from "@/components/loom/loom-stage";
import { Card, cx, EmptyState } from "@/components/ui";
import { getMyWeave, listMyLoomJobs } from "@/lib/loom/owner";
import { sampleRecords } from "@/lib/loom/sample";
import { buildWeave } from "@/lib/loom/weave";

export const metadata: Metadata = { title: "Loom · ThreadLink" };

export default async function LoomPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { job } = await searchParams;
  const jobId = typeof job === "string" ? job : null;

  const [jobs, own] = await Promise.all([
    listMyLoomJobs().catch(() => null),
    jobId ? getMyWeave(jobId).catch(() => undefined) : Promise.resolve(null),
  ]);
  if (own === undefined) return <LoadError what="this job" />;
  if (jobId && !own) notFound();
  const weave = own ?? buildWeave(sampleRecords());

  return (
    <Shell>
      <PageHeader
        eyebrow="Loom"
        title="Watch your agents work"
        description="Every Team job, woven from what was actually recorded. Press play, turn the sound on, then export it as a single file that shows whether it was changed."
        badge={jobId ? undefined : "Sample, not your data"}
        tone="warning"
      />
      <LoomStage key={jobId ?? "sample"} weave={weave} />
      <Card className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold">Your jobs</h2>
        {jobs === null ? (
          <p className="text-muted text-sm">Could not load your jobs. Try again in a moment.</p>
        ) : jobs.length === 0 ? (
          <EmptyState title="Nothing woven yet">
            Run a Team job in any chat and it appears here.
          </EmptyState>
        ) : (
          <ul className="flex flex-col gap-1">
            {jobs.map((j) => (
              <li key={j.jobId}>
                <Link
                  href={`/dashboard/loom?job=${encodeURIComponent(j.jobId)}`}
                  aria-current={j.jobId === jobId ? "page" : undefined}
                  className={cx(
                    "hover:bg-active flex items-center justify-between gap-3 rounded-lg px-2 py-2 text-sm",
                    j.jobId === jobId && "bg-active font-medium",
                  )}
                >
                  <span className="min-w-0 truncate">{j.goal}</span>
                  <span className="text-subtle shrink-0 text-xs">
                    {j.verdict === "PASS" ? "Passed" : j.verdict ? "Unfinished" : "In progress"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </Shell>
  );
}
