/**
 * Moving the Runtime between terminals. One Runtime runs per computer; a second
 * one may ask the first to hand over. The request is a file in the private
 * config directory: the running one notices it, finishes what it is doing and
 * releases its lock. Nothing is ever killed.
 */
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const lockFile = (dir: string) => join(dir, "runtime.lock");
const requestFile = (dir: string) => join(dir, "runtime.handoff");

function livePid(file: string): number | null {
  let pid: number;
  try {
    pid = Number(readFileSync(file, "utf8").trim());
  } catch {
    return null;
  }
  if (!Number.isInteger(pid) || pid <= 0) return null;
  try {
    process.kill(pid, 0);
    return pid;
  } catch {
    return null;
  }
}

/** The process running the Runtime on this computer, or null. */
export const runtimeHolder = (dir: string): number | null => livePid(lockFile(dir));

/** True while another live process is asking this one to hand over. */
export function handoffRequested(dir: string): boolean {
  const pid = livePid(requestFile(dir));
  return pid !== null && pid !== process.pid;
}

export const clearHandoff = (dir: string) => rmSync(requestFile(dir), { force: true });

/** Asks the running Runtime to stop. False if it still holds on after `timeoutMs`. */
export async function requestHandoff(
  dir: string,
  { timeoutMs = 90_000, pollMs = 500 } = {},
): Promise<boolean> {
  writeFileSync(requestFile(dir), String(process.pid), { mode: 0o600 });
  try {
    const until = Date.now() + timeoutMs;
    while (runtimeHolder(dir) !== null) {
      if (Date.now() >= until) return false;
      await new Promise((r) => setTimeout(r, pollMs));
    }
    return true;
  } finally {
    clearHandoff(dir);
  }
}
