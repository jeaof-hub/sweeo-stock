/* Customer master list helpers. The database trigger is the source of truth; this only helps people pick the right name. */
(function (root) {
  "use strict";
  const key = value => String(value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  const clean = value => String(value ?? "").trim().replace(/\s+/g, " ");
  function index(customers, aliases) {
    const byKey = new Map();
    for (const c of customers || []) byKey.set(key(c.name), c);
    const byId = new Map((customers || []).map(c => [c.id, c]));
    for (const a of aliases || []) { const c = byId.get(a.customer_id); if (c && !byKey.has(a.alias_key)) byKey.set(a.alias_key, c); }
    return byKey;
  }
  // status: empty | exact (already the canonical spelling) | alias (will become canonical) | new (not in the list)
  function resolve(byKey, typed) {
    const name = clean(typed);
    if (!name) return { status: "empty", name: "" };
    const hit = byKey.get(key(name));
    if (!hit) return { status: "new", name };
    return { status: hit.name === name ? "exact" : "alias", name: hit.name, customer: hit };
  }
  function pickList(customers) {
    return (customers || []).filter(c => c.active !== false && c.kind !== "internal").map(c => c.name)
      .sort((a, b) => a.localeCompare(b, "th", { sensitivity: "base" }));
  }
  root.SWEEO_CUSTOMERS = { key, clean, index, resolve, pickList };
})(typeof window === "undefined" ? globalThis : window);
