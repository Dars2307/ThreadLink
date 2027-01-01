// @ts-check
/**
 * The Loom player: weaves a Team job into a playable tapestry with sound.
 *
 * Plain, dependency-free JavaScript on purpose: the dashboard loads this file,
 * and the exported single-file replay inlines these exact bytes. It draws on a
 * canvas and writes untrusted text with fillText/textContent only (no HTML path).
 */
(function () {
  "use strict";

  const STRANDS = {
    you: { color: "#f5d78e", note: 523.25, wave: "sine" },
    threadlink: { color: "#8b93ff", note: 261.63, wave: "sine" },
    "claude-code": { color: "#ff8a63", note: 329.63, wave: "triangle" },
    codex: { color: "#4fe3c1", note: 392.0, wave: "sine" },
  };
  const ORDER = ["you", "claude-code", "threadlink", "codex"];
  /** Pentatonic ratios: any sequence of beats sounds like it belongs together. */
  const SCALE = [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3, 2];
  const PX = 130; // world pixels per second of play time
  const BRAID = 7; // seconds of weaving after the last moment

  // ---------------------------------------------------------------- the seal

  /** Deterministic JSON: object keys sorted, so the same weave hashes the same. */
  function canonical(value) {
    if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
    if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
    return (
      "{" +
      Object.keys(value)
        .filter((k) => value[k] !== undefined)
        .sort()
        .map((k) => JSON.stringify(k) + ":" + canonical(value[k]))
        .join(",") +
      "}"
    );
  }

  async function sha256(text) {
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
  }

  /** The chain's records, in order: header, every beat, then everything else. */
  function records(weave) {
    const { beats, runs, units, story, stats, ...header } = weave;
    return [header, ...beats, { runs }, { units }, { stats }, { story }];
  }

  /**
   * SHA-256 hash chain. It shows whether a file changed since it was sealed.
   * It is NOT a signature: it cannot show who sealed it.
   */
  async function seal(weave) {
    const links = [];
    let head = "";
    for (const record of records(weave)) {
      head = await sha256(head + canonical(record));
      links.push(head);
    }
    return { alg: "SHA-256", links, head };
  }

  /** { ok, brokenAt } where brokenAt names the first record that no longer matches. */
  async function verify(weave, sealed) {
    const now = await seal(weave);
    const n = Math.max(now.links.length, sealed?.links?.length ?? 0);
    for (let i = 0; i < n; i++) {
      if (now.links[i] !== sealed?.links?.[i]) {
        const beat = i >= 1 && i <= weave.beats.length ? weave.beats[i - 1] : null;
        return { ok: false, brokenAt: beat ? beat.label : i === 0 ? "the title" : "the summary" };
      }
    }
    return { ok: now.head === sealed.head, brokenAt: null };
  }

  // ---------------------------------------------------------------- timing

  /**
   * Real jobs idle for minutes and then burst. Play time compresses the gaps
   * (logarithmically) while keeping order, and never stacks two moments.
   */
  function timeline(weave) {
    const marks = new Set([0, weave.durationMs]);
    for (const b of weave.beats) marks.add(b.t);
    for (const r of weave.runs) {
      marks.add(r.t0);
      marks.add(r.t1);
    }
    const real = [...marks].sort((a, b) => a - b);
    const play = [1.2];
    for (let i = 1; i < real.length; i++) {
      const gap = real[i] - real[i - 1];
      play.push(play[i - 1] + Math.min(2.6, 0.75 + 0.5 * Math.log1p(gap / 5000)));
    }
    const interp = (from, to, v) => {
      if (v <= from[0]) return to[0];
      for (let i = 1; i < from.length; i++) {
        if (v <= from[i]) {
          const k = (v - from[i - 1]) / (from[i] - from[i - 1] || 1);
          return to[i - 1] + k * (to[i] - to[i - 1]);
        }
      }
      return to[to.length - 1];
    };
    const end = play[play.length - 1];
    return {
      toPlay: (ms) => interp(real, play, ms),
      toReal: (s) => interp(play, real, s),
      /** The braid finishes, then the camera pulls back over the whole cloth. */
      braidEnd: end + BRAID,
      total: end + BRAID + 4,
    };
  }

  // ---------------------------------------------------------------- drawing

  const ease = (k) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));
  const lerp = (a, b, k) => a + (b - a) * k;

  function scene(weave) {
    const time = timeline(weave);
    const lanes = ORDER.filter((id) => weave.strands.some((s) => s.id === id));
    const beats = weave.beats.map((b, i) => ({ ...b, i, s: time.toPlay(b.t) }));
    const runs = weave.runs.map((r) => ({
      ...r,
      s0: time.toPlay(r.t0),
      s1: Math.max(time.toPlay(r.t1), time.toPlay(r.t0) + 0.3),
    }));
    const knots = beats
      .filter((b) => b.kind === "finding")
      .map((b) => ({
        beat: b,
        fix: beats.find((f) => f.kind === "fix" && f.ref === b.ref) ?? null,
      }));
    return { weave, time, lanes, beats, runs, knots };
  }

  /** The y of one strand at play time s. Strands braid together after the last moment. */
  function strandY(sc, id, s, H, clock) {
    const i = sc.lanes.indexOf(id);
    const n = sc.lanes.length;
    const lane = H * (0.22 + (n > 1 ? (0.5 * i) / (n - 1) : 0.25));
    const wobble =
      Math.sin(s * 1.7 + i * 2.1 + clock * 0.6) * H * 0.012 +
      Math.sin(s * 0.63 + i * 4.7) * H * 0.018;
    const endOfWork = sc.time.braidEnd - BRAID;
    const k = ease((s - endOfWork) / 2.2);
    if (k === 0) return lane + wobble;
    const passed = sc.weave.verdict === "PASS";
    const mid = H * 0.47;
    const braided = passed
      ? mid + Math.sin(s * 3.6 + (i * Math.PI * 2) / n) * H * 0.055
      : lane + Math.sin(s * 11 + i * 3) * H * 0.03; // an unfinished job frays, it does not braid
    return lerp(lane + wobble, braided, k);
  }

  function draw(sc, ctx, W, H, now, clock, fit) {
    const { time, weave } = sc;
    const fullPx = (W * 0.9) / time.braidEnd;
    const px = lerp(PX, fullPx, fit);
    const originFollow = Math.min(W * 0.18, W * 0.64 - now * PX);
    const origin = lerp(originFollow, W * 0.05, fit);
    const X = (s) => origin + s * px;
    const Y = (id, s) => strandY(sc, id, s, H, clock);
    const head = Math.min(now, time.braidEnd - 1.4);
    const sMin = Math.max(0, -origin / px - 0.5);
    const sMax = Math.min(head, (W - origin) / px + 0.5);
    const step = Math.max(0.035, 5 / px);

    ctx.clearRect(0, 0, W, H);

    // Warp: faint vertical threads, one per moment, that make it cloth.
    ctx.globalCompositeOperation = "source-over";
    for (const b of sc.beats) {
      if (b.s > head) continue;
      const x = X(b.s);
      if (x < -20 || x > W + 20) continue;
      ctx.strokeStyle =
        "rgba(180,190,255," + (0.07 + 0.22 * Math.max(0, 1 - (now - b.s) * 2)) + ")";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, H * 0.13);
      ctx.lineTo(x, H * 0.81);
      ctx.stroke();
    }

    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    const path = (id, a, b) => {
      ctx.beginPath();
      for (let s = a; ; s += step) {
        const q = Math.min(s, b);
        if (s === a) ctx.moveTo(X(q), Y(id, q));
        else ctx.lineTo(X(q), Y(id, q));
        if (q >= b) break;
      }
    };
    const glow = (color, width, alpha) => {
      ctx.strokeStyle = color;
      for (const [w, a] of [
        [width * 6, 0.07],
        [width * 2.6, 0.18],
        [width, 1],
      ]) {
        ctx.lineWidth = w;
        ctx.globalAlpha = a * alpha;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    };

    // Strands: a thin thread always; bright and thick while that agent works.
    for (const id of sc.lanes) {
      if (sMax <= sMin) break;
      path(id, sMin, sMax);
      glow(STRANDS[id].color, lerp(1.6, 1.2, fit), 0.55);
    }
    for (const r of sc.runs) {
      const a = Math.max(r.s0, sMin);
      const b = Math.min(r.s1, sMax);
      if (b <= a || !sc.lanes.includes(r.strand)) continue;
      path(r.strand, a, b);
      glow(STRANDS[r.strand].color, lerp(5, 2.6, fit), 0.95);
    }

    // Messages: light crossing from one thread to another.
    for (const b of sc.beats) {
      if (b.s > head || !b.to || b.to === b.from) continue;
      if (!sc.lanes.includes(b.from) || !sc.lanes.includes(b.to)) continue;
      const k = ease((now - b.s) / 0.7);
      const x0 = X(b.s);
      const x1 = x0 + lerp(70, 10, fit);
      if (x1 < -40 || x0 > W + 40) continue;
      const y0 = Y(b.from, b.s);
      const y1 = Y(b.to, b.s + (x1 - x0) / px);
      const point = (u) => {
        const v = 1 - u;
        return [
          v * v * v * x0 + 3 * v * v * u * x1 + 3 * v * u * u * x0 + u * u * u * x1,
          v * v * v * y0 + 3 * v * v * u * y0 + 3 * v * u * u * y1 + u * u * u * y1,
        ];
      };
      ctx.beginPath();
      for (let u = 0; u <= k + 0.001; u += 0.05) {
        const [x, y] = point(Math.min(u, k));
        if (u === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      glow(STRANDS[b.from].color, 1.2, 0.8);
      if (k < 1) {
        const [x, y] = point(k);
        spark(ctx, x, y, STRANDS[b.from].color, 16);
      }
    }

    // Moments: a bead on the thread that did it.
    for (const b of sc.beats) {
      if (b.s > head || !sc.lanes.includes(b.from)) continue;
      const x = X(b.s);
      if (x < -40 || x > W + 40) continue;
      const age = now - b.s;
      const y = Y(b.from, b.s);
      spark(ctx, x, y, STRANDS[b.from].color, lerp(8, 4, fit));
      if (age < 1) {
        ctx.strokeStyle = STRANDS[b.from].color;
        ctx.globalAlpha = 1 - age;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x, y, 6 + age * 44, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }

    // Knots: a review finding ties one; the fix unties it into a green ring.
    for (const { beat, fix } of sc.knots) {
      if (beat.s > head) continue;
      const on = beat.to && sc.lanes.includes(beat.to) ? beat.to : beat.from;
      const x = X(beat.s) + lerp(70, 10, fit);
      if (x < -60 || x > W + 60) continue;
      const y = Y(on, beat.s + lerp(70, 10, fit) / px);
      const untie = fix && fix.s <= now ? ease((now - fix.s) / 1.1) : 0;
      const r = lerp(14, 7, fit) * (beat.severity === "blocking" ? 1.35 : 1);
      ctx.strokeStyle = untie >= 1 ? "#6dff9d" : "#ff4d6d";
      ctx.lineWidth = lerp(2, 1.3, fit);
      ctx.beginPath();
      // A trefoil knot that relaxes into a circle.
      const tie = 1 - untie;
      for (let a = 0; a <= Math.PI * 2 + 0.05; a += 0.08) {
        const spin = clock * 0.8 * tie;
        const kx = (Math.sin(a + spin) * tie + Math.sin(2 * a + spin) * 1.6 * tie) * 0.55;
        const ky = (Math.cos(a + spin) * tie - Math.cos(2 * a + spin) * 1.6 * tie) * 0.55;
        const qx = x + r * (kx + Math.cos(a) * untie);
        const qy = y + r * (ky + Math.sin(a) * untie);
        if (a === 0) ctx.moveTo(qx, qy);
        else ctx.lineTo(qx, qy);
      }
      ctx.stroke();
      if (untie < 1) spark(ctx, x, y, "#ff4d6d", r * (1.6 + 0.4 * Math.sin(clock * 5)));
    }

    // The finished cloth: one gold thread, only for a job that passed.
    if (weave.verdict === "PASS" && now > time.braidEnd - 1.4) {
      const k = ease((now - (time.braidEnd - 1.4)) / 2);
      const a = time.braidEnd - 1.6;
      ctx.beginPath();
      ctx.moveTo(X(a), H * 0.47);
      ctx.lineTo(X(a) + (W * 0.98 - X(a)) * k, H * 0.47);
      glow("#ffd86b", 3.5, k);
    }

    // Names at the start of each thread.
    ctx.globalCompositeOperation = "source-over";
    ctx.font = "600 12px ui-sans-serif, system-ui, sans-serif";
    ctx.textBaseline = "middle";
    for (const id of sc.lanes) {
      const name = weave.strands.find((s) => s.id === id)?.name ?? id;
      const x = Math.max(14, X(0) - ctx.measureText(name).width - 14);
      // Names stay on their own lanes, even after the threads braid.
      const s = Math.max(0, Math.min((x - origin) / px, time.braidEnd - BRAID));
      ctx.fillStyle = STRANDS[id].color;
      ctx.fillText(name, x, Y(id, s) - 16);
    }
  }

  function spark(ctx, x, y, color, r) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, "#ffffff");
    g.addColorStop(0.25, color);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // ---------------------------------------------------------------- sound

  /** Every moment has a voice, so a job has its own song. Off until asked. */
  function instrument() {
    let audio = null;
    let bus = null;
    const ready = () => {
      if (!audio) {
        audio = new (window.AudioContext || /** @type {any} */ (window).webkitAudioContext)();
        bus = audio.createGain();
        bus.gain.value = 0.5;
        const delay = audio.createDelay();
        delay.delayTime.value = 0.27;
        const feedback = audio.createGain();
        feedback.gain.value = 0.34;
        bus.connect(audio.destination);
        bus.connect(delay);
        delay.connect(feedback);
        feedback.connect(delay);
        feedback.connect(audio.destination);
      }
      void audio.resume();
    };
    const tone = (freq, wave, at, length, level) => {
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.type = wave;
      o.frequency.value = freq;
      const t = audio.currentTime + at;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(level, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + length);
      o.connect(g);
      g.connect(bus);
      o.start(t);
      o.stop(t + length + 0.05);
    };
    return {
      ready,
      play(beat) {
        if (!audio) return;
        const voice = STRANDS[beat.from] ?? STRANDS.threadlink;
        const f = voice.note * SCALE[beat.i % SCALE.length];
        if (beat.kind === "finding") {
          tone(110, "sawtooth", 0, 0.7, 0.09);
          tone(116.5, "sawtooth", 0, 0.7, 0.07);
        } else if (beat.kind === "fix") {
          [1, 5 / 4, 3 / 2].forEach((r, n) =>
            tone(voice.note * r, "triangle", n * 0.08, 0.9, 0.12),
          );
        } else if (beat.kind === "done") {
          [0.5, 1, 5 / 4, 3 / 2, 2].forEach((r, n) =>
            tone(261.63 * r, "sine", n * 0.13, 2.8, 0.14),
          );
        } else {
          tone(f, voice.wave, 0, 0.8, 0.14);
          tone(f * 2, "sine", 0.02, 0.4, 0.04);
        }
      },
      close() {
        void audio?.close();
        audio = null;
      },
    };
  }

  // ---------------------------------------------------------------- the stage

  const CSS = `
.tlm{position:relative;display:flex;flex-direction:column;height:100%;min-height:420px;overflow:hidden;
  background:radial-gradient(120% 90% at 50% 40%,#161a36 0%,#0a0b17 55%,#05050b 100%);color:#eef0ff;
  font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;border-radius:inherit}
.tlm canvas{position:absolute;inset:0;width:100%;height:100%;cursor:pointer}
.tlm *{box-sizing:border-box}
.tlm-top{position:relative;padding:18px 22px;pointer-events:none;display:flex;justify-content:space-between;gap:16px}
.tlm-kicker{font-size:11px;letter-spacing:.22em;text-transform:uppercase;color:#8b93ff}
.tlm-goal{font-size:clamp(16px,2.4vw,24px);font-weight:650;letter-spacing:-.01em;max-width:46ch;margin-top:4px}
.tlm-clock{font:600 13px ui-monospace,Consolas,monospace;color:#9aa0c8;white-space:nowrap}
.tlm-caption{position:absolute;left:0;right:0;bottom:78px;text-align:center;padding:0 20px;pointer-events:none;
  text-shadow:0 2px 12px #000}
.tlm-who{font-size:11px;letter-spacing:.18em;text-transform:uppercase}
.tlm-what{font-size:clamp(15px,2vw,20px);font-weight:600;margin-top:4px}
.tlm-more{font-size:13px;color:#aab0d6;margin:4px auto 0;max-width:72ch;display:-webkit-box;
  -webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.tlm-bar{position:absolute;left:0;right:0;bottom:0;display:flex;align-items:center;gap:8px;padding:14px 16px;
  background:linear-gradient(transparent,rgba(3,3,9,.9));flex-wrap:wrap}
.tlm button{font:600 12px ui-sans-serif,system-ui,sans-serif;color:#eef0ff;background:rgba(255,255,255,.08);
  border:1px solid rgba(255,255,255,.14);border-radius:999px;padding:7px 12px;cursor:pointer}
.tlm button:hover{background:rgba(255,255,255,.18)}
.tlm button:focus-visible,.tlm input:focus-visible{outline:2px solid #8b93ff;outline-offset:2px}
.tlm input[type=range]{flex:1;min-width:120px;accent-color:#8b93ff}
.tlm-card{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:min(520px,92%);max-height:80%;
  overflow:auto;background:rgba(12,13,28,.9);backdrop-filter:blur(14px);border:1px solid rgba(255,255,255,.14);
  border-radius:20px;padding:24px;display:none}
.tlm-card h2{margin:0;font-size:30px;letter-spacing:-.02em}
.tlm-card ul{padding-left:18px;margin:14px 0;color:#d5d9f5;font-size:14px;line-height:1.55}
.tlm-seal{font:12px ui-monospace,Consolas,monospace;color:#8f95bd;word-break:break-all;margin:10px 0 14px}
.tlm-row{display:flex;gap:8px;flex-wrap:wrap}
.tlm-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
`;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  const VERDICTS = {
    PASS: ["Woven. It passed.", "#ffd86b"],
    NEEDS_FIX: ["Not finished: needs fixes.", "#ff8a63"],
    BLOCKED: ["Blocked.", "#ff4d6d"],
    NEEDS_USER_DECISION: ["Waiting on your decision.", "#8b93ff"],
  };

  const clockText = (ms) => {
    const s = Math.floor(ms / 1000);
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  };

  /**
   * @param {HTMLElement} host
   * @param {any} weave
   * @param {{ sealed?: any, actions?: { label: string, run: () => void }[] }} [options]
   */
  function mount(host, weave, options = {}) {
    const sc = scene(weave);
    const sound = instrument();
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const root = el("div", "tlm");
    const style = el("style", "", CSS);
    const canvas = el("canvas");
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", "Animated tapestry of the job. " + weave.story.join(" "));
    const top = el("div", "tlm-top");
    const titles = el("div");
    titles.append(el("div", "tlm-kicker", "ThreadLink Loom"), el("div", "tlm-goal", weave.goal));
    const clockNode = el("div", "tlm-clock", "0:00");
    top.append(titles, clockNode);

    const caption = el("div", "tlm-caption");
    const who = el("div", "tlm-who");
    const what = el("div", "tlm-what");
    const more = el("div", "tlm-more");
    caption.append(who, what, more);
    const live = el("div", "tlm-sr");
    live.setAttribute("aria-live", "polite");

    const bar = el("div", "tlm-bar");
    const playButton = el("button", "", "Play");
    const range = el("input");
    range.type = "range";
    range.min = "0";
    range.max = String(sc.time.total);
    range.step = "0.01";
    range.setAttribute("aria-label", "Scrub through the job");
    const speedButton = el("button", "", "1×");
    const soundButton = el("button", "", "Sound off");
    const pictureButton = el("button", "", "Save picture");
    bar.append(playButton, range, speedButton, soundButton, pictureButton);
    for (const action of options.actions ?? []) {
      const b = el("button", "", action.label);
      b.onclick = action.run;
      bar.append(b);
    }

    const card = el("div", "tlm-card");
    const stopped = weave.status === "failed" || weave.status === "cancelled";
    const [headline, tint] = VERDICTS[weave.verdict] ?? [
      stopped ? "It did not finish." : "The story so far.",
      stopped ? "#ff8a63" : "#8b93ff",
    ];
    const h2 = el("h2", "", headline);
    h2.style.color = tint;
    const list = el("ul");
    for (const line of weave.story) list.append(el("li", "", line));
    const sealLine = el("div", "tlm-seal");
    const row = el("div", "tlm-row");
    const again = el("button", "", "Watch again");
    const close = el("button", "", "See the whole cloth");
    row.append(again, close);
    card.append(h2, list, sealLine, row);
    let cardDismissed = false;

    if (options.sealed) {
      sealLine.textContent = "Checking the seal…";
      verify(weave, options.sealed).then(
        (r) => {
          sealLine.textContent = r.ok
            ? "✓ Unchanged since it was sealed · " + options.sealed.head.slice(0, 32)
            : "✕ This file was altered after sealing (first difference: " + r.brokenAt + ")";
          sealLine.style.color = r.ok ? "#6dff9d" : "#ff4d6d";
        },
        () => {
          sealLine.textContent = "This browser cannot check the seal here.";
        },
      );
    }

    root.append(style, canvas, top, caption, live, card, bar);
    host.append(root);
    const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext("2d"));

    let W = 0;
    let H = 0;
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      W = root.clientWidth;
      H = root.clientHeight;
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(root);
    resize();

    // Reduced motion: start on the finished cloth and wait to be asked.
    let now = reduced ? sc.time.total : 0;
    let playing = !reduced;
    let speed = 1;
    let soundOn = false;
    let shownBeat = -2;
    let last = performance.now();
    let frame = 0;

    const showBeat = (beat) => {
      const name = beat ? (weave.strands.find((s) => s.id === beat.from)?.name ?? beat.from) : "";
      const to = beat?.to ? (weave.strands.find((s) => s.id === beat.to)?.name ?? beat.to) : null;
      who.textContent = beat ? name + (to && to !== name ? " → " + to : "") : "";
      who.style.color = beat ? (STRANDS[beat.from]?.color ?? "#fff") : "#fff";
      what.textContent = beat ? beat.label : "";
      more.textContent = beat?.detail ?? "";
      live.textContent = beat ? who.textContent + ": " + beat.label : "";
    };

    const tick = (stamp) => {
      const dt = Math.min(0.05, (stamp - last) / 1000);
      last = stamp;
      if (playing) {
        const before = now;
        now = Math.min(sc.time.total, now + dt * speed);
        if (soundOn) for (const b of sc.beats) if (b.s > before && b.s <= now) sound.play(b);
        if (now >= sc.time.total) playing = false;
      }
      const fit = ease((now - sc.time.braidEnd) / 2.5);
      const clockValue = reduced ? 0 : stamp / 1000;
      draw(sc, ctx, W, H, now, clockValue, fit);

      let current = -1;
      for (const b of sc.beats) if (b.s <= now) current = b.i;
      if (fit > 0) current = -1;
      if (current !== shownBeat) {
        shownBeat = current;
        showBeat(current < 0 ? null : sc.beats[current]);
      }
      const done = now >= sc.time.total;
      card.style.display = done && !cardDismissed ? "block" : "none";
      range.value = String(now);
      playButton.textContent = playing ? "Pause" : done ? "Replay" : "Play";
      clockNode.textContent = clockText(
        Math.min(weave.durationMs, Math.max(0, sc.time.toReal(now))),
      );
      frame = requestAnimationFrame(tick);
    };

    const toggle = () => {
      if (now >= sc.time.total) {
        now = 0;
        cardDismissed = false;
        playing = true;
      } else playing = !playing;
    };
    playButton.onclick = toggle;
    canvas.onclick = toggle;
    again.onclick = () => {
      now = sc.time.total;
      toggle();
    };
    close.onclick = () => {
      cardDismissed = true;
    };
    range.oninput = () => {
      now = Number(range.value);
      playing = false;
      cardDismissed = false;
    };
    speedButton.onclick = () => {
      speed = speed === 1 ? 2 : speed === 2 ? 0.5 : 1;
      speedButton.textContent = speed + "×";
    };
    soundButton.onclick = () => {
      soundOn = !soundOn;
      if (soundOn) sound.ready();
      soundButton.textContent = soundOn ? "Sound on" : "Sound off";
      soundButton.setAttribute("aria-pressed", String(soundOn));
    };
    pictureButton.onclick = () => {
      const picture = document.createElement("canvas");
      picture.width = 2400;
      picture.height = 1000;
      const p = /** @type {CanvasRenderingContext2D} */ (picture.getContext("2d"));
      const layer = document.createElement("canvas");
      layer.width = picture.width;
      layer.height = picture.height;
      const l = /** @type {CanvasRenderingContext2D} */ (layer.getContext("2d"));
      l.scale(2, 2);
      draw(sc, l, 1200, 500, sc.time.total, 0, 1);
      p.fillStyle = "#07081200";
      p.fillStyle = "#070812";
      p.fillRect(0, 0, picture.width, picture.height);
      p.drawImage(layer, 0, 0);
      p.fillStyle = "#eef0ff";
      p.font = "600 34px ui-sans-serif, system-ui, sans-serif";
      p.fillText(weave.goal.slice(0, 90), 60, 70);
      p.fillStyle = "#8f95bd";
      p.font = "22px ui-monospace, Consolas, monospace";
      p.fillText(
        "ThreadLink Loom" + (options.sealed ? " · " + options.sealed.head.slice(0, 32) : ""),
        60,
        950,
      );
      picture.toBlob((blob) => blob && download("threadlink-tapestry.png", blob));
    };
    const onKey = (event) => {
      // Never steal keys from typing or from controls elsewhere on the page.
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest("input,textarea,select,button,a,[contenteditable]")
      )
        return;
      if (event.code === "Space") {
        event.preventDefault();
        toggle();
      }
      if (event.code === "ArrowRight") now = Math.min(sc.time.total, now + 2);
      if (event.code === "ArrowLeft") now = Math.max(0, now - 2);
    };
    window.addEventListener("keydown", onKey);
    frame = requestAnimationFrame(tick);

    return {
      seek(seconds) {
        now = Math.max(0, Math.min(sc.time.total, seconds));
        playing = false;
      },
      duration: sc.time.total,
      destroy() {
        cancelAnimationFrame(frame);
        observer.disconnect();
        window.removeEventListener("keydown", onKey);
        sound.close();
        root.remove();
      },
    };
  }

  function download(name, blob) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /** @type {any} */ (globalThis).ThreadLinkLoom = {
    mount,
    seal,
    verify,
    timeline,
    download,
  };
})();
