import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const S = createRequire(import.meta.url)("../similar-items.js");

test("one-character differences are look-alikes; punctuation and case are ignored", () => {
  assert.equal(S.isLookAlike("ABC-KitC1528", "ABC-KitN1528"), true);
  assert.equal(S.isLookAlike("ABC-T8W181227-G", "ABC-T8W181227-GF"), true);
  assert.equal(S.isLookAlike("abc-kitc1528", "ABC KitC1528"), false, "same model written differently is not a look-alike");
  assert.equal(S.isLookAlike("ABC-KitC1528", "ABC-KitN3528"), false, "two differences");
  assert.equal(S.isLookAlike("UFO200B", "HB68-200H"), false);
  assert.equal(S.isLookAlike("A1", "A2"), false, "too short to judge");
});

test("findSimilar skips the item itself and inactive items, and caps the list", () => {
  const items = [
    { id: "a", model: "XX-KitC1528" }, { id: "b", model: "XX-KitN1528" },
    { id: "c", model: "XX-KitW1528", active: false }, { id: "d", model: "XX-KitN1529" },
    { id: "e", model: "ZZ-Other99" }
  ];
  assert.deepEqual(S.findSimilar(items[0], items).map(x => x.id), ["b"]);
  assert.deepEqual(S.findSimilar(items[1], items).map(x => x.id), ["a", "d"]);
  assert.deepEqual(S.findSimilar(items[1], items, 1).map(x => x.id), ["a"]);
  assert.deepEqual(S.findSimilar(null, items), []);
});

test("diffParts marks only the characters that differ", () => {
  const mark = (a, b) => S.diffParts(a, b).map(p => p.diff ? `[${p.text}]` : p.text).join("");
  assert.equal(mark("XX-KitC1528", "XX-KitN1528"), "XX-Kit[C]1528");
  assert.equal(mark("XX-T8W181227-GF", "XX-T8W181227-G"), "XX-T8W181227-G[F]");
  assert.equal(mark("XX-T8W181227-G", "XX-T8W181227-GF"), "XX-T8W181227-G");
  assert.equal(mark("5991301031T", "5991301032T"), "599130103[1]T");
});
