import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { handoffRequested, requestHandoff, runtimeHolder } from "../../runtime/src/handoff";

describe("moving the Runtime between terminals", () => {
  let dir: string;
  let other: ReturnType<typeof spawn>;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "tl-handoff-"));
    other = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  });
  afterEach(() => {
    other.kill();
    rmSync(dir, { recursive: true, force: true });
  });

  const lock = () => join(dir, "runtime.lock");
  const request = () => join(dir, "runtime.handoff");

  it("sees a live holder and ignores a missing or dead one", () => {
    expect(runtimeHolder(dir)).toBeNull();
    writeFileSync(lock(), String(other.pid));
    expect(runtimeHolder(dir)).toBe(other.pid);
    writeFileSync(lock(), "999999999");
    expect(runtimeHolder(dir)).toBeNull();
  });

  it("only another live process can ask for the handover", () => {
    writeFileSync(request(), String(process.pid));
    expect(handoffRequested(dir)).toBe(false);
    writeFileSync(request(), String(other.pid));
    expect(handoffRequested(dir)).toBe(true);
    writeFileSync(request(), "999999999");
    expect(handoffRequested(dir)).toBe(false);
  });

  it("waits until the holder releases, then clears its request", async () => {
    writeFileSync(lock(), String(other.pid));
    setTimeout(() => rmSync(lock()), 30);
    await expect(requestHandoff(dir, { timeoutMs: 2000, pollMs: 10 })).resolves.toBe(true);
    expect(existsSync(request())).toBe(false);
  });

  it("gives up, without killing anything, if the holder stays", async () => {
    writeFileSync(lock(), String(other.pid));
    await expect(requestHandoff(dir, { timeoutMs: 60, pollMs: 10 })).resolves.toBe(false);
    expect(runtimeHolder(dir)).toBe(other.pid);
    expect(existsSync(request())).toBe(false);
  });
});
