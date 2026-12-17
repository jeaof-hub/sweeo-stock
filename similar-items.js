// Look-alike models: two models whose letters/digits differ by one character
// (e.g. LFM-KitC1528 / LFM-KitN1528). Used to show which part tells them apart
// when picking an item, so a one-letter mix-up is caught before stock moves.
(function (root) {
  const norm = s => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

  // Edit distance, stopping early once it is known to exceed `max`.
  function within(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return false;
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i]; let best = i;
      for (let j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (cur[j] < best) best = cur[j];
      }
      if (best > max) return false;
      prev = cur;
    }
    return prev[b.length] <= max;
  }

  function isLookAlike(modelA, modelB) {
    const a = norm(modelA), b = norm(modelB);
    return a.length >= 6 && b.length >= 6 && a !== b && within(a, b, 1);
  }

  // items: iterable of {id, model, active?}. Returns up to `limit` active look-alikes.
  function findSimilar(item, items, limit = 3) {
    if (!item) return [];
    const out = [];
    for (const other of items) {
      if (!other || other.id === item.id || other.active === false) continue;
      if (isLookAlike(item.model, other.model)) { out.push(other); if (out.length >= limit) break; }
    }
    return out;
  }

  // Split `model` into [{text, diff}] parts, marking characters that differ from `other`
  // (aligned on the common prefix and suffix, punctuation ignored for the comparison).
  function diffParts(model, other) {
    const s = String(model || ""), o = String(other || "");
    const keep = [...s].map((ch, i) => ({ ch, i })).filter(x => /[A-Za-z0-9]/.test(x.ch));
    const a = keep.map(x => x.ch.toUpperCase()), b = norm(o).split("");
    let p = 0; while (p < a.length && p < b.length && a[p] === b[p]) p++;
    let q = 0; while (q < a.length - p && q < b.length - p && a[a.length - 1 - q] === b[b.length - 1 - q]) q++;
    const marked = new Set(keep.slice(p, a.length - q).map(x => x.i));
    const parts = [];
    [...s].forEach((ch, i) => {
      const diff = marked.has(i), last = parts[parts.length - 1];
      if (last && last.diff === diff) last.text += ch; else parts.push({ text: ch, diff });
    });
    return parts;
  }

  const api = { norm, isLookAlike, findSimilar, diffParts };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.SWEEO_SIMILAR = api;
})(typeof window !== "undefined" ? window : globalThis);
