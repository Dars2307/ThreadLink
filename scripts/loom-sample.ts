/**
 * Writes the invented sample job as a single-file replay, no server needed:
 *   node scripts/loom-sample.ts   ->  out/loom-sample-replay.html
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

import { buildReplayHtml } from "../lib/loom/export.ts";
import { sampleRecords } from "../lib/loom/sample.ts";
import { buildWeave } from "../lib/loom/weave.ts";

const source = readFileSync(new URL("../public/loom/player.js", import.meta.url), "utf8");
new Function(source)();
const { seal } = (globalThis as unknown as { ThreadLinkLoom: { seal: (w: unknown) => unknown } })
  .ThreadLinkLoom;

const weave = buildWeave(sampleRecords());
weave.goal = weave.goal.startsWith("Sample") ? weave.goal : `Sample: ${weave.goal}`;
mkdirSync(new URL("../out/", import.meta.url), { recursive: true });
writeFileSync(
  new URL("../out/loom-sample-replay.html", import.meta.url),
  buildReplayHtml(source, weave, await seal(weave)),
);
console.log("out/loom-sample-replay.html");
