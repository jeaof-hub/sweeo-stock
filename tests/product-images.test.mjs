import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, statSync } from "node:fs";
await import("../product-images.js");
const P = globalThis.SWEEO_PRODUCT_IMAGES, dir = new URL("../assets/products/", import.meta.url);
const name = model => P.url({ model }).split("/").pop().replace(".webp", "");

test("every rule has its photo, every photo has a rule, and files stay small", () => {
  const used = new Set(P.RULES.map(r => `${r[1]}.webp`));
  for (const f of used) assert.ok(existsSync(new URL(f, dir)), f);
  for (const f of readdirSync(dir)) { assert.ok(used.has(f), f); assert.ok(statSync(new URL(f, dir)).size < 60000, f); }
});
test("colour temperatures share a photo; different housings do not", () => {
  assert.equal(name("LKM-DLCS27R0928-4"), name("LKM-DLWS27R0928-4"));
  assert.notEqual(name("LKM-DLCS27R0928-4"), name("LKM-DLCS27S0928"));
  assert.equal(name("LEM-CL16C5F8"), "mr16-downlight"); assert.equal(name("LEM-MR16C5F8"), "mr16-lem");
  assert.notEqual(name("LUM-T8C181228-RG"), name("LUM-T8C181228-RGS"));
  assert.notEqual(name("LHC-UFO200B-6590"), name("LOC-HB68-200H-65H00192"));
  for (const m of ["LRM-KitC2229", "LRM-KitN2228", "LRM-KitW2228", "LSA-KitC2428", "LFM-KitW2227"]) assert.equal(name(m), "circular-22w", m);   // same housing for 22W and 24W, confirmed by Aof 23 Dec 2026
  for (const m of ["LFM-T8C090627-GF", "LFM-T8N090628-GFM", "LFM-T8W181227-GF", "LFM-T8C181228-GFM", "T8 Fitting box"]) assert.equal(name(m), "t8-fitting", m);
  assert.notEqual(name("LFM-T8N181227-G"), "t8-fitting"); assert.notEqual(name("LFM-T8N181228-G-S"), "t8-fitting");
  assert.equal(name("lfm-kitcnw3528"), "circular-35w-3color");
});
test("spare parts, covers and unknown models get no photo instead of a guess", () => {
  for (const m of ["LHC-UFO150B-Driver", "LHC-UFO100B-6590-LS", "LHC-UFO200B-LAMPSHADE", "LKM-kit C1728", "LRM-Kit 330-PVC", "LUM-T8C181228-G", "ZZ-1", ""]) assert.equal(P.url({ model: m }), "", m);
  assert.equal(P.url(null), "");
});
