import { EventEmitter } from "node:events";

import { describe, expect, it } from "vitest";

import { API_BILLING_MESSAGE, ClaudeCodeAdapter } from "../../runtime/src/adapters/claude-code";
import { billsPerToken } from "../../runtime/src/team/discovery";

/** A stand-in `claude` that answers `--version` and `auth status`; no real CLI. */
function adapterSeeing(status: object) {
  const spawnFn = ((_command: string, args: string[]) => {
    const child = Object.assign(new EventEmitter(), {
      stdout: new EventEmitter(),
      kill: () => true,
    });
    setImmediate(() => {
      const out = args[0] === "--version" ? "2.1.268 (Claude Code)" : JSON.stringify(status);
      child.stdout.emit("data", Buffer.from(out));
      child.emit("close", 0);
    });
    return child;
  }) as never;
  return new ClaudeCodeAdapter({ spawnFn, listRunning: async () => [] });
}

const console_ = {
  loggedIn: true,
  authMethod: "claude.ai",
  apiKeySource: "/login managed key",
  subscriptionType: null,
};
const plan = { loggedIn: true, authMethod: "claude.ai", subscriptionType: "pro" };
const task = {
  taskId: "t",
  title: "t",
  content: "hi",
  priority: "normal",
  taskType: "message",
  createdAt: null,
  claimedAt: null,
};

describe("never billing a task per token", () => {
  it("tells a Console key apart from a subscription", () => {
    expect(billsPerToken(console_)).toBe(true);
    expect(billsPerToken(plan)).toBe(false);
    expect(billsPerToken({ loggedIn: false })).toBe(false);
    expect(billsPerToken(null)).toBe(false);
  });

  it("refuses the task, with the fix, before Claude runs", async () => {
    const adapter = adapterSeeing(console_);
    await adapter.detect();
    const executor = adapter.createExecutor(process.cwd(), { mode: "fresh" } as never, {});
    await expect(executor.execute(task as never, new AbortController().signal)).resolves.toEqual({
      ok: false,
      error: API_BILLING_MESSAGE,
    });
  });

  it("runs normally on a subscription", async () => {
    const adapter = adapterSeeing(plan);
    await adapter.detect();
    const executor = adapter.createExecutor(process.cwd(), { mode: "fresh" } as never, {});
    expect(executor.constructor.name).toBe("ClaudeCodeExecutor");
  });
});
