/* "ผังคลัง 3D" tab: shows the floor plan, finds items on it and edits it. Rules: warehouse-map.js. Picture: warehouse-3d.js. */
(function (root) {
  "use strict";
  const MAP = root.SWEEO_WAREHOUSE_MAP;
  function mount(deps) {
    const { client, $, esc, fmt, t, toast, dbErr, openDlg, fetchAll } = deps;
    let slots = [], loaded = false, failed = "", scene = null, starting = null, edit = false, selected = "", emptyCell = null, moving = "", placing = "", busy = false, undo = null, draft = null, version = 0, full = true, dragMoves = false;
    const byId = id => slots.find(s => s.id === id), item = id => deps.items().get(id), all = () => [...deps.items().values()], bal = id => deps.balance(id);
    const mayEdit = () => MAP.canEdit(deps.role()), visible = () => !$("viewWarehouse").hidden;
    const newId = () => root.crypto?.randomUUID ? root.crypto.randomUUID() : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, c => (c ^ root.crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));
    const clone = s => ({ ...s, lines: (s.lines || []).map(l => ({ ...l })) });
    const nameOf = id => { const it = item(id); return it ? deps.name(it) : t("สินค้าที่ปิดใช้งานแล้ว"); };
    const range = s => MAP.cellName(s.x, s.y) + (s.w > 1 || s.d > 1 ? `–${MAP.cellName(s.x + s.w - 1, s.y + s.d - 1)}` : "");

    async function load() {
      const mine = ++version, { data, error } = await fetchAll(() => client().from("warehouse_slots").select("*").order("y").order("x").order("id"));
      if (mine !== version) return;
      if (error) { failed = `${t("โหลดผังไม่สำเร็จ")}: ${error.message || ""}`; if (!loaded) render(); return; }
      failed = ""; loaded = true; slots = data || [];
      if (selected && !byId(selected)) selected = "";
      if (moving && !byId(moving)) moving = "";
      render();
    }
    function reset() { version++; slots = []; loaded = false; failed = ""; edit = false; selected = moving = placing = ""; emptyCell = null; undo = null; draft = null; $("whQuery").value = ""; $("whPanel").innerHTML = ""; $("whFound").innerHTML = ""; $("whUnplaced").innerHTML = ""; scene?.setSlots([]); scene?.setEdit(false); }

    /* ---- picture ---- */
    function pictures() {
      const split = MAP.allocate(slots, bal), stockItems = all().filter(it => bal(it.id) > 0);
      return slots.map(s => {
        const o = { id: s.id, x: s.x, y: s.y, w: s.w, d: s.d, kind: s.kind, color: s.color, label: s.label, sub: "", layers: 3, empty: false };
        if (s.kind === "zone") { const n = MAP.itemsInZone(s, stockItems).length; o.sub = n ? `${fmt(n)} ${t("รายการ")}` : ""; o.color = s.color || "#FFF3A6"; }
        if (s.kind === "pallet" && s.lines?.length) { const got = s.lines.map(l => split.get(s.id)?.get(l.item) || { qty: 0, full: 0 }), sum = got.reduce((a, g) => a + g.qty, 0); o.label = s.lines.map(l => MAP.shortCode(item(l.item)) || "?").join("\n"); o.empty = sum === 0; o.sub = o.empty ? t("หมด") : fmt(sum); o.layers = o.empty ? 0 : 1 + Math.round(4 * Math.max(...got.map(g => g.full))); }
        return o;
      });
    }
    async function start() {
      if (scene) return scene;
      starting ||= (async () => {
        $("whState").hidden = false; $("whState").textContent = t("กำลังโหลดภาพ 3D…");
        try {
          await root.SWEEO_LAZY.load("three");
          scene = root.SWEEO_WAREHOUSE_3D.create($("whCanvas"), { COLS: MAP.COLS, ROWS: MAP.ROWS, cellName: MAP.cellName, onPick: pick, onMove: (id, x, y) => move(id, x, y), onLost: () => toast(t("ภาพ 3D หยุดชั่วคราว ถ้าไม่กลับมา ให้กดปุ่มรีเฟรช ↻")) });
          $("whState").hidden = true;
        } catch (e) { console.warn("[SWEEO] warehouse 3D", e); $("whState").textContent = t("เครื่องนี้แสดงภาพ 3D ไม่ได้ ยังค้นหาตำแหน่งสินค้าด้านล่างได้"); starting = null; return null; }
        return scene;
      })();
      return starting;
    }
    // Full screen: the plan covers the page (beside the menu on wide screens). It opens that way; "ออก" goes back to the page with the tabs.
    function setFull(on) { full = on; $("viewWarehouse").classList.toggle("full", on); $("whFull").textContent = t(on ? "ออก" : "เต็มจอ"); $("whFull").setAttribute("aria-pressed", String(on)); fitScene(); }
    const fitScene = () => { if (!scene) return; scene.inset(full && $("whStage").clientWidth > 900 ? 372 : 0); scene.resize(); };
    function open() { setFull(full); render(); start().then(s => { if (s && visible()) { const first = !s.seen; s.seen = true; fitScene(); if (first) s.view("overview"); paint(); } }); if (!loaded) load(); }

    /* ---- text around the picture ---- */
    const matches = q => { const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean); return words.length ? all().filter(it => words.every(w => [it.model, it.spec, it.code, it.type, it.loc].some(v => String(v || "").toLowerCase().includes(w)))) : []; };
    function foundSlots() { const q = $("whQuery").value; if (!q.trim()) return null; const ids = new Set(matches(q).flatMap(it => MAP.placesOf(slots, it).map(s => s.id))); slots.forEach(s => { if (s.label && s.label.toLowerCase().includes(q.trim().toLowerCase())) ids.add(s.id); }); return [...ids]; }
    function paint() { if (!scene || !visible()) return; scene.setSlots(pictures()); scene.setEdit(edit); scene.select(selected); const f = foundSlots(); scene.mark(f); scene.cursor(edit && emptyCell ? emptyCell : null); }
    const thumb = it => it ? deps.photo(it, "in-list", 46) : "";
    function lineRow(s, l, split) {
      const it = item(l.item), got = split.get(s.id)?.get(l.item) || { qty: 0, places: 1, exact: true }, total = Math.max(0, bal(l.item));
      return `<button type="button" class="wh-line${it && deps.photo(it, "in-list", 46) ? " has-photo" : ""}" data-wh-item="${esc(l.item)}">${thumb(it)}<b>${esc(nameOf(l.item))}</b><span>${esc(it?.model ? it.spec : it?.code || "")}</span><span class="wh-qty">${got.exact ? "" : "≈ "}${fmt(got.qty)} ${esc(t("ชิ้น"))}${got.places > 1 ? ` · ${esc(t("ทั้งหมด"))} ${fmt(total)} ${esc(t("ชิ้น ใน"))} ${got.places} ${esc(t("จุด"))}` : ""}${total === 0 ? ` · <em>${esc(t("หมดคลังแล้ว"))}</em>` : ""}</span></button>`;
    }
    function panel() {
      const box = $("whPanel"), s = byId(selected);
      if (moving && byId(moving)) { box.innerHTML = `<p class="wh-hint">${esc(t("แตะช่องที่จะย้ายไป ถ้ามีของวางอยู่จะสลับที่กัน"))} <b>${esc(range(byId(moving)))}</b></p><div class="btnrow"><button type="button" class="btn" data-wh="cancel">${esc(t("ยกเลิกการย้าย"))}</button></div>`; return; }
      if (placing) { box.innerHTML = `<p class="wh-hint">${esc(t("แตะช่องที่จะวางสินค้านี้"))} <b>${esc(nameOf(placing))}</b></p><div class="btnrow"><button type="button" class="btn" data-wh="cancel">${esc(t("ยกเลิก"))}</button></div>`; return; }
      if (s) {
        const split = MAP.allocate(slots, bal), zoneItems = s.kind === "zone" ? MAP.itemsInZone(s, all()).filter(it => bal(it.id) > 0).sort((a, b) => bal(b.id) - bal(a.id)) : [];
        const kind = { pallet: "พาเลท", zone: "โซนเก็บของ", room: "ห้อง / พื้นที่" }[s.kind];
        box.innerHTML = `<h3>${esc(t(kind))} ${esc(range(s))}${s.label ? ` · ${esc(s.label.replace(/\n/g, " "))}` : ""}</h3>
          ${s.kind === "pallet" ? (s.lines || []).map(l => lineRow(s, l, split)).join("") || `<p class="note">${esc(t("ยังไม่ได้ระบุสินค้าบนพาเลทนี้"))}</p>` : ""}
          ${s.kind === "zone" ? (zoneItems.length ? `<div class="wh-scroll">${zoneItems.map(it => `<button type="button" class="wh-line${deps.photo(it, "in-list", 46) ? " has-photo" : ""}" data-wh-item="${esc(it.id)}">${thumb(it)}<b>${esc(deps.name(it))}</b><span>${esc(it.model ? it.spec : it.code || "")}</span><span class="wh-qty">${fmt(bal(it.id))} ${esc(t("ชิ้น"))}</span></button>`).join("")}</div>` : `<p class="note">${esc(t("ไม่มีสินค้าที่ตั้ง “ที่เก็บ” เป็นรหัสนี้"))}</p>`) : ""}
          ${edit ? `<div class="btnrow"><button type="button" class="btn primary" data-wh="move">${esc(t("ย้ายที่"))}</button><button type="button" class="btn" data-wh="change">${esc(t(s.kind === "pallet" ? "แก้ของบนพาเลท" : "แก้ชื่อ / ขนาด"))}</button><button type="button" class="btn danger" data-wh="remove">${esc(t("เอาออกจากผัง"))}</button></div>` : ""}`;
        return;
      }
      if (edit && emptyCell) { box.innerHTML = `<h3>${esc(t("ช่องว่าง"))} ${esc(MAP.cellName(emptyCell.x, emptyCell.y))}</h3><div class="btnrow"><button type="button" class="btn primary" data-wh="add">${esc(t("เพิ่มของตรงนี้"))}</button></div>`; return; }
      box.innerHTML = `<p class="note">${esc(t(edit ? "แตะพาเลทเพื่อย้ายหรือแก้ไข แตะช่องว่างเพื่อเพิ่มของ" : "แตะพาเลทเพื่อดูสินค้า กดปุ่มลูกศรค้างเพื่อเคลื่อนที่ ลากเพื่อหมุน"))}</p>`;
    }
    function lists() {
      const q = $("whQuery").value.trim();
      $("whFound").innerHTML = !q ? "" : (() => {
        const hit = matches(q).filter(it => bal(it.id) > 0 || MAP.placesOf(slots, it).length).slice(0, 12); if (!hit.length) return `<p class="note">${esc(t("ไม่พบสินค้าที่ค้นหา"))}</p>`;
        return hit.map(it => { const where = MAP.placesOf(slots, it); return `<button type="button" class="wh-find" data-wh-find="${esc(it.id)}"><b>${esc(deps.name(it))}</b><span>${fmt(bal(it.id))} ${esc(t("ชิ้น"))} · ${where.length ? esc(where.map(s => s.kind === "zone" ? `${s.label} (${range(s)})` : range(s)).slice(0, 14).join(", ") + (where.length > 14 ? ` +${where.length - 14}` : "")) : `<em>${esc(t("ยังไม่มีในผัง"))}</em>`}</span></button>`; }).join("");
      })();
      const rest = loaded ? MAP.unplaced(slots, all(), bal).sort((a, b) => ["Retail", "Project"].includes(b.dept) - ["Retail", "Project"].includes(a.dept) || bal(b.id) - bal(a.id)) : [];
      $("whUnplacedTitle").textContent = `${t("สินค้าที่มีของแต่ยังไม่มีในผัง")} (${fmt(rest.length)})`; $("whUnplacedBox").hidden = !rest.length;
      $("whUnplaced").innerHTML = rest.slice(0, 200).map(it => `<button type="button" class="wh-find" data-wh-place="${esc(it.id)}"><b>${esc(deps.name(it))}</b><span>${fmt(bal(it.id))} ${esc(t("ชิ้น"))} · ${esc(it.dept)}${it.loc ? ` · ${esc(t("ที่เก็บ"))} ${esc(it.loc)}` : ""}</span></button>`).join("");
    }
    function render() {
      if (!visible()) return;
      if (edit && !mayEdit()) edit = false;
      $("whEdit").hidden = !mayEdit(); $("whEdit").textContent = t(edit ? "เสร็จแล้ว" : "แก้ไขผัง"); $("whEdit").classList.toggle("primary", edit); $("whUndo").hidden = !edit || !undo; $("whStage").classList.toggle("editing", edit); $("viewWarehouse").classList.toggle("wh-editing", edit); $("viewWarehouse").classList.toggle("wh-picked", !!selected || !!moving || !!placing || (edit && !!emptyCell)); $("whFull").textContent = t(full ? "ออก" : "เต็มจอ"); $("whDrag").textContent = t(dragMoves ? "ลากเพื่อเลื่อน" : "ลากเพื่อหมุน");
      const empties = loaded ? pictures().filter(p => p.empty).length : 0, latest = slots.reduce((a, s) => s.updated_at > (a?.updated_at || "") ? s : a, null);
      $("whStat").textContent = failed && !loaded ? failed : !loaded ? t("กำลังโหลดผัง…") : `${fmt(slots.filter(s => s.kind === "pallet").length)} ${t("พาเลท")}${empties ? ` · ${t("ของหมดแล้ว")} ${fmt(empties)}` : ""}${latest?.updated_by ? ` · ${t("แก้ล่าสุด")} ${deps.when(latest.updated_at)} ${deps.staff(latest.updated_by)}` : ""}`;
      panel(); lists(); paint();
    }

    /* ---- editing ---- */
    async function save(changed, removed = [], message = "บันทึกผังแล้ว", keepUndo = true) {
      if (busy || !mayEdit()) return false;
      busy = true;
      const before = changed.map(s => byId(s.id)).filter(Boolean).map(clone).concat(removed.map(clone)), created = changed.filter(s => !byId(s.id)).map(s => s.id);
      const row = s => ({ id: s.id, x: s.x, y: s.y, w: s.w, d: s.d, kind: s.kind, label: s.label, color: s.color, lines: s.lines || [], seen: byId(s.id)?.updated_at || null });
      try {
        const { data, error } = await client().rpc("save_warehouse_slots", { p_slots: changed.map(row), p_delete: removed.map(s => ({ id: s.id, seen: s.updated_at })) });
        if (error) { toast(dbErr(error), 5000); load(); return false; }
        version++; const now = new Map((data || []).map(s => [s.id, s])), gone = new Set(removed.map(s => s.id));
        slots = slots.filter(s => !gone.has(s.id) && !now.has(s.id)).concat([...now.values()]);
        undo = keepUndo ? { before, created } : null; toast(t(message)); return true;
      } finally { busy = false; render(); }
    }
    async function takeBack() {
      if (!undo) return; const { before, created } = undo;
      const ok = await save(before, created.map(byId).filter(Boolean), "ย้อนกลับแล้ว", false); if (ok) { selected = ""; render(); }
    }
    async function move(id, x, y) {
      const plan = MAP.planMove(slots, id, x, y);
      if (plan.error) { toast(t(plan.error === "outside" ? "เลยขอบคลัง" : "ตำแหน่งนี้มีของวางอยู่แล้ว")); render(); return; }
      if (!plan.slots.length) { render(); return; }
      if (await save(plan.slots, [], plan.swap ? "สลับที่แล้ว" : "ย้ายแล้ว")) { moving = ""; selected = id; render(); }
    }
    function pick({ id, cell }) {
      if (moving) { const target = id && id !== moving ? byId(id) : null; if (target) move(moving, target.x, target.y); else if (cell) move(moving, cell.x, cell.y); return; }
      if (placing) { const it = placing; if (id) { const s = byId(id); if (s?.kind !== "pallet") { toast(t("ตำแหน่งนี้มีของวางอยู่แล้ว")); return; } placing = ""; openSlot(clone(s), it); } else if (cell) { placing = ""; save([{ id: newId(), ...cell, w: 1, d: 1, kind: "pallet", label: "", color: "", lines: [{ item: it, qty: null }] }], [], "วางในผังแล้ว").then(() => render()); } return; }
      selected = id || ""; emptyCell = !id && edit && cell && !MAP.slotAt(slots, cell.x, cell.y) ? cell : null; render();
      if (selected && root.matchMedia?.("(max-width:700px)").matches) $("whPanel").scrollIntoView({ block: "nearest", behavior: "smooth" });
    }

    /* ---- dialog: what stands here ---- */
    function openSlot(s, addItem) {
      draft = { slot: s, isNew: !byId(s.id), typed: new Map() };
      if (addItem && !s.lines.some(l => l.item === addItem)) s.lines.push({ item: addItem, qty: null, fresh: true });
      $("whTitle").textContent = `${t(draft.isNew ? "เพิ่มของที่ช่อง" : "แก้ไขช่อง")} ${MAP.cellName(s.x, s.y)}`; $("whKind").value = s.kind; $("whLabel").value = s.label; $("whW").value = s.w; $("whD").value = s.d; $("whAdd").value = ""; $("whSugg").innerHTML = ""; $("whMsg").textContent = "";
      drawDraft(); openDlg($("dWarehouse"));
    }
    function drawDraft() {
      const s = draft.slot, pallet = $("whKind").value === "pallet";
      $("whPalletBox").hidden = !pallet; $("whSizeBox").hidden = pallet; $("whLabelHint").textContent = t({ pallet: "ไม่ใส่ก็ได้ ใช้เมื่อไม่มีสินค้าในระบบ เช่น กล่องเปล่า", zone: "ใส่รหัสให้ตรงกับช่อง “ที่เก็บ” ของสินค้า เช่น AA แล้วแอปจะดึงสินค้ามาแสดงเอง", room: "เช่น ออฟฟิศ โต๊ะทำงาน ประตู" }[$("whKind").value]);
      const others = slots.filter(o => o.id !== s.id), split = MAP.allocate([...others, s], bal);
      $("whLines").innerHTML = s.lines.map(l => { const got = split.get(s.id)?.get(l.item) || { qty: 0, places: 1 }, single = got.places === 1; return `<div class="wh-edit-line"><div><b>${esc(nameOf(l.item))}</b><small>${esc(t("คงเหลือทั้งหมด"))} ${fmt(Math.max(0, bal(l.item)))} ${esc(t("ชิ้น"))}${single ? ` · ${esc(t("อยู่ที่นี่ที่เดียว"))}` : ` · ${esc(t("แบ่งไว้"))} ${got.places} ${esc(t("จุด"))}`}</small></div>${single ? "" : `<input type="number" inputmode="numeric" min="0" step="1" data-wh-qty="${esc(l.item)}" value="${draft.typed.get(l.item) ?? got.qty}" aria-label="${esc(t("จำนวนบนพาเลทนี้"))}">`}<button type="button" class="btn sm" data-wh-drop="${esc(l.item)}">${esc(t("เอาออก"))}</button></div>`; }).join("") || `<p class="note">${esc(t("ยังไม่มีสินค้า ค้นหาด้านล่างเพื่อเพิ่ม"))}</p>`;
    }
    async function saveDraft() {
      const s = draft.slot, kind = $("whKind").value, msg = $("whMsg"); msg.textContent = "";
      s.kind = kind; s.label = $("whLabel").value.trim();
      if (kind === "pallet") { s.w = s.d = 1; if (!s.lines.length && !s.label) { msg.textContent = t("เลือกสินค้า หรือใส่ชื่อของที่วาง"); return; } }
      else { s.lines = []; s.w = Number($("whW").value); s.d = Number($("whD").value); if (!Number.isInteger(s.w) || !Number.isInteger(s.d) || s.w < 1 || s.d < 1 || !MAP.inside(s)) { msg.textContent = t("ขนาดไม่ถูกต้อง หรือเลยขอบคลัง"); return; } if (!s.label) { msg.textContent = t("กรุณาใส่ชื่อ"); return; } }
      if (slots.some(o => o.id !== s.id && MAP.overlaps(o, s))) { msg.textContent = t("ตำแหน่งนี้มีของวางอยู่แล้ว"); return; }
      const next = slots.filter(o => o.id !== s.id).map(clone).concat([{ ...s, lines: s.lines.map(l => ({ item: l.item, qty: l.qty })) }]), touched = new Set([s.id]);
      for (const [id, raw] of draft.typed) {
        if (kind !== "pallet" || !s.lines.some(l => l.item === id)) continue;
        const qty = Number(raw); if (raw === "" || !Number.isInteger(qty) || qty < 0) { msg.textContent = t("จำนวนต้องเป็นจำนวนเต็ม"); return; }
        const r = MAP.rebalance(next, id, s.id, qty, bal);
        if (r.error === "over") { msg.textContent = `${nameOf(id)}: ${t("มากกว่ายอดคงเหลือทั้งหมด")} (${fmt(r.balance)})`; return; }
        if (r.error) continue;
        for (const [sid, q] of r.changes) { next.find(o => o.id === sid).lines.find(l => l.item === id).qty = q; touched.add(sid); }
      }
      $("whSave").disabled = true;
      const ok = await save(next.filter(o => touched.has(o.id))); $("whSave").disabled = false;
      if (ok) { selected = s.id; emptyCell = null; $("dWarehouse").close(); render(); }
    }

    /* ---- events ---- */
    $("whViews").onclick = e => { const b = e.target.closest("[data-view]"); if (b) scene?.view(b.dataset.view); };
    $("whFull").onclick = () => setFull(!full);
    $("whDrag").onclick = () => { dragMoves = !dragMoves; scene?.dragMode(dragMoves); $("whDrag").setAttribute("aria-pressed", String(dragMoves)); $("whDrag").textContent = t(dragMoves ? "ลากเพื่อเลื่อน" : "ลากเพื่อหมุน"); };
    const pads = $("whPads"), goOf = e => e.target.closest("[data-go]")?.dataset.go;
    pads.addEventListener("pointerdown", e => { const d = goOf(e); if (!d || !scene) return; e.preventDefault(); e.target.closest("[data-go]").setPointerCapture?.(e.pointerId); scene.move(d, true); });
    ["pointerup", "pointercancel", "lostpointercapture"].forEach(k => pads.addEventListener(k, e => { const d = goOf(e); if (d) scene?.move(d, false); }));
    pads.addEventListener("click", e => { const d = goOf(e); if (d && e.detail === 0) scene?.nudge(d); });   // keyboard and screen readers
    pads.addEventListener("contextmenu", e => e.preventDefault());
    $("whEdit").onclick = () => { edit = !edit && mayEdit(); moving = placing = ""; emptyCell = null; if (!edit) undo = null; else scene?.view("top"); render(); };
    $("whUndo").onclick = takeBack;
    let typing; $("whQuery").addEventListener("input", () => { clearTimeout(typing); typing = setTimeout(() => { selected = ""; render(); const f = foundSlots(); if (f?.length) scene?.focus(f); }, 200); });
    const openPlaces = id => { const f = MAP.placesOf(slots, item(id)).map(s => s.id); if (!f.length) { toast(t("ยังไม่มีในผัง")); return; } $("whQuery").value = item(id)?.model || item(id)?.spec || ""; selected = f.length === 1 ? f[0] : ""; render(); scene?.mark(f); scene?.focus(f); $("whStage").scrollIntoView({ block: "center", behavior: "smooth" }); };
    $("whFound").onclick = e => { const b = e.target.closest("[data-wh-find]"); if (b) openPlaces(b.dataset.whFind); };
    $("whUnplaced").onclick = e => { const b = e.target.closest("[data-wh-place]"); if (!b) return; if (!edit) { deps.openItem(b.dataset.whPlace); return; } placing = b.dataset.whPlace; $("whUnplacedBox").open = false; selected = moving = ""; emptyCell = null; render(); $("whStage").scrollIntoView({ block: "center", behavior: "smooth" }); };
    $("whPanel").onclick = e => {
      const line = e.target.closest("[data-wh-item]"); if (line) { deps.openItem(line.dataset.whItem); return; }
      const act = e.target.closest("[data-wh]")?.dataset.wh, s = byId(selected); if (!act) return;
      if (act === "cancel") { moving = placing = ""; render(); }
      if (act === "move" && s) { moving = s.id; render(); $("whStage").scrollIntoView({ block: "center", behavior: "smooth" }); }
      if (act === "change" && s) openSlot(clone(s));
      if (act === "remove" && s) save([], [s], "เอาออกจากผังแล้ว").then(ok => { if (ok) { selected = ""; render(); } });
      if (act === "add" && emptyCell) openSlot({ id: newId(), ...emptyCell, w: 1, d: 1, kind: "pallet", label: "", color: "", lines: [] });
    };
    $("whKind").onchange = drawDraft;
    $("whLines").addEventListener("input", e => { const id = e.target.dataset.whQty; if (id) draft.typed.set(id, e.target.value.trim()); });
    $("whLines").addEventListener("click", e => { const id = e.target.closest("[data-wh-drop]")?.dataset.whDrop; if (id) { draft.slot.lines = draft.slot.lines.filter(l => l.item !== id); draft.typed.delete(id); drawDraft(); } });
    $("whAdd").addEventListener("input", () => { const hit = matches($("whAdd").value).filter(it => !draft.slot.lines.some(l => l.item === it.id)).sort((a, b) => (bal(b.id) > 0) - (bal(a.id) > 0)).slice(0, 8); $("whSugg").innerHTML = hit.map(it => `<button type="button" class="wh-find" data-wh-add="${esc(it.id)}"><b>${esc(deps.name(it))}</b><span>${fmt(bal(it.id))} ${esc(t("ชิ้น"))} · ${esc(it.dept)} · ${esc(it.code || "–")}</span></button>`).join(""); });
    $("whSugg").onclick = e => { const id = e.target.closest("[data-wh-add]")?.dataset.whAdd; if (!id) return; draft.slot.lines.push({ item: id, qty: null }); $("whAdd").value = ""; $("whSugg").innerHTML = ""; drawDraft(); };
    $("whSave").onclick = saveDraft;
    return { load, reset, open, render, placesText: it => { const w = MAP.placesOf(slots, it); return w.length ? w.slice(0, 12).map(s => s.kind === "zone" ? `${s.label} (${range(s)})` : range(s)).join(", ") + (w.length > 12 ? ` +${w.length - 12}` : "") : ""; }, show: openPlaces, test: { where: () => scene?.where(), project: (...a) => scene?.project(...a), slots: () => slots } };
  }
  root.SWEEO_WAREHOUSE = { mount };
})(window);
