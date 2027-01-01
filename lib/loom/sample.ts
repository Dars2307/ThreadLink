/**
 * An invented job, for seeing the Loom before you have run a Team job. It is
 * always labelled as a sample wherever it is shown.
 */
import type { LoomRecords } from "./weave";

const T0 = Date.parse("2027-01-01T00:00:00.000Z");
const at = (seconds: number) => new Date(T0 + seconds * 1000).toISOString();

export function sampleRecords(): LoomRecords {
  const message = (
    s: number,
    sender: "claude-code" | "codex" | "threadlink",
    receiver: "claude-code" | "codex" | "threadlink" | null,
    type: string,
    body: string,
  ) => ({ sender, receiver, type, body, at: at(s) });
  const run = (provider: string, role: string, from: number, to: number, model: string) => ({
    provider,
    role,
    model,
    status: "completed",
    startedAt: at(from),
    finishedAt: at(to),
  });

  return {
    job: {
      goal: "Sample: add one-tap sign-in that never logs you out mid-sentence",
      status: "completed",
      verdict: "PASS",
      summary: "Sign-in shipped with silent renewal, after three review fixes.",
      createdAt: at(0),
      finishedAt: at(612),
    },
    nodes: [
      {
        id: "n1",
        title: "Token renewal",
        owner: "claude-code",
        reviewer: "codex",
        status: "integrated",
      },
      {
        id: "n2",
        title: "Sign-in screen",
        owner: "codex",
        reviewer: "claude-code",
        status: "integrated",
      },
    ],
    messages: [
      message(
        14,
        "threadlink",
        "claude-code",
        "handoff",
        "Plan this. Renewal must be invisible to the person typing.",
      ),
      message(
        52,
        "claude-code",
        "codex",
        "proposal",
        "I take renewal, you take the screen. We meet at one function.",
      ),
      message(
        71,
        "codex",
        "claude-code",
        "response",
        "Agreed, if the screen never touches the token.",
      ),
      message(
        96,
        "threadlink",
        "codex",
        "handoff",
        "Build the sign-in screen in your own worktree.",
      ),
      message(231, "claude-code", "codex", "question", "What should a second open tab do?"),
      message(
        249,
        "codex",
        "claude-code",
        "response",
        "Share one renewal. Two renewals race each other.",
      ),
      message(301, "claude-code", "codex", "handoff", "Renewal is ready. Please try to break it."),
      message(322, "codex", "claude-code", "handoff", "Screen is ready. Please try to break it."),
      message(538, "threadlink", "claude-code", "handoff", "Integrate both, then run the tests."),
      message(590, "claude-code", "threadlink", "completion", "Integrated. Tests pass."),
    ],
    findings: [
      {
        id: "f1",
        nodeId: "n1",
        severity: "blocking",
        title: "Two tabs can renew at once and sign you out",
        raisedBy: "codex",
        status: "resolved",
        resolution: "One tab takes a lock; the others wait for its result.",
        at: at(358),
        updatedAt: at(455),
      },
      {
        id: "f2",
        nodeId: "n2",
        severity: "important",
        title: "Screen clears the draft when the session renews",
        raisedBy: "claude-code",
        status: "resolved",
        resolution: "The draft now lives outside the sign-in boundary.",
        at: at(384),
        updatedAt: at(471),
      },
      {
        id: "f3",
        nodeId: "n1",
        severity: "important",
        title: "An expired clock makes renewal loop forever",
        raisedBy: "codex",
        status: "resolved",
        resolution: "Renewal gives up after two tries and asks the person.",
        at: at(410),
        updatedAt: at(509),
      },
    ],
    decisions: [
      {
        title: "Renew silently, ask only when renewal fails",
        resolution: "Both agents approved.",
        requiresUser: false,
        at: at(83),
      },
    ],
    runs: [
      run("claude-code", "planner", 16, 69, "claude-opus-5-6"),
      run("codex", "reviewer", 55, 82, "gpt-6-codex"),
      run("claude-code", "builder", 97, 300, "claude-sonnet-5-6"),
      run("codex", "builder", 98, 321, "gpt-6-codex"),
      run("codex", "reviewer", 330, 425, "gpt-6-codex"),
      run("claude-code", "reviewer", 332, 398, "claude-opus-5-6"),
      run("claude-code", "builder", 430, 512, "claude-sonnet-5-6"),
      run("codex", "builder", 432, 475, "gpt-6-codex"),
      run("claude-code", "integrator", 540, 592, "claude-sonnet-5-6"),
    ],
  };
}
