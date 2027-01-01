/**
 * Builds the single-file replay: the player's own source, one weave and its
 * seal, with a content policy that forbids every network request.
 */

const escapeHtml = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

/** JSON that cannot end its <script> element or start a comment. */
export const scriptJson = (value: unknown) =>
  JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");

export function buildReplayHtml(
  playerSource: string,
  weave: { goal: string },
  sealed: unknown,
): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:">
<title>${escapeHtml(weave.goal)} · ThreadLink Loom</title>
<style>html,body{margin:0;height:100%;background:#05050b}#stage{height:100%}</style>
</head>
<body>
<div id="stage"></div>
<script>
${playerSource.replace(/<\/script/gi, "<\\/script")}
</script>
<script>
window.loom = ThreadLinkLoom.mount(document.getElementById("stage"), ${scriptJson(weave)}, { sealed: ${scriptJson(sealed)} });
</script>
</body>
</html>
`;
}
