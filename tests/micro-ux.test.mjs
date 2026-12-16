import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const read = f => fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const html = read("index.html"), app = read("app.js"), css = read("style.css"), sw = read("sw.js"), ux = read("micro-ux.js");

test("micro-ux loads before app.js and is cached for offline", () => {
  assert.ok(html.indexOf('micro-ux.js?v=3') > 0 && html.indexOf('micro-ux.js?v=3') < html.indexOf('app.js?v='));
  assert.ok(sw.includes('"./micro-ux.js?v=3"'));
});
test("stock count confirm and cancel need a hold, with the summary on screen", () => {
  assert.match(app, /UX\.holdToConfirm\(\$\("countApplyBtn"\), \{ onConfirm: applyCount/);
  assert.match(app, /UX\.holdToConfirm\(\$\("countCancelBtn"\), \{ onConfirm: cancelCount/);
  assert.doesNotMatch(app, /\$\("countApplyBtn"\)\.onclick/);
  assert.ok(html.includes('id="countApplySummary"'));
  assert.match(ux, /if \(e\.detail !== 0\) return;/, "pointer clicks never confirm without the hold");
});
test("press feedback, loading spinner and badge bump respect reduced motion", () => {
  assert.match(css, /\.btn:active:not\(:disabled\)[^{]*\{transform:scale\(\.96\)\}/);
  assert.match(css, /\.btn\.busy::after/);
  assert.match(css, /@keyframes badge-bump/);
  assert.match(css, /@media \(prefers-reduced-motion:reduce\)\{\.btn:active/);
  assert.match(app, /UX\.bumpOnIncrease\(\$\("pendingBadge"\)\); UX\.bumpOnIncrease\(\$\("invoiceBadge"\)\)/);
  assert.match(app, /UX\.watchBusyButtons\(\)/);
});
test("pull to refresh only in the installed app, never over dialogs or the delivery-note view", () => {
  assert.match(ux, /if \(!force && !isStandalone\(\)\) return null;/);
  assert.match(ux, /dialog\[open\], \.delivery-note-overlay:not\(\[hidden\]\)/);
  assert.match(app, /UX\.pullToRefresh\(\{ onRefresh: \(\) => manualRefresh\(\$\("refreshBtn"\)\) \}\)/);
});
