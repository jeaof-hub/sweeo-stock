/* SWEEO Stock — GitHub Pages + Supabase
 * Visitor (ไม่ล็อกอิน): เห็นเฉพาะยอดคงเหลือผ่านฟังก์ชัน public_stock()
 * Executive (database role: auditor): อ่านรายละเอียดสต็อกและประวัติ
 * Warehouse: ส่งคำขอเบิกให้ Admin / Owner / Founder อนุมัติ
 * Admin: ส่งคำขอเบิกให้ Owner / Founder อนุมัติ และอนุมัติคำขอของ Warehouse
 * Owner / Founder: เบิกได้ทันทีและอนุมัติคำขอ พร้อมจัดการสินค้า ปรับยอด ส่งออกข้อมูล และดูรายการที่ถูกลบ
 */
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const nf = new Intl.NumberFormat("en-US");
  const locale = ({ en: "en-GB", "zh-TW": "zh-TW" })[window.SWEEO_I18N?.lang] || "th-TH";
  const t = text => window.SWEEO_I18N?.translate(text) ?? text;
  const dispatchView = window.SWEEO_DISPATCH_VIEW;
  const fmt = n => (n === null || n === undefined || isNaN(n)) ? "–" : nf.format(Math.round(n * 10) / 10);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]));
  const today = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  const INVOICE_LATE_DAYS = 7;   // delivered but no INV for longer than this → flagged on the dashboard and the INV tab
  const thDate = s => { if (!s) return "–"; const [y, m, d] = String(s).slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString(locale, { day: "numeric", month: "short", year: "2-digit" }); };
  const thMonth = s => { const [y, m] = s.split("-").map(Number); return new Date(y, m - 1, 1).toLocaleDateString(locale, { month: "long", year: "numeric" }); };
  const newerFirst = (a, b) => (b.date || "").localeCompare(a.date || "") || String(b.created_at).localeCompare(String(a.created_at));
  const olderFirst = (a, b) => (a.date || "").localeCompare(b.date || "") || String(a.created_at).localeCompare(String(b.created_at));
  const statusLabel = { red: "ต้องสั่งผลิต", ordered: "สั่งแล้ว รอของ", amber: "ใกล้ถึงจุดสั่ง", green: "ปกติ" };
  const purposeLabel = { sale: "ขายออก", gift: "สินค้าแถม", claim: "เคลม", other: "อื่น ๆ" };

  /* ---------- state ---------- */
  let sb = null;
  let manualController = null;
  let mode = "visitor";            // "visitor" | "member"
  let session = null;
  let currentRole = null;          // "founder" | "owner" | "admin" | "warehouse" | "auditor" | null
  let items = new Map();           // id -> item
  let entries = [];                // movements (not deleted)
  let deletedEntries = [];         // admin / owner / founder deleted entries
  let stockChanges = [];           // founder / owner change log
  let dispatchRequests = [], dispatchLines = [], dispatchAdditions = [], dispatchReturns = [], lineItemChanges = [], pendingByItem = new Map();
  let invoices = [];
  let customerList = [], customerIndex = new Map();   // customer master list (canonical names + aliases)
  const CUST = window.SWEEO_CUSTOMERS;
  let dashboard = null;
  let priceRows = null, priceCategory = "", priceLoading = false, priceMode = "retail";
  const priceView = window.SWEEO_PRICE_LIST;
  const valueView = window.SWEEO_STOCK_VALUE;
  let itemCosts = [];               // founder/owner only (RLS returns nothing to other roles)
  const SC = window.SWEEO_STOCK_COUNT;
  const PO = window.SWEEO_PRODUCTION_ORDERS;
  const LIC = window.SWEEO_LINE_ITEM_CHANGE;   // migration 46
  const UX = window.SWEEO_UX;
  let prodOrders = [], prodLines = [], prodEval = [], onOrder = new Map();   // migration 43: ordered from the factory, waiting for goods
  let stockCount = null, stockCountLines = [], stockCountHistory = [], stockCountLists = [], stockCountListItems = [], countFilter = "all", countRenderPending = false, countLoadTimer = null;   // migration 41
  let countDepts = (() => { try { const v = JSON.parse(localStorage.getItem("sweeo-count-depts") || "[]"); return Array.isArray(v) ? v.filter(d => typeof d === "string") : []; } catch (_) { return []; } })();   // department chips, remembered on this device
  let moreStockChanges = false;
  let calc = new Map();            // id -> {inQ,out,bal,status}
  let staffNames = {};
  let statusFilter = "";
  let channel = null, channelStatus = "closed", channelGeneration = 0, reloadTimer = null;
  let reconnectTimer = null, reconnectAttempt = 0, subscribedOnce = false, pollTimer = null, lastUpdated = null;
  const canManageUsers = () => ["founder", "owner"].includes(currentRole);
  const canDispatch = () => ["founder", "owner", "admin", "warehouse"].includes(currentRole);
  const canReceive = () => ["founder", "owner", "admin"].includes(currentRole);
  const canRecord = () => canDispatch() || canReceive();
  const canManageStock = () => ["founder", "owner", "admin"].includes(currentRole);
  const canManageInvoices = () => ["founder", "owner", "admin"].includes(currentRole);
  const bangkokDate = value => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value));
  const canDeleteEntry = e => !!e && canManageStock() && !e.dispatch_request_line_id;
  const canReviewDispatch = r => !!r && ((currentRole === "admin" && r.requester_role === "warehouse") || (["owner", "founder"].includes(currentRole) && ["warehouse", "admin"].includes(r.requester_role))) && r.requester_id !== session?.user.id;
  const recorderLabel = (uid, source) => staffNames[uid] || (source === "sheet" ? "Google Sheet" : uid === session?.user.id ? "คุณ" : "พนักงาน");
  // Supabase may remove the invite URL fragment while restoring the session.
  const authParams = new URLSearchParams(location.hash.replace(/^#/, ""));
  const authUrlType = authParams.get("type");
  let invitePending = authUrlType === "invite" || authUrlType === "recovery";
  if (authParams.has("error")) {
    $("authNotice").textContent = authParams.get("error_code") === "otp_expired"
      ? "ลิงก์เชิญหมดอายุแล้ว กรุณาขอผู้ก่อตั้งส่งคำเชิญใหม่ แล้วเปิดลิงก์ใหม่ทันที"
      : "ลิงก์ยืนยันบัญชีใช้ไม่ได้ กรุณาขอผู้ก่อตั้งส่งคำเชิญใหม่";
    $("authNotice").hidden = false;
    try { history.replaceState(null, "", location.pathname + location.search); } catch (_) {}
  }

  /* ---------- helpers ---------- */
  function toast(msg, ms = 2800) {
    const t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status"); t.textContent = msg;
    document.body.appendChild(t); setTimeout(() => t.remove(), ms);
  }
  const openDlg = d => { if (!d.open) delete d.dataset.dirty; if (d.showModal) { if (!d.open) d.showModal(); } else d.setAttribute("open", ""); };
  document.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", () => b.closest("dialog").close()));
  document.querySelectorAll("dialog:not(#scanner)").forEach(d => {
    let backdropPointer = null;
    d.addEventListener("pointerdown", e => {
      backdropPointer = e.target === d ? e.pointerId : null;
    });
    d.addEventListener("pointerup", e => {
      if (backdropPointer === e.pointerId && e.target === d && !d.dataset.dirty) d.close();   // typed input is only dropped by the close button
      backdropPointer = null;
    });
    if (!["dRepeat", "dLogin"].includes(d.id)) d.addEventListener("input", () => { d.dataset.dirty = "1"; });
    d.addEventListener("pointercancel", () => { backdropPointer = null; });
    d.addEventListener("close", () => { backdropPointer = null; });
  });
  function fillSelect(sel, values, first) {
    const cur = sel.value; sel.innerHTML = "";
    const o0 = document.createElement("option"); o0.value = ""; o0.textContent = first; sel.appendChild(o0);
    values.forEach(v => { const o = document.createElement("option"); o.value = v; o.textContent = v; sel.appendChild(o); });
    if (values.includes(cur)) sel.value = cur;
  }
  const fillDatalist = (el, values) => { el.innerHTML = values.map(v => `<option value="${esc(v)}">`).join(""); };
  const itemName = it => it ? (it.model || it.spec || it.code || "(ไม่มีชื่อรุ่น)") : "(สินค้าที่ไม่อยู่ในรายการ)";
  // Name of a delivery-note line: the item, or the model/code kept on the line when the item is no longer in the active list.
  const lineName = l => { const it = items.get(l?.item_id); return it ? itemName(it) : (l?.model || l?.code || itemName(null)); };
  // Product photo from the spec sheet (product-images.js); nothing when the model has none.
  const photoOf = it => window.SWEEO_PRODUCT_IMAGES?.url(it) || "";
  const photoTag = (it, cls, size, lazy = true) => { const src = photoOf(it); return src ? `<img class="product-photo ${cls}" src="${esc(src)}" alt="" width="${size}" height="${size}"${lazy ? ' loading="lazy"' : ""} decoding="async">` : ""; };
  document.addEventListener("error", e => { if (e.target?.matches?.("img.product-photo")) { e.target.closest(".has-photo")?.classList.remove("has-photo"); e.target.remove(); } }, true);   // offline or missing: plain text row
  const SIM = window.SWEEO_SIMILAR;
  // model name with the characters that tell it apart from `other` wrapped in <mark>
  const markModel = (model, other) => SIM.diffParts(model, other).map(p => p.diff ? `<mark class="diff">${esc(p.text)}</mark>` : esc(p.text)).join("");
  const hayOf = it => [it.code, it.model, it.spec, it.loc, it.type, it.dept, it.remark].join(" ").toLowerCase();
  function dbErr(err) {
    const m = (err && (err.message || err.error_description)) || "";
    if (/row-level security|permission denied/i.test(m)) return "บัญชีนี้ไม่มีสิทธิ์บันทึกข้อมูล ติดต่อผู้ดูแลระบบ";
    if (/JWT|expired|session/i.test(m)) return "หมดเวลาการเข้าสู่ระบบ ออกจากระบบแล้วเข้าใหม่";
    if (/Failed to fetch|NetworkError|Load failed|network connection was lost/i.test(m)) return "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่";
    if (/dispatch_lines_active_item|dispatch_request_lines_request_id_item_id_key/i.test(m)) return "มีสินค้าซ้ำในใบเดียวกันด้วยวัตถุประสงค์เดียวกัน ให้รวมจำนวนเป็นบรรทัดเดียว";
    return m ? "บันทึกไม่สำเร็จ: " + m : "บันทึกไม่สำเร็จ ลองอีกครั้ง";
  }
  function fatal(title, msg) {
    $("list").innerHTML = `<div class="state"><h2>${esc(title)}</h2><p>${esc(msg)}</p></div>`;
    $("status").textContent = title; $("count").textContent = "";
  }
  const withSignal = (query, signal) => signal && typeof query.abortSignal === "function" ? query.abortSignal(signal) : query;
  async function fetchAll(build, signal) {
    const out = []; const size = 1000;
    for (let from = 0; ; from += size) {
      const { data, error } = await withSignal(build().range(from, from + size - 1), signal);
      if (error) throw error;
      out.push(...data);
      if (data.length < size) break;
    }
    return out;
  }
  // Same, in the { data, error } shape of a single query: Supabase answers at most 1,000 rows per request.
  const fetchAllResult = (build, signal) => fetchAll(build, signal).then(data => ({ data }), error => ({ error }));

  /* ---------- compute ---------- */
  const statusOf = (bal, rop) => !rop ? "" : bal <= rop ? "red" : bal <= rop * 1.3 ? "amber" : "green";
  function recompute() {
    calc = new Map();
    items.forEach((it, id) => calc.set(id, { inQ: 0, out: 0, bal: 0, status: "" }));
    if (mode === "visitor") {
      items.forEach((it, id) => { const c = calc.get(id); c.bal = Number(it.balance) || 0; });
      return;
    }
    entries.forEach(e => { const c = calc.get(e.item_id); if (!c) return; if (e.kind === "in") c.inQ += e.qty; else c.out += e.qty; });
    items.forEach((it, id) => { const c = calc.get(id); c.bal = (Number(it.opening) || 0) + c.inQ - c.out; c.status = statusOf(c.bal, Number(it.rop) || 0); });
    // Items already ordered from the factory leave "ต้องสั่งผลิต"/"ใกล้ถึงจุดสั่ง" until the order arrives (STOCK IN).
    prodEval = mode === "member" ? PO.evaluate(prodOrders, prodLines, entries, today()) : [];
    onOrder = PO.openByItem(prodEval);
    onOrder.forEach((o, id) => { const c = calc.get(id); if (c && (c.status === "red" || c.status === "amber")) c.status = "ordered"; });
  }

  /* ---------- loading ---------- */
  async function loadVisitor(signal) {
    const rows = await fetchAll(() => sb.rpc("public_stock").order("id"), signal);
    items = new Map(rows.map(r => [r.id, r])); entries = []; deletedEntries = []; stockChanges = []; invoices = []; dashboard = null; moreStockChanges = false;
  }
  // Stock counter (migration 42): only the item list without quantities and the open count round.
  async function loadCounter(signal) {
    const rows = await withSignal(sb.rpc("stock_count_items"), signal);
    if (rows.error) throw rows.error;
    items = new Map((rows.data || []).map(r => [r.id, { ...r, count_bal: Number(r.bal) || 0 }])); entries = []; deletedEntries = []; stockChanges = []; invoices = []; dashboard = null; moreStockChanges = false;
    staffNames = {};
    await loadStockCount(signal);
  }
  async function loadMember(signal) {
    const run = sessionRun;
    const [its, mvs, audit, st, changes, requests, requestLines, pendingTotals, invoiceRows, dashboardResult, additions, customerRows, aliasRows, costRows, demandRows, returnRows, poRows, poLineRows, itemChangeRows] = await Promise.all([
      fetchAll(() => sb.from("items").select("*").eq("active", true).order("id"), signal),
      fetchAll(() => sb.from("movements").select("id,item_id,code,model,date,kind,qty,customer,doc_no,dept,sale,note,source,created_at,created_by,dispatch_request_line_id").is("deleted_at", null).order("id"), signal),
      canManageStock() ? fetchAll(() => sb.from("movements").select("id,item_id,code,model,date,kind,qty,customer,doc_no,dept,sale,note,source,created_at,created_by,deleted_at,deleted_by").not("deleted_at", "is", null).order("deleted_at", { ascending: false }).order("id"), signal) : Promise.resolve([]),
      withSignal(sb.rpc("staff_display_names"), signal),
      canManageUsers() ? withSignal(sb.from("stock_audit").select("id,occurred_at,actor_id,entity,entity_id,action,before_data,after_data").order("id", { ascending: false }).limit(201), signal) : Promise.resolve({ data: [] }),
      fetchAllResult(() => sb.from("dispatch_requests").select("*").order("created_at", { ascending: false }).order("id"), signal),
      fetchAllResult(() => sb.from("dispatch_request_lines").select("*").order("item_id").order("id"), signal),
      withSignal(sb.rpc("dispatch_pending_totals"), signal),
      canManageInvoices() || currentRole === "warehouse"
        ? fetchAll(() => sb.from("invoices").select("*").order("inv_date", { ascending: false }).order("id"), signal)
        : Promise.resolve([]),
      withSignal(sb.rpc("dashboard_summary"), signal),
      canManageStock() ? fetchAllResult(() => sb.from("dispatch_line_additions").select("*").order("requested_at", { ascending: false }).order("id"), signal) : Promise.resolve({ data: [] }),
      fetchAllResult(() => sb.from("customers").select("*").order("name").order("id"), signal),
      fetchAllResult(() => sb.from("customer_aliases").select("alias_key,alias,customer_id").order("alias_key"), signal),
      priceView.canSeePrices(currentRole) ? fetchAllResult(() => sb.from("item_costs").select("item_id,unit_cost,as_of,note").order("item_id"), signal) : Promise.resolve({ data: [] }),
      fetchAllResult(() => sb.from("item_demand").select("*").order("item_id"), signal),
      fetchAllResult(() => sb.from("dispatch_returns").select("*").order("id"), signal),
      fetchAllResult(() => sb.from("production_orders").select("*").order("order_date", { ascending: false }).order("id"), signal),
      fetchAllResult(() => sb.from("production_order_lines").select("*").order("id"), signal),
      fetchAllResult(() => sb.from("dispatch_line_item_changes").select("*").order("changed_at").order("id"), signal)
    ]);
    if (run !== sessionRun) return;   // signed out or switched account while loading: drop this answer
    items = new Map(its.map(r => [r.id, r]));
    // Computed demand (migration 38) replaces the hand-set average and ROP; hand-set values stay as the fallback.
    if (!demandRows.error) for (const d of demandRows.data || []) {
      const it = items.get(d.item_id); if (!it) continue;
      it.manual_avg_month = it.avg_month; it.manual_rop = it.rop; it.demand = d;
      it.avg_month = Number(d.avg_month); it.rop = Number(d.rop);
    }
    entries = mvs.map(m => ({ ...m, qty: Number(m.qty), date: m.date ? String(m.date).slice(0, 10) : null }));
    deletedEntries = audit.map(m => ({ ...m, qty: Number(m.qty), date: m.date ? String(m.date).slice(0, 10) : null }));
    if (changes.error) throw changes.error;
    // Keep the older pages the user already opened with "โหลดรายการเก่าเพิ่ม".
    const newest = (changes.data || []).slice(0, 200), oldestNew = newest.at(-1)?.id;
    const older = newest.length === 200 && stockChanges.some(c => c.id === oldestNew) ? stockChanges.filter(c => Number(c.id) < Number(oldestNew)) : [];
    if (!older.length) moreStockChanges = (changes.data || []).length > 200;
    stockChanges = [...newest, ...older];
    staffNames = {}; (st.data || []).forEach(s => staffNames[s.user_id] = s.name);
    if (requests.error) throw requests.error; if (requestLines.error) throw requestLines.error; if (pendingTotals.error) throw pendingTotals.error;
    dispatchRequests = requests.data || []; dispatchLines = (requestLines.data || []).map(l => ({ ...l, requested_qty: Number(l.requested_qty), approved_qty: l.approved_qty == null ? null : Number(l.approved_qty) }));
    if (additions.error) throw additions.error;
    dispatchAdditions = (additions.data || []).map(a => ({ ...a, qty: Number(a.qty) }));
    invoices = invoiceRows || [];
    if (dashboardResult.error) throw dashboardResult.error;
    dashboard = dashboardResult.data || null;
    pendingByItem = new Map((pendingTotals.data || []).map(r => [r.item_id, Number(r.pending_qty)]));
    // Before migration 35 the tables do not exist: fall back to free text without warnings.
    customerList = customerRows.error ? [] : (customerRows.data || []);
    customerIndex = customerRows.error ? new Map() : CUST.index(customerList, aliasRows.error ? [] : aliasRows.data);
    itemCosts = costRows.error ? [] : (costRows.data || []);
    dispatchReturns = returnRows.error ? [] : (returnRows.data || []).map(x => ({ ...x, qty: Number(x.qty) }));   // before migration 39 the table is missing   // before migration 37 the table is missing
    prodOrders = poRows.error ? [] : poRows.data || []; prodLines = poLineRows.error ? [] : (poLineRows.data || []).map(l => ({ ...l, qty: Number(l.qty) }));   // before migration 43 the tables are missing
    lineItemChanges = itemChangeRows.error ? [] : itemChangeRows.data || [];   // before migration 46 the table is missing
    await loadStockCount(signal);
  }
  const reloadCoordinator = window.SWEEO_REALTIME_LIFECYCLE.createReloadCoordinator({
    timeoutMs: 20000,
    task: async signal => { if (mode === "member") await loadMember(signal); else if (mode === "counter") await loadCounter(signal); else await loadVisitor(signal); },
    onSuccess: () => {
      renderAll();
      lastUpdated = new Date();
      $("status").textContent = `${fmt(items.size)} รายการ  อัปเดต ${lastUpdated.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })} น.`;
    },
    onError: err => {
      if (!items.size) fatal("โหลดข้อมูลไม่สำเร็จ", dbErr(err).replace("บันทึกไม่สำเร็จ: ", "") + "  รีเฟรชหน้าแล้วลองใหม่");
      else $("status").textContent = "โหลดไม่สำเร็จ ลองใหม่";
      if (navigator.onLine && isLive() && channelStatus !== "joined") setConnectionState("reconnecting");
    }
  });
  function reload() { return reloadCoordinator.request(); }
  const isLive = () => mode === "member" || mode === "counter";
  function setConnectionState(state) {
    const el = $("connectionState");
    if (!navigator.onLine) state = "offline";
    el.className = `connection ${state}`;
    el.querySelector("span").textContent = state === "connected" ? (isLive() ? "เรียลไทม์ปกติ" : "ออนไลน์") : state === "offline" ? "ออฟไลน์" : "กำลังเชื่อมต่อใหม่";
  }
  const scheduleReload = () => { clearTimeout(reloadTimer); reloadTimer = setTimeout(reload, 700); };
  function clearReconnect() { clearTimeout(reconnectTimer); reconnectTimer = null; }
  function scheduleReconnect() {
    clearReconnect();
    if (!isLive() || document.visibilityState === "hidden" || !navigator.onLine) return;
    const delay = window.SWEEO_REALTIME_LIFECYCLE.reconnectDelay(reconnectAttempt++);
    reconnectTimer = setTimeout(() => subscribe(true), delay);
  }
  function subscribe(force = false) {
    if (!isLive() || !navigator.onLine) { setConnectionState("offline"); return; }
    if (!force && channel && ["joining", "joined"].includes(channelStatus)) return;
    unsubscribe(false);
    channelStatus = "joining"; setConnectionState("reconnecting");
    const generation = ++channelGeneration;
    const nextChannel = sb.channel("stock-changes")
      .on("postgres_changes", { event: "*", schema: "public", table: "movements" }, scheduleReload)
      .on("postgres_changes", { event: "*", schema: "public", table: "items" }, scheduleReload)
      .on("postgres_changes", { event: "*", schema: "public", table: "dispatch_requests" }, scheduleReload)
      .on("postgres_changes", { event: "*", schema: "public", table: "dispatch_request_lines" }, scheduleReload)
      .on("postgres_changes", { event: "*", schema: "public", table: "dispatch_line_additions" }, scheduleReload)
      .on("postgres_changes", { event: "*", schema: "public", table: "dispatch_returns" }, scheduleReload)
      .on("postgres_changes", { event: "*", schema: "public", table: "dispatch_line_item_changes" }, scheduleReload)
      .on("postgres_changes", { event: "*", schema: "public", table: "invoices" }, scheduleReload)
      .on("postgres_changes", { event: "*", schema: "public", table: "warehouse_slots" }, () => WH.load())
      .on("postgres_changes", { event: "*", schema: "public", table: "production_orders" }, scheduleReload)
      .on("postgres_changes", { event: "*", schema: "public", table: "production_order_lines" }, scheduleReload)
      .on("postgres_changes", { event: "*", schema: "public", table: "stock_counts" }, scheduleCountLoad)
      .on("postgres_changes", { event: "*", schema: "public", table: "stock_count_lines" }, scheduleCountLoad);
    channel = nextChannel;
    nextChannel.subscribe(status => {
      if (generation !== channelGeneration || channel !== nextChannel) return;
      if (status === "SUBSCRIBED") {
        const recovered = subscribedOnce;
        channelStatus = "joined"; reconnectAttempt = 0; clearReconnect(); subscribedOnce = true; setConnectionState("connected");
        if (recovered) reload();
      } else if (["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"].includes(status)) {
        channelStatus = status.toLowerCase(); setConnectionState("reconnecting");
        channel = null; sb.removeChannel(nextChannel); scheduleReconnect();
      }
    });
  }
  function unsubscribe(reset = true) {
    clearReconnect(); channelGeneration++;
    if (channel) sb.removeChannel(channel);
    channel = null; channelStatus = "closed";
    if (reset) { subscribedOnce = false; reconnectAttempt = 0; }
  }
  function stopPolling() { clearInterval(pollTimer); pollTimer = null; }
  function startPolling() {
    stopPolling();
    if (!["admin", "owner", "founder"].includes(currentRole) || document.visibilityState === "hidden") return;
    pollTimer = setInterval(() => { if (navigator.onLine && document.visibilityState !== "hidden") reload(); }, 60000);
  }
  function resumeApp() {
    if (document.visibilityState === "hidden") return;
    if (roleLoadFailed && navigator.onLine) { applySession(session); return; }
    if (isLive() && channelStatus !== "joined") subscribe();
    reload(); startPolling();
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") stopPolling(); else resumeApp(); });
  window.addEventListener("pageshow", resumeApp);
  window.addEventListener("focus", resumeApp);
  window.addEventListener("online", () => { setConnectionState("reconnecting"); resumeApp(); });
  window.addEventListener("offline", () => { unsubscribe(false); stopPolling(); setConnectionState("offline"); });
  // ↻ : take a newer app version if one is online, reconnect live updates, and reload all data, with visible progress.
  async function manualRefresh(button) {
    if (button.classList.contains("busy")) return;
    button.classList.add("busy"); button.setAttribute("aria-busy", "true");
    $("status").textContent = t("กำลังรีเฟรช");
    try {
      if (await window.SWEEO_PWA?.checkForUpdate?.()) { $("status").textContent = t("กำลังเปิดเวอร์ชันใหม่"); return; }
      if (!navigator.onLine) { toast(t("ออฟไลน์ รีเฟรชไม่ได้")); return; }
      if (isLive() && channelStatus !== "joined") subscribe(true);
      const before = lastUpdated;
      priceRows = null;                                   // prices are otherwise read once per sign-in
      if (roleLoadFailed) await applySession(session); else { await reload(); if (mode === "member") await WH.load(); }
      if (!$("viewPrices").hidden) await openPrices();
      toast(lastUpdated && lastUpdated !== before ? t("รีเฟรชข้อมูลแล้ว") : t("รีเฟรชไม่สำเร็จ ลองใหม่"));
    } finally {
      button.classList.remove("busy"); button.removeAttribute("aria-busy");
    }
  }
  $("refreshBtn").onclick = () => manualRefresh($("refreshBtn"));
  UX.watchBusyButtons();                                  // spinner on a button while its own save runs
  UX.lockScrollWhileDialogOpen();                         // page behind a dialog stays still
  UX.autoSuggest();                                       // suggestions under customer / dept / item fields while typing
  UX.bumpOnIncrease($("pendingBadge")); UX.bumpOnIncrease($("invoiceBadge"));
  UX.pullToRefresh({ onRefresh: () => manualRefresh($("refreshBtn")) });   // installed app only
  UX.reflowFixedBarsAfterTyping();                        // iPhone: เบิก/รับเข้า bar back at the bottom after the keyboard closes

  /* ---------- auth / mode ---------- */
  let sessionRun = 0, roleLoadFailed = false, appliedUser = null;
  const ROLE_RETRY_MS = [800, 2000, 4000];
  // The server can refuse a token issued a moment ago (seen in the logs right after a token refresh), and the
  // network can drop: ask again before treating the account as one without access.
  async function loadOwnRole(run) {
    for (let attempt = 0; ; attempt++) {
      const [roleResult, profileResult] = await Promise.all([sb.rpc("my_role"), sb.rpc("my_username")]);
      if (!roleResult.error || run !== sessionRun || attempt >= ROLE_RETRY_MS.length) return [roleResult, profileResult];
      await new Promise(done => setTimeout(done, ROLE_RETRY_MS[attempt]));
    }
  }
  async function applySession(s) {
    const run = ++sessionRun;
    session = s;
    currentRole = null; roleLoadFailed = false;
    if (appliedUser && appliedUser !== s?.user.id) forgetUser();
    appliedUser = s?.user.id || null;
    let ownUsername = "";
    if (s) {
      const [roleResult, profileResult] = await loadOwnRole(run);
      if (run !== sessionRun) return;
      if (!roleResult.error) currentRole = roleResult.data; else roleLoadFailed = true;
      if (!profileResult.error) ownUsername = profileResult.data || "";
    }
    if (currentRole === "editor") currentRole = "warehouse";
    if (currentRole === "viewer") currentRole = "auditor";
    if (currentRole === "sales") currentRole = "auditor";
    if (currentRole === "manager") currentRole = "admin";
    mode = ["founder", "owner", "admin", "warehouse", "auditor"].includes(currentRole) ? "member" : currentRole === "counter" ? "counter" : "visitor";
    const isMember = mode === "member";
    $("loginBtn").hidden = !!s; $("visitorManualBtn").hidden = !!s; $("userMenu").hidden = !s;
    $("meEmail").textContent = s ? `${s.user.email}${ownUsername ? ` · @${ownUsername}` : ""}` : "";
    $("roleBadge").textContent = { founder: "ผู้ก่อตั้ง", owner: "เจ้าของ", admin: "แอดมิน", warehouse: "คลังสินค้า", auditor: "ผู้บริหาร", counter: "ผู้ตรวจนับ" }[currentRole] || "ผู้เยี่ยมชม";
    if (s) $("meEmail").append(Object.assign(document.createElement("div"), { textContent: $("roleBadge").textContent }));   // phones have no room for the badge
    $("roleBadge").classList.toggle("staff", isMember || mode === "counter");
    $("roleBadge").classList.toggle("founder", canManageUsers());
    $("tabs").hidden = !isMember; $("actions").hidden = !canRecord(); $("newItemBtn").hidden = !canManageStock();
    $("outBtn").hidden = !canDispatch(); $("inBtn").hidden = !canReceive();
    $("tabAudit").hidden = true; $("tabChanges").hidden = true;
    $("auditMenuBtn").hidden = !canManageStock(); $("changesMenuBtn").hidden = !canManageUsers();
    $("tabPending").hidden = !["admin", "owner", "founder"].includes(currentRole);
    $("tabMine").hidden = !["warehouse", "admin"].includes(currentRole);
    $("tabDeliveryNotes").hidden = !dispatchView.canSeeDeliveryNotes(currentRole);
    $("tabInvoices").hidden = !canManageInvoices();
    $("tabPrices").hidden = !priceView.canSeePrices(currentRole); $("tabValue").hidden = !priceView.canSeePrices(currentRole); $("tabCount").hidden = !SC.canCount(currentRole); $("tabWarehouse").hidden = !isMember;
    $("outBtn").textContent = currentRole === "warehouse" ? "ขอเบิก" : "เบิกสินค้า";
    $("alerts").hidden = !isMember; $("exportBtn").hidden = !canManageStock();
    $("manageUsersBtn").hidden = !canManageUsers();
    $("lineLinkBtn").hidden = !["warehouse", "admin", "owner", "founder"].includes(currentRole);
    $("lineSettingsBtn").hidden = !canManageUsers();
    document.querySelectorAll("[data-member]").forEach(o => { o.hidden = !isMember; o.disabled = !isMember; });
    if (!isMember && ["avgDesc", "cover"].includes($("fSort").value)) $("fSort").value = "order";
    const b = $("banner");
    ["tabDashboard", "tabStock", "tabLog"].forEach(id => { $(id).hidden = false; });
    if (mode === "counter") {   // counters see only the count tab
      $("tabs").hidden = false; $("alerts").hidden = true;
      document.querySelectorAll("#tabs .tab").forEach(tab => { tab.hidden = tab.id !== "tabCount"; });
    }
    if (s && !isMember && mode !== "counter") { b.hidden = false; b.textContent = t(roleLoadFailed ? "โหลดสิทธิ์ผู้ใช้ไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วกดปุ่มรีเฟรช ↻" : "บัญชีนี้ยังไม่ได้รับสิทธิ์ ติดต่อผู้ก่อตั้ง"); }
    else b.hidden = true;
    manualController?.refresh();
    if (invitePending && s) {
      invitePending = false;
      try { history.replaceState(null, "", location.pathname + location.search); } catch (_) {}
      $("pwTitle").textContent = "ตั้งรหัสผ่านของคุณ";
      $("pw1").value = ""; $("pw2").value = ""; $("pwMsg").textContent = "";
      openDlg($("dPw"));
    }
    if (mode === "counter") setTab("count");
    else if (!isMember || !canManageStock() && !$("viewAudit").hidden || !canManageUsers() && !$("viewChanges").hidden || !canManageInvoices() && !$("viewInvoices").hidden || !dispatchView.canSeeDeliveryNotes(currentRole) && !$("viewDeliveryNotes").hidden || !priceView.canSeePrices(currentRole) && (!$("viewPrices").hidden || !$("viewValue").hidden) || !SC.canCount(currentRole) && !$("viewCount").hidden) setTab("stock");
    items = new Map(); entries = []; deletedEntries = []; stockChanges = []; invoices = []; dashboard = null; priceRows = null; priceCategory = ""; itemCosts = []; stockCount = null; stockCountLines = []; stockCountHistory = []; $("countBanner").hidden = true; $("countList").innerHTML = ""; $("valueList").innerHTML = ""; $("valueQuery").value = ""; $("priceList").innerHTML = ""; $("priceChips").innerHTML = ""; $("priceCount").textContent = ""; $("priceQuery").value = ""; dispatchRequests = []; dispatchLines = []; dispatchAdditions = []; dispatchReturns = []; lineItemChanges = []; prodOrders = []; prodLines = []; customerList = []; customerIndex = new Map(); pendingByItem = new Map(); moreStockChanges = false; statusFilter = "";
    $("list").innerHTML = `<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>`;
    await reload();
    if (run !== sessionRun) return;
    if (isMember) {
      WH.load();
      sb.rpc("set_my_preferred_language", { p_language: window.SWEEO_I18N?.lang || "th" }).then(() => {});
      if (canManageUsers()) refreshLineQuota();
      openLineDeepLink();
    } else $("lineQuotaBanner").hidden = true;
    if (isMember || mode === "counter") subscribe(); else { unsubscribe(); setConnectionState(navigator.onLine ? "connected" : "offline"); }
    startPolling();
  }

  // Signed out or switched account: leave nothing of the previous user on the page.
  function forgetUser() {
    WH.reset(); clearUndo(); entryDraft = null; staffNames = {}; managedUsers = [];
    if (deliveryNoteIsOpen()) hideDeliveryNote();
    document.querySelectorAll("dialog[open]").forEach(d => { if (!["dLogin", "dPw"].includes(d.id)) d.close(); });
    ["log", "auditList", "changesList", "pendingList", "mineList", "deliveryNoteList", "invoiceWaiting", "invoiceList", "noInvoiceList",
     "dashboardCards", "dashboardReorder", "dashboardTop", "dashboardOrders", "userList", "iBody", "eLines", "erBody", "deliveryNoteContent"].forEach(id => { $(id).innerHTML = ""; });
  }
  $("loginBtn").onclick = () => { $("lgMsg").textContent = ""; openDlg($("dLogin")); setTimeout(() => $("lgIdentity").focus(), 50); };
  $("loginForm").addEventListener("submit", async e => {
    e.preventDefault();
    $("lgSubmit").disabled = true; $("lgMsg").textContent = "";
    const identity = $("lgIdentity").value.trim(), password = $("lgPw").value;
    try {
      if (identity.includes("@")) {
        const { error } = await sb.auth.signInWithPassword({ email: identity, password });
        if (error) throw error;
      } else if (mode === "visitor") {
        const response = await fetch(`${cfg.SUPABASE_URL}/functions/v1/login-username`, {
          method: "POST",
          headers: { "Content-Type": "application/json", apikey: cfg.SUPABASE_ANON_KEY },
          body: JSON.stringify({ username: identity, password }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || "เข้าสู่ระบบไม่สำเร็จ กรุณาลองอีกครั้ง");
        const { error } = await sb.auth.setSession({ access_token: result.access_token, refresh_token: result.refresh_token });
        if (error) throw error;
      }
      $("lgPw").value = ""; $("dLogin").close(); toast("เข้าสู่ระบบแล้ว");
    } catch (error) {
      $("lgMsg").textContent = /invalid|ไม่ถูกต้อง/i.test(error.message) ? "ชื่อผู้ใช้/อีเมลหรือรหัสผ่านไม่ถูกต้อง" : "เข้าสู่ระบบไม่สำเร็จ: " + error.message;
    } finally { $("lgSubmit").disabled = false; }
  });
  function fitMenuPop() {
    const p = $("menuPop"), button = $("menuBtn");
    if (p.hidden) return;
    const box = button.getBoundingClientRect(), up = box.top > window.innerHeight / 2;   // wide screens: the button is at the bottom of the rail
    p.classList.toggle("up", up);
    const available = up ? box.top - 16 : window.innerHeight - box.bottom - 8;
    p.style.maxHeight = `${Math.max(160, available)}px`;
  }
  $("menuBtn").onclick = () => { const p = $("menuPop"); p.hidden = !p.hidden; $("menuBtn").setAttribute("aria-expanded", String(!p.hidden)); fitMenuPop(); };
  window.addEventListener("resize", fitMenuPop);
  document.addEventListener("click", e => { if (!e.target.closest("#userMenu")) { $("menuPop").hidden = true; $("menuBtn").setAttribute("aria-expanded", "false"); } });
  $("logoutBtn").onclick = async () => { $("menuPop").hidden = true; 
    const { error } = await sb.auth.signOut({ scope: "local" }) || {};   // this device only
    if (error) { toast(t("ออกจากระบบไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วลองใหม่")); return; }
    manualController?.clear(); toast("ออกจากระบบแล้ว");
  };
  $("auditMenuBtn").onclick = () => { $("menuPop").hidden = true; if (canManageStock()) setTab("audit"); };
  $("changesMenuBtn").onclick = () => { $("menuPop").hidden = true; if (canManageUsers()) setTab("changes"); };
  $("pwBtn").onclick = () => { $("menuPop").hidden = true; $("pwTitle").textContent = "เปลี่ยนรหัสผ่าน"; $("pw1").value = ""; $("pw2").value = ""; $("pwMsg").textContent = ""; openDlg($("dPw")); };
  $("pwForm").addEventListener("submit", async e => {
    e.preventDefault();
    if ($("pw1").value.length < 8) { $("pwMsg").textContent = "รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร"; return; }
    if ($("pw1").value !== $("pw2").value) { $("pwMsg").textContent = "รหัสผ่านสองช่องไม่ตรงกัน"; return; }
    const { error } = await sb.auth.updateUser({ password: $("pw1").value });
    if (error) { $("pwMsg").textContent = "เปลี่ยนรหัสผ่านไม่สำเร็จ: " + error.message; return; }
    $("dPw").close(); toast("เปลี่ยนรหัสผ่านแล้ว");
  });

  /* ---------- LINE account and notification settings ---------- */
  let lineSettings = null, lineCandidates = [];
  const lineEligible = () => ["warehouse", "admin", "owner", "founder"].includes(currentRole);
  function renderLineStatus(row) {
    row = row || {};
    $("lineStatusText").textContent = row.linked ? "เชื่อมต่อ LINE แล้ว" : "ยังไม่ได้เชื่อมต่อ LINE";
    $("lineUnlink").hidden = !row.linked;
    $("lineCreateCode").textContent = row.code ? "สร้างรหัสใหม่" : "สร้างรหัสเชื่อมต่อ";
    $("lineCodePanel").hidden = !row.code;
    $("lineCode").textContent = row.code || "";
    $("lineExpiry").textContent = row.expires_at ? `รหัสหมดอายุ ${new Date(row.expires_at).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}` : "";
    $("lineAddFriend").hidden = !row.add_friend_url; $("lineAddFriend").href = row.add_friend_url || "#";
    $("lineQr").hidden = !row.qr_image_url; if (row.qr_image_url) $("lineQr").src = row.qr_image_url;
  }
  async function loadLineStatus() {
    const { data, error } = await sb.rpc("my_line_status");
    if (error) throw error;
    renderLineStatus(data?.[0]);
  }
  $("lineLinkBtn").onclick = async () => {
    if (!lineEligible()) return;
    $("menuPop").hidden = true; $("lineMsg").textContent = ""; openDlg($("dLine"));
    try { await loadLineStatus(); } catch (error) { $("lineMsg").textContent = error.message; }
  };
  $("lineCreateCode").onclick = async () => {
    $("lineCreateCode").disabled = true; $("lineMsg").textContent = "";
    try { const { error } = await sb.rpc("create_line_link_code"); if (error) throw error; await loadLineStatus(); }
    catch (error) { $("lineMsg").textContent = error.message; }
    finally { $("lineCreateCode").disabled = false; }
  };
  $("lineUnlink").onclick = async () => {
    if (!(await UX.confirmHold(t("ยกเลิกการเชื่อมต่อ LINE ของบัญชีนี้?"), { confirmLabel: t("ยกเลิกการเชื่อมต่อ"), cancelLabel: t("ไม่ยกเลิก"), hint: t("กดค้างไว้ 1.5 วินาทีเพื่อยืนยัน") }))) return;
    const { error } = await sb.rpc("unlink_my_line");
    if (error) { $("lineMsg").textContent = error.message; return; }
    await loadLineStatus(); toast("ยกเลิกการเชื่อมต่อ LINE แล้ว");
  };
  function paintLineUsage(settings) {
    const used = Number(settings?.used || 0), limit = Number(settings?.push_limit || 300), ratio = limit ? used / limit : 1;
    $("lineUsage").textContent = `${fmt(used)} / ${fmt(limit)} ข้อความ Push เดือนนี้`;
    $("lineUsageBar").style.width = `${Math.min(100, ratio * 100)}%`;
    $("lineUsageBar").className = ratio >= 1 ? "exceeded" : ratio >= .8 ? "warning" : "";
  }
  async function refreshLineQuota() {
    if (!canManageUsers()) return;
    const { data, error } = await sb.rpc("line_settings_view"); if (error || !data) return;
    lineSettings = data; paintLineUsage(data);
    const used = Number(data.used || 0), limit = Number(data.push_limit || 300), banner = $("lineQuotaBanner");
    banner.hidden = used < limit * .8;
    banner.textContent = used >= limit ? `LINE Push ครบเพดาน ${fmt(limit)} ข้อความแล้ว ระบบจะไม่ส่ง Push เพิ่มในเดือนนี้` : `LINE Push ใช้แล้ว ${fmt(used)} จาก ${fmt(limit)} ข้อความในเดือนนี้`;
  }
  function renderLineRecipients() {
    const selected = new Set(lineSettings?.recipients || []);
    const rows = lineCandidates.filter(u => u.is_active && u.line_linked && ["admin", "owner", "founder"].includes(u.role));
    $("lineRecipients").innerHTML = rows.length ? rows.map(u => `<label class="line-recipient"><input type="checkbox" data-line-recipient="${esc(u.user_id)}"${selected.has(u.user_id) ? " checked" : ""}><span><b>${esc(u.name)}</b><small>@${esc(u.username || "–")} · ${esc(u.role)}</small></span></label>`).join("") : '<p class="note">ยังไม่มีผู้อนุมัติที่เชื่อม LINE</p>';
  }
  async function loadLineSettings() {
    const [settings, overview] = await Promise.all([sb.rpc("line_settings_view"), sb.rpc("line_admin_overview")]);
    if (settings.error) throw settings.error; if (overview.error) throw overview.error;
    lineSettings = settings.data; lineCandidates = overview.data || [];
    $("lineNotifyResults").checked = !!lineSettings.notify_requester_results;
    $("linePushLimit").value = lineSettings.push_limit || 300;
    $("lineAddFriendUrl").value = lineSettings.add_friend_url || ""; $("lineQrImageUrl").value = lineSettings.qr_image_url || "";
    paintLineUsage(lineSettings); renderLineRecipients();
  }
  $("lineSettingsBtn").onclick = async () => {
    if (!canManageUsers()) return;
    $("menuPop").hidden = true; $("lineSettingsMsg").textContent = ""; openDlg($("dLineSettings"));
    try { await loadLineSettings(); } catch (error) { $("lineSettingsMsg").textContent = error.message; }
  };
  $("lineSettingsSave").onclick = async () => {
    if (!canManageUsers()) return;
    const button = $("lineSettingsSave"); button.disabled = true; $("lineSettingsMsg").textContent = "";
    try {
      const { error } = await sb.rpc("update_line_settings", { p_notify_requester_results: $("lineNotifyResults").checked, p_push_limit: Number($("linePushLimit").value), p_add_friend_url: $("lineAddFriendUrl").value.trim(), p_qr_image_url: $("lineQrImageUrl").value.trim() });
      if (error) throw error;
      const selected = new Set([...document.querySelectorAll("[data-line-recipient]:checked")].map(x => x.dataset.lineRecipient));
      for (const user of lineCandidates.filter(u => u.is_active && u.line_linked && ["admin", "owner", "founder"].includes(u.role))) {
        const result = await sb.rpc("set_line_notification_recipient", { p_user_id: user.user_id, p_enabled: selected.has(user.user_id) });
        if (result.error) throw result.error;
      }
      await loadLineSettings(); await refreshLineQuota(); toast("บันทึกการตั้งค่า LINE แล้ว");
    } catch (error) { $("lineSettingsMsg").textContent = error.message; }
    finally { button.disabled = false; }
  };
  // Links in LINE messages: ?tab=pending&request=… (approve) and ?tab=deliveries&request=… (delivery note).
  function openLineDeepLink() {
    const params = new URLSearchParams(location.search), requestId = params.get("request"), tab = params.get("tab");
    if (!["pending", "deliveries"].includes(tab) || !requestId || !dispatchView.canSeeDeliveryNotes(currentRole)) return;
    params.delete("tab"); params.delete("request");   // follow the link once, not again on every refresh
    try { history.replaceState(history.state, "", location.pathname + (params.size ? `?${params}` : "") + location.hash); } catch (_) {}
    const request = dispatchRequests.find(r => r.id === requestId);
    const waiting = !!request && isWaitingForMe(request);
    if (!waiting && !request) { toast(t("ไม่พบใบส่งของตามลิงก์นี้")); return; }
    if (tab === "pending" && !waiting) toast(t("คำขอนี้ดำเนินการไปแล้ว"));
    if (!(tab === "pending" && waiting)) { $("deliveryNoteQuery").value = ""; $("deliveryNoteStatus").value = ""; }
    setTab(tab === "pending" && waiting ? "pending" : "deliveryNotes");
    const list = $(tab === "pending" && waiting ? "pendingList" : "deliveryNoteList");
    requestAnimationFrame(() => {
      const card = list.querySelector(`[data-request="${CSS.escape(requestId)}"]`);
      if (card) { card.scrollIntoView({ behavior: "smooth", block: "center" }); card.classList.add("deep-link-highlight"); }
    });
  }

  /* ---------- Founder / Owner: user access ---------- */
  let managedUsers = [];
  async function userAdmin(action, fields = {}) {
    const { data, error } = await sb.auth.getSession();
    if (error || !data.session) throw new Error("กรุณาเข้าสู่ระบบใหม่");
    const response = await fetch(`${cfg.SUPABASE_URL}/functions/v1/manage-users`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: cfg.SUPABASE_ANON_KEY,
        Authorization: `Bearer ${data.session.access_token}`,
      },
      body: JSON.stringify({ action, ...fields }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `จัดการผู้ใช้ไม่สำเร็จ (${response.status})`);
    return result;
  }
  function renderUsers() {
    const box = $("userList");
    if (!managedUsers.length) { box.innerHTML = '<p class="note">ยังไม่มีสมาชิกทีม</p>'; return; }
    box.innerHTML = managedUsers.map(u => {
      const founder = u.role === "founder";
      return `<div class="user-card" data-uid="${esc(u.user_id)}">
        <div class="user-meta"><b>${esc(u.name)}</b><small>@${esc(u.username || "–")} · ${esc(u.email)}</small><small class="user-line-status${u.line_linked ? " linked" : ""}">${u.line_linked ? `LINE เชื่อมแล้ว · ${esc(u.preferred_language || "th")}` : "LINE ยังไม่เชื่อม"}</small></div>
        ${founder ? '<span class="badge founder">ผู้ก่อตั้ง</span>' : `<div class="user-controls">
          <label>ชื่อผู้ใช้ <input class="user-username" aria-label="ชื่อผู้ใช้ของ ${esc(u.email)}" value="${esc(u.username || "")}" minlength="3" maxlength="32" pattern="[A-Za-z0-9][A-Za-z0-9._-]{1,30}[A-Za-z0-9]" autocapitalize="none" spellcheck="false"></label>
          <label>สิทธิ์ <select class="user-role" aria-label="สิทธิ์ของ ${esc(u.email)}">
            <option value="auditor"${["auditor", "sales", "viewer"].includes(u.role) ? " selected" : ""}>ผู้บริหาร</option>
            <option value="warehouse"${["warehouse", "editor"].includes(u.role) ? " selected" : ""}>คลังสินค้า</option>
            <option value="admin"${["admin", "manager"].includes(u.role) ? " selected" : ""}>แอดมิน</option>
            <option value="owner"${u.role === "owner" ? " selected" : ""}>เจ้าของ</option>
            <option value="counter"${u.role === "counter" ? " selected" : ""}>ผู้ตรวจนับ</option>
          </select></label>
          <label>สถานะ <select class="user-active" aria-label="สถานะของ ${esc(u.email)}">
            <option value="true"${u.is_active ? " selected" : ""}>ใช้งาน</option>
            <option value="false"${!u.is_active ? " selected" : ""}>ปิดใช้งาน</option>
          </select></label>
          <button class="btn sm" type="button" data-save-user>บันทึก</button>
          <button class="btn sm" type="button" data-set-pw>ตั้งรหัสผ่าน</button>
        </div>`}
      </div>`;
    }).join("");
  }
  async function refreshUsers() {
    const [result, overview] = await Promise.all([userAdmin("list"), sb.rpc("line_admin_overview")]);
    const lineById = new Map((overview.data || []).map(row => [row.user_id, row]));
    managedUsers = (result.users || []).map(user => ({ ...user, ...(lineById.get(user.user_id) || {}) }));
    renderUsers();
  }
  $("manageUsersBtn").onclick = async () => {
    if (!canManageUsers()) return;
    $("menuPop").hidden = true;
    $("uMsg").textContent = "";
    $("userList").textContent = "กำลังโหลดรายชื่อ";
    openDlg($("dUsers"));
    try { await refreshUsers(); } catch (error) { $("userList").textContent = error.message; }
  };
  $("inviteForm").addEventListener("submit", async event => {
    event.preventDefault();
    if (!canManageUsers()) return;
    $("uMsg").textContent = "";
    if ($("uPw1").value !== $("uPw2").value) { $("uMsg").textContent = "รหัสผ่านสองช่องไม่ตรงกัน"; return; }
    $("uInvite").disabled = true;
    try {
      await userAdmin("create", { email: $("uEmail").value.trim(), username: $("uUsername").value.trim(), name: $("uName").value.trim(), role: $("uRole").value, password: $("uPw1").value });
      $("uName").value = ""; $("uEmail").value = ""; $("uUsername").value = "";
      await refreshUsers();
      toast("สร้างบัญชีแล้ว แจ้งรหัสผ่านให้เจ้าของบัญชี");
    } catch (error) { $("uMsg").textContent = error.message; }
    finally { $("uPw1").value = ""; $("uPw2").value = ""; $("uInvite").disabled = false; }
  });
  $("userList").addEventListener("click", async event => {
    const passwordButton = event.target.closest("[data-set-pw]");
    if (passwordButton && canManageUsers()) {
      const row = passwordButton.closest(".user-card");
      const user = managedUsers.find(u => u.user_id === row.dataset.uid);
      if (!user || user.role === "founder") return;
      $("dUserPw").dataset.uid = user.user_id;
      $("upEmail").textContent = user.email;
      $("up1").value = ""; $("up2").value = ""; $("upMsg").textContent = "";
      openDlg($("dUserPw"));
      return;
    }
    const button = event.target.closest("[data-save-user]");
    if (!button || !canManageUsers()) return;
    const row = button.closest(".user-card");
    const user = managedUsers.find(u => u.user_id === row.dataset.uid);
    if (!user || user.role === "founder") return;
    const role = row.querySelector(".user-role").value;
    const is_active = row.querySelector(".user-active").value === "true";
    const username = row.querySelector(".user-username").value.trim();
    if (user.is_active && !is_active && !(await UX.confirmHold(t(`ปิดการใช้งาน ${user.email}?`), { confirmLabel: t("ปิดการใช้งาน"), cancelLabel: t("ไม่ปิด"), hint: t("กดค้างไว้ 1.5 วินาทีเพื่อยืนยัน") }))) return;
    button.disabled = true; $("uMsg").textContent = "";
    try {
      const result = await userAdmin("update", { user_id: user.user_id, username, role, is_active });
      managedUsers = managedUsers.map(u => u.user_id === result.user.user_id ? { ...u, ...result.user } : u);
      renderUsers();
      toast("บันทึกสิทธิ์แล้ว");
    } catch (error) { $("uMsg").textContent = error.message; button.disabled = false; }
  });
  $("userPwForm").addEventListener("submit", async event => {
    event.preventDefault();
    if (!canManageUsers()) return;
    $("upMsg").textContent = "";
    if ($("up1").value !== $("up2").value) { $("upMsg").textContent = "รหัสผ่านสองช่องไม่ตรงกัน"; return; }
    $("upSave").disabled = true;
    try {
      await userAdmin("set_password", { user_id: $("dUserPw").dataset.uid, password: $("up1").value });
      $("dUserPw").close();
      toast("ตั้งรหัสผ่านแล้ว แจ้งรหัสใหม่ให้เจ้าของบัญชี");
    } catch (error) { $("upMsg").textContent = error.message; }
    finally { $("up1").value = ""; $("up2").value = ""; $("upSave").disabled = false; }
  });

  /* ---------- stock view ---------- */
  function renderAlerts() {
    if (mode === "visitor") return;
    const c = { red: 0, amber: 0, neg: 0, ordered: 0 };
    items.forEach((it, id) => { const k = calc.get(id); if (k.status === "red") c.red++; if (k.status === "amber") c.amber++; if (k.status === "ordered") c.ordered++; if (k.bal < 0) c.neg++; });
    const defs = [["", items.size, "รายการทั้งหมด", ""], ["red", c.red, "ต้องสั่งผลิต", "red"], ["ordered", c.ordered, "สั่งแล้ว รอของ", "ordered"], ["amber", c.amber, "ใกล้ถึงจุดสั่ง", "amber"]];
    if (c.neg) defs.push(["neg", c.neg, "คงเหลือติดลบ", "red"]);
    const box = $("alerts"); box.innerHTML = "";
    defs.forEach(([k, n, label, cls]) => {
      const b = document.createElement("button"); b.type = "button"; b.className = "alert " + cls;
      b.setAttribute("aria-pressed", String(statusFilter === k));
      b.innerHTML = `<b>${fmt(n)}</b><span>${esc(label)}</span>`;
      b.onclick = () => { statusFilter = (statusFilter === k || k === "") ? "" : k; renderAlerts(); renderList(); };
      box.appendChild(b);
    });
  }
  function renderList() {
    const q = $("q").value.trim().toLowerCase(), terms = q ? q.split(/\s+/) : [];
    const t = $("fType").value, d = $("fDept").value, hideZero = $("fZero").checked;
    const arr = [];
    items.forEach((it, id) => {
      const c = calc.get(id);
      if (t && it.type !== t) return; if (d && it.dept !== d) return;
      if (hideZero && !statusFilter && !q && c.bal === 0) return;
      if (statusFilter === "neg" ? c.bal >= 0 : (statusFilter && c.status !== statusFilter)) return;
      if (terms.length) { const h = hayOf(it); if (!terms.every(w => h.includes(w))) return; }
      arr.push([id, it, c]);
    });
    const s = $("fSort").value, cover = ([, it, c]) => (Number(it.avg_month) > 0) ? c.bal / Number(it.avg_month) : Infinity;
    if (s === "balDesc") arr.sort((a, b) => b[2].bal - a[2].bal);
    else if (s === "balAsc") arr.sort((a, b) => a[2].bal - b[2].bal);
    else if (s === "avgDesc") arr.sort((a, b) => (Number(b[1].avg_month) || 0) - (Number(a[1].avg_month) || 0));
    else if (s === "cover") arr.sort((a, b) => cover(a) - cover(b));
    else arr.sort((a, b) => (a[1].sort_order || 9e9) - (b[1].sort_order || 9e9));
    // Use public balances alone for the stock-only gauge. A bar scaled by ROP
    // would reveal the private reorder point even if its label were hidden.
    const positiveBalances = [...calc.values()].map(c => c.bal).filter(n => n > 0).sort((a, b) => a - b);
    const reference = positiveBalances[Math.floor((positiveBalances.length - 1) * .75)] || 1;
    const unit = 10 ** Math.floor(Math.log10(reference));
    const stockScale = [1, 2, 5, 10].map(n => n * unit).find(n => n >= reference) || reference;
    $("count").textContent = `แสดง ${fmt(arr.length)} จาก ${fmt(items.size)} รายการ`;
    const list = $("list");
    if (!items.size) { list.innerHTML = `<div class="state"><h2>ยังไม่มีข้อมูลสินค้า</h2><p>${canManageStock() ? "กดเพิ่มสินค้าใหม่ หรือนำเข้าข้อมูลตามคู่มือ" : "ยังไม่มีสินค้าที่แสดงได้"}</p></div>`; return; }
    if (!arr.length) { list.innerHTML = `<div class="state"><h2>ไม่พบรายการที่ตรงกับเงื่อนไข</h2><p>ลองลบคำค้นหา เปลี่ยนประเภท หรือยกเลิกตัวกรองด้านบน</p></div>`; return; }
    list.innerHTML = `<div class="stock-table-head"><span>สินค้า</span><span>รหัสสินค้า</span><span>${mode === "visitor" ? "ประเภท" : "ที่เก็บ"}</span><span>พอขาย</span><span>คงเหลือ</span></div>` + arr.slice(0, 300).map(([id, it, c]) => {
      const st = c.status ? `<span class="tag st-${c.status}">${statusLabel[c.status]}</span>` : "";
      let g = "";
      const rop = Number(it.rop) || 0;
      const avg = Number(it.avg_month) || 0, months = avg > 0 ? c.bal / avg : null;
      if (mode === "member" && rop && ["red", "amber", "ordered"].includes(c.status)) {
        const pct = Math.max(0, Math.min(100, months == null ? 0 : months / 3 * 100));
        const col = c.status === "red" ? "var(--red)" : c.status === "ordered" ? "var(--info)" : "var(--amber)";
        const o = onOrder.get(id), right = c.status === "ordered" && o ? `สั่งแล้ว รอของ ${fmt(o.remaining)} ชิ้น` : statusLabel[c.status];
        g = `<div class="gauge"><div class="track"><div class="fill" style="width:${pct}%;background:${col}"></div></div><div class="legend"><span>พอขายอีก ${months == null ? "–" : fmt(months)} เดือน</span><span>${right}</span></div></div>`;
      } else {
        const pct = Math.max(0, Math.min(1, c.bal / stockScale)) * 100;
        // These colors compare public balances with the public display scale,
        // never with the reorder point that visitors cannot read.
        const stockColor = pct <= 25 ? "var(--red)" : pct <= 60 ? "var(--amber)" : "var(--green)";
        const trackColor = c.bal <= 0 ? "var(--red-soft)" : "var(--track)";
        g = `<div class="gauge" aria-hidden="true"><div class="track" style="background:${trackColor}"><div class="fill" style="width:${pct}%;background:${stockColor}"></div></div><div class="legend"><span>0</span><span>สเกลคงเหลือ ${fmt(stockScale)}+</span></div></div>`;
      }
      const coverText = mode === "member" && months != null ? `พอขายอีก ${fmt(months)} เดือน` : "–";
      return `<button type="button" class="item${photoOf(it) ? " has-photo" : ""}" data-id="${esc(id)}">${photoTag(it, "in-list", 46)}<div class="model">${esc(itemName(it))}</div>
        <div class="qty"><b class="${c.bal < 0 ? "neg" : ""}">${fmt(c.bal)}</b><small>คงเหลือ</small></div>
        <div class="spec">${esc(it.model ? it.spec : "")}</div>
        <div class="table-cell code">${esc(it.code || "–")}</div><div class="table-cell location">${mode !== "visitor" ? esc(it.loc || "–") : esc(it.type || "–")}</div><div class="table-cell cover-cell">${esc(coverText)}</div>
        <div class="tags">${st}<span class="tag">${esc(it.type)}</span><span class="tag">${esc(it.dept)}</span>${mode !== "visitor" && it.loc ? `<span class="tag">ที่เก็บ ${esc(it.loc)}</span>` : ""}${it.code ? `<span class="tag">${esc(it.code)}</span>` : ""}</div>${mode === "member" && months != null && !g ? `<div class="cover-note">${esc(coverText)}</div>` : ""}${g}</button>`;
    }).join("") + (arr.length > 300 ? `<p class="count">แสดง 300 รายการแรก พิมพ์คำค้นหาเพื่อกรองให้แคบลง</p>` : "");
  }
  $("list").addEventListener("click", e => { const b = e.target.closest(".item"); if (b) openItem(b.dataset.id); });
  let st; $("q").addEventListener("input", () => { clearTimeout(st); st = setTimeout(renderList, 120); });
  ["fType", "fDept", "fSort", "fZero"].forEach(id => $(id).addEventListener("change", renderList));
  const setViewMode = table => { $("list").classList.toggle("table-mode", table); $("viewModeBtn").textContent = table ? "มุมมองการ์ด" : "มุมมองตาราง"; localStorage.setItem("sweeo-stock-view", table ? "table" : "cards"); };
  setViewMode(localStorage.getItem("sweeo-stock-view") !== "cards");
  $("viewModeBtn").onclick = () => setViewMode(!$("list").classList.contains("table-mode"));
  function toggleFilters(button, panel) { const open = !panel.classList.contains("open"); panel.classList.toggle("open", open); button.setAttribute("aria-expanded", String(open)); }
  $("stockFilterBtn").onclick = () => toggleFilters($("stockFilterBtn"), $("stockFilters"));
  $("logFilterBtn").onclick = () => toggleFilters($("logFilterBtn"), $("logFilters"));

  /* ---------- log view (staff) ---------- */
  function renderLog() {
    const months = [...new Set(entries.map(e => e.date && e.date.slice(0, 7)).filter(Boolean))].sort().reverse();
    const hasUndated = entries.some(e => !e.date);
    const cur = $("lMonth").value, touched = $("lMonth").dataset.touched;
    $("lMonth").innerHTML = `<option value="">ทุกเดือน</option>` + months.map(m => `<option value="${m}">${esc(thMonth(m))}</option>`).join("") + (hasUndated ? `<option value="__undated__">ไม่ระบุวันที่</option>` : "");
    $("lMonth").value = (!touched && months.length) ? months[0] : (months.includes(cur) || (hasUndated && cur === "__undated__") ? cur : "");
    fillSelect($("lDept"), [...new Set(entries.map(e => e.dept).filter(Boolean))].sort(), "ทุกแผนก");
    const m = $("lMonth").value, k = $("lKind").value, dp = $("lDept").value;
    const q = $("lq").value.trim().toLowerCase(), terms = q ? q.split(/\s+/) : [];
    const arr = entries.filter(e => (m === "__undated__" ? !e.date : (!m || (e.date && e.date.startsWith(m)))) && (!k || e.kind === k) && (!dp || e.dept === dp) &&
      (!terms.length || terms.every(w => [e.customer, entryEndCustomer(e), e.doc_no, e.dept, e.note, e.code, e.model, itemName(items.get(e.item_id))].join(" ").toLowerCase().includes(w))))
      .sort(newerFirst);
    let tin = 0, tout = 0; arr.forEach(e => e.kind === "in" ? tin += e.qty : tout += e.qty);
    $("lcount").textContent = `${fmt(arr.length)} รายการ  ส่งออกรวม ${fmt(tout)} ชิ้น  รับเข้ารวม ${fmt(tin)} ชิ้น`;
    if (!arr.length) { $("log").innerHTML = `<div class="state"><h2>ไม่มีรายการในช่วงนี้</h2><p>เปลี่ยนเดือนหรือตัวกรองด้านบน</p></div>`; return; }
    const groups = new Map();
    arr.slice(0, 500).forEach(e => {
      // Old sheet rows reuse a document number (or a ditto mark) for other customers and days: those are separate documents.
      const key = e.doc_no ? [e.doc_no, e.kind, e.date || "", customerKey(e.customer)].join("|") : `entry:${e.id}`;
      if (!groups.has(key)) groups.set(key, []); groups.get(key).push(e);
    });
    $("log").innerHTML = `<div class="log-groups">${[...groups.values()].map(group => {
      const first = group[0], total = group.reduce((sum, e) => sum + e.qty, 0);
      const title = first.doc_no || first.customer || (first.kind === "in" ? "รับเข้า" : "ส่งออก");
      return `<article class="log-card"><div class="log-card-head"><div><b>${esc(title)}</b><small>${first.date ? esc(thDate(first.date)) : "ไม่ระบุวันที่"} · ${esc(customerLabel(first.customer, entryEndCustomer(first)) || "–")} · ${esc(first.dept || "–")}</small></div><div class="log-card-total">${first.kind === "in" ? "+" : "−"}${fmt(total)}<small>${fmt(group.length)} รายการ</small></div></div>${group.map(e => { const it=items.get(e.item_id); return `<button type="button" class="row" data-eid="${esc(e.id)}"><div class="m">${esc(it ? itemName(it) : (e.model || e.code || "(ไม่ทราบรุ่น)"))}</div><div class="q ${e.kind}">${e.kind === "in" ? "+" : "−"}${fmt(e.qty)}</div><div class="s">${esc(recorderLabel(e.created_by,e.source))}</div></button>`; }).join("")}</article>`;
    }).join("")}</div>${arr.length > 500 ? `<p class="count">${esc(t("แสดง 500 รายการแรก เลือกเดือนหรือพิมพ์คำค้นหาเพื่อกรองให้แคบลง"))}</p>` : ""}`;
  }
  $("log").addEventListener("click", e => { const r = e.target.closest(".row"); if (r) openEntry(r.dataset.eid); });
  ["lMonth", "lKind", "lDept"].forEach(id => $(id).addEventListener("change", () => { if (id === "lMonth") $("lMonth").dataset.touched = "1"; renderLog(); }));
  let lt; $("lq").addEventListener("input", () => { clearTimeout(lt); lt = setTimeout(renderLog, 150); });

  function renderDashboard() {
    if (!dashboard || mode !== "member") {
      $("dashboardCards").innerHTML = '<div class="state"><h2>โหลดข้อมูลไม่สำเร็จ</h2></div>';
      $("dashboardReorder").innerHTML = ""; $("dashboardTop").innerHTML = "";
      return;
    }
    const reorder = (Array.isArray(dashboard.reorder_items) ? dashboard.reorder_items : []).filter(x => !onOrder.has(x.id));   // already ordered → "สั่งแล้ว รอของ"
    const waiting = prodEval.filter(l => l.open || l.status === "revised");
    const top = Array.isArray(dashboard.monthly_top_items) ? dashboard.monthly_top_items : [];
    const cards = [
      { icon: "!", label: "สินค้าที่ควรสั่งผลิต", value: reorder.length, tone: reorder.some(x => x.severity === "red") ? "danger" : "warning", action: "reorder" },
      { icon: "⏳", label: "สั่งแล้ว รอของ", value: prodEval.filter(l => l.open).length, suffix: "รายการ", tone: "neutral", action: "ordered" },
      { icon: "✓", label: "คำขอรออนุมัติ", value: dispatchRequests.filter(isWaitingForMe).length, tone: "brand", action: "pending", hidden: !["admin","owner","founder"].includes(currentRole) },
      (() => { const waitingInv = unresolvedInvoiceLines(), late = waitingInv.filter(l => invoiceAge(invoiceRequest(l)) > INVOICE_LATE_DAYS).length;
        return { icon: "INV", label: "รายการรอเปิด INV", value: dashboard.invoice_waiting_count == null ? null : waitingInv.length, tone: late ? "warning" : "neutral", note: late ? `เกิน ${INVOICE_LATE_DAYS} วัน ${fmt(late)} รายการ` : "", action: "invoices", hidden: dashboard.invoice_waiting_count == null }; })(),
      { icon: "↗", label: "ส่งออกสัปดาห์นี้", value: fmt(Number(dashboard.weekly_out_qty) || 0), suffix: "ชิ้น", tone: "success" }
    ].filter(x => !x.hidden);
    $("dashboardCards").innerHTML = cards.map(c => `<button class="dashboard-card ${c.tone}" type="button"${c.action ? ` data-dashboard-action="${c.action}"` : ""}><span class="dashboard-icon">${esc(c.icon)}</span><span><small>${esc(c.label)}</small><b>${esc(c.value)}${c.suffix ? ` <em>${esc(c.suffix)}</em>` : ""}</b>${c.note ? `<small class="dashboard-note">${esc(c.note)}</small>` : ""}</span></button>`).join("");
    $("dashboardPeriod").textContent = `ข้อมูล ณ ${thDate(dashboard.as_of)} · สัปดาห์เริ่ม ${thDate(dashboard.week_start)}`;
    $("dashboardMonth").textContent = dashboard.month_start ? thMonth(String(dashboard.month_start).slice(0, 7)) : "";
    $("dashboardReorder").innerHTML = reorder.length ? `<div class="dashboard-list">${reorder.slice(0, 12).map(x => `<button type="button" data-dashboard-item="${esc(x.id)}"><span class="stock-dot ${esc(x.severity)}"></span><span><b>${esc(x.model || x.code || x.spec || "(ไม่มีชื่อรุ่น)")}</b><small>${esc(x.code || "–")}</small></span><span class="dashboard-qty"><b>${fmt(Number(x.balance))}</b><small>จุดสั่ง ${fmt(Number(x.rop))}</small></span></button>`).join("")}</div>${reorder.length > 12 ? `<p class="dashboard-more">และอีก ${fmt(reorder.length - 12)} รายการ</p>` : ""}` : '<div class="dashboard-empty">ไม่มีสินค้าที่ถึงจุดสั่งผลิต</div>';
    renderProductionOrders(waiting);
    $("dashboardTop").innerHTML = top.length ? `<ol class="dashboard-ranking">${top.map(x => `<li><span><b>${esc(x.model || x.code || "(ไม่มีชื่อรุ่น)")}</b><small>${esc(x.code || "–")}</small></span><strong>${fmt(Number(x.qty))} <small>ชิ้น</small></strong></li>`).join("")}</ol>` : '<div class="dashboard-empty">ยังไม่มีรายการส่งออกเดือนนี้</div>';
  }

  function setTab(which) {
    $("tabDashboard").setAttribute("aria-selected", String(which === "dashboard"));
    $("tabStock").setAttribute("aria-selected", String(which === "stock"));
    $("tabLog").setAttribute("aria-selected", String(which === "log"));
    $("tabAudit").setAttribute("aria-selected", String(which === "audit"));
    $("tabChanges").setAttribute("aria-selected", String(which === "changes"));
    $("tabPending").setAttribute("aria-selected", String(which === "pending")); $("tabMine").setAttribute("aria-selected", String(which === "mine"));
    $("tabDeliveryNotes").setAttribute("aria-selected", String(which === "deliveryNotes"));
    $("tabInvoices").setAttribute("aria-selected", String(which === "invoices"));
    $("tabPrices").setAttribute("aria-selected", String(which === "prices")); $("viewPrices").hidden = which !== "prices";
    $("tabValue").setAttribute("aria-selected", String(which === "value")); $("viewValue").hidden = which !== "value";
    $("tabCount").setAttribute("aria-selected", String(which === "count")); $("viewCount").hidden = which !== "count";
    $("viewDashboard").hidden = which !== "dashboard"; $("viewStock").hidden = which !== "stock"; $("viewLog").hidden = which !== "log"; $("viewAudit").hidden = which !== "audit"; $("viewChanges").hidden = which !== "changes"; $("viewPending").hidden = which !== "pending"; $("viewMine").hidden = which !== "mine"; $("viewDeliveryNotes").hidden = which !== "deliveryNotes"; $("viewInvoices").hidden = which !== "invoices";
    $("tabWarehouse").setAttribute("aria-selected", String(which === "warehouse")); $("viewWarehouse").hidden = which !== "warehouse";
    const strip = $("tabs"), now = strip.querySelector('[aria-selected="true"]');   // phones: keep the open tab in sight
    if (now && strip.scrollWidth > strip.clientWidth) strip.scrollLeft = now.offsetLeft - strip.offsetLeft - (strip.clientWidth - now.offsetWidth) / 2;
    if (which === "warehouse") WH.open();
    if (which === "dashboard") renderDashboard();
    if (which === "log") renderLog();
    if (which === "audit") renderAudit();
    if (which === "changes") renderChangeLog();
    if (which === "pending" || which === "mine") renderDispatchRequests(which);
    if (which === "deliveryNotes") renderDeliveryNotes();
    if (which === "invoices") renderInvoices();
    if (which === "prices") openPrices();
    if (which === "value") renderStockValue();
    if (which === "count") renderCount();
  }
  $("tabDashboard").onclick = () => setTab("dashboard");
  $("tabStock").onclick = () => setTab("stock"); $("tabLog").onclick = () => setTab("log"); $("tabAudit").onclick = () => { if (canManageStock()) setTab("audit"); };
  $("tabChanges").onclick = () => { if (canManageUsers()) setTab("changes"); };
  $("tabPending").onclick = () => setTab("pending"); $("tabMine").onclick = () => setTab("mine");
  $("tabDeliveryNotes").onclick = () => { if (dispatchView.canSeeDeliveryNotes(currentRole)) setTab("deliveryNotes"); };
  $("tabInvoices").onclick = () => { if (canManageInvoices()) setTab("invoices"); };
  $("tabPrices").onclick = () => { if (priceView.canSeePrices(currentRole)) setTab("prices"); };
  $("tabValue").onclick = () => { if (priceView.canSeePrices(currentRole)) setTab("value"); };
  $("tabWarehouse").onclick = () => { if (mode === "member") setTab("warehouse"); };
  const WH = window.SWEEO_WAREHOUSE.mount({ client: () => sb, $, esc, fmt, t, toast, dbErr, openDlg, openItem, fetchAll: build => fetchAllResult(build), items: () => items, balance: id => calc.get(id)?.bal || 0, name: itemName, photo: photoTag, role: () => currentRole, staff: id => staffNames[id] || "", when: at => thDate(String(at).slice(0, 10)) });
  $("tabCount").onclick = () => { if (SC.canCount(currentRole)) setTab("count"); };

  /* ---------- stock value at cost (founder/owner only; enforced by RLS) ---------- */
  const baht = n => Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 0 });
  const baht2 = n => Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  function demandNote(it) {
    if (!it.demand) return it.avg_month != null ? ` <small class="muted">(ตั้งเอง)</small>` : "";
    const d = it.demand, undated = Number(d.undated_qty) > 0 ? " รวมรายการที่ไม่มีวันที่" : "";
    return ` <small class="muted">(คำนวณจาก ${fmt(d.months)} เดือนล่าสุด${undated}; จุดสั่งผลิต = ขายเฉลี่ย × 2 เดือน + ค่าเผื่อ)</small>`;
  }
  function itemCostLine(id, bal) {
    const cost = priceView.canSeePrices(currentRole) && itemCosts.find(x => x.item_id === id);
    if (!cost) return "";
    const unit = Number(cost.unit_cost) || 0;
    return `<dt>ต้นทุนต่อชิ้น</dt><dd>${baht2(unit)} บาท <small class="muted">(${esc(thDate(String(cost.as_of).slice(0, 10)))})</small></dd><dt>มูลค่าคงเหลือ</dt><dd>${baht(unit * Math.max(bal, 0))} บาท</dd>${cost.note ? `<dt>หมายเหตุต้นทุน</dt><dd data-no-translate>${esc(cost.note)}</dd>` : ""}`;
  }
  function renderStockValue() {
    if (!priceView.canSeePrices(currentRole)) return;
    const s = valueView.summarize([...items.values()], id => calc.get(id)?.bal || 0, itemCosts);
    if (!itemCosts.length) { $("valueSource").textContent = ""; $("valueCards").innerHTML = ""; $("valueDepts").innerHTML = ""; $("valueList").innerHTML = `<div class="state"><p>${esc(t("ยังไม่มีข้อมูลต้นทุน"))}</p></div>`; $("valueMissingBox").hidden = true; return; }
    $("valueSource").textContent = t(`ต้นทุนต่อชิ้นจากรายงานอายุสินค้า ${s.asOf ? thDate(s.asOf) : ""} · ยอดคงเหลือจากแอพ ณ ตอนนี้`);
    const pct = s.total ? Math.round(s.slow / s.total * 100) : 0;
    $("valueCards").innerHTML = `<div class="value-card"><small>${esc(t("มูลค่ารวม (บาท)"))}</small><b>${baht(s.total)}</b><span>${esc(t(`${fmt(s.rows.length)} รุ่นที่มีต้นทุน`))}</span></div>
      <div class="value-card warn"><small>${esc(t(`ของค้าง (พอขายเกิน ${valueView.SLOW_MONTHS} เดือน หรือไม่มียอดขายเฉลี่ย)`))}</small><b>${baht(s.slow)}</b><span>${pct}% ${esc(t("ของมูลค่ารวม"))}</span></div>
      <div class="value-card"><small>${esc(t("ยังไม่มีต้นทุน"))}</small><b>${fmt(s.missing.length)}</b><span>${esc(t("รุ่นที่มียอดคงเหลือ"))}</span></div>`;
    $("valueDepts").innerHTML = s.byDept.map(([d, v]) => `<span class="value-dept"><b data-no-translate>${esc(d)}</b> ${baht(v)}</span>`).join("");
    const rows = valueView.filterRows(s.rows, { query: $("valueQuery").value, sort: $("valueSort").value });
    $("valueCount").textContent = t(`แสดง ${rows.length} รายการ`);
    $("valueList").innerHTML = rows.length ? `<div class="value-table">${rows.slice(0, 400).map(r => `<button type="button" class="value-row${r.slow ? " slow" : ""}" data-value-item="${esc(r.item.id)}">
      <span class="value-name" data-no-translate><b>${esc(r.item.model || r.item.code || "–")}</b><small>${esc([r.item.code, r.item.dept].filter(Boolean).join(" · "))}</small></span>
      <span class="value-cell"><small>${esc(t("คงเหลือ"))}</small>${fmt(r.bal)}</span>
      <span class="value-cell"><small>${esc(t("ทุน/ชิ้น"))}</small>${baht2(r.unit)}</span>
      <span class="value-cell strong"><small>${esc(t("มูลค่า"))}</small>${baht(r.value)}</span>
      <span class="value-cell"><small>${esc(t("พอขาย"))}</small>${r.cover === null ? esc(t("ไม่มียอดขาย")) : esc(t(`${fmt(Math.round(r.cover))} เดือน`))}</span></button>`).join("")}</div>` : `<div class="state"><p>${esc(t("ไม่พบรายการ"))}</p></div>`;
    $("valueMissingBox").hidden = !s.missing.length;
    $("valueMissingTitle").textContent = t(`รุ่นที่ยังไม่มีต้นทุน (${s.missing.length})`);
    $("valueMissing").innerHTML = s.missing.sort((a, b) => b.bal - a.bal).map(m => `<div class="value-miss" data-no-translate>${esc(m.item.model || m.item.code || "–")} <small>${esc(m.item.dept || "")} · ${fmt(m.bal)}</small></div>`).join("");
  }
  $("valueQuery").addEventListener("input", renderStockValue);
  $("valueSort").addEventListener("change", renderStockValue);
  $("valueList").addEventListener("click", e => { const b = e.target.closest("[data-value-item]"); if (b) openItem(b.dataset.valueItem); });

  /* ---------- stock count rounds (migration 41) ---------- */
  // Stock is locked by the database while a round is open; this view only collects counts and confirms them.
  async function loadStockCount(signal) {
    if (!SC.canCount(currentRole)) { stockCount = null; stockCountLines = []; stockCountHistory = []; return; }
    const rounds = await withSignal(sb.from("stock_counts").select("*").order("opened_at", { ascending: false }).limit(30), signal);
    if (rounds.error) { stockCount = null; stockCountLines = []; stockCountHistory = []; return; }   // before migration 41
    stockCount = (rounds.data || []).find(r => r.status === "open") || null;
    stockCountHistory = (rounds.data || []).filter(r => r.status !== "open");
    // Count lists (migration 44), e.g. the ERP count tags: the round then counts only those items.
    const lists = await withSignal(sb.from("stock_count_lists").select("id,name,source,created_at,stock_count_list_items(count)").order("created_at", { ascending: false }), signal);
    stockCountLists = lists.error ? [] : (lists.data || []).map(l => ({ ...l, itemCount: Number(l.stock_count_list_items?.[0]?.count) || 0 }));
    stockCountListItems = stockCount?.list_id ? await loadCountListItems(stockCount.list_id, signal) : [];
    if (!stockCount) { stockCountLines = []; return; }
    const lines = await fetchAll(() => sb.from("stock_count_lines").select("*").eq("count_id", stockCount.id).order("item_id"), signal);
    stockCountLines = lines.map(l => ({ ...l, counted_qty: Number(l.counted_qty) }));
  }
  async function loadCountListItems(listId, signal) {
    try { return await fetchAll(() => sb.from("stock_count_list_items").select("*").eq("list_id", listId).order("sort_order"), signal); }
    catch (_) { return []; }
  }
  function scheduleCountLoad() {
    clearTimeout(countLoadTimer);
    countLoadTimer = setTimeout(async () => {
      const wasOpen = stockCount?.id;
      try { await loadStockCount(); } catch (_) { return; }
      if (wasOpen && !stockCount) {   // round closed (maybe on another device): say who closed it, then reload balances
        const msg = SC.closedNotice(stockCountHistory.find(r => r.id === wasOpen), id => staffNames[id], session?.user?.id);
        if (msg) { $("countClosedNote").textContent = t(msg); $("countClosedNote").hidden = false; toast(t(msg), 8000); }
        reload(); return;
      }
      renderCountBanner(); if (!$("viewCount").hidden) renderCountSafe();
    }, 500);
  }
  function renderCountBanner() {
    const b = $("countBanner");
    b.hidden = !stockCount;
    $("actions").hidden = !canRecord() || !!stockCount;   // stock-in/dispatch are locked during a count
    if (stockCount) b.textContent = t(`กำลังตรวจนับสต๊อก (${stockCount.title}) งดรับเข้า เบิกจ่าย และรับคืนชั่วคราว จนกว่าจะยืนยันหรือยกเลิกรอบนับ`);
  }
  $("countBanner").addEventListener("click", () => { if (SC.canCount(currentRole)) setTab("count"); });
  // A round opened on a list counts only its items, in the list's order (ERP tag order), each with its ERP quantity and tags.
  const countItems = (listRows = stockCount?.list_id ? stockCountListItems : null) => listRows && listRows.length
    ? [...listRows].sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0)).filter(l => items.has(l.item_id))
        .map(l => ({ ...items.get(l.item_id), erp_code: l.erp_code, erp_qty: l.erp_qty == null ? null : Number(l.erp_qty), erp_tags: l.erp_tags }))
    : [...items.values()].sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0) || String(a.id).localeCompare(String(b.id)));
  const countBal = id => items.get(id)?.count_bal ?? calc.get(id)?.bal ?? 0;   // counters get the balance from stock_count_items()
  // Selected departments that still exist; empty = every department.
  const activeCountDepts = () => { const have = new Set(SC.deptList(countItems()).map(d => d.dept)); return countDepts.filter(d => have.has(d)); };
  // scoped: only the selected departments (cards, list, CSV). The confirm dialog uses every department, because confirming adjusts every counted item.
  const countSummary = (scoped = false) => { const d = scoped ? activeCountDepts() : []; return SC.summarize(countItems().filter(it => SC.inDepts(it, d)), countBal, stockCountLines); };
  function renderCountDepts() {
    const sel = activeCountDepts(), list = SC.deptList(countItems());
    $("countDepts").hidden = list.length < 2;
    $("countDepts").innerHTML = [["", t("ทุกแผนก"), !sel.length], ...list.map(d => [d.dept, d.dept, sel.includes(d.dept)])]
      .map(([value, label, on]) => `<button type="button" class="chip${on ? " active" : ""}" data-count-dept="${esc(value)}" aria-pressed="${on}"${value ? " data-no-translate" : ""}>${esc(label)}</button>`).join("");
  }
  const countWho = l => l ? `${staffNames[l.counted_by] ? staffNames[l.counted_by] + " " : ""}${new Date(l.counted_at).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}` : t("ยังไม่นับ");
  const signed = n => (n > 0 ? "+" : "") + fmt(n);
  function renderCountSafe() {
    if ($("countList").contains(document.activeElement)) { countRenderPending = true; renderCountCards(); return; }
    renderCount();
  }
  function renderCountCards() {
    if (!stockCount) return;
    const s = countSummary(true);
    $("countCards").innerHTML = `<div class="value-card"><small>${esc(t("นับแล้ว"))}</small><b>${fmt(s.counted)} / ${fmt(s.total)}</b><span>${esc(t(`ยังไม่นับ ${fmt(s.todo)} รายการ`))}</span></div>` +
      `<div class="value-card${s.diffItems ? " warn" : ""}"><small>${esc(t("ไม่ตรงระบบ"))}</small><b>${fmt(s.diffItems)}</b><span>${esc(t(`เพิ่ม ${fmt(s.plus)} / ลด ${fmt(s.minus)} ชิ้น`))}</span></div>` + (stockCount.list_id ? `<div class="value-card${s.erpMismatch ? " warn" : ""}"><small>${esc(t("ERP ไม่ตรงแอป"))}</small><b>${fmt(s.erpMismatch)}</b><span>${esc(t("ควรนับให้ละเอียด"))}</span></div>` : "");
    return s;
  }
  function renderCount() {
    if (!SC.canCount(currentRole)) return;
    countRenderPending = false;
    const manager = SC.canManage(currentRole), confirmer = SC.canConfirm(currentRole), open = stockCount;
    $("countOpenBox").hidden = !!open || !manager;
    $("countNone").hidden = !!open || manager;
    $("countActive").hidden = !open;
    $("countCsvBtn").hidden = !open || !manager;
    $("countConfirmBar").hidden = !open || !confirmer;
    if (open && confirmer) { const cs = countSummary(); $("countApplySummary").textContent = cs.counted ? applyCountText(cs) + " · " + t("กดค้างไว้ 1.5 วินาทีเพื่อยืนยัน") : t("ยังไม่มีผลนับ"); }
    $("countConfirmNote").hidden = !open || confirmer;
    if (open) $("countClosedNote").hidden = true;
    renderCountHistory();
    if (!open) {
      $("countSource").textContent = ""; if (!$("countDate").value) $("countDate").value = today();
      const keep = $("countScope").value;
      $("countScope").innerHTML = `<option value="">${esc(t(`สินค้าทั้งหมดในแอป (${fmt(items.size)} รายการ)`))}</option>` + stockCountLists.map(l => `<option value="${esc(l.id)}">${esc(l.name)} (${esc(t(`${fmt(l.itemCount)} รายการ`))})</option>`).join("");
      $("countScope").value = stockCountLists.some(l => l.id === keep) ? keep : stockCountLists[0]?.id || "";
      return;
    }
    const list = stockCountLists.find(l => l.id === open.list_id);
    $("countSource").textContent = t(`${open.title} · วันที่นับ ${thDate(open.count_date)} · เปิดโดย ${staffNames[open.opened_by] || "–"}`) + (open.list_id ? " · " + t(`นับตามรายการ ${list?.name || "ที่กำหนด"}`) : "");
    renderCountDepts();
    const s = renderCountCards();
    if (!open.list_id && countFilter === "erpdiff") countFilter = "all";
    document.querySelectorAll("[data-count-erp]").forEach(b => { b.hidden = !open.list_id; });
    document.querySelectorAll("[data-count-filter]").forEach(b => { b.setAttribute("aria-pressed", String(b.dataset.countFilter === countFilter)); b.classList.toggle("active", b.dataset.countFilter === countFilter); });
    const rows = SC.filterRows(s.rows, { query: $("countQuery").value, filter: countFilter });
    $("countCount").textContent = t(`แสดง ${fmt(rows.length)} รายการ`);
    $("countList").innerHTML = rows.length ? `<div class="count-table">${rows.slice(0, 300).map(r => `<div class="count-row${r.line ? " done" : ""}${r.line && r.diff ? " off" : ""}" data-count-row="${esc(r.item.id)}">
      <span class="value-name" data-no-translate><b>${esc(r.item.model || r.item.code || "–")}</b><small>${esc([r.item.code, r.item.loc, r.item.dept].filter(Boolean).join(" · "))}</small>${r.item.erp_qty != null ? `<small class="count-erp${r.erpDiff ? " off" : ""}">ERP ${fmt(r.item.erp_qty)}${r.erpDiff ? ` · ${esc(t(`ต่างจากแอป ${signed(r.erpDiff)}`))}` : ` · ${esc(t("ตรงกับแอป"))}`}${r.item.erp_tags ? ` · ${esc(t("ใบนับ"))} ${esc(r.item.erp_tags)}` : ""}</small>` : ""}</span>
      <span class="value-cell"><small>${esc(t("ในระบบ"))}</small>${fmt(r.bal)}</span>
      <button class="count-match${r.line && r.diff === 0 ? " on" : ""}" type="button" data-count-match="${esc(r.item.id)}" aria-pressed="${r.line && r.diff === 0}"${SC.matchQty(r.bal) === null ? " disabled" : ""} aria-label="${esc(t("ตรงกับระบบ"))} ${esc(r.item.model || r.item.code || "")}">✓ ${esc(t("ตรง"))}</button>
      <label class="count-input"><small>${esc(t("นับได้"))}</small><input type="text" inputmode="numeric" autocomplete="off" enterkeyhint="next" data-count-qty="${esc(r.item.id)}" value="${r.counted ?? ""}" aria-label="${esc(t("จำนวนที่นับได้"))} ${esc(r.item.model || r.item.code || "")}"></label>
      <span class="value-cell strong" data-count-diff><small>${esc(t("ส่วนต่าง"))}</small>${r.line ? signed(r.diff) : "–"}</span>
      <small class="count-status" data-count-status>${esc(countWho(r.line))}</small></div>`).join("")}</div>${rows.length > 300 ? `<p class="count">${esc(t("แสดง 300 รายการแรก พิมพ์คำค้นหาเพื่อกรองให้แคบลง"))}</p>` : ""}`
      : `<div class="state"><p>${esc(t("ไม่พบรายการ"))}</p></div>`;
  }
  function renderCountHistory() {
    const box = $("countHistoryBox"), list = stockCountHistory.slice(0, 20);
    box.hidden = !list.length;
    $("countHistory").innerHTML = list.map(r => `<div class="count-history-row"><span><b data-no-translate>${esc(r.title)}</b><small>${esc(thDate(r.count_date))} · ${esc(r.status === "applied" ? t(`ปรับยอดแล้ว ${fmt(r.adjusted_items || 0)} รายการ`) : t("ยกเลิก"))} · ${esc(staffNames[r.closed_by] || "–")}</small></span>${SC.canManage(currentRole) ? `<button class="btn sm" type="button" data-count-csv="${esc(r.id)}">CSV</button>` : ""}</div>`).join("");
  }
  async function saveCountInput(input) {
    if (!stockCount) return;
    const id = input.dataset.countQty, row = input.closest("[data-count-row]"), status = row?.querySelector("[data-count-status]");
    const q = SC.parseQty(input.value), line = stockCountLines.find(l => l.item_id === id);
    if (q === undefined) { input.setAttribute("aria-invalid", "true"); if (status) status.textContent = t("ใส่จำนวนเต็ม 0 ขึ้นไป"); return; }
    input.removeAttribute("aria-invalid");
    if (q === (line ? line.counted_qty : null)) return;
    if (status) status.textContent = t("กำลังบันทึก…");
    const { error } = await sb.rpc("set_stock_count_line", { p_count: stockCount.id, p_item: id, p_qty: q, p_note: "" });
    if (error) { if (status) status.textContent = dbErr(error); input.setAttribute("aria-invalid", "true"); return; }
    stockCountLines = stockCountLines.filter(l => l.item_id !== id);
    const saved = q === null ? null : { count_id: stockCount.id, item_id: id, counted_qty: q, counted_by: session.user.id, counted_at: new Date().toISOString(), system_qty: null };
    if (saved) stockCountLines.push(saved);
    if (row) {
      row.classList.toggle("done", !!saved);
      const bal = countBal(id), diffCell = row.querySelector("[data-count-diff]"), match = row.querySelector("[data-count-match]");
      row.classList.toggle("off", !!saved && q !== bal);
      if (match) { match.classList.toggle("on", !!saved && q === bal); match.setAttribute("aria-pressed", String(!!saved && q === bal)); }
      if (diffCell) diffCell.lastChild.textContent = saved ? signed(q - bal) : "–";
      if (status) status.textContent = countWho(saved);
    }
    renderCountCards();
  }
  $("countList").addEventListener("click", e => {
    const b = e.target.closest("[data-count-match]"); if (!b || b.disabled) return;
    const input = $("countList").querySelector(`[data-count-qty="${CSS.escape(b.dataset.countMatch)}"]`);
    const q = SC.matchQty(countBal(b.dataset.countMatch)); if (!input || q === null) return;
    input.value = String(q); saveCountInput(input);
  });
  $("countList").addEventListener("change", e => { const i = e.target.closest("[data-count-qty]"); if (i) saveCountInput(i); });
  $("countList").addEventListener("keydown", e => {
    const i = e.target.closest("[data-count-qty]"); if (!i || e.key !== "Enter") return;
    e.preventDefault();
    const all = [...$("countList").querySelectorAll("[data-count-qty]")], next = all[all.indexOf(i) + 1];
    if (next) next.focus(); else i.blur();
  });
  $("countList").addEventListener("focusout", () => setTimeout(() => { if (countRenderPending && !$("countList").contains(document.activeElement)) renderCount(); }, 0));
  $("countQuery").addEventListener("input", renderCount);
  $("countFilters").addEventListener("click", e => { const b = e.target.closest("[data-count-filter]"); if (!b) return; countFilter = b.dataset.countFilter; renderCount(); });
  $("countDepts").addEventListener("click", e => {
    const b = e.target.closest("[data-count-dept]"); if (!b) return;
    const d = b.dataset.countDept, sel = activeCountDepts();
    countDepts = !d ? [] : sel.includes(d) ? sel.filter(x => x !== d) : [...sel, d];
    try { localStorage.setItem("sweeo-count-depts", JSON.stringify(countDepts)); } catch (_) {}
    renderCount();
  });
  $("countOpenBtn").onclick = async () => {
    if (!SC.canManage(currentRole)) return;
    $("countOpenMsg").textContent = "";
    if (!confirm(t("เปิดรอบนับตอนนี้? ระหว่างนับจะรับเข้า เบิกจ่าย และรับคืนไม่ได้ (รวมใน LINE) จนกว่าจะยืนยันหรือยกเลิกรอบนับ"))) return;
    $("countOpenBtn").disabled = true;
    const { error } = await sb.rpc("open_stock_count", { p_title: $("countTitle").value.trim(), p_date: $("countDate").value || null, p_list: $("countScope").value || null });
    $("countOpenBtn").disabled = false;
    if (error) { $("countOpenMsg").textContent = dbErr(error); return; }
    $("countTitle").value = ""; toast(t("เปิดรอบนับแล้ว"));
    await loadStockCount(); renderCountBanner(); renderCount();
  };
  // Confirming or cancelling a round is final for everyone, so both buttons need a 1.5 s hold (keyboard: confirm dialog).
  const applyCountText = s => t(`ยืนยันปรับยอด ${fmt(s.diffItems)} รายการที่ไม่ตรงระบบ (เพิ่ม ${fmt(s.plus)} / ลด ${fmt(s.minus)} ชิ้น) จากที่นับแล้ว ${fmt(s.counted)} รายการ; อีก ${fmt(s.todo)} รายการที่ยังไม่นับจะคงยอดเดิม แล้วปิดรอบนับ`);
  async function applyCount() {
    if (!stockCount || !SC.canConfirm(currentRole)) return;
    $("countMsg").textContent = "";
    const s = countSummary();
    if (!s.counted) { $("countMsg").textContent = t("ยังไม่มีผลนับ"); return; }
    $("countApplyBtn").disabled = true;
    const { data, error } = await sb.rpc("apply_stock_count", { p_count: stockCount.id });
    $("countApplyBtn").disabled = false;
    if (error) { $("countMsg").textContent = dbErr(error); return; }
    toast(t(`ปรับยอดแล้ว ${fmt(Number(data?.adjusted) || 0)} รายการ ปิดรอบนับแล้ว`));
    stockCount = null; reload();
  }
  async function cancelCount() {
    if (!stockCount || !SC.canConfirm(currentRole)) return;
    $("countCancelBtn").disabled = true;
    const { error } = await sb.rpc("cancel_stock_count", { p_count: stockCount.id });
    $("countCancelBtn").disabled = false;
    if (error) { $("countMsg").textContent = dbErr(error); return; }
    toast(t("ยกเลิกรอบนับแล้ว")); await loadStockCount(); renderCountBanner(); renderCount();
  }
  UX.holdToConfirm($("countApplyBtn"), { onConfirm: applyCount, keyboardConfirm: () => applyCountText(countSummary()), hint: t("กดค้างไว้ 1.5 วินาทีเพื่อยืนยัน") });
  UX.holdToConfirm($("countCancelBtn"), { onConfirm: cancelCount, keyboardConfirm: () => t("ยกเลิกรอบนับ? ผลนับที่กรอกไว้จะไม่ถูกนำไปปรับยอด และระบบจะกลับมารับเข้า/เบิกได้ตามปกติ"), hint: t("กดค้างไว้ 1.5 วินาทีเพื่อยืนยัน") });
  async function downloadCountCsv(round, lines, depts = []) {
    const listRows = !round.list_id ? null : round.id === stockCount?.id ? stockCountListItems : await loadCountListItems(round.list_id);
    const csv = SC.toCsv(SC.summarize(countItems(listRows).filter(it => SC.inDepts(it, depts)), countBal, lines).rows, id => staffNames[id] || "");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `stock-count-${String(round.count_date).slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  $("countCsvBtn").onclick = () => { if (stockCount) downloadCountCsv(stockCount, stockCountLines, activeCountDepts()); };
  $("countHistory").addEventListener("click", async e => {
    const b = e.target.closest("[data-count-csv]"); if (!b) return;
    const round = stockCountHistory.find(r => r.id === b.dataset.countCsv); if (!round) return;
    try { const lines = await fetchAll(() => sb.from("stock_count_lines").select("*").eq("count_id", round.id).order("item_id")); downloadCountCsv(round, lines); }
    catch (err) { toast(dbErr(err)); }
  });

  /* ---------- price list (founder/owner only; enforced by RLS) ---------- */
  async function openPrices() {
    if (priceRows) return renderPrices();
    if (priceLoading) return;
    priceLoading = true;
    $("priceList").innerHTML = `<div class="skeleton"></div><div class="skeleton"></div>`;
    const role = currentRole;
    const { data, error } = await sb.from("price_list").select("*").order("sort_order");
    priceLoading = false;
    if (role !== currentRole || !priceView.canSeePrices(currentRole)) return;
    if (error) { $("priceList").innerHTML = `<div class="state"><p>${esc(t("โหลดราคาไม่สำเร็จ ลองใหม่"))}</p></div>`; return; }
    priceRows = data || [];
    renderPrices();
  }
  function renderPrices() {
    if (!priceRows) return;
    const cats = priceView.categories(priceRows);
    $("priceChips").innerHTML = [["", t("ทั้งหมด")], ...cats.map(c => [c, c])]
      .map(([value, label]) => `<button type="button" data-no-translate class="chip${value === priceCategory ? " active" : ""}" data-price-cat="${esc(value)}" aria-pressed="${value === priceCategory}">${esc(label)}</button>`).join("");
    const rows = priceView.filterPrices(priceRows, { query: $("priceQuery").value, category: priceCategory });
    $("priceCount").textContent = t(`แสดง ${rows.length} รายการ`);
    if (!rows.length) { $("priceList").innerHTML = `<div class="state"><p>${esc(t("ไม่พบรายการ"))}</p></div>`; return; }
    const m = priceView.money;
    const modeRetail = priceMode === "retail";
    document.querySelectorAll("#priceMode [data-price-mode]").forEach(b => { const on = b.dataset.priceMode === priceMode; b.classList.toggle("active", on); b.setAttribute("aria-pressed", String(on)); });
    const ex = t("ไม่รวม VAT"), inc = t("รวม VAT"), t1 = t("1–2 ลัง"), t2 = t("3 ลังขึ้นไป"), dl = t("ราคาร้านค้า (Dealer)");
    const cell = (cls, label, value) => `<span class="price-cell ${cls}"><small>${esc(label)}</small>${m(value)}</span>`;
    const head = modeRetail
      ? `<div class="price-row price-row-head retail"><span>${esc(t("ชื่อสินค้า"))}</span><span>${esc(t("วัตต์"))}</span><span>${esc(t("บรรจุ/ลัง"))}</span><span>${esc(t("ราคาตั้ง"))}</span><span>${esc(t1)} ${esc(ex)}</span><span>${esc(t1)} ${esc(inc)}</span><span>${esc(t2)} ${esc(ex)}</span><span>${esc(t2)} ${esc(inc)}</span></div>`
      : `<div class="price-row price-row-head"><span>${esc(t("ชื่อสินค้า"))}</span><span>${esc(t("วัตต์"))}</span><span>${esc(t("บรรจุ/ลัง"))}</span><span>${esc(dl)} ${esc(ex)}</span><span>${esc(dl)} ${esc(inc)}</span><span>Project ${esc(ex)}</span><span>Project ${esc(inc)}</span></div>`;
    $("priceList").innerHTML = `<div class="price-table">${head}${rows.map(r => `<div class="price-row${modeRetail ? " retail" : ""}">
      <div class="price-name" data-no-translate><b>${esc(r.commercial_name)}</b>${r.project_name ? `<small>Project: ${esc(r.project_name)}</small>` : ""}${r.note ? `<small>${esc(r.note)}</small>` : ""}</div>
      <span class="price-watt" data-no-translate>${esc(r.watt || "-")}</span>
      <span class="price-pack" data-no-translate>${esc(modeRetail ? priceView.retailPackLabel(r) : priceView.packLabel(r))}</span>
      ${modeRetail
        ? `${cell("ls", t("ราคาตั้ง"), r.retail_list_price)}${cell("t1", `${t1} ${ex}`, r.retail_t1_ex_vat)}${cell("t1", `${t1} ${inc}`, r.retail_t1_in_vat)}${cell("t2", `${t2} ${ex}`, r.retail_t2_ex_vat)}${cell("t2", `${t2} ${inc}`, r.retail_t2_in_vat)}`
        : `${cell("tp", `${dl} ${ex}`, r.triplep_ex_vat)}${cell("tp", `${dl} ${inc}`, r.triplep_in_vat)}${cell("pj", `Project ${ex}`, r.project_ex_vat)}${cell("pj", `Project ${inc}`, r.project_in_vat)}`}
    </div>`).join("")}</div>`;
  }
  $("priceMode").addEventListener("click", e => { const b = e.target.closest("[data-price-mode]"); if (!b) return; priceMode = b.dataset.priceMode; renderPrices(); });
  $("priceQuery").addEventListener("input", renderPrices);
  $("priceChips").addEventListener("click", e => { const b = e.target.closest("[data-price-cat]"); if (!b) return; priceCategory = b.dataset.priceCat; renderPrices(); });
  $("dashboardRefresh").onclick = () => manualRefresh($("dashboardRefresh"));
  $("dashboardReorderLink").onclick = () => { statusFilter = "red"; setTab("stock"); renderAlerts(); renderList(); };
  $("viewDashboard").addEventListener("click", e => {
    const action = e.target.closest("[data-dashboard-action]")?.dataset.dashboardAction;
    const item = e.target.closest("[data-dashboard-item]")?.dataset.dashboardItem;
    if (item) { setTab("stock"); openItem(item); return; }
    if (action === "reorder") { statusFilter = "red"; setTab("stock"); renderAlerts(); renderList(); }
    if (action === "ordered") { statusFilter = "ordered"; setTab("stock"); renderAlerts(); renderList(); }
    if (action === "pending" && ["admin","owner","founder"].includes(currentRole)) setTab("pending");
    if (action === "invoices" && canManageInvoices()) setTab("invoices");
  });

  /* ---------- production orders "สั่งแล้ว รอของ" (migration 43) ---------- */
  const poStatusLabel = { waiting: "รอของ", partial: "รับแล้วบางส่วน", revised: "เกิน 6 เดือน ยังไม่ได้รับ", received: "รับครบแล้ว", closed: "ปิดแล้ว" };
  function renderProductionOrders(waiting) {
    const manage = PO.canManage(currentRole);
    $("poAddBtn").hidden = !manage;
    const lots = new Map();
    waiting.forEach(l => { if (!lots.has(l.order.id)) lots.set(l.order.id, { order: l.order, lines: [] }); lots.get(l.order.id).lines.push(l); });
    const groups = [...lots.values()].sort((a, b) => String(b.order.order_date).localeCompare(String(a.order.order_date)));
    $("dashboardOrders").innerHTML = groups.length ? groups.map(g => `<div class="po-lot"><div class="po-lot-head"><b data-no-translate>${esc(g.order.lot)}</b><small>${esc(t(`สั่งเมื่อ ${thDate(g.order.order_date)} · รอมาแล้ว ${fmt(g.lines[0].days)} วัน`))}</small></div>
      ${g.lines.map(l => { const it = l.item_id ? items.get(l.item_id) : null; const name = it ? itemName(it) : l.item_label || "–";
        return `<div class="po-line ${esc(l.status)}">${it ? `<button type="button" class="po-name" data-dashboard-item="${esc(l.item_id)}">${esc(name)}</button>` : `<span class="po-name" data-no-translate>${esc(name)}${l.item_id ? "" : ` <small>${esc(t("ยังไม่มีในระบบ"))}</small>`}</span>`}
          <span class="po-qty">${fmt(l.received)} / ${fmt(l.qty)}<small>${esc(poStatusLabel[l.status])}</small></span>
          ${manage ? `<button class="btn sm" type="button" data-po-close="${esc(l.id)}">ปิดรายการ</button>` : ""}</div>`; }).join("")}</div>`).join("")
      : `<p class="note">${esc(t("ไม่มีรายการที่สั่งผลิตแล้วและรอของ"))}</p>`;
  }
  $("dashboardOrders").addEventListener("click", async e => {
    const b = e.target.closest("[data-po-close]"); if (!b || !PO.canManage(currentRole)) return;
    const l = prodEval.find(x => x.id === b.dataset.poClose); if (!l) return;
    const reason = window.prompt(t(`ปิดรายการนี้ (รับแล้ว ${fmt(l.received)} จาก ${fmt(l.qty)} ชิ้น) ระบุเหตุผล เช่น โรงงานยกเลิก หรือรับครบตามที่ตกลงแล้ว`)); if (reason === null) return;
    if (!reason.trim()) { toast(t("กรุณาระบุเหตุผลที่ปิดรายการ")); return; }
    b.disabled = true;
    const { error } = await sb.rpc("close_production_order_line", { p_line: l.id, p_note: reason.trim() });
    b.disabled = false;
    if (error) { toast(dbErr(error)); return; }
    toast(t("ปิดรายการแล้ว")); reload();
  });
  function poLineRow(text = "", qty = "") {
    const row = document.createElement("div"); row.className = "po-form-line";
    row.innerHTML = `<input list="poItemList" autocomplete="off" placeholder="${esc(t("รุ่นหรือรหัสสินค้า (ยังไม่มีในระบบ พิมพ์ชื่อได้)"))}" aria-label="${esc(t("สินค้า"))}" data-po-item value="${esc(text)}"><input type="text" inputmode="numeric" autocomplete="off" placeholder="${esc(t("จำนวน"))}" aria-label="${esc(t("จำนวนที่สั่ง"))}" data-po-qty value="${esc(qty)}"><button class="btn sm" type="button" data-po-remove aria-label="${esc(t("ลบรายการ"))}">✕</button>`;
    return row;
  }
  $("poAddBtn").onclick = () => {
    if (!PO.canManage(currentRole)) return;
    $("poLot").value = PO.nextLot(prodOrders); $("poDate").value = today(); $("poNote").value = ""; $("poMsg").textContent = "";
    $("poItemList").innerHTML = [...items.values()].filter(it => it.model || it.code).map(it => `<option value="${esc(it.model || it.code)}">${esc([it.code, it.spec].filter(Boolean).join(" · "))}</option>`).join("");
    $("poLines").replaceChildren(poLineRow());
    openDlg($("dPO"));
  };
  $("poAddLine").onclick = () => $("poLines").appendChild(poLineRow());
  $("poLines").addEventListener("click", e => { const b = e.target.closest("[data-po-remove]"); if (b && $("poLines").children.length > 1) b.closest(".po-form-line").remove(); });
  $("poSave").onclick = async () => {
    if (!PO.canManage(currentRole)) return;
    $("poMsg").textContent = "";
    const lines = [];
    for (const row of $("poLines").children) {
      const text = row.querySelector("[data-po-item]").value, qtyText = row.querySelector("[data-po-qty]").value.replace(/,/g, "").trim();
      if (!text.trim() && !qtyText) continue;
      const target = PO.resolveItem(text, items.values());
      if (!target) { $("poMsg").textContent = t("กรุณาเลือกสินค้าหรือพิมพ์ชื่อสินค้า"); return; }
      if (!/^\d+$/.test(qtyText) || Number(qtyText) <= 0) { $("poMsg").textContent = t("จำนวนที่สั่งต้องเป็นจำนวนเต็มมากกว่า 0"); return; }
      lines.push({ ...target, qty: Number(qtyText) });
    }
    if (!lines.length) { $("poMsg").textContent = t("กรุณาใส่สินค้าอย่างน้อย 1 รายการ"); return; }
    const unknown = lines.filter(l => l.label);
    if (unknown.length && !confirm(t(`สินค้า ${unknown.length} รายการยังไม่มีในระบบ (${unknown.map(l => l.label).join(", ")}) จะบันทึกเป็นชื่อสินค้าไว้ก่อน และระบบจะไม่ปิดรายการนี้อัตโนมัติเมื่อของเข้า ยืนยัน?`))) return;
    $("poSave").disabled = true;
    const { error } = await sb.rpc("create_production_order", { p_lot: $("poLot").value.trim(), p_date: $("poDate").value || null, p_note: $("poNote").value.trim(), p_lines: lines });
    $("poSave").disabled = false;
    if (error) { $("poMsg").textContent = dbErr(error); return; }
    $("dPO").close(); toast(t("บันทึกการสั่งผลิตแล้ว")); reload();
  };

  const requestStatusLabel = { pending: "รออนุมัติ", approved: "อนุมัติแล้ว", rejected: "ปฏิเสธแล้ว", cancelled: "ยกเลิก" };
  function requestLines(id) { return dispatchLines.filter(l => l.request_id === id); }
  function activeRequestLines(id) { return requestLines(id).filter(l => !l.voided_at); }
  function pendingQtyLines(id) { return activeRequestLines(id).filter(l => l.qty_change_status === "pending"); }
  function pendingAdditions(id) { return dispatchAdditions.filter(a => a.request_id === id && a.status === "pending"); }
  function hasPendingRevision(id) { return pendingQtyLines(id).length > 0 || pendingAdditions(id).length > 0; }
  const canReviewAddition = a => a.status === "pending" && canManageStock() && a.requested_by !== session?.user.id;
  function needsRevisionReview(id) { return dispatchRequests.find(r => r.id === id)?.status === "approved" && (pendingQtyLines(id).some(l => canManageStock() && l.qty_change_requested_by !== session?.user.id) || pendingAdditions(id).some(canReviewAddition)); }
  // One rule for the tab badge, the dashboard card and the list itself.
  const isWaitingForMe = r => (r.status === "pending" && canReviewDispatch(r)) || needsRevisionReview(r.id);
  const additionStatusLabel = { pending: "รออนุมัติเพิ่มสินค้า", rejected: "การเพิ่มสินค้าถูกปฏิเสธ", cancelled: "ยกเลิกการเพิ่มสินค้า" };
  function additionRow(a) {
    const who = esc(staffNames[a.requested_by] || "พนักงาน"), when = esc(new Date(a.requested_at).toLocaleString(locale));
    const meta = `${fmt(a.qty)} ชิ้น · ${esc(purposeLabel[a.purpose] || purposeLabel.sale)} · ${a.return_required ? "คืน" : "ไม่คืน"}${a.line_note ? ` · ${esc(a.line_note)}` : ""}`;
    const status = a.status === "pending" ? `${additionStatusLabel.pending} · เพิ่มโดย ${who} · ${when}` : `${additionStatusLabel[a.status]} · ${esc(staffNames[a.reviewed_by] || "พนักงาน")}${a.rejection_reason ? ` · ${esc(a.rejection_reason)}` : ""}`;
    const controls = canReviewAddition(a) ? `<span class="line-actions"><button class="btn primary sm" type="button" data-add-approve="${esc(a.id)}">อนุมัติเพิ่มสินค้า</button><button class="btn danger sm" type="button" data-add-reject="${esc(a.id)}">ปฏิเสธ</button></span>`
      : a.status === "pending" && a.requested_by === session?.user.id ? `<span class="line-actions"><button class="btn sm" type="button" data-add-cancel="${esc(a.id)}">ยกเลิกการเพิ่ม</button></span>` : "";
    return `<div class="line-row ${a.status === "pending" ? "add-line-pending" : "add-line-closed"}"><span>+ ${esc(itemName(items.get(a.item_id)))}<small>${meta}</small><small class="${a.status === "pending" ? "qty-change-detail" : "void-detail"}">${status}</small></span>${controls}</div>`;
  }
  const invoiceById = id => invoices.find(inv => inv.id === id);
  function lineInvoiceLabel(line) {
    if (line.invoice_id) return `ผูกแล้ว · ${invoiceById(line.invoice_id)?.inv_no || "INV"}`;
    if (line.no_invoice_reason) return "ไม่ต้องเปิด INV";
    return "รอ INV";
  }
  function requestInvoiceState(request) {
    return dispatchView.invoiceState(request, dispatchLines);
  }

  /* ---------- returns against a delivery note (migration 39) ---------- */
  const returnedQty = line => dispatchReturns.filter(x => x.line_id === line.id && entries.some(e => e.id === x.movement_id)).reduce((s, x) => s + x.qty, 0);
  const returnRemaining = line => line.voided_at ? 0 : Math.max(0, Number(line.approved_qty || 0) - returnedQty(line));
  function returnDetail(line) {
    const got = returnedQty(line);
    if (!got && !line.return_required) return "";
    const left = returnRemaining(line);
    return `<small class="${line.return_required && left > 0 ? "return-due" : "return-detail"}">${line.return_required ? "ต้องคืน · " : ""}คืนแล้ว ${fmt(got)} ชิ้น${line.return_required && left > 0 ? ` · ค้างคืน ${fmt(left)} ชิ้น` : ""}</small>`;
  }
  function awaitingReturnTag(request) {
    if (request.status !== "approved") return "";
    const left = activeRequestLines(request.id).filter(l => l.return_required).reduce((s, l) => s + returnRemaining(l), 0);
    return left ? `<span class="tag warning">ค้างคืน ${fmt(left)} ชิ้น</span>` : "";
  }
  function openReturn(requestId) {
    const request = dispatchRequests.find(r => r.id === requestId); if (!request || !canManageStock()) return;
    const lines = activeRequestLines(requestId).filter(l => returnRemaining(l) > 0);
    $("dReturn").dataset.requestId = requestId; $("returnMsg").textContent = ""; $("returnNote").value = ""; $("returnDate").value = today();
    $("returnReason").value = lines.some(l => l.return_required) ? "loan" : "customer";
    $("returnSub").textContent = `${request.delivery_note_no || "ใบส่งของ"} · ${customerLabel(request.customer, request.end_customer) || "ไม่ระบุลูกค้า"}`;
    renderReturnLines(lines);
    openDlg($("dReturn"));
  }
  function renderReturnLines(lines) {
    $("returnLines").innerHTML = lines.map(l => `<label class="return-line"><span>${esc(lineName(l))}<small>ส่งไป ${fmt(l.approved_qty)} · คืนแล้ว ${fmt(returnedQty(l))} · คืนได้อีก ${fmt(returnRemaining(l))}${l.return_required ? " · ต้องคืน" : ""}</small></span><input type="number" inputmode="numeric" min="0" step="1" max="${returnRemaining(l)}" data-return-line="${esc(l.id)}" placeholder="0" aria-label="จำนวนรับคืน"></label>`).join("");
  }
  $("returnSave").onclick = async () => {
    const inputs = [...$("returnLines").querySelectorAll("[data-return-line]")].filter(i => i.value.trim() !== "");
    const rows = inputs.map(i => ({ input: i, line: dispatchLines.find(l => l.id === i.dataset.returnLine), qty: Number(i.value) }));
    if (!rows.length || rows.every(r => r.qty === 0)) { $("returnMsg").textContent = "ใส่จำนวนรับคืนอย่างน้อยหนึ่งรายการ"; return; }
    const bad = rows.find(r => !Number.isInteger(r.qty) || r.qty < 0 || r.qty > returnRemaining(r.line));
    if (bad) { $("returnMsg").textContent = `${lineName(bad.line)}: รับคืนได้ 0–${fmt(returnRemaining(bad.line))} ชิ้น`; return; }
    if (!$("returnDate").value || $("returnDate").value > today()) { $("returnMsg").textContent = "ใส่วันที่รับคืน (ไม่เกินวันนี้)"; return; }
    $("returnSave").disabled = true; let saved = 0;
    try {
      for (const r of rows.filter(r => r.qty > 0)) {
        const { error } = await sb.rpc("record_dispatch_return", { p_line_id: r.line.id, p_qty: r.qty, p_reason: $("returnReason").value, p_note: $("returnNote").value.trim(), p_date: $("returnDate").value });
        if (error) throw new Error(`${lineName(r.line)}: ${dbErr(error)}`);
        saved++; r.input.value = "";   // recorded: pressing save again must not record it twice
      }
      $("dReturn").close(); toast(`บันทึกรับคืนแล้ว ${saved} รายการ`); await reload();
    } catch (error) {
      $("returnMsg").textContent = saved ? `บันทึกแล้ว ${saved} รายการ แต่ ${error.message}` : error.message;
      if (saved) {
        await reload();
        const left = new Map([...$("returnLines").querySelectorAll("[data-return-line]")].map(i => [i.dataset.returnLine, i.value]));
        renderReturnLines(activeRequestLines($("dReturn").dataset.requestId).filter(l => returnRemaining(l) > 0));
        $("returnLines").querySelectorAll("[data-return-line]").forEach(i => { i.value = left.get(i.dataset.returnLine) || ""; });
      }
    } finally { $("returnSave").disabled = false; }
  };
  function deliveryNoteCard(request) {
    const lines = requestLines(request.id), printLabel = dispatchView.printLabel(request.status);
    const lineRows = lines.map(line => {
      const pending=line.qty_change_status==="pending",canReview=pending&&canManageStock()&&line.qty_change_requested_by!==session?.user.id;
      const detail=pending?`<small class="qty-change-detail">รออนุมัติแก้จำนวน ${fmt(line.approved_qty)} → ${fmt(line.qty_change_requested_qty)} ชิ้น · ${esc(line.qty_change_reason||"")}</small>`:line.qty_change_status==="rejected"?`<small class="void-detail">การแก้จำนวนถูกปฏิเสธ: ${esc(line.qty_change_rejection_reason||"")}</small>`:"";
      const swapBtn=LIC.canChange({role:currentRole,request,line,returned:returnedQty(line),countOpen:!!stockCount})?`<button class="btn sm" type="button" data-item-change="${esc(line.id)}">แก้รหัสสินค้า</button>`:"";
      const controls=line.voided_at?"":canReview?`<span class="line-actions"><button class="btn primary sm" type="button" data-qty-approve="${esc(line.id)}">อนุมัติจำนวนใหม่</button><button class="btn danger sm" type="button" data-qty-reject="${esc(line.id)}">ปฏิเสธ</button></span>`:canManageStock()&&request.status==="approved"&&!pending?`<span class="line-actions"><button class="btn sm" type="button" data-qty-edit="${esc(line.id)}">แก้ไขจำนวน</button>${swapBtn}<button class="btn danger sm" type="button" data-void-line="${esc(line.id)}">ลบรายการนี้</button></span>`:"";
      return `<div class="line-row ${line.voided_at ? "voided" : pending ? "qty-change-pending" : ""}"><span>${esc(lineName(line))}<small>${fmt(line.approved_qty ?? line.requested_qty)} ชิ้น${request.status === "approved" && !line.voided_at ? ` · ${esc(lineInvoiceLabel(line))}` : ""}</small>${returnDetail(line)}${itemChangeDetail(line)}${detail}${line.voided_at ? `<small class="void-detail">ลบแล้ว: ${esc(line.void_reason)} · ${esc(staffNames[line.voided_by] || "พนักงาน")} · ${esc(new Date(line.voided_at).toLocaleString(locale))}</small>` : ""}</span>${controls}</div>`;
    }).join("");
    const hasPending=hasPendingRevision(request.id);
    const additionRows=request.status==="approved"&&canManageStock()?dispatchAdditions.filter(a=>a.request_id===request.id&&a.status!=="approved").map(additionRow).join(""):"";
    const pendingTag=pendingAdditions(request.id).length?'<span class="tag warning">รออนุมัติเพิ่มสินค้า</span>':pendingQtyLines(request.id).length?'<span class="tag warning">รออนุมัติแก้จำนวน</span>':"";
    return `<article class="request-card" data-request="${esc(request.id)}"><div class="request-head"><div><b>${esc(request.delivery_note_no || "ฉบับเดิม")}</b><small>${esc(customerLabel(request.customer, request.end_customer) || "ไม่ระบุลูกค้า")} · ${esc(thDate(request.document_date))} · ${esc(staffNames[request.requester_id] || "พนักงาน")}</small></div><div class="request-statuses"><span class="tag">${esc(requestStatusLabel[request.status] || request.status)}</span>${hasPending?pendingTag:request.status === "approved" ? `<span class="tag">${esc(requestInvoiceState(request))}</span>` : ""}${awaitingReturnTag(request)}</div></div><div class="request-lines">${lineRows}${additionRows}</div>${hasPending&&request.status==="approved"?'<p class="note">มีรายการแก้ไขรออนุมัติ จึงยังพิมพ์ใบส่งของและจัดการ INV ไม่ได้</p>':""}${request.rejection_reason ? `<p class="msg">เหตุผล: ${esc(request.rejection_reason)}</p>` : ""}<div class="btnrow">${canManageStock()&&request.status==="approved" ? `<button class="btn sm" type="button" data-add-line="${esc(request.id)}">เพิ่มสินค้า</button>` : ""}${canManageStock()&&request.status==="approved"&&!hasPending&&activeRequestLines(request.id).some(l=>returnRemaining(l)>0) ? `<button class="btn sm" type="button" data-return-request="${esc(request.id)}">รับคืน</button>` : ""}${printLabel&&!hasPending ? `<button class="btn sm" data-request-action="delivery">${esc(printLabel)}</button>` : ""}${canManageInvoices() && request.status === "approved" && activeRequestLines(request.id).length&&!hasPending ? '<button class="btn sm" data-request-action="invoice">กำหนด INV</button>' : ""}</div></article>`;
  }

  function renderDeliveryNotes() {
    if (!dispatchView.canSeeDeliveryNotes(currentRole)) return;
    const status = $("deliveryNoteStatus").value, awaiting = status === "awaiting_return";
    const rows = dispatchView.filterRequests(dispatchRequests, { query: $("deliveryNoteQuery").value, status: awaiting ? "approved" : status })
      .filter(r => !awaiting || requestLines(r.id).some(l => l.return_required && returnRemaining(l) > 0));
    $("deliveryNoteCount").textContent = `${fmt(rows.length)} ใบส่งของ`;
    $("deliveryNoteList").innerHTML = rows.length ? `<div class="requests">${rows.map(deliveryNoteCard).join("")}</div>` : '<div class="state"><h2>ไม่พบใบส่งของ</h2></div>';
  }
  function renderDispatchRequests(which) {
    const rows = which === "pending" ? dispatchRequests.filter(isWaitingForMe) : dispatchRequests.filter(r => r.requester_id === session?.user.id);
    const target = which === "pending" ? $("pendingList") : $("mineList"), count = which === "pending" ? $("pendingCount") : $("mineCount");
    count.textContent = `${fmt(rows.length)} คำขอ`;
    // The list is redrawn on every reload (each minute, on focus, on live changes): keep the quantities already typed.
    const typedQty = new Map([...target.querySelectorAll(".approve-qty")].filter(i => i.value !== i.defaultValue).map(i => [i.dataset.line, i.value]));
    target.innerHTML = rows.length ? `<div class="requests">${rows.map(r => {
      const revisionLines=pendingQtyLines(r.id).filter(l=>l.qty_change_requested_by!==session?.user.id), reviewAdds=pendingAdditions(r.id).filter(canReviewAddition), revisionReview=which==="pending"&&(revisionLines.length>0||reviewAdds.length>0)&&canManageStock();
      const lines = revisionReview?revisionLines:requestLines(r.id); const review = !revisionReview&&which === "pending" && canReviewDispatch(r);
      return `<article class="request-card" data-request="${esc(r.id)}"><div class="request-head"><div><b>${esc(customerLabel(r.customer, r.end_customer) || "ไม่ระบุลูกค้า")}</b><small>${esc(r.delivery_note_no || "ฉบับเดิม")} ${r.doc_no ? `· เลขอ้างอิงเดิม ${esc(r.doc_no)}` : ""} · ${esc(thDate(r.document_date))} · ${esc(staffNames[r.requester_id] || "พนักงาน")}</small></div><span class="tag">${requestInvoiceState(r) || requestStatusLabel[r.status] || r.status}</span></div>
      <div class="request-lines">${lines.map(l => `<div class="line-row${l.voided_at ? " voided" : ""}"><span>${esc(lineName(l))} <small>${revisionReview?`ขอแก้ ${fmt(l.approved_qty)} → ${fmt(l.qty_change_requested_qty)} · ${esc(l.qty_change_reason||"")}`:`ขอ ${fmt(l.requested_qty)} · ${esc(purposeLabel[l.purpose] || purposeLabel.sale)} · ${l.return_required ? "คืน" : "ไม่คืน"}${r.status === "approved" && !l.voided_at ? ` · ${esc(lineInvoiceLabel(l))}` : ""}`}</small>${l.voided_at ? `<small class="void-detail">ลบแล้ว: ${esc(l.void_reason)} · ${esc(staffNames[l.voided_by] || "พนักงาน")}</small>` : ""}</span>${revisionReview?`<span class="line-actions"><button class="btn primary sm" data-qty-approve="${esc(l.id)}">อนุมัติ</button><button class="btn danger sm" data-qty-reject="${esc(l.id)}">ปฏิเสธ</button></span>`:review ? `<input class="approve-qty" data-line="${esc(l.id)}" data-requested="${esc(l.requested_qty)}" type="number" min="1" max="${esc(l.requested_qty)}" step="1" value="${esc(l.requested_qty)}">` : `<b>${fmt(l.approved_qty ?? l.requested_qty)}</b>`}</div>`).join("")}${revisionReview?reviewAdds.map(additionRow).join(""):""}</div>
      ${r.note ? `<p class="note">${esc(r.note)}</p>` : ""}${r.rejection_reason ? `<p class="msg">เหตุผล: ${esc(r.rejection_reason)}</p>` : ""}
      <div class="btnrow">${review ? '<button class="btn primary sm" data-request-action="approve">อนุมัติ</button><button class="btn danger sm" data-request-action="reject">ปฏิเสธ</button>' : ""}${which === "mine" && r.status === "pending" ? '<button class="btn sm" data-request-action="edit">แก้ไข</button><button class="btn danger sm" data-request-action="cancel">ยกเลิกคำขอ</button>' : ""}${!revisionReview&&["pending","approved"].includes(r.status)&&!hasPendingRevision(r.id) ? `<button class="btn sm" data-request-action="delivery">${r.status === "approved" ? "พิมพ์ / บันทึก PDF" : "ดูใบส่งของฉบับร่าง"}</button>` : ""}${!revisionReview&&canManageInvoices() && r.status === "approved"&&!hasPendingRevision(r.id) ? '<button class="btn sm" data-request-action="invoice">กำหนด INV</button>' : ""}</div></article>`;
    }).join("")}</div>` : '<div class="state"><h2>ไม่มีคำขอ</h2></div>';
    if (typedQty.size) target.querySelectorAll(".approve-qty").forEach(i => { if (typedQty.has(i.dataset.line)) i.value = typedQty.get(i.dataset.line); });
  }

  function showDispatchSuccess(requestId, message) {
    const request = dispatchRequests.find(row => row.id === requestId);
    if (!request || request.status !== "approved") return;
    $("dDispatchSuccess").dataset.requestId = requestId;
    $("dispatchSuccessMessage").textContent = message;
    openDlg($("dDispatchSuccess"));
  }
  $("dispatchSuccessPrint").onclick = () => { $("dDispatchSuccess").close(); openDeliveryNote($("dDispatchSuccess").dataset.requestId); };   // an open dialog would cover the note

  // ---- ย้อนกลับ: for 5 minutes after recording a receipt, or cutting stock for a delivery note
  //      (own note or an approval), offer an undo. The server re-checks the 5 minutes for delivery notes.
  const UNDO_MS = 5 * 60 * 1000;
  let undoState = null, undoTimer = 0;
  function offerUndo(state) {
    undoState = { ...state, expires: Date.now() + UNDO_MS };
    const r = state.requestId ? dispatchRequests.find(x => x.id === state.requestId) : null;
    $("undoText").textContent = state.kind === "receipt" ? `${t("บันทึกรับเข้าแล้ว")} ${fmt(state.count)} ${t("รายการ")}` : `${t(state.approval ? "อนุมัติแล้ว" : "ตัดสต๊อกแล้ว")} ${r?.delivery_note_no || ""}`;
    const actions = $("actions"), lift = actions && !actions.hidden ? actions.getBoundingClientRect().height : 0;
    document.documentElement.style.setProperty("--undo-bottom", `${Math.round(lift) + 10}px`);
    $("undoBar").hidden = false; document.documentElement.classList.add("undo-open");
    $("dispatchSuccessUndo").hidden = state.kind !== "dispatch";
    clearInterval(undoTimer); tickUndo(); undoTimer = setInterval(tickUndo, 1000);
  }
  function clearUndo() {
    undoState = null; clearInterval(undoTimer); $("undoBar").hidden = true; $("dispatchSuccessUndo").hidden = true;
    document.documentElement.classList.remove("undo-open");
  }
  function tickUndo() {
    const left = undoState ? undoState.expires - Date.now() : 0;
    if (left <= 0) { clearUndo(); return; }
    const s = Math.ceil(left / 1000); $("undoTimer").textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }
  async function runUndo(button) {
    const state = undoState; if (!state || state.expires <= Date.now()) { clearUndo(); return; }
    const r = state.requestId ? dispatchRequests.find(x => x.id === state.requestId) : null;
    const message = state.kind === "receipt"
      ? `${t("ย้อนการรับเข้า")} ${fmt(state.count)} ${t("รายการสินค้า")}? ${t("ยอดคงเหลือจะลดกลับ")}`
      : state.approval ? `${t("ย้อนการอนุมัติ")} ${r?.delivery_note_no || ""}? ${t("คืนยอดสต๊อกและคำขอกลับไปรออนุมัติ")}`
      : `${t("ย้อนการตัดสต๊อก")} ${r?.delivery_note_no || ""}? ${t("คืนยอดสต๊อกและยกเลิกใบส่งของนี้")}`;
    if (!(await UX.confirmHold(message, { confirmLabel: t("ย้อนกลับ"), cancelLabel: t("ไม่ย้อน"), hint: t("กดค้างไว้ 1.5 วินาทีเพื่อยืนยัน") }))) return;
    if (button) button.disabled = true;
    try {
      if (state.kind === "receipt") {
        // Drop each one as it is undone, so a retry after a failure continues instead of stopping on it.
        state.movementIds = state.movementIds.filter(id => !deletedEntries.some(e => e.id === id));
        while (state.movementIds.length) {
          const { error } = await sb.rpc("soft_delete_movement", { p_movement_id: state.movementIds[0] }); if (error) { state.count = state.movementIds.length; reload(); throw error; }
          state.movementIds.shift();
        }
        clearUndo(); toast(t("ย้อนการรับเข้าแล้ว"));
      } else {
        const { data, error } = await sb.rpc("undo_dispatch_decision", { p_request_id: state.requestId }); if (error) throw error;
        clearUndo(); if ($("dDispatchSuccess").open) $("dDispatchSuccess").close();
        toast(data?.status === "pending" ? t("ย้อนแล้ว คำขอกลับไปรออนุมัติ") : t("ย้อนแล้ว ยกเลิกใบส่งของและคืนยอดสต๊อก"));
        if (data?.requester_notified) toast(t("ผู้ขอได้รับแจ้งผลอนุมัติใน LINE ไปแล้ว กรุณาแจ้งผู้ขอว่ายกเลิกการอนุมัติ"), 8000);
      }
      await reload();
    } catch (e) { toast(dbErr(e), 6000); if (/5 นาที/.test(e?.message || "")) clearUndo(); }
    finally { if (button) button.disabled = false; }
  }
  $("undoBtn").onclick = e => runUndo(e.currentTarget);
  $("dispatchSuccessUndo").onclick = e => runUndo(e.currentTarget);
  $("undoClose").onclick = clearUndo;

  async function dispatchAction(button) {
    const card = button.closest("[data-request]"), id = card.dataset.request, action = button.dataset.requestAction;
    button.disabled = true;
    try {
      let approvedNow = false;
      if (action === "approve") {
        const inputs = [...card.querySelectorAll(".approve-qty")];
        const lines = inputs.map(i => ({ line_id: i.dataset.line, qty: Number(i.value) }));
        if (inputs.some((i, index) => !Number.isInteger(lines[index].qty) || lines[index].qty < 1 || lines[index].qty > Number(i.dataset.requested))) throw new Error("จำนวนอนุมัติต้องเป็นจำนวนเต็มและไม่เกินจำนวนที่ขอ");
        const { error } = await sb.rpc("approve_dispatch_request", { p_request_id: id, p_lines: lines }); if (error) throw error;
        approvedNow = true;
      } else if (action === "reject") {
        const reason = window.prompt(t("ระบุเหตุผลที่ปฏิเสธ")); if (reason === null) return;
        const { error } = await sb.rpc("reject_dispatch_request", { p_request_id: id, p_reason: reason }); if (error) throw error;
      } else if (action === "cancel") {
        if (!(await UX.confirmHold(t("ยกเลิกคำขอนี้?"), { confirmLabel: t("ยกเลิกคำขอ"), cancelLabel: t("ไม่ยกเลิก"), hint: t("กดค้างไว้ 1.5 วินาทีเพื่อยืนยัน") }))) return;
        const { error } = await sb.rpc("cancel_dispatch_request", { p_request_id: id }); if (error) throw error;
      } else if (action === "edit") { openRequestEdit(id); return; }
      else if (action === "delivery") { openDeliveryNote(id); return; }
      else if (action === "invoice") { openInvoiceForm(null, id); return; }
      toast("บันทึกคำขอแล้ว"); await reload();
      if (approvedNow) { offerUndo({ kind: "dispatch", requestId: id, approval: true }); showDispatchSuccess(id, "อนุมัติคำขอและตัดยอดเรียบร้อยแล้ว"); }
    } catch (error) { toast(dbErr(error)); } finally { button.disabled = false; }
  }
  // The server refuses to change or remove a line that is on an INV: say so before asking for a quantity or a reason.
  function blockedByInvoice(line) {
    if (!line.invoice_id) return false;
    toast(`${t("รายการนี้อยู่ใน INV")} ${invoiceById(line.invoice_id)?.inv_no || ""} · ${t("ถอดออกจาก INV ในแท็บ INV ก่อน แล้วจึงแก้หรือลบได้")}`, 6000);
    return true;
  }
  function openVoidLine(lineId) {
    const line=dispatchLines.find(row=>row.id===lineId),request=line&&dispatchRequests.find(row=>row.id===line.request_id);
    if(!canManageStock() || !line || line.voided_at || request?.status!=="approved")return;
    if(blockedByInvoice(line))return;
    $("dVoidLine").dataset.lineId=lineId; $("voidLineSub").textContent=`${request.delivery_note_no || "ใบส่งของ"} · ${lineName(line)} · ${fmt(line.approved_qty ?? line.requested_qty)} ชิ้น`;
    $("voidLineReason").value=""; $("voidLineMsg").textContent=""; openDlg($("dVoidLine")); setTimeout(()=>$("voidLineReason").focus(),0);
  }
  $("voidLineSave").onclick=async()=>{
    const lineId=$("dVoidLine").dataset.lineId,reason=$("voidLineReason").value.trim(); $("voidLineMsg").textContent="";
    if(reason.length<2){$("voidLineMsg").textContent="กรุณาระบุเหตุผลอย่างน้อย 2 ตัวอักษร";return;}
    if(!(await UX.confirmHold(t("ยืนยันลบรายการนี้และคืนยอดเข้าสต็อก?"),{confirmLabel:t("ลบรายการนี้"),cancelLabel:t("ไม่ลบ"),hint: t("กดค้างไว้ 1.5 วินาทีเพื่อยืนยัน")})))return;
    $("voidLineSave").disabled=true;
    try{const{error}=await sb.rpc("void_dispatch_line",{p_line_id:lineId,p_reason:reason});if(error)throw error;$("dVoidLine").close();toast("ลบรายการและคืนยอดเข้าสต็อกแล้ว");await reload();}
    catch(error){$("voidLineMsg").textContent=dbErr(error);}finally{$("voidLineSave").disabled=false;}
  };
  /* ---------- change the item on a delivery-note line (migration 46, owner/founder) ---------- */
  function itemChangeDetail(line) {
    return lineItemChanges.filter(c => c.line_id === line.id).map(c => `<small class="item-change-detail">${esc(t("แก้รหัสสินค้า"))}: ${esc(c.old_model || c.old_code)} → ${esc(c.new_model || c.new_code)} · ${esc(c.reason)} · ${esc(staffNames[c.changed_by] || "พนักงาน")} · ${esc(new Date(c.changed_at).toLocaleString(locale))}</small>`).join("");
  }
  function openItemChange(lineId) {
    const line = dispatchLines.find(row => row.id === lineId), request = line && dispatchRequests.find(row => row.id === line.request_id);
    if (!LIC.canChange({ role: currentRole, request, line, returned: line ? returnedQty(line) : 0, countOpen: !!stockCount })) return;
    const dlg = $("dItemChange");
    dlg.dataset.lineId = lineId;
    $("itemChangeSub").textContent = `${request.delivery_note_no || "ใบส่งของ"} · ${request.customer || ""} · ${fmt(line.approved_qty)} ชิ้น`;
    $("itemChangeFrom").textContent = lineName(line);
    $("itemChangeList").innerHTML = LIC.options(items.values(), line.item_id).map(o => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join("");
    $("itemChangeTo").value = ""; $("itemChangeReason").value = ""; $("itemChangeMsg").textContent = "";
    openDlg(dlg); setTimeout(() => $("itemChangeTo").focus(), 0);
  }
  $("itemChangeSave").onclick = async () => {
    const dlg = $("dItemChange"), line = dispatchLines.find(row => row.id === dlg.dataset.lineId);
    const target = LIC.resolve($("itemChangeTo").value, items.values()), reason = $("itemChangeReason").value.trim();
    $("itemChangeMsg").textContent = "";
    if (!line) return;
    if (!target) { $("itemChangeMsg").textContent = t("เลือกสินค้าจากรายการ (พิมพ์รุ่นหรือรหัสแล้วเลือก)"); return; }
    if (target.id === line.item_id) { $("itemChangeMsg").textContent = t("เลือกสินค้าที่ต่างจากเดิม"); return; }
    if (reason.length < 2) { $("itemChangeMsg").textContent = t("กรุณาระบุเหตุผลอย่างน้อย 2 ตัวอักษร"); return; }
    const from = lineName(line), to = itemName(target);
    if (!(await UX.confirmHold(t(`เปลี่ยนสินค้า ${fmt(line.approved_qty)} ชิ้น จาก ${from} เป็น ${to}? ระบบจะคืนยอด ${from} และตัดยอด ${to} แทน (จำนวน วันที่ และ INV เท่าเดิม)`), { confirmLabel: t("เปลี่ยนสินค้า"), cancelLabel: t("ไม่เปลี่ยน"), hint: t("กดค้างไว้ 1.5 วินาทีเพื่อยืนยัน") }))) return;
    $("itemChangeSave").disabled = true;
    try {
      const { error } = await sb.rpc("change_dispatch_line_item", { p_line_id: line.id, p_item_id: target.id, p_reason: reason });
      if (error) throw error;
      dlg.close(); toast(t("แก้รหัสสินค้าแล้ว")); await reload();
    } catch (error) { $("itemChangeMsg").textContent = dbErr(error); }
    finally { $("itemChangeSave").disabled = false; }
  };
  async function quantityChangeAction(button){
    const lineId=button.dataset.qtyEdit||button.dataset.qtyApprove||button.dataset.qtyReject,line=dispatchLines.find(row=>row.id===lineId);
    if(!line||!canManageStock())return;
    if(button.dataset.qtyEdit&&blockedByInvoice(line))return;
    button.disabled=true;
    try{
      if(button.dataset.qtyEdit){
        const raw=prompt(`จำนวนปัจจุบัน ${fmt(line.approved_qty)} ชิ้น\nระบุจำนวนใหม่`,String(line.approved_qty));if(raw===null)return;
        const qty=Number(raw.replace(/[,\s]/g,""));if(!Number.isInteger(qty)||qty<1)throw new Error("จำนวนใหม่ต้องเป็นจำนวนเต็มบวก");
        const reason=prompt("ระบุเหตุผลที่แก้จำนวน");if(reason===null)return;if(reason.trim().length<2)throw new Error("กรุณาระบุเหตุผลอย่างน้อย 2 ตัวอักษร");
        const{error}=await sb.rpc("request_dispatch_line_qty_change",{p_line_id:lineId,p_new_qty:qty,p_reason:reason.trim()});if(error)throw error;
        toast("ส่งรายการแก้จำนวนไปรออนุมัติแล้ว");
      }else if(button.dataset.qtyApprove){
        if(!confirm(`อนุมัติเปลี่ยนจำนวนจาก ${fmt(line.approved_qty)} เป็น ${fmt(line.qty_change_requested_qty)} ชิ้น?`))return;
        const{error}=await sb.rpc("approve_dispatch_line_qty_change",{p_line_id:lineId});if(error)throw error;toast("อนุมัติจำนวนใหม่และปรับยอดสต็อกแล้ว");
      }else{
        const reason=prompt("ระบุเหตุผลที่ปฏิเสธ");if(reason===null)return;if(reason.trim().length<2)throw new Error("กรุณาระบุเหตุผลอย่างน้อย 2 ตัวอักษร");
        const{error}=await sb.rpc("reject_dispatch_line_qty_change",{p_line_id:lineId,p_reason:reason.trim()});if(error)throw error;toast("ปฏิเสธการแก้จำนวนแล้ว ยอดเดิมไม่เปลี่ยน");
      }
      await reload();
    }catch(error){toast(dbErr(error));}finally{button.disabled=false;}
  }
  function openAddLine(requestId) {
    const request=dispatchRequests.find(row=>row.id===requestId);
    if(!canManageStock()||request?.status!=="approved")return;
    formKind="out"; $("dAddLine").dataset.requestId=requestId;
    $("addLineSub").textContent=`${request.delivery_note_no||"ใบส่งของ"} · ${request.customer||"ไม่ระบุลูกค้า"}`;
    const w=document.createElement("div");
    w.innerHTML=`<div class="line add-line-form"><div class="picker"><input type="text" placeholder="ค้นหารุ่นหรือรหัสสินค้า" autocomplete="off" aria-label="สินค้า"><div class="sel"></div><div class="sugg" hidden></div></div>
      <input class="qtyin" type="number" inputmode="numeric" min="1" step="1" placeholder="จำนวน" aria-label="จำนวน"><button type="button" data-rm hidden></button>
      <div class="dispatch-meta"><label>วัตถุประสงค์<select class="purpose"><option value="sale">ขายออก</option><option value="gift">สินค้าแถม</option><option value="claim">เคลม</option><option value="other">อื่น ๆ</option></select></label><label class="return-check"><input class="return-required" type="checkbox"> ต้องนำกลับคืน</label><label class="line-note-label">หมายเหตุรายการ<input class="line-note" type="text" maxlength="300" autocomplete="off"></label></div></div>`;
    const line=w.firstChild; $("addLineBox").replaceChildren(line); wirePicker(line);
    line.addEventListener("input",()=>{$("addLineMsg").textContent="";});
    $("addLineMsg").textContent=""; openDlg($("dAddLine")); setTimeout(()=>line.querySelector(".picker input").focus(),0);
  }
  $("addLineSave").onclick=async()=>{
    const requestId=$("dAddLine").dataset.requestId,line=$("addLineBox").querySelector(".line"),msg=$("addLineMsg"); msg.textContent="";
    const itemId=line?.dataset.item,qty=Number(line?.querySelector(".qtyin").value);
    if(!itemId){msg.textContent="กรุณาเลือกสินค้าจากรายการค้นหา";return;}
    if(!Number.isInteger(qty)||qty<1){msg.textContent="จำนวนต้องเป็นจำนวนเต็มบวก";return;}
    const purpose=line.querySelector(".purpose").value;if(activeRequestLines(requestId).some(l=>l.item_id===itemId&&(l.purpose||"sale")===purpose)){msg.textContent="สินค้านี้ในวัตถุประสงค์เดียวกันมีอยู่ในใบแล้ว หากต้องการเปลี่ยนจำนวนให้ใช้ \"แก้ไขจำนวน\"";return;}
    $("addLineSave").disabled=true;
    try{
      const{error}=await sb.rpc("request_dispatch_line_addition",{p_request_id:requestId,p_item_id:itemId,p_qty:qty,p_purpose:line.querySelector(".purpose").value,p_return_required:line.querySelector(".return-required").checked,p_line_note:line.querySelector(".line-note").value.trim()});
      if(error)throw error; $("dAddLine").close();
      toast(["founder","owner"].includes(currentRole) ? "เพิ่มสินค้าและตัดสต็อกแล้ว" : "ส่งรายการเพิ่มสินค้าไปรออนุมัติแล้ว ยังไม่ตัดสต็อก");
      await reload();
    }catch(error){msg.textContent=dbErr(error);}finally{$("addLineSave").disabled=false;}
  };
  async function additionAction(button){
    const id=button.dataset.addApprove||button.dataset.addReject||button.dataset.addCancel,a=dispatchAdditions.find(row=>row.id===id);
    if(!a||!canManageStock())return;
    const name=itemName(items.get(a.item_id));
    button.disabled=true;
    try{
      if(button.dataset.addApprove){
        if(!confirm(`อนุมัติเพิ่ม ${name} ${fmt(a.qty)} ชิ้น และตัดสต็อกทันที?`))return;
        const{error}=await sb.rpc("approve_dispatch_line_addition",{p_addition_id:id});if(error)throw error;toast("อนุมัติเพิ่มสินค้าและตัดสต็อกแล้ว");
      }else if(button.dataset.addReject){
        const reason=prompt("ระบุเหตุผลที่ปฏิเสธ");if(reason===null)return;if(reason.trim().length<2)throw new Error("กรุณาระบุเหตุผลอย่างน้อย 2 ตัวอักษร");
        const{error}=await sb.rpc("reject_dispatch_line_addition",{p_addition_id:id,p_reason:reason.trim()});if(error)throw error;toast("ปฏิเสธการเพิ่มสินค้าแล้ว ยอดไม่เปลี่ยน");
      }else{
        if(!confirm(`ยกเลิกการเพิ่ม ${name}?`))return;
        const{error}=await sb.rpc("cancel_dispatch_line_addition",{p_addition_id:id});if(error)throw error;toast("ยกเลิกการเพิ่มสินค้าแล้ว");
      }
      await reload();
    }catch(error){toast(dbErr(error));}finally{button.disabled=false;}
  }
  function revisionClick(e){const add=e.target.closest("[data-add-line]");if(add){openAddLine(add.dataset.addLine);return true;}const ab=e.target.closest("[data-add-approve],[data-add-reject],[data-add-cancel]");if(ab){additionAction(ab);return true;}return false;}
  function dispatchListClick(e){if(revisionClick(e))return;const qty=e.target.closest("[data-qty-edit],[data-qty-approve],[data-qty-reject]");if(qty)return quantityChangeAction(qty);const b=e.target.closest("[data-request-action]");if(b)dispatchAction(b);}
  $("pendingList").onclick = e => { if (e.target.closest("button")) document.activeElement?.matches("#pendingList .approve-qty") && document.activeElement.blur(); dispatchListClick(e); }; $("mineList").onclick = dispatchListClick;
  $("deliveryNoteList").onclick = e => { if(revisionClick(e))return; const ret=e.target.closest("[data-return-request]"); if(ret) return openReturn(ret.dataset.returnRequest); const qty=e.target.closest("[data-qty-edit],[data-qty-approve],[data-qty-reject]");if(qty)return quantityChangeAction(qty);const swap=e.target.closest("[data-item-change]");if(swap)return openItemChange(swap.dataset.itemChange);const voidButton=e.target.closest("[data-void-line]");if(voidButton)return openVoidLine(voidButton.dataset.voidLine);const b=e.target.closest("[data-request-action]"); if(b) dispatchAction(b); };
  $("deliveryNoteQuery").addEventListener("input", renderDeliveryNotes); $("deliveryNoteStatus").addEventListener("change", renderDeliveryNotes);

  function unresolvedInvoiceLines() {
    const approved = new Set(dispatchRequests.filter(r => r.status === "approved").map(r => r.id));
    return dispatchLines.filter(l => approved.has(l.request_id) && !l.voided_at && l.qty_change_status !== "pending" && !hasPendingRevision(l.request_id) && !l.invoice_id && !l.no_invoice_reason);
  }
  const customerLabel = (customer, endCustomer) => endCustomer ? `${customer || ""} → ${endCustomer}` : (customer || "");
  function entryEndCustomer(e) {
    if (!e.dispatch_request_line_id) return "";
    const line = dispatchLines.find(l => l.id === e.dispatch_request_line_id);
    return line ? (dispatchRequests.find(r => r.id === line.request_id)?.end_customer || "") : "";
  }
  function invoiceRequest(line) { return dispatchRequests.find(r => r.id === line.request_id); }
  function invoiceAge(request) { return Math.max(0, Math.floor((Date.now() - new Date(request.delivery_date || request.document_date).getTime()) / 86400000)); }
  function renderInvoices() {
    if (!canManageInvoices()) return;
    const waiting = unresolvedInvoiceLines().sort((a,b) => invoiceAge(invoiceRequest(b)) - invoiceAge(invoiceRequest(a)));
    $("invoiceWaitingCount").textContent = fmt(waiting.length);
    const groups = new Map(); waiting.forEach(line => { const r=invoiceRequest(line); if(!groups.has(r.id)) groups.set(r.id,{request:r,lines:[]}); groups.get(r.id).lines.push(line); });
    $("invoiceWaiting").innerHTML = groups.size ? `<div class="requests">${[...groups.values()].map(g => `<article class="request-card${invoiceAge(g.request) > INVOICE_LATE_DAYS ? " invoice-late" : ""}"><div class="request-head"><div><b>${esc(g.request.delivery_note_no)}</b><small>${esc(g.request.customer || "ไม่ระบุลูกค้า")} · ค้าง ${fmt(invoiceAge(g.request))} วัน</small>${invoiceAge(g.request) > INVOICE_LATE_DAYS ? `<span class="tag warning">เกิน ${INVOICE_LATE_DAYS} วัน</span>` : ""}</div><div class="btnrow"><button class="btn sm" data-print-request="${esc(g.request.id)}">พิมพ์ / บันทึก PDF</button><button class="btn sm" data-new-invoice-request="${esc(g.request.id)}">กำหนด INV</button></div></div><div class="request-lines">${g.lines.map(l=>`<div class="line-row"><span>${esc(lineName(l))}<small>${fmt(l.approved_qty || l.requested_qty)} ชิ้น · ${esc(purposeLabel[l.purpose] || purposeLabel.sale)}</small></span>${l.purpose !== "sale" ? `<button class="btn sm" data-no-invoice="${esc(l.id)}">ไม่ต้องเปิด INV</button>` : '<span class="tag">รอ INV</span>'}</div>`).join("")}</div></article>`).join("")}</div>` : '<div class="state"><h2>ไม่มีรายการรอเปิด INV</h2></div>';
    $("invoiceList").innerHTML = invoices.length ? `<div class="requests">${invoices.map(inv=>{const lines=dispatchLines.filter(l=>!l.voided_at&&l.invoice_id===inv.id);const requests=[...new Map(lines.map(l=>{const r=invoiceRequest(l);return r?[r.id,r]:null}).filter(Boolean)).values()];const notes=requests.map(r=>r.delivery_note_no).filter(Boolean);return `<article class="request-card invoice-card ${inv.status}"><div class="request-head"><div><b>${esc(inv.inv_no)}</b><small>${esc(thDate(inv.inv_date))} · ${esc(inv.customer || "ไม่ระบุลูกค้า")} · ${fmt(lines.length)} รายการ</small><small>${esc(notes.join(", ") || "ไม่มีรายการที่ผูก")}</small></div><span class="tag">${inv.status === "active" ? "ใช้งาน" : "ยกเลิก"}</span></div><div class="request-lines">${lines.map(l=>`<div class="line-row"><span>${esc(lineName(l))}<small>${esc(invoiceRequest(l)?.delivery_note_no || "–")} · ${fmt(l.approved_qty || l.requested_qty)} ชิ้น</small></span>${inv.status === "active" ? `<button class="btn sm" data-detach-invoice="${esc(l.id)}">ถอด</button>` : ""}</div>`).join("")}</div><div class="btnrow">${requests.map(r=>`<button class="btn sm" data-print-request="${esc(r.id)}">พิมพ์ ${esc(r.delivery_note_no || "ใบส่งของ")}</button>`).join("")}${inv.status === "active" ? `<button class="btn sm" data-edit-invoice="${esc(inv.id)}">แก้ไข / เพิ่มรายการ</button><button class="btn danger sm" data-cancel-invoice="${esc(inv.id)}">ยกเลิก INV</button>` : ""}</div></article>`}).join("")}</div>` : '<div class="state"><h2>ยังไม่มี INV</h2></div>';
    const noInvoice = dispatchLines.filter(l => !l.voided_at && l.no_invoice_reason && invoiceRequest(l)?.status === "approved");
    $("noInvoiceList").innerHTML = noInvoice.length ? `<div class="requests">${noInvoice.map(l=>`<article class="request-card"><div class="request-head"><div><b>${esc(lineName(l))}</b><small>${esc(invoiceRequest(l)?.delivery_note_no || "–")} · ${fmt(l.approved_qty || l.requested_qty)} ชิ้น</small><small>${esc(l.no_invoice_reason)}</small></div><button class="btn sm" data-clear-no-invoice="${esc(l.id)}">เปลี่ยนเป็นรอ INV</button></div></article>`).join("")}</div>` : '<div class="state"><h2>ไม่มีรายการ</h2></div>';
  }
  function renderInvoicePicker() {
    const customer = customerKey($("invCustomer").value), requestOnly = $("dInvoice").dataset.requestId, allCustomers = $("invAllCustomers").checked;
    $("invAllCustomersRow").hidden = !!requestOnly;
    const available = unresolvedInvoiceLines().filter(l => { const r=invoiceRequest(l); return requestOnly ? r.id===requestOnly : (allCustomers || !customer || customerKey(r.customer)===customer); });
    const groups = new Map(); available.forEach(l=>{const r=invoiceRequest(l);if(!groups.has(r.id))groups.set(r.id,{request:r,lines:[]});groups.get(r.id).lines.push(l);});
    $("invoicePicker").innerHTML = groups.size ? [...groups.values()].map(g=>`<fieldset class="invoice-group"><legend>${esc(g.request.delivery_note_no)} · ${esc(g.request.customer || "ไม่ระบุลูกค้า")}</legend>${g.lines.map(l=>`<label><input type="checkbox" value="${esc(l.id)}" data-customer="${esc(g.request.customer||"")}"> <span>${esc(lineName(l))} · ${fmt(l.approved_qty || l.requested_qty)} ชิ้น</span></label>`).join("")}</fieldset>`).join("") : '<p class="note">ไม่มีรายการที่ยังไม่ผูก INV ของลูกค้านี้</p>';
    updateInvoiceCustomerWarning();
  }
  function updateInvoiceCustomerWarning() {
    const customer=customerKey($("invCustomer").value);
    $("invCustomerWarning").hidden=![...$("invoicePicker").querySelectorAll('input:checked')].some(x=>customerKey(x.dataset.customer)!==customer);
  }
  // One ERP invoice may cover several delivery notes: typing an INV number that already exists
  // switches the form to "add these lines to that invoice" instead of creating a duplicate.
  function existingInvoiceForNumber() {
    if ($("dInvoice").dataset.invoiceId) return null;
    const no = $("invNo").value.trim().toUpperCase();
    return no ? invoices.find(inv => String(inv.inv_no || "").trim().toUpperCase() === no) || null : null;
  }
  function invoiceNotes(invoiceId) {
    return [...new Set(dispatchLines.filter(l => !l.voided_at && l.invoice_id === invoiceId).map(l => invoiceRequest(l)?.delivery_note_no).filter(Boolean))];
  }
  function updateExistingInvoiceNote() {
    const inv = existingInvoiceForNumber(), note = $("invExistingNote"), d = $("dInvoice").dataset;
    if (inv && !d.typedDate) { d.typedDate = $("invDate").value; d.typedCustomer = $("invCustomer").value; }
    if (inv?.status === "active") {
      const notes = invoiceNotes(inv.id);
      note.textContent = `${inv.inv_no} มีอยู่แล้ว${notes.length ? ` (ผูกกับ ${notes.join(", ")})` : ""} รายการที่เลือกจะถูกเพิ่มเข้า INV เดิม โดยใช้วันที่และลูกค้าของ INV เดิม`;
      $("invDate").value = inv.inv_date?.slice(0,10) || $("invDate").value; $("invCustomer").value = inv.customer || "";
    } else if (inv) {
      note.textContent = `${inv.inv_no} ถูกยกเลิกไปแล้ว ใช้เลขนี้ซ้ำไม่ได้`;
    } else if (d.typedDate !== undefined) {
      $("invDate").value = d.typedDate; $("invCustomer").value = d.typedCustomer || ""; delete d.typedDate; delete d.typedCustomer;
    }
    note.hidden = !inv; $("invDate").disabled = !!inv; $("invCustomer").disabled = !!inv;
    $("invSave").textContent = t(inv?.status === "active" ? "เพิ่มเข้า INV เดิม" : "บันทึก INV");
    if (!$("dInvoice").dataset.requestId && !$("invoicePicker").querySelector("input:checked")) renderInvoicePicker(); else updateInvoiceCustomerWarning();
  }
  function openInvoiceForm(invoiceId, requestId) {
    if (!canManageInvoices()) return;
    const inv=invoiceId?invoiceById(invoiceId):null, request=requestId?dispatchRequests.find(r=>r.id===requestId):null;
    $("dInvoice").dataset.invoiceId=invoiceId||""; $("dInvoice").dataset.requestId=requestId||"";
    $("invTitle").textContent=inv?`แก้ไข ${inv.inv_no}`:"บันทึก INV"; $("invNo").value=inv?.inv_no||""; $("invDate").value=inv?.inv_date?.slice(0,10)||today(); $("invCustomer").value=inv?.customer||request?.customer||""; $("invMsg").textContent="";
    const d=$("dInvoice").dataset; delete d.typedDate; delete d.typedCustomer; $("invAllCustomers").checked=false; updateExistingInvoiceNote();
    fillDatalist($("invoiceCustomerList"),customerList.length?CUST.pickList(customerList):[...new Set(dispatchRequests.filter(r=>r.status==="approved"&&r.customer).map(r=>r.customer))].sort()); checkCustomerField("invCustomer","invCust"); renderInvoicePicker(); openDlg($("dInvoice"));
  }
  $("newInvoiceBtn").onclick=()=>openInvoiceForm();
  $("invNo").addEventListener("input",updateExistingInvoiceNote); $("invAllCustomers").addEventListener("change",renderInvoicePicker);
  $("invCustomer").addEventListener("change",()=>{checkCustomerField("invCustomer","invCust");if($("invoicePicker").querySelector('input:checked'))updateInvoiceCustomerWarning();else renderInvoicePicker();});
  $("invCustomer").addEventListener("input",()=>{if($("invoicePicker").querySelector('input:checked'))updateInvoiceCustomerWarning();else renderInvoicePicker();}); $("invoicePicker").addEventListener("change",updateInvoiceCustomerWarning);
  $("invSave").onclick=async()=>{if(!canManageInvoices())return;const id=$("dInvoice").dataset.invoiceId,lines=[...$("invoicePicker").querySelectorAll('input:checked')].map(x=>x.value);$("invMsg").textContent="";if(!$("invCustomer").disabled&&!checkCustomerField("invCustomer","invCust",true)){$("invMsg").textContent=newCustomerMessage;return;}if(!$("invNo").value.trim()||!$("invDate").value){$("invMsg").textContent=t("กรุณาระบุเลขที่และวันที่ INV");return;}$("invSave").disabled=true;try{let error;if(id){({error}=await sb.rpc("update_invoice",{p_invoice_id:id,p_inv_no:$("invNo").value,p_inv_date:$("invDate").value,p_customer:$("invCustomer").value}));if(!error&&lines.length)({error}=await sb.rpc("attach_invoice_lines",{p_invoice_id:id,p_line_ids:lines}));}else{if(!lines.length)throw new Error("เลือกรายการอย่างน้อยหนึ่งรายการ");const existing=existingInvoiceForNumber();if(existing&&existing.status!=="active")throw new Error(`${existing.inv_no} ถูกยกเลิกไปแล้ว ใช้เลขนี้ซ้ำไม่ได้`);if(existing){({error}=await sb.rpc("attach_invoice_lines",{p_invoice_id:existing.id,p_line_ids:lines}));if(!error){$("dInvoice").close();toast(`เพิ่มรายการเข้า ${existing.inv_no} แล้ว`);await reload();setTab("invoices");return;}}else{({error}=await sb.rpc("create_invoice",{p_inv_no:$("invNo").value,p_inv_date:$("invDate").value,p_customer:$("invCustomer").value,p_line_ids:lines}));if(error?.code==="23505"){await reload();updateExistingInvoiceNote();throw new Error("เลข INV นี้เพิ่งถูกบันทึกจากอีกเครื่อง กด \"เพิ่มเข้า INV เดิม\" อีกครั้งเพื่อเพิ่มรายการเข้าไป");}}}if(error)throw error;$("dInvoice").close();toast("บันทึก INV แล้ว");await reload();setTab("invoices");}catch(error){$("invMsg").textContent=dbErr(error);}finally{$("invSave").disabled=false;}};
  $("viewInvoices").addEventListener("click",async e=>{const print=e.target.closest("[data-print-request]"),newBtn=e.target.closest("[data-new-invoice-request]"),edit=e.target.closest("[data-edit-invoice]"),detach=e.target.closest("[data-detach-invoice]"),cancel=e.target.closest("[data-cancel-invoice]"),noInv=e.target.closest("[data-no-invoice]"),clearNoInv=e.target.closest("[data-clear-no-invoice]");if(print)return openDeliveryNote(print.dataset.printRequest);if(newBtn)return openInvoiceForm(null,newBtn.dataset.newInvoiceRequest);if(edit)return openInvoiceForm(edit.dataset.editInvoice);try{if(detach){if(!await UX.confirmHold(t("ถอดรายการนี้ออกจาก INV?"), { confirmLabel: t("ถอดออกจาก INV"), cancelLabel: t("ไม่ถอด"), hint: t("กดค้างไว้ 1.5 วินาทีเพื่อยืนยัน") }))return;const{error}=await sb.rpc("detach_invoice_line",{p_line_id:detach.dataset.detachInvoice});if(error)throw error;}else if(cancel){if(!await UX.confirmHold(t("ยกเลิก INV และคืนทุกรายการเป็นรอ INV?"), { confirmLabel: t("ยกเลิก INV"), cancelLabel: t("ไม่ยกเลิก"), hint: t("กดค้างไว้ 1.5 วินาทีเพื่อยืนยัน") }))return;const{error}=await sb.rpc("cancel_invoice",{p_invoice_id:cancel.dataset.cancelInvoice});if(error)throw error;}else if(noInv){const reason=prompt(t("เหตุผลที่ไม่ต้องเปิด INV"));if(reason===null)return;const{error}=await sb.rpc("mark_line_no_invoice",{p_line_id:noInv.dataset.noInvoice,p_reason:reason});if(error)throw error;}else if(clearNoInv){if(!confirm(t("เปลี่ยนรายการนี้กลับเป็นรอ INV?")))return;const{error}=await sb.rpc("clear_line_no_invoice",{p_line_id:clearNoInv.dataset.clearNoInvoice});if(error)throw error;}else return;await reload();renderInvoices();}catch(error){toast(dbErr(error));}});

  function renderAudit() {
    if (!canManageStock()) return;
    $("auditCount").textContent = `${fmt(deletedEntries.length)} รายการที่ถูกลบ`;
    $("auditList").innerHTML = deletedEntries.length ? `<div class="log">${deletedEntries.map(e => {
      const item = items.get(e.item_id);
      const who = canManageUsers() ? recorderLabel(e.deleted_by, e.source) : e.deleted_by === session?.user.id ? "คุณ" : "พนักงาน";
      return `<div class="row"><div class="m">${esc(item ? itemName(item) : (e.model || e.code || "รายการ"))}</div><div class="q ${e.kind}">${e.kind === "in" ? "+" : "−"}${fmt(e.qty)}<small>${e.kind === "in" ? "รับเข้า" : "ส่งออก"}</small></div><div class="s">${esc(thDate(e.date))}  |  ${esc(e.customer || "–")}  |  ${esc(e.doc_no || "–")}<br>ลบเมื่อ ${esc(new Date(e.deleted_at).toLocaleString(locale))} โดย ${esc(who)}</div></div>`;
    }).join("")}</div>` : '<div class="state"><h2>ยังไม่มีรายการที่ถูกลบ</h2></div>';
  }

  function renderChangeLog() {
    if (!canManageUsers()) return;
    $("changesCount").textContent = `แสดง ${fmt(stockChanges.length)} การเปลี่ยนแปลง${moreStockChanges ? "ล่าสุด" : "ทั้งหมด"} (เริ่มเก็บตั้งแต่เปิดใช้ระบบบันทึก)`;
    const labels = { insert: "เพิ่ม", update: "แก้ไข", delete: "ลบ", soft_delete: "ลบรายการ", void_line: "ลบจากคำขอเบิก", undo_decision: "ย้อนการตัดสต๊อก", request_qty_change: "ขอแก้จำนวน", approve_qty_change: "อนุมัติแก้จำนวน", reject_qty_change: "ปฏิเสธแก้จำนวน", request_add_line: "ขอเพิ่มสินค้า", approve_add_line: "อนุมัติเพิ่มสินค้า", reject_add_line: "ปฏิเสธเพิ่มสินค้า", cancel_add_line: "ยกเลิกเพิ่มสินค้า", link: "ผูก", unlink: "ถอด", cancel: "ยกเลิก", no_invoice: "ไม่ต้องเปิด INV", clear_no_invoice: "ยกเลิกสถานะไม่เปิด INV" };
    const opened = new Set([...$("changesList").querySelectorAll("details[open]")].map(d => d.dataset.change));
    $("changesList").innerHTML = stockChanges.length ? `<div class="log">${stockChanges.map(c => {
      const data = c.after_data || c.before_data || {};
      const title = c.entity === "items" ? "สินค้า" : c.entity === "movements" ? "รายการรับเข้า/ส่งออก" : c.entity === "invoices" ? " INV" : c.entity === "dispatch_lines" ? "รายการคำขอเบิก" : c.entity === "dispatch_line_additions" ? "ในใบส่งของ" : "รายการ INV";
      const model = data.model || data.code || (data.item_id && items.get(data.item_id) ? itemName(items.get(data.item_id)) : "") || c.entity_id;
      const actor = c.actor_id ? (staffNames[c.actor_id] || "บัญชีที่ไม่อยู่ในทีม") : "ระบบ/ผู้ดูแลฐานข้อมูล";
      return `<details class="row change-row" data-change="${esc(c.id)}"${opened.has(String(c.id)) ? " open" : ""}><summary><b>${esc(labels[c.action] || c.action)}${esc(title)}: ${esc(model)}</b><small>${esc(new Date(c.occurred_at).toLocaleString(locale))} · ${esc(actor)}</small></summary><div class="change-data"><strong>ก่อน</strong><pre>${esc(c.before_data ? JSON.stringify(c.before_data, null, 2) : "–")}</pre><strong>หลัง</strong><pre>${esc(c.after_data ? JSON.stringify(c.after_data, null, 2) : "–")}</pre></div></details>`;
    }).join("")}</div>${moreStockChanges ? '<button class="btn" type="button" id="loadMoreChanges">โหลดรายการเก่าเพิ่ม</button>' : ""}` : '<div class="state"><h2>ยังไม่มีการเปลี่ยนแปลงหลังเปิดใช้ log</h2></div>';
  }
  $("changesList").addEventListener("click", async event => {
    const button = event.target.closest("#loadMoreChanges");
    if (!button || !canManageUsers() || !moreStockChanges || !stockChanges.length) return;
    button.disabled = true;
    const { data, error } = await sb.from("stock_audit")
      .select("id,occurred_at,actor_id,entity,entity_id,action,before_data,after_data")
      .lt("id", stockChanges[stockChanges.length - 1].id).order("id", { ascending: false }).limit(201);
    if (error) { button.disabled = false; toast("โหลด log เก่าไม่สำเร็จ"); return; }
    const have = new Set(stockChanges.map(c => c.id));   // a reload may have finished meanwhile
    stockChanges.push(...data.slice(0, 200).filter(c => !have.has(c.id)));
    moreStockChanges = data.length > 200;
    renderChangeLog();
  });

  function renderAll() {
    recompute();
    const its = [...items.values()];
    fillSelect($("fType"), [...new Set(its.map(i => i.type))].sort(), "ทุกประเภท");
    fillSelect($("fDept"), [...new Set(its.map(i => i.dept))].sort(), "ทุกแผนก");
    if (canRecord()) {
      fillDatalist($("typeList"), [...new Set(its.map(i => i.type))].sort());
      fillDatalist($("itemDeptList"), [...new Set(its.map(i => i.dept))].sort());
      const sorted = [...entries].sort(newerFirst);
      const recent = a => [...new Set(a.filter(Boolean))].slice(0, 80);
      fillDatalist($("custList"), customerList.length ? CUST.pickList(customerList) : recent(sorted.map(e => e.customer)));
      fillDatalist($("endCustList"), CUST.endPickList(customerList));
      fillDatalist($("deptList"), [...new Set(entries.map(e => e.dept).filter(Boolean))].sort());
      fillDatalist($("saleList"), recent(sorted.map(e => e.sale)));
    }
    renderAlerts(); renderList();
    if (!$("viewDashboard").hidden) renderDashboard();
    if (!$("viewValue").hidden) renderStockValue();
    if (!$("viewWarehouse").hidden) WH.render();
    renderCountBanner(); if (!$("viewCount").hidden) renderCountSafe();
    const pendingCount = dispatchRequests.filter(isWaitingForMe).length;
    $("pendingBadge").textContent = pendingCount ? `(${pendingCount})` : "";
    const invoiceWaitingCount = unresolvedInvoiceLines().length;
    $("invoiceBadge").textContent = invoiceWaitingCount ? `(${invoiceWaitingCount})` : "";
    if (!$("viewLog").hidden) renderLog();
    if (!$("viewAudit").hidden) renderAudit();
    if (!$("viewChanges").hidden) renderChangeLog();
    // While a quantity is being typed the list waits for the next reload, so the keyboard stays open.
    if (!$("viewPending").hidden && !document.activeElement?.matches("#pendingList .approve-qty")) renderDispatchRequests("pending");
    if (!$("viewMine").hidden) renderDispatchRequests("mine");
    if (!$("viewDeliveryNotes").hidden) renderDeliveryNotes();
    if (!$("viewInvoices").hidden) renderInvoices();
    if ($("dItem").open && $("dItem").dataset.id && items.has($("dItem").dataset.id)) openItem($("dItem").dataset.id);
  }

  /* ---------- item detail ---------- */
  function openItem(id) {
    const it = items.get(id); if (!it) return;
    const c = calc.get(id);
    $("dItem").dataset.id = id;
    $("iTitle").textContent = itemName(it); $("iSub").textContent = it.model ? it.spec : "";
    if (mode === "visitor") {
      $("iBody").innerHTML = `${photoTag(it, "in-detail", 220, false)}<div class="flow" style="grid-template-columns:1fr"><div class="bal"><small>คงเหลือ</small><b class="${c.bal < 0 ? "neg" : ""}">${fmt(c.bal)}</b></div></div>
        <dl class="meta"><dt>รหัสสินค้า</dt><dd>${esc(it.code || "–")}</dd><dt>ประเภท</dt><dd>${esc(it.type)}</dd><dt>แผนก</dt><dd>${esc(it.dept)}</dd></dl>
        <p class="note">สอบถามรายละเอียดเพิ่มเติมกับฝ่ายขาย</p>`;
      openDlg($("dItem")); return;
    }
    const hist = entries.filter(e => e.item_id === id).sort(newerFirst);
    const avg = Number(it.avg_month), rop = Number(it.rop) || 0;
    const cover = avg > 0 ? c.bal / avg : null;
    let h = `${photoTag(it, "in-detail", 220, false)}<div class="flow"><div><small>ยอดยกมา</small><b>${fmt(Number(it.opening))}</b></div><div><small>รับเข้า</small><b>${fmt(c.inQ)}</b></div><div><small>ส่งออก</small><b>${fmt(c.out)}</b></div><div class="bal"><small>คงเหลือ</small><b class="${c.bal < 0 ? "neg" : ""}">${fmt(c.bal)}</b></div></div>
      ${canRecord() || canManageStock() ? `<div class="btnrow">${canDispatch() ? `<button class="btn primary sm" type="button" data-act="out">${["warehouse","admin"].includes(currentRole) ? "ส่งคำขอเบิกรายการนี้" : "เบิกรายการนี้"}</button>` : ""}${canReceive() ? '<button class="btn sm" type="button" data-act="in">รับเข้า</button>' : ""}${canManageStock() ? '<button class="btn sm" type="button" data-act="count">ปรับยอดตามการนับ</button><button class="btn sm" type="button" data-act="edit">แก้ไขข้อมูลสินค้า</button>' : ""}</div>` : ""}
      <dl class="meta"><dt>รหัสสินค้า</dt><dd>${esc(it.code || "–")}</dd><dt>ประเภท</dt><dd>${esc(it.type)}</dd><dt>แผนก</dt><dd>${esc(it.dept)}</dd><dt>ที่เก็บ</dt><dd>${esc(it.loc || "–")}</dd>${WH.placesText(it) ? `<dt>ตำแหน่งในผังคลัง</dt><dd>${esc(WH.placesText(it))} <button type="button" class="btn sm" data-act="map">ดูในผัง 3D</button></dd>` : ""}
      ${it.avg_month != null ? `<dt>ขายเฉลี่ยต่อเดือน</dt><dd>${fmt(avg)} ชิ้น${demandNote(it)}</dd>` : ""}${rop ? `<dt>จุดสั่งผลิต</dt><dd>${fmt(rop)} ชิ้น${c.status ? " (" + statusLabel[c.status] + ")" : ""}</dd>` : ""}${onOrder.get(id) ? `<dt>สั่งผลิตแล้ว รอของ</dt><dd>${fmt(onOrder.get(id).remaining)} ชิ้น · ${esc(onOrder.get(id).lots.join(", "))} · สั่งเมื่อ ${thDate(onOrder.get(id).since)}</dd>` : ""}
      ${cover !== null ? `<dt>พอขายอีกประมาณ</dt><dd>${fmt(cover)} เดือน</dd>` : ""}${itemCostLine(id, c.bal)}<dt>หมายเหตุ</dt><dd>${esc(it.remark || "–")}</dd></dl><h3>ประวัติรับเข้า/ส่งออก</h3>`;
    if (!hist.length) h += `<p class="note">ยังไม่มีรายการรับเข้าหรือส่งออกของสินค้านี้</p>`;
    else {
      h += `<div class="tbl"><table><thead><tr><th>วันที่</th><th>ลูกค้า / เอกสาร</th><th>แผนก</th><th class="n">ส่งออก</th><th class="n">รับเข้า</th><th>ผู้บันทึก</th></tr></thead><tbody>`;
      hist.forEach(e => {
        h += `<tr class="entry-row" data-eid="${esc(e.id)}" tabindex="0"><td>${esc(thDate(e.date))}</td><td class="w">${esc([e.customer, e.doc_no].filter(Boolean).join(" / ") || "–")}${e.note ? `<br><small>${esc(e.note)}</small>` : ""}</td><td>${esc(e.dept || "–")}</td><td class="n">${e.kind === "out" ? fmt(e.qty) : ""}</td><td class="n in">${e.kind === "in" ? fmt(e.qty) : ""}</td><td>${esc(recorderLabel(e.created_by, e.source))}</td></tr>`;
      });
      h += `</tbody></table></div>`;
    }
    $("iBody").innerHTML = h;
    openDlg($("dItem"));
  }
  $("iBody").addEventListener("click", e => {
    const entryRow = e.target.closest("[data-eid]"); if (entryRow) { openEntry(entryRow.dataset.eid); return; }
    const b = e.target.closest("button"); if (!b) return;
    const id = $("dItem").dataset.id;
    if (b.dataset.del) return confirmDelete(b.dataset.del);
    const a = b.dataset.act;
    if (a === "map") { $("dItem").close(); setTab("warehouse"); WH.show(id); return; }
    if ((a === "out" && canDispatch()) || (a === "in" && canReceive())) { $("dItem").close(); openEntryForm(a, id); }
    if (canManageStock() && a === "count") openCount(id);
    if (canManageStock() && a === "edit") openEdit(id);
  });
  $("iBody").addEventListener("keydown", e => { const row=e.target.closest("[data-eid]"); if(row && (e.key==="Enter" || e.key===" ")){e.preventDefault();openEntry(row.dataset.eid);} });
  function openEntry(eid) {
    const e = entries.find(x => x.id === eid); if (!e) return;
    $("dItem").dataset.id = "";
    const linked = e.item_id && items.has(e.item_id), it = linked ? items.get(e.item_id) : null;
    $("iTitle").textContent = it ? itemName(it) : (e.model || e.code || "รายการ"); $("iSub").textContent = e.kind === "in" ? "รายละเอียดรับเข้า" : "รายละเอียดส่งออก";
    $("iBody").innerHTML = `<dl class="meta"><dt>วันที่</dt><dd>${esc(thDate(e.date))}</dd><dt>รหัส</dt><dd>${esc(e.code || "–")}</dd><dt>${e.kind === "in" ? "รับเข้า" : "ส่งออก"}</dt><dd>${fmt(e.qty)} ชิ้น</dd><dt>ลูกค้า</dt><dd>${esc(e.customer || "–")}</dd><dt>เอกสาร</dt><dd>${esc(e.doc_no || "–")}</dd><dt>แผนก</dt><dd>${esc(e.dept || "–")}</dd>${e.sale ? `<dt>เซลส์</dt><dd>${esc(e.sale)}</dd>` : ""}${e.note ? `<dt>หมายเหตุ</dt><dd>${esc(e.note)}</dd>` : ""}<dt>ผู้บันทึก</dt><dd>${esc(recorderLabel(e.created_by, e.source))}</dd></dl>
      ${linked ? "" : '<p class="note">รายการนี้ไม่ถูกนับเข้าสต็อกของสินค้าใด เพราะรหัสไม่ตรงกับรายการสินค้า</p>'}
      ${canDeleteEntry(e) ? `<div class="btnrow"><button class="btn sm danger" type="button" data-del="${esc(e.id)}">ลบรายการนี้</button></div>` : ""}`;
    openDlg($("dItem"));
  }

  /* ---------- entry form ---------- */
  let formKind = "out";
  let scannerSession = null, scannerWorkerPromise = null, tesseractPromise = null;
  let scannerHistoryId = null, scannerHistoryPending = null, resolveScannerHistory = null;
  let scannerSequence = 0;
  const scannerActive = run => !!run && scannerSession === run && $("scanner").open && $("dEntry").open;
  function loadTesseract() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    if (tesseractPromise) return tesseractPromise;
    tesseractPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
      script.async = true; script.onload = () => resolve(window.Tesseract); script.onerror = () => reject(new Error("OCR_UNAVAILABLE"));
      document.head.appendChild(script);
    }).catch(err => { tesseractPromise = null; throw err; });
    return tesseractPromise;
  }
  const scannerProducts = () => [...items.values()].map(it => ({ id: it.id, code: it.code || "", model: it.model || "", dept: it.dept || "" }));
  function scannerLineFor(itemId) {
    const existing = [...$("eLines").children].find(line => line.dataset.item === String(itemId));
    if (existing) return existing;
    const empty = [...$("eLines").children].find(line => !line.dataset.item && !line.querySelector(".picker input").value.trim() && !line.querySelector(".qtyin").value);
    return empty || addLine();
  }
  function acceptScannedItem(itemId, cartonQty, run = scannerSession) {
    // A result from an earlier camera session must never mutate a new/closed form.
    if (!$("dEntry").open) { stopScanner(); return; }
    if (!scannerActive(run) || run.resolved || !items.has(String(itemId))) return;
    run.resolved = true;
    clearTimeout(run.timer);
    const line = scannerLineFor(itemId);
    pick(line, String(itemId));
    if (cartonQty) line.dataset.cartonQty = cartonQty;
    updateLineInfo(line);
    $("scannerFrame").classList.add("found");
    if (navigator.vibrate) navigator.vibrate(80);
    $("scanProduct").textContent = "สแกนรุ่นถัดไป";
    run.returnTimer = setTimeout(() => {
      if (!scannerActive(run)) return;
      stopScanner();
      if ($("dEntry").open && line.isConnected) {
        line.scrollIntoView({ behavior: "smooth", block: "center" });
        line.querySelector(".qtyin").focus();
      }
    }, 280);
  }
  function showScannerCandidates(result) {
    const box = $("scannerResults");
    if (!result.candidates.length) { box.hidden = true; return; }
    box.innerHTML = `<p>พบข้อมูลใกล้เคียง กรุณาเลือกสินค้า</p>${result.candidates.map(c => `<button type="button" data-item="${esc(c.product.id)}"${result.cartonQty ? ` data-carton="${result.cartonQty}"` : ""}><b>${esc(itemName(items.get(String(c.product.id))))}</b><small>${esc(c.product.code || "ไม่มีรหัส")} · ${esc(c.product.dept || "ไม่ระบุแผนก")}</small></button>`).join("")}`;
    box.hidden = false;
  }
  function getScannerWorker() {
    // Share initialization across quick close/reopen cycles, as well as the worker.
    if (!scannerWorkerPromise) {
      scannerWorkerPromise = (async () => {
        const Tesseract = await loadTesseract();
        if (!Tesseract) throw new Error("OCR_UNAVAILABLE");
        const worker = await Tesseract.createWorker("eng", 1);
        try {
          await worker.setParameters({ tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-' ", tessedit_pageseg_mode: "6" });
          return worker;
        } catch (error) { await worker.terminate(); throw error; }
      })().catch(error => { scannerWorkerPromise = null; throw error; });
    }
    return scannerWorkerPromise;
  }
  function scannerCrop() {
    const video = $("scannerVideo"), frame = $("scannerFrame"), canvas = document.createElement("canvas");
    const videoRect = video.getBoundingClientRect(), frameRect = frame.getBoundingClientRect();
    const intrinsicWidth = video.videoWidth, intrinsicHeight = video.videoHeight;
    if (!intrinsicWidth || !intrinsicHeight || !videoRect.width || !videoRect.height) throw new Error("CAMERA_NOT_READY");

    // The video is rendered with object-fit: cover. Convert the visible frame
    // from viewport coordinates back into intrinsic camera-pixel coordinates.
    // This is recalculated for every OCR frame, so rotation and camera aspect
    // changes are reflected without retaining stale geometry.
    const coverScale = Math.max(videoRect.width / intrinsicWidth, videoRect.height / intrinsicHeight);
    const renderedWidth = intrinsicWidth * coverScale, renderedHeight = intrinsicHeight * coverScale;
    const cropOffsetX = (videoRect.width - renderedWidth) / 2;
    const cropOffsetY = (videoRect.height - renderedHeight) / 2;
    const rawLeft = (frameRect.left - videoRect.left - cropOffsetX) / coverScale;
    const rawTop = (frameRect.top - videoRect.top - cropOffsetY) / coverScale;
    const rawRight = (frameRect.right - videoRect.left - cropOffsetX) / coverScale;
    const rawBottom = (frameRect.bottom - videoRect.top - cropOffsetY) / coverScale;
    const sx = Math.max(0, Math.min(intrinsicWidth, rawLeft));
    const sy = Math.max(0, Math.min(intrinsicHeight, rawTop));
    const right = Math.max(sx, Math.min(intrinsicWidth, rawRight));
    const bottom = Math.max(sy, Math.min(intrinsicHeight, rawBottom));
    const sw = right - sx, sh = bottom - sy;
    if (sw < 1 || sh < 1) throw new Error("CAMERA_FRAME_OUTSIDE_VIDEO");

    canvas.width = Math.max(1, Math.min(Math.round(sw), 1400));
    canvas.height = Math.max(1, Math.round(sh * canvas.width / sw));
    canvas.getContext("2d", { willReadFrequently: true }).drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    return canvas;
  }
  async function scanFrame(run) {
    if (!scannerActive(run) || !run.stream || run.busy || run.resolved) return;
    run.busy = true;
    try {
      $("scannerStatus").textContent = "กำลังเตรียมระบบอ่านรหัส ครั้งแรกอาจใช้เวลาสักครู่";
      const worker = await getScannerWorker();
      if (!scannerActive(run)) return;
      $("scannerStatus").textContent = "กำลังอ่านรหัสสินค้าและชื่อรุ่น…";
      const { data } = await worker.recognize(scannerCrop());
      if (!scannerActive(run) || run.resolved) return;
      const result = window.SWEEO_SCANNER.matchProducts(data.text || "", scannerProducts());
      if (result.match) { acceptScannedItem(result.match.id, result.cartonQty, run); return; }
      showScannerCandidates(result);
      $("scannerStatus").textContent = result.candidates.length ? "ยังไม่ชัดเจน เลือกสินค้าด้านล่างหรือเล็งกล้องใหม่" : "ยังไม่พบรหัสสินค้า ลองขยับฉลากให้อยู่ในกรอบ";
    } catch (err) {
      if (scannerActive(run)) $("scannerStatus").textContent = err.message === "OCR_UNAVAILABLE" ? "โหลดระบบอ่านรหัสไม่สำเร็จ กรุณาพิมพ์รหัสเอง" : "อ่านภาพไม่สำเร็จ กำลังลองใหม่";
    } finally {
      run.busy = false;
      if (scannerActive(run) && !run.resolved && run.stream) run.timer = setTimeout(() => scanFrame(run), 700);
    }
  }
  async function openScanner() {
    if (!$("dEntry").open || scannerSession) return;
    // Wait for the previous scanner-only history entry to be removed.
    if (scannerHistoryPending) await scannerHistoryPending;
    if (!$("dEntry").open || scannerSession) return;
    if (!window.SWEEO_SCANNER || !navigator.mediaDevices?.getUserMedia) { toast("อุปกรณ์นี้ไม่รองรับกล้อง กรุณาพิมพ์รหัสเอง"); return; }
    const run = { id: ++scannerSequence, stream: null, busy: false, resolved: false, torch: false, timer: null, returnTimer: null };
    scannerSession = run;
    $("scannerResults").hidden = true; $("scannerResults").innerHTML = ""; $("scannerFrame").classList.remove("found");
    $("scannerStatus").textContent = "กำลังเปิดกล้อง…";
    $("scannerTorch").hidden = true; $("scannerTorch").disabled = false; $("scannerTorch").classList.remove("on"); $("scannerTorch").textContent = "เปิดไฟฉาย";
    // showModal puts the camera above dEntry in the browser's top layer.
    $("scanner").showModal();
    document.body.classList.add("scanner-open");
    try {
      scannerHistoryId = `scanner-${Date.now()}-${run.id}`;
      history.pushState({ ...history.state, sweeoScanner: scannerHistoryId }, "");
    } catch (_) { scannerHistoryId = null; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      if (!scannerActive(run)) { stream.getTracks().forEach(track => track.stop()); return; }
      run.stream = stream;
      $("scannerVideo").srcObject = stream; await $("scannerVideo").play();
      if (!scannerActive(run)) return;
      const caps = stream.getVideoTracks()[0]?.getCapabilities?.() || {};
      $("scannerTorch").hidden = !caps.torch;
      scanFrame(run);
    } catch (_) {
      if (!scannerActive(run)) return;
      run.stream?.getTracks().forEach(track => track.stop()); run.stream = null;
      $("scannerVideo").srcObject = null;
      $("scannerStatus").textContent = "เปิดกล้องไม่ได้ กรุณาอนุญาตใช้กล้องหรือพิมพ์รหัสเอง";
    }
  }
  function stopScanner({ fromHistory = false, leavingPage = false } = {}) {
    const run = scannerSession;
    scannerSession = null; // Invalidate getUserMedia, worker and OCR continuations first.
    if (run) {
      clearTimeout(run.timer); clearTimeout(run.returnTimer);
      run.stream?.getTracks().forEach(track => track.stop());
      run.stream = null;
    }
    $("scannerVideo").pause(); $("scannerVideo").srcObject = null;
    if ($("scanner").open) $("scanner").close();
    document.body.classList.remove("scanner-open");
    const ownsHistory = scannerHistoryId && history.state?.sweeoScanner === scannerHistoryId;
    scannerHistoryId = null;
    if (ownsHistory && !fromHistory) {
      if (leavingPage) {
        const state = { ...history.state }; delete state.sweeoScanner;
        history.replaceState(state, "");
      } else {
        scannerHistoryPending = new Promise(resolve => { resolveScannerHistory = resolve; });
        history.back();
      }
    }
  }
  $("scanProduct").onclick = openScanner;
  $("scannerClose").onclick = () => stopScanner();
  $("scanner").addEventListener("cancel", event => {
    event.preventDefault(); event.stopPropagation(); stopScanner();
  });
  $("scanner").addEventListener("close", () => { if (!$("scanner").open) stopScanner(); });
  $("dEntry").addEventListener("close", () => stopScanner());
  window.addEventListener("popstate", () => {
    if (resolveScannerHistory) {
      const resolve = resolveScannerHistory;
      resolveScannerHistory = null; scannerHistoryPending = null; resolve();
    }
    if (scannerSession && history.state?.sweeoScanner !== scannerHistoryId) stopScanner({ fromHistory: true });
  });
  window.addEventListener("pagehide", () => stopScanner({ leavingPage: true }));
  document.addEventListener("visibilitychange", () => { if (document.hidden && scannerSession) stopScanner(); });
  $("scannerManual").onclick = () => {
    stopScanner();
    if (!$("dEntry").open) return;
    const line = [...$("eLines").children].find(x => !x.dataset.item) || addLine();
    line.querySelector(".picker input").focus();
  };
  $("scannerResults").onclick = e => { const button = e.target.closest("button[data-item]"); if (button) acceptScannedItem(button.dataset.item, Number(button.dataset.carton) || null); };
  $("scannerTorch").onclick = async () => {
    const run = scannerSession, track = run?.stream?.getVideoTracks()[0];
    if (!scannerActive(run) || !track) return;
    const torch = !run.torch;
    $("scannerTorch").disabled = true;
    try {
      await track.applyConstraints({ advanced: [{ torch }] });
      if (!scannerActive(run)) return;
      run.torch = torch;
      $("scannerTorch").classList.toggle("on", torch); $("scannerTorch").textContent = torch ? "ปิดไฟฉาย" : "เปิดไฟฉาย";
    } catch (_) {
      if (scannerActive(run)) { run.torch = false; $("scannerTorch").textContent = "อุปกรณ์ไม่รองรับไฟฉาย"; }
    } finally { if (scannerActive(run)) $("scannerTorch").disabled = false; }
  };
  function addLine(itemId) {
    const w = document.createElement("div");
    w.innerHTML = `<div class="line"><div class="picker"><input type="text" placeholder="ค้นหารุ่นหรือรหัสสินค้า" autocomplete="off" aria-label="สินค้า"><div class="sel"></div><div class="sugg" hidden></div></div>
      <input class="qtyin" type="number" inputmode="numeric" min="1" step="1" placeholder="จำนวน" aria-label="จำนวน">
      <button class="btn sm" type="button" data-rm>ลบ</button>
      <div class="dispatch-meta" ${formKind === "in" ? "hidden" : ""}><label>วัตถุประสงค์<select class="purpose"><option value="sale">ขายออก</option><option value="gift">สินค้าแถม</option><option value="claim">เคลม</option><option value="other">อื่น ๆ</option></select></label><label class="return-check"><input class="return-required" type="checkbox"> ต้องนำกลับคืน</label><label class="line-note-label">หมายเหตุรายการ<input class="line-note" type="text" maxlength="300" autocomplete="off"></label></div></div>`;
    const line = w.firstChild; $("eLines").appendChild(line); wirePicker(line);
    if (itemId) pick(line, itemId);
    return line;
  }
  function pick(line, id) {
    line.dataset.item = id; line.querySelector(".picker input").value = itemName(items.get(id));
    updateLineInfo(line); line.querySelector(".sugg").hidden = true;
  }
  function updateLineInfo(line) {
    const id = line.dataset.item, sel = line.querySelector(".sel");
    if (!id) { sel.innerHTML = ""; return; }
    const it = items.get(id), c = calc.get(id);
    if (!it || !c) { sel.innerHTML = ""; return; }   // the item left the active list while the form was open
    const q = Number(line.querySelector(".qtyin").value) || 0;
    const available = c.bal - (pendingByItem.get(id) || 0);
    let t = `${esc(it.code || "")} คงเหลือ <b>${fmt(c.bal)}</b>${formKind === "out" ? ` · พร้อมเบิก <b>${fmt(available)}</b>` : ""}${line.dataset.cartonQty ? ` · ลังละ <b>${fmt(Number(line.dataset.cartonQty))}</b>` : ""}`;
    if (formKind === "out" && q > 0) t += q > available ? `  <span class="warn">ขอเกินยอดพร้อมเบิก</span>` : `  หลังอนุมัติ <b>${fmt(available - q)}</b>`;
    if (formKind === "in" && q > 0) t += `  หลังรับเข้า <b>${fmt(c.bal + q)}</b>`;
    const similar = SIM.findSimilar(it, items.values());
    if (similar.length) t += `<span class="lookalike" role="note"><span>ตรวจรุ่นอีกครั้ง</span>: <b data-no-translate>${markModel(it.model, similar[0].model)}</b> · <span>รุ่นคล้ายกัน</span> ${similar.map(o => `<span data-no-translate>${markModel(o.model, it.model)}</span> <small>(<span>คงเหลือ</span> ${fmt(calc.get(o.id)?.bal ?? 0)})</small>`).join(", ")}</span>`;
    sel.innerHTML = t;
  }
  function wirePicker(line) {
    const inp = line.querySelector(".picker input"), box = line.querySelector(".sugg");
    let hits = [], on = -1;
    inp.addEventListener("input", () => {
      const q = inp.value.trim().toLowerCase(); delete line.dataset.item; line.querySelector(".sel").innerHTML = "";
      if (!q) { box.hidden = true; return; }
      const terms = q.split(/\s+/); hits = [];
      items.forEach((it, id) => { if (terms.every(w => hayOf(it).includes(w))) hits.push(id); });
      hits = hits.slice(0, 8); on = -1;
      box.innerHTML = hits.length ? hits.map((id, i) => { const it = items.get(id), c = calc.get(id), twin = hits.map(h => items.get(h)).find(o => o !== it && it.model && SIM.isLookAlike(it.model, o.model)); return `<button type="button" data-i="${i}"${photoOf(it) ? ' class="has-photo"' : ""}>${photoTag(it, "in-picker", 40, false)}${twin ? markModel(it.model, twin.model) : esc(itemName(it))}<small>${esc(it.code || "")}  คงเหลือ ${fmt(c.bal)}  ${esc(it.dept)}</small></button>`; }).join("") : `<button type="button" disabled>ไม่พบสินค้า</button>`;
      box.hidden = false;
    });
    inp.addEventListener("keydown", e => {
      if (box.hidden) return;
      if (e.key === "ArrowDown") { on = Math.min(hits.length - 1, on + 1); e.preventDefault(); }
      else if (e.key === "ArrowUp") { on = Math.max(0, on - 1); e.preventDefault(); }
      else if (e.key === "Enter" && hits[Math.max(on, 0)]) { pick(line, hits[Math.max(on, 0)]); line.querySelector(".qtyin").focus(); e.preventDefault(); return; }
      else if (e.key === "Escape") { box.hidden = true; e.preventDefault(); e.stopPropagation(); return; }   // closes the suggestions, not the form
      box.querySelectorAll("button").forEach((b, i) => b.classList.toggle("on", i === on));
    });
    box.addEventListener("mousedown", e => e.preventDefault());
    box.addEventListener("click", e => { const b = e.target.closest("button[data-i]"); if (b) { pick(line, hits[+b.dataset.i]); line.querySelector(".qtyin").focus(); } });
    inp.addEventListener("blur", () => setTimeout(() => box.hidden = true, 150));
    line.querySelector(".qtyin").addEventListener("input", () => updateLineInfo(line));
    line.querySelector("[data-rm]").addEventListener("click", () => { line.remove(); if (!$("eLines").children.length) addLine(); });
  }
  /* ---------- customer master list ---------- */
  const newCustomerMessage = "ชื่อลูกค้านี้ยังไม่มีในรายชื่อ ตรวจตัวสะกด หรือติ๊กยืนยันเพื่อเพิ่มเป็นลูกค้าใหม่";
  const customerKey = value => { const r = CUST.resolve(customerIndex, value); return CUST.key(r.name); };
  // Snaps a known spelling to the canonical name and asks for confirmation before a brand-new name is used.
  // Returns false only when the name is new and not yet confirmed (and `enforce` is set by the caller on save).
  function checkCustomerField(inputId, prefix, enforce = false) {
    const ok = checkCustomerName(inputId, prefix, enforce);
    if (inputId === "eCust") $("eEndCustField").hidden = !(formKind === "out" && CUST.hasEndCustomer(customerIndex, $("eCust").value));
    return ok;
  }
  function checkCustomerName(inputId, prefix, enforce) {
    const input = $(inputId), hint = $(prefix + "Hint"), row = $(prefix + "NewRow"), box = $(prefix + "New");
    const isStockIn = inputId === "eCust" && formKind === "in";
    const r = customerIndex.size && !isStockIn ? CUST.resolve(customerIndex, input.value) : { status: "skip" };
    if (r.status === "alias" || r.status === "exact") {
      if (input.value !== r.name) { hint.textContent = `ใช้ชื่อในรายชื่อลูกค้า: ${r.name}`; hint.hidden = false; input.value = r.name; }
      else if (r.status === "exact") hint.hidden = true;
      row.hidden = true; box.checked = false; delete row.dataset.name; return true;
    }
    hint.hidden = true;
    if (r.status !== "new") { row.hidden = true; box.checked = false; delete row.dataset.name; return true; }
    if (row.dataset.name !== r.name) { box.checked = false; row.dataset.name = r.name; }
    $(prefix + "NewText").textContent = `"${r.name}" ยังไม่มีในรายชื่อลูกค้า ติ๊กเพื่อยืนยันว่าเป็นลูกค้าใหม่`;
    row.hidden = false;
    return !enforce || box.checked;
  }
  $("eCust").addEventListener("change", () => checkCustomerField("eCust", "eCust"));
  $("eCust").addEventListener("input", () => { $("eCustHint").hidden = true; });
  function openEntryForm(kind, itemId) {
    if ((kind === "out" && !canDispatch()) || (kind === "in" && !canReceive())) return;
    formKind = kind;
    entryDraft = null;
    delete $("dEntry").dataset.requestId;
    $("eTitle").textContent = kind === "out" ? (["warehouse","admin"].includes(currentRole) ? "ส่งคำขอเบิก" : "บันทึกส่งออก") : "บันทึกรับเข้า";
    $("eSub").textContent = kind === "out" ? (["warehouse","admin"].includes(currentRole) ? "คำขอจะถูกส่งไปรอผู้มีสิทธิ์อนุมัติ" : "รายการจะตัดยอดทันที") : "เพิ่มสต็อกจากการรับสินค้าเข้าคลัง";
    $("eCustL").textContent = kind === "out" ? "ลูกค้า" : "รับจาก / แหล่งที่มา";
    $("eDocField").hidden = kind === "out"; $("eInvL").textContent = "เลขที่เอกสารรับเข้า"; $("dEntry").dataset.legacyDocNo = "";
    $("eDate").value = today(); $("eDeliveryDate").value = today(); $("eInv").value = ""; $("eNote").value = ""; $("eDept").value = ""; $("eMsg").textContent = "";
    $("eCust").value = kind === "in" ? "STOCK IN" : ""; $("eEndCust").value = ""; checkCustomerField("eCust", "eCust");
    $("eSave").textContent = "ตรวจสอบรายการ"; $("scanProduct").textContent = "สแกนรหัสสินค้า"; $("eMore").open = false;
    $("repeatOrder").hidden = kind !== "out";
    $("eLines").innerHTML = ""; addLine(itemId);
    openDlg($("dEntry"));
    setTimeout(() => { const i = $("eLines").querySelector(itemId ? ".qtyin" : ".picker input"); if (i) i.focus(); }, 50);
  }
  $("addLine").onclick = () => addLine().querySelector(".picker input").focus();
  // ---- สั่งเหมือนครั้งก่อน: copy the lines of one of the customer's recent delivery notes into the form
  const REP = window.SWEEO_REPEAT;
  function renderRepeat() {
    const customer = $("repeatCustomer").value.trim(), box = $("repeatList");
    if (!customer) { box.innerHTML = '<p class="note">พิมพ์ชื่อลูกค้าเพื่อดูใบส่งของล่าสุด</p>'; return; }
    const notes = REP.recentNotes(dispatchRequests, customerKey, customer);
    box.innerHTML = notes.length ? notes.map(r => {
      const lines = activeRequestLines(r.id);
      return `<article class="repeat-note"><div class="repeat-head"><div><b data-no-translate>${esc(r.delivery_note_no || "ฉบับเดิม")}</b><small>${esc(thDate(r.document_date))} · <span data-no-translate>${esc(customerLabel(r.customer, r.end_customer))}</span></small></div><button class="btn primary sm" type="button" data-repeat-use="${esc(r.id)}">ใช้รายการนี้</button></div>
        <ul>${lines.map(l => `<li><span><span data-no-translate>${esc(lineName(l))}</span>${items.get(l.item_id)?.active === false ? ' <small class="repeat-off">ปิดใช้งาน</small>' : ""}</span><b>${fmt(l.approved_qty ?? l.requested_qty)}</b></li>`).join("")}</ul></article>`;
    }).join("") : '<p class="note">ไม่พบใบส่งของของลูกค้านี้</p>';
  }
  function useRepeat(requestId) {
    const r = dispatchRequests.find(x => x.id === requestId); if (!r) return;
    const { rows, skipped } = REP.repeatLines(activeRequestLines(r.id), items);
    [...$("eLines").children].forEach(line => { if (!line.dataset.item && !line.querySelector(".picker input").value.trim()) line.remove(); });
    rows.forEach(row => { const line = addLine(row.item_id); line.querySelector(".qtyin").value = row.qty; line.querySelector(".purpose").value = row.purpose; line.querySelector(".return-required").checked = row.return_required; line.querySelector(".line-note").value = row.line_note; updateLineInfo(line); });
    if (!$("eLines").children.length) addLine();
    $("eCust").value = r.customer || ""; checkCustomerField("eCust", "eCust");
    if (r.end_customer && !$("eEndCust").value) $("eEndCust").value = r.end_customer;
    if (!$("eDept").value) $("eDept").value = r.dept || "";
    if (!$("eSale").value) $("eSale").value = r.sale || "";
    $("eMore").open = true; $("dEntry").dataset.dirty = "1"; $("dRepeat").close();
    toast(`${t("เติมรายการจาก")} ${r.delivery_note_no || ""} ${fmt(rows.length)} ${t("รายการสินค้า")}${skipped.length ? ` · ${t("ข้ามสินค้าที่ปิดใช้งาน")} ${skipped.join(", ")}` : ""}`, skipped.length ? 6000 : 2800);
    const first = $("eLines").querySelector(".qtyin"); if (first) first.focus();
  }
  $("repeatOrder").onclick = () => { $("repeatCustomer").value = $("eCust").value.trim(); renderRepeat(); openDlg($("dRepeat")); setTimeout(() => $("repeatCustomer").focus(), 0); };
  $("repeatCustomer").addEventListener("input", renderRepeat);
  $("repeatList").addEventListener("click", e => { const b = e.target.closest("[data-repeat-use]"); if (b) useRepeat(b.dataset.repeatUse); });
  $("outBtn").onclick = () => openEntryForm("out");
  $("inBtn").onclick = () => openEntryForm("in");
  let entryDraft = null;
  function collectEntryDraft() {
    if ((formKind === "out" && !canDispatch()) || (formKind === "in" && !canReceive())) return;
    const date = $("eDate").value, deliveryDate = $("eDeliveryDate").value, msg = $("eMsg"); msg.textContent = "";
    if (!date || (formKind === "out" && !deliveryDate)) { msg.textContent = "ใส่วันที่ก่อนบันทึก"; return null; }
    const rows = [], docNo = formKind === "out" ? ($("dEntry").dataset.legacyDocNo || "") : $("eInv").value.trim();
    for (const l of $("eLines").children) {
      const id = l.dataset.item, q = Number(l.querySelector(".qtyin").value), typed = l.querySelector(".picker input").value.trim();
      if (!id && !typed && !q) continue;
      if (!id) { msg.textContent = "เลือกสินค้าจากรายการที่ค้นหาให้ครบทุกบรรทัด"; return null; }
      if (!Number.isInteger(q) || q < 1) { msg.textContent = "ใส่จำนวนเต็มที่มากกว่า 0 ให้ครบทุกบรรทัด"; return null; }
      const it = items.get(id);
      if (!it) { msg.textContent = "เลือกสินค้าจากรายการที่ค้นหาให้ครบทุกบรรทัด"; return null; }
      rows.push({ item_id: id, code: it.code || "", model: it.model || "", date, kind: formKind, qty: q,
        purpose: l.querySelector(".purpose")?.value || "sale", return_required: !!l.querySelector(".return-required")?.checked, line_note: l.querySelector(".line-note")?.value.trim() || "",
        customer: $("eCust").value.trim(), doc_no: docNo, dept: $("eDept").value.trim(),
        sale: $("eSale").value.trim(), note: $("eNote").value.trim(), source: "app", created_by: session.user.id });
    }
    if (!rows.length) { msg.textContent = "เพิ่มสินค้าอย่างน้อยหนึ่งรายการ"; return null; }
    if (formKind === "out" && !checkCustomerField("eCust", "eCust", true)) { msg.textContent = newCustomerMessage; $("eMore").open = true; $("eCustNew").focus(); return null; }
    if (formKind === "out") rows.forEach(r => { r.customer = $("eCust").value.trim(); });
    if (formKind === "out") {
      // The same product may appear twice only with different purposes (e.g. sold + free gift).
      const seen = new Set();
      for (const r of rows) { const key = r.item_id + "|" + r.purpose; if (seen.has(key)) { msg.textContent = `${lineName(r)} ซ้ำในวัตถุประสงค์เดียวกัน ให้รวมจำนวนเป็นบรรทัดเดียว (ถ้าเป็นของแถมให้เปลี่ยนวัตถุประสงค์เป็น "สินค้าแถม")`; return null; } seen.add(key); }
    }
    return { rows, date, deliveryDate: formKind === "out" ? deliveryDate : date, kind: formKind, requestId: $("dEntry").dataset.requestId || "" };
  }
  $("eSave").onclick = () => {
    entryDraft = collectEntryDraft(); if (!entryDraft) return;
    const waits = entryDraft.kind === "out" && ["warehouse","admin"].includes(currentRole);
    $("erMode").textContent = waits ? "รายการนี้จะส่งไปรออนุมัติ และยังไม่ตัดยอด" : entryDraft.kind === "in" ? "รายการนี้จะเพิ่มยอดสต็อกทันที" : "รายการนี้จะตัดยอดสต็อกทันที";
    $("erBody").innerHTML = `<div class="review-mode">${esc($("erMode").textContent)}</div><div class="review-lines">${entryDraft.rows.map(r => `<div class="review-line"><span>${esc(lineName(r))}${r.kind === "out" ? `<small>${esc(purposeLabel[r.purpose])} · ${r.return_required ? "คืน" : "ไม่คืน"}${r.line_note ? ` · ${esc(r.line_note)}` : ""}</small>` : ""}</span><b>${fmt(r.qty)} ชิ้น</b></div>`).join("")}</div><dl class="meta"><dt>วันที่</dt><dd>${esc(thDate(entryDraft.date))}</dd>${entryDraft.rows[0].doc_no ? `<dt>${entryDraft.kind === "out" ? "เลขอ้างอิงเดิม" : "เอกสาร"}</dt><dd>${esc(entryDraft.rows[0].doc_no)}</dd>` : ""}<dt>ลูกค้า</dt><dd>${esc($("eCust").value.trim() || "–")}</dd></dl>`;
    $("erMsg").textContent = ""; $("dEntry").close(); openDlg($("dEntryReview"));
  };
  const backToEntryForm = () => { openDlg($("dEntry")); $("dEntry").dataset.dirty = "1"; };
  $("erBack").onclick = () => { $("dEntryReview").close(); };
  // Leaving the review without saving (back button, Esc, tap outside) always returns to the filled-in form.
  $("dEntryReview").addEventListener("close", () => { if (entryDraft && !$("dEntry").open) backToEntryForm(); });
  $("dEntryReview").addEventListener("cancel", e => { if ($("erConfirm").disabled) e.preventDefault(); });
  // purpose / return_required / line_note belong to dispatch requests only; the movements table has no such columns.
  const movementRow = ({ purpose, return_required, line_note, ...row }) => row;
  $("erConfirm").onclick = async () => {
    if (!entryDraft) return;
    $("erConfirm").disabled = true; $("dEntryReview").dataset.dirty = "1";   // stays open while saving
    let error, savedRequestId = "", endCustomerError = "", savedMovementIds = [];
    if (entryDraft.kind === "out") {
      const args = { p_document_date: entryDraft.date, p_delivery_date: entryDraft.deliveryDate, p_customer: $("eCust").value.trim(), p_doc_no: entryDraft.rows[0]?.doc_no || "", p_dept: $("eDept").value.trim(), p_sale: $("eSale").value.trim(), p_note: $("eNote").value.trim(), p_lines: entryDraft.rows.map(r => ({ item_id: r.item_id, qty: r.qty, purpose: r.purpose, return_required: r.return_required, line_note: r.line_note })) };
      const requestId = entryDraft.requestId;
      const result = requestId ? await sb.rpc("update_dispatch_request", { p_request_id: requestId, ...args }) : await sb.rpc("create_dispatch_request", args);
      error = result.error; savedRequestId = requestId || result.data || "";
      if (!error && savedRequestId) {
        const endCustomer = $("eEndCustField").hidden ? "" : $("eEndCust").value.trim(), before = dispatchRequests.find(r => r.id === savedRequestId)?.end_customer || "";
        if (endCustomer !== before) {
          const saved = await sb.rpc("set_dispatch_end_customer", { p_request_id: savedRequestId, p_end_customer: endCustomer });
          if (saved.error) endCustomerError = dbErr(saved.error);
        }
      }
    } else { const inserted = await sb.from("movements").insert(entryDraft.rows.map(movementRow)).select("id"); error = inserted.error; savedMovementIds = (inserted.data || []).map(r => r.id); }
    $("erConfirm").disabled = false; delete $("dEntryReview").dataset.dirty;
    if (error) {
      const lost = dbErr(error) === dbErr({ message: "Failed to fetch" });   // the save may have reached the server
      $("erMsg").textContent = lost ? t(entryDraft?.kind === "in" ? "การเชื่อมต่อหลุดระหว่างบันทึก ตรวจในแท็บประวัติก่อนว่ามีรายการนี้แล้วหรือยัง จึงค่อยกดยืนยันซ้ำ" : "การเชื่อมต่อหลุดระหว่างบันทึก ตรวจในแท็บใบส่งของก่อนว่ามีรายการนี้แล้วหรือยัง จึงค่อยกดยืนยันซ้ำ") : dbErr(error);
      return;
    }
    const saved = entryDraft; entryDraft = null; $("dEntryReview").close(); $("dEntry").close(); toast(saved.kind === "out" && ["warehouse","admin"].includes(currentRole) ? "ส่งคำขอเบิกแล้ว" : `${saved.kind === "out" ? "บันทึกส่งออก" : "บันทึกรับเข้า"}แล้ว ${saved.rows.length} รายการ`); await reload();
    if (endCustomerError) toast(`บันทึกใบเบิกแล้ว แต่บันทึกลูกค้าปลายทางไม่สำเร็จ: ${endCustomerError}`);
    if (saved.kind === "out" && ["owner","founder"].includes(currentRole) && savedRequestId && !saved.requestId) { offerUndo({ kind: "dispatch", requestId: savedRequestId }); showDispatchSuccess(savedRequestId, "เบิกสินค้าและตัดยอดเรียบร้อยแล้ว"); }
    if (saved.kind === "in" && savedMovementIds.length) offerUndo({ kind: "receipt", movementIds: savedMovementIds, count: saved.rows.length });
  };

  function openRequestEdit(id) {
    const r=dispatchRequests.find(x=>x.id===id); if(!r || r.status!=="pending" || r.requester_id!==session?.user.id) return;
    openEntryForm("out"); $("dEntry").dataset.requestId=id; $("eTitle").textContent="แก้ไขคำขอเบิก"; $("eSave").textContent="ตรวจสอบรายการ"; $("eMore").open=true;
    $("eDate").value=String(r.document_date).slice(0,10); $("eDeliveryDate").value=String(r.delivery_date||r.document_date).slice(0,10); $("eCust").value=r.customer||""; $("eEndCust").value=r.end_customer||""; checkCustomerField("eCust","eCust"); $("dEntry").dataset.legacyDocNo=r.doc_no||""; $("eInv").value=""; $("eDept").value=r.dept||""; $("eSale").value=r.sale||""; $("eNote").value=r.note||""; $("eLines").innerHTML="";
    requestLines(id).forEach(l=>{const line=addLine(l.item_id); line.querySelector(".qtyin").value=l.requested_qty; line.querySelector(".purpose").value=l.purpose||"sale"; line.querySelector(".return-required").checked=!!l.return_required; line.querySelector(".line-note").value=l.line_note||""; updateLineInfo(line);});
  }

  function deliveryDocumentParts(request) {
    const purposeNames = Object.fromEntries(Object.entries(purposeLabel).map(([key,value]) => [key,t(value)]));
    const allLines=requestLines(request.id),voided=allLines.filter(line=>line.voided_at).sort((a,b)=>String(b.voided_at).localeCompare(String(a.voided_at)));
    const changed=allLines.filter(line=>line.qty_change_status==="approved"&&line.qty_change_reviewed_at).sort((a,b)=>String(b.qty_change_reviewed_at).localeCompare(String(a.qty_change_reviewed_at)));
    return window.SWEEO_DELIVERY.buildParts({
      request:{...request,revision_date:[voided[0]?.voided_at,changed[0]?.qty_change_reviewed_at,...dispatchAdditions.filter(a=>a.request_id===request.id&&a.status==="approved").map(a=>a.reviewed_at)].filter(Boolean).sort().at(-1)||null}, lines: allLines.filter(line=>!line.voided_at), itemById: id => items.get(id), staffNames,
      purposeNames, lang: window.SWEEO_I18N?.lang || "th",
      formatNumber: fmt, formatDate: thDate
    });
  }
  let deliveryNoteHistoryId = null, deliveryNoteScrollY = 0, deliveryPreparationId = 0, deliveryPdfFile = null;
  if (history.state?.sweeoDeliveryNote) {
    const cleanState={...history.state}; delete cleanState.deliveryNote; delete cleanState.sweeoDeliveryNote;
    try { history.replaceState(cleanState,''); } catch (_) {}
  }
  function deliveryNoteIsOpen() { return !$('deliveryNoteOverlay').hidden; }
  function hideDeliveryNote({ fromHistory = false } = {}) {
    if (!deliveryNoteIsOpen()) return;
    deliveryPreparationId++; deliveryPdfFile=null;
    $('deliveryNoteOverlay').hidden = true;
    document.body.classList.remove('delivery-note-open');
    const ownsHistory = deliveryNoteHistoryId && history.state?.sweeoDeliveryNote === deliveryNoteHistoryId;
    deliveryNoteHistoryId = null;
    requestAnimationFrame(() => window.scrollTo(0, deliveryNoteScrollY));
    if (ownsHistory && !fromHistory) history.back();
  }
  function useDeliveryPrintButton() {
    const button=$('deliveryNotePrint');
    button.disabled=false; button.textContent=t('พิมพ์ / บันทึก PDF');
    button.onclick=function(){ window.print(); };
  }
  function useDeliveryShareButton(file,title) {
    const button=$('deliveryNotePrint');
    deliveryPdfFile=file; button.disabled=false; button.textContent=t('แชร์ / บันทึก PDF');
    button.onclick=function(){
      try {
        const sharing=navigator.share({files:[deliveryPdfFile],title});
        Promise.resolve(sharing).catch(error=>{if(error?.name!=="AbortError"){window.print();toast('แชร์ PDF ไม่สำเร็จ เปิดหน้าพิมพ์แทน');}});
      } catch (error) { if(error?.name!=="AbortError"){window.print();toast('แชร์ PDF ไม่สำเร็จ เปิดหน้าพิมพ์แทน');} }
    };
  }
  async function prepareDeliveryOutput(request) {
    const preparationId=++deliveryPreparationId, button=$('deliveryNotePrint');
    const shareMode=window.SWEEO_DELIVERY_PDF?.isIosStandalone()===true;
    deliveryPdfFile=null; button.disabled=true; button.onclick=null;
    button.textContent=t(shareMode?'กำลังเตรียม PDF…':'กำลังเตรียม…');
    const fontReady=document.fonts?.ready || Promise.resolve();
    await Promise.race([fontReady,new Promise(resolve=>setTimeout(resolve,3000))]);
    if(preparationId!==deliveryPreparationId || !deliveryNoteIsOpen()) return;
    if(!shareMode){useDeliveryPrintButton();return;}
    try {
      const safeName=String(request.delivery_note_no||request.id||'delivery-note').replace(/[\\/:*?"<>|]/g,'-');
      const file=await window.SWEEO_DELIVERY_PDF.createFile($('deliveryNoteContent'),`${safeName}.pdf`);
      if(preparationId!==deliveryPreparationId || !deliveryNoteIsOpen()) return;
      const shareData={files:[file],title:request.delivery_note_no||t('ใบส่งของ')};
      if(typeof navigator.share==='function' && (typeof navigator.canShare!=='function' || navigator.canShare(shareData))) useDeliveryShareButton(file,shareData.title);
      else useDeliveryPrintButton();
    } catch (error) {
      if(preparationId!==deliveryPreparationId || !deliveryNoteIsOpen()) return;
      useDeliveryPrintButton(); toast('สร้าง PDF ไม่สำเร็จ กรุณาใช้การพิมพ์แทน');
    }
  }
  function openDeliveryNote(id) {
    const request=dispatchRequests.find(r=>r.id===id); if(!request || !["pending","approved"].includes(request.status)) return;
    if(request.status==="approved"&&hasPendingRevision(id)){toast("ใบนี้มีรายการแก้ไขรออนุมัติ จึงยังพิมพ์ไม่ได้");return;}
    const parts=deliveryDocumentParts(request);
    deliveryNoteScrollY=window.scrollY;
    $('deliveryNoteOverlayTitle').textContent=parts.title;
    $('deliveryNoteContent').innerHTML=`<style>${parts.css}</style>${parts.html}`;
    $('deliveryNoteScroll').scrollTo(0,0);
    $('deliveryNoteOverlay').hidden=false;
    document.body.classList.add('delivery-note-open');
    if (!deliveryNoteHistoryId) {
      deliveryNoteHistoryId=`delivery-note-${Date.now()}`;
      try { history.pushState({ ...history.state, deliveryNote:true, sweeoDeliveryNote:deliveryNoteHistoryId }, ''); }
      catch (_) { deliveryNoteHistoryId=null; }
    }
    prepareDeliveryOutput(request);
  }
  $('deliveryNoteBack').onclick=()=>hideDeliveryNote();
  window.addEventListener('popstate',()=>{ if(deliveryNoteIsOpen() && history.state?.sweeoDeliveryNote!==deliveryNoteHistoryId) hideDeliveryNote({fromHistory:true}); });
  window.addEventListener('keydown',event=>{ if(event.key==='Escape' && deliveryNoteIsOpen()){event.preventDefault();hideDeliveryNote();} });

  /* ---------- count adjust ---------- */
  function openCount(id) {
    if (!canManageStock()) return;
    const it = items.get(id), c = calc.get(id);
    $("dCount").dataset.id = id;
    $("cSub").textContent = `${itemName(it)}  คงเหลือในระบบ ${fmt(c.bal)}`;
    $("cQty").value = ""; $("cDate").value = today(); $("cNote").value = ""; $("cMsg").textContent = "";
    updCount(); openDlg($("dCount")); setTimeout(() => $("cQty").focus(), 50);
  }
  function updCount() {
    const c = calc.get($("dCount").dataset.id), v = $("cQty").value;
    if (v === "") { $("cDiff").textContent = "ใส่จำนวนที่นับได้ ระบบจะสร้างรายการปรับยอดให้เท่ากับยอดนับจริง"; return; }
    const d = Number(v) - c.bal;
    $("cDiff").innerHTML = d === 0 ? "ยอดนับตรงกับระบบ ไม่ต้องปรับ" : `ระบบ <b>${fmt(c.bal)}</b>  นับได้ <b>${fmt(Number(v))}</b>  จะบันทึก${d > 0 ? "รับเข้า" : "ส่งออก"}ปรับยอด <b>${fmt(Math.abs(d))}</b> ชิ้น`;
  }
  $("cQty").addEventListener("input", updCount);
  $("cSave").onclick = async () => {
    if (!canManageStock()) return;
    const id = $("dCount").dataset.id, c = calc.get(id), v = $("cQty").value, it = items.get(id);
    if (v === "" || Number(v) < 0 || !Number.isInteger(Number(v))) { $("cMsg").textContent = "ใส่จำนวนที่นับได้เป็นจำนวนเต็ม (0 ขึ้นไป)"; return; }
    const d = Number(v) - c.bal;
    if (d === 0) { $("dCount").close(); toast("ยอดตรงกันแล้ว ไม่ได้สร้างรายการปรับยอด"); return; }
    $("cSave").disabled = true;
    const { error } = await sb.from("movements").insert({ item_id: id, code: it.code || "", model: it.model || "", date: $("cDate").value || today(),
      kind: d > 0 ? "in" : "out", qty: Math.abs(d), customer: "ปรับยอดตามการตรวจนับ", dept: "Stock Adjust",
      note: [`นับได้ ${Number(v)}`, $("cNote").value.trim()].filter(Boolean).join("  "), source: "adjustment", created_by: session.user.id });
    $("cSave").disabled = false;
    if (error) { $("cMsg").textContent = dbErr(error); return; }
    $("dCount").close(); toast("ปรับยอดแล้ว คงเหลือ " + fmt(Number(v))); reload();
  };

  /* ---------- item edit / new ---------- */
  function openEdit(id) {
    if (!canManageStock()) return;
    const it = id ? items.get(id) : { type: "", dept: "", opening: 0 };
    $("dEdit").dataset.id = id || ""; delete $("xSave").dataset.ok;
    $("edTitle").textContent = id ? "แก้ไขข้อมูลสินค้า" : "เพิ่มสินค้าใหม่";
    $("edSub").textContent = id ? itemName(it) : "สินค้าที่ยังไม่มีในรายการ";
    $("xCode").value = it.code || ""; $("xModel").value = it.model || ""; $("xSpec").value = it.spec || "";
    $("xType").value = it.type || ""; $("xDept").value = it.dept || ""; $("xLoc").value = it.loc || "";
    $("xOpen").value = it.opening ?? 0; $("xAvg").value = (it.demand ? it.manual_avg_month : it.avg_month) ?? ""; $("xRop").value = (it.demand ? it.manual_rop : it.rop) ?? ""; $("xDemandNote").hidden = !it.demand; $("xDemandNote").textContent = it.demand ? `ระบบคำนวณจากประวัติส่งออกให้แล้ว: ขายเฉลี่ย ${fmt(Number(it.demand.avg_month))} ชิ้น/เดือน · จุดสั่งผลิต ${fmt(Number(it.demand.rop))} ชิ้น — ค่าที่กรอกด้านล่างใช้เฉพาะเมื่อยังไม่มีประวัติ` : ""; $("xRemark").value = it.remark || "";
    $("xOpen").disabled = !!id;
    $("xHint").textContent = id ? "ยอดยกมาแก้ไม่ได้ ถ้าคงเหลือไม่ตรง ให้ใช้ปรับยอดตามการนับ ซึ่งจะเก็บประวัติไว้" : "สินค้าใหม่ส่วนใหญ่ให้ยอดยกมาเป็น 0 แล้วบันทึกรับเข้าตามจริง";
    $("xMsg").textContent = ""; openDlg($("dEdit"));
  }
  $("newItemBtn").onclick = () => openEdit(null);
  $("xSave").onclick = async () => {
    if (!canManageStock()) return;
    const id = $("dEdit").dataset.id, numOrNull = v => v === "" ? null : Number(v);
    const data = { code: $("xCode").value.trim(), model: $("xModel").value.trim(), spec: $("xSpec").value.trim(),
      type: $("xType").value.trim() || "ไม่ระบุ", dept: $("xDept").value.trim() || "ไม่ระบุ", loc: $("xLoc").value.trim(),
      avg_month: numOrNull($("xAvg").value), rop: numOrNull($("xRop").value), remark: $("xRemark").value.trim() };
    if (!data.code && !data.model && !data.spec) { $("xMsg").textContent = "ใส่รหัส รุ่น หรือสเปกอย่างน้อยหนึ่งช่อง"; return; }
    if (data.code) {
      let dup = null; items.forEach((it, k) => { if (k !== id && it.code && it.code.toUpperCase() === data.code.toUpperCase()) dup = it; });
      if (dup && $("xSave").dataset.ok !== data.code.toUpperCase()) { $("xMsg").textContent = `รหัสนี้ใช้กับ ${itemName(dup)} แล้ว กดบันทึกอีกครั้งถ้าตั้งใจใช้ซ้ำ`; $("xSave").dataset.ok = data.code.toUpperCase(); return; }
    }
    $("xSave").disabled = true;
    let error;
    if (id) ({ error } = await sb.from("items").update(data).eq("id", id));
    else {
      let max = 0; items.forEach(it => { if ((it.sort_order || 0) > max) max = it.sort_order; });
      ({ error } = await sb.from("items").insert({ ...data, opening: Number($("xOpen").value) || 0, sort_order: max + 1, source: "app" }));
    }
    $("xSave").disabled = false;
    if (error) { $("xMsg").textContent = dbErr(error); return; }
    delete $("xSave").dataset.ok;
    $("dEdit").close(); toast(id ? "บันทึกข้อมูลสินค้าแล้ว" : "เพิ่มสินค้าแล้ว"); reload();
  };

  /* ---------- delete (soft) ---------- */
  function confirmDelete(eid) {
    const e = entries.find(x => x.id === eid); if (!canDeleteEntry(e)) return;
    $("dConfirm").dataset.eid = eid;
    $("kTitle").textContent = `ลบรายการ${e.kind === "in" ? "รับเข้า" : "ส่งออก"} ${fmt(e.qty)} ชิ้น`;
    $("kSub").textContent = `${thDate(e.date)}  ${[e.customer, e.doc_no].filter(Boolean).join(" / ")}  ยอดคงเหลือของสินค้านี้จะเปลี่ยนตาม ระบบเก็บประวัติการลบไว้ · ${t("กดค้างไว้ 1.5 วินาทีเพื่อยืนยัน")}`;
    $("kMsg").textContent = ""; openDlg($("dConfirm"));
  }
  // Deleting a stock movement changes the balance: the delete button in this dialog must be held.
  UX.holdToConfirm($("kOk"), { hint: t("กดค้างไว้ 1.5 วินาทีเพื่อยืนยัน"), onConfirm: async () => {
    const eid = $("dConfirm").dataset.eid;
    if (!canDeleteEntry(entries.find(e => e.id === eid))) { $("kMsg").textContent = "บัญชีนี้ไม่มีสิทธิ์ลบรายการนี้"; return; }
    $("kOk").disabled = true;
    const { error } = await sb.rpc("soft_delete_movement", { p_movement_id: eid });
    $("kOk").disabled = false;
    if (error) { $("kMsg").textContent = dbErr(error); return; }
    $("dConfirm").close(); toast("ลบรายการแล้ว"); reload();
  } });

  /* ---------- export ---------- */
  $("exportBtn").onclick = async () => {
    const btn = $("exportBtn");
    if (btn.disabled) return;
    btn.disabled = true;
    try { await window.SWEEO_LAZY.load("xlsx"); }   // Excel library loads on first export only
    catch (e) { toast(t(e.message || "โหลดไม่สำเร็จ")); return; }
    finally { btn.disabled = false; }
    if (!canManageStock()) return;
    $("menuPop").hidden = true;
    if (typeof XLSX === "undefined") { toast("โหลดตัวสร้างไฟล์ Excel ไม่สำเร็จ"); return; }
    const its = [...items.entries()].sort((a, b) => (a[1].sort_order || 0) - (b[1].sort_order || 0));
    const s1 = [locale === "zh-TW"
      ? ["序號", "LED 類別", "部門", "商品編號", "型號", "規格", "期初庫存", "入庫", "出庫", "庫存餘額", "儲位", "備註", "平均月銷量", "生產補貨點（ROP）", "狀態"]
      : locale === "en-GB"
      ? ["No.", "LED types", "Department", "Lot No.", "Model No.", "Specifications", "Opening balance", "STOCK IN", "SOLD", "BALANCE", "Location", "Remark", "Average sales/month", "Reorder point (ROP)", "Status"]
      : ["No.", "LED types", "Department", "Lot No.", "Model No.", "Specifications", "ยอดยกมา", "STOCK IN", "SOLD", "BALANCE", "Location", "Remark", "ขายเฉลี่ย/เดือน", "จุดสั่งผลิต (ROP)", "สถานะ"]];
    its.forEach(([id, it], i) => { const c = calc.get(id); s1.push([i + 1, it.type, it.dept, it.code, it.model, it.spec, Number(it.opening) || 0, c.inQ, c.out, c.bal, it.loc, it.remark, it.avg_month, it.rop, c.status ? t(statusLabel[c.status]) : ""]); });
    const s2 = [locale === "zh-TW" ? ["日期", "客戶／來源", "INV 編號", "部門", "業務人員", "型號", "商品編號", "出庫數量", "入庫數量", "備註", "登錄人員"] : ["Date", "Customer / Source", "INV No.", "Department", "Sale", "Model name", "Model No.", "Quantity (out)", "STOCK IN", "Note", "Recorded by"]];
    [...entries].sort(olderFirst).forEach(e => {
      const it = items.get(e.item_id);
      s2.push([e.date || "", e.customer, e.doc_no, e.dept, e.sale, it ? (it.model || e.model) : e.model, it ? (it.code || e.code) : e.code, e.kind === "out" ? e.qty : "", e.kind === "in" ? e.qty : "", e.note, recorderLabel(e.created_by, e.source)]);
    });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(s1), "Stock");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(s2), "Movements");
    XLSX.writeFile(wb, `SWEEO_stock_${today()}.xlsx`);
  };

  /* ---------- boot ---------- */
  const cfg = window.SWEEO_CONFIG || {};
  if (!window.supabase || !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY || /YOUR-/.test(cfg.SUPABASE_URL + cfg.SUPABASE_ANON_KEY)) {
    fatal(navigator.onLine ? "ยังไม่ได้ตั้งค่าการเชื่อมต่อ" : "ออฟไลน์", navigator.onLine ? "ใส่ SUPABASE_URL และ SUPABASE_ANON_KEY ในไฟล์ config.js ตามคู่มือ README" : "ไม่สามารถโหลดข้อมูลสต็อกล่าสุดได้ เชื่อมต่ออินเทอร์เน็ตแล้วลองใหม่");
    $("loginBtn").hidden = true;
    return;
  }
  sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  manualController = window.SWEEO_MANUAL?.createController({
    sb,
    lang: () => window.SWEEO_I18N?.lang || "th",
    dialog: $("dManual"), content: $("manualContent"), toc: $("manualToc"),
    fallback: $("manualFallback"), status: $("manualStatus"),
    openButtons: [$("visitorManualBtn"), $("manualMenuBtn")], menuPop: $("menuPop"),
    loadRenderer: async () => { await window.SWEEO_LAZY.loadAll("marked", "dompurify"); return { markedApi: window.marked, purifier: window.DOMPurify }; }
  });
  let lastUser;
  sb.auth.onAuthStateChange((event, s) => {
    const uid = s ? s.user.id : null;
    if (event === "TOKEN_REFRESHED") {
      session = s;
      setTimeout(() => {
        if (s?.access_token) sb.realtime.setAuth(s.access_token);
        if (isLive() && channelStatus !== "joined" && document.visibilityState !== "hidden") subscribe();
      }, 0);
      return;
    }
    if (event === "INITIAL_SESSION" && lastUser !== undefined) { session = s; return; }
    if (uid === lastUser && event !== "INITIAL_SESSION") { session = s; return; }
    lastUser = uid;
    setTimeout(() => applySession(s), 0);   // อย่าเรียก Supabase ภายใน callback โดยตรง
  });
})();
