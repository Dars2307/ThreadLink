import "server-only";

import { requireThreadLinkUser } from "@/lib/auth/threadlink-user";
import { createUserSupabaseClient } from "@/lib/supabase/server";

import { getLoomRecordsFor, listLoomJobsFor, type LoomJob } from "./queries";
import { buildWeave, type Weave } from "./weave";

/** Signed-in (dashboard) entry points for the Loom. */

export async function listMyLoomJobs(): Promise<LoomJob[]> {
  const user = await requireThreadLinkUser();
  return listLoomJobsFor(createUserSupabaseClient(), user);
}

export async function getMyWeave(jobId: unknown): Promise<Weave | null> {
  const user = await requireThreadLinkUser();
  const records = await getLoomRecordsFor(createUserSupabaseClient(), user, jobId);
  return records ? buildWeave(records) : null;
}
