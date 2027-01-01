"use client";

import { useEffect, useRef, useState } from "react";

import { buildReplayHtml } from "@/lib/loom/export";
import { withoutWords, type Weave } from "@/lib/loom/weave";

type Player = {
  mount: (
    host: HTMLElement,
    weave: Weave,
    options: { sealed: unknown; actions: { label: string; run: () => void }[] },
  ) => { destroy: () => void };
  seal: (weave: Weave) => Promise<unknown>;
  download: (name: string, blob: Blob) => void;
};

const SOURCE = "/loom/player.js";
const player = () => (window as unknown as { ThreadLinkLoom?: Player }).ThreadLinkLoom;

/** One script tag for the whole app, however many times a stage mounts. */
let loading: Promise<Player> | null = null;
function loadPlayer(): Promise<Player> {
  const ready = player();
  if (ready) return Promise.resolve(ready);
  loading ??= new Promise<Player>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SOURCE;
    script.onload = () => resolve(player()!);
    script.onerror = () => {
      loading = null;
      script.remove();
      reject(new Error("Could not load the Loom"));
    };
    document.head.append(script);
  });
  return loading;
}

export function LoomStage({ weave }: { weave: Weave }) {
  const host = useRef<HTMLDivElement>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let stage: { destroy: () => void } | null = null;
    let gone = false;

    const save = async (loom: Player, shared: Weave) => {
      const response = await fetch(SOURCE);
      if (!response.ok) throw new Error("Could not build the file");
      const html = buildReplayHtml(await response.text(), shared, await loom.seal(shared));
      loom.download("threadlink-replay.html", new Blob([html], { type: "text/html" }));
    };

    (async () => {
      const loom = await loadPlayer();
      const sealed = await loom.seal(weave);
      if (gone || !host.current) return;
      const run = (shared: Weave) => () => {
        save(loom, shared).catch(() => setProblem("The replay file could not be saved."));
      };
      stage = loom.mount(host.current, weave, {
        sealed,
        actions: [
          { label: "Export replay", run: run(weave) },
          { label: "Export without words", run: run(withoutWords(weave)) },
        ],
      });
    })().catch(() => setProblem("The Loom could not be loaded."));

    return () => {
      gone = true;
      stage?.destroy();
    };
  }, [weave]);

  return (
    <div className="flex flex-col gap-2">
      {problem ? <p className="text-danger text-sm">{problem}</p> : null}
      <div
        ref={host}
        className="h-[min(72vh,680px)] min-h-[420px] overflow-hidden rounded-2xl bg-[#0a0b17]"
      />
    </div>
  );
}
