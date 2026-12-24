/* 3D picture of the warehouse. Draws only when something changed. Knows nothing about stock or saving.
 * Building (from photos of 24 Dec 2026, not measured): concrete panels, navy steel, metal roof with trusses, red ridge beam. */
(function (root) {
  "use strict";
  const C = 1.3, MARGIN = 1.7, EAVE = 6, RIDGE = 9.2, LAYER = .36;
  function create(canvas, { COLS, ROWS, cellName, onPick, onMove, onLost }) {
    const T = root.THREE, W = COLS * C, D = ROWS * C, X0 = -W / 2, Z0 = -D / 2, HX = W / 2 + MARGIN, HZ = D / 2 + MARGIN;
    const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: "low-power" });
    renderer.setPixelRatio(Math.min(root.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
    const scene = new T.Scene(), camera = new T.PerspectiveCamera(50, 1, .1, 400), ray = new T.Raycaster();
    scene.background = new T.Color("#cfd6dc");
    scene.add(new T.HemisphereLight("#ffffff", "#8b8d90", 2.1));
    const sun = new T.DirectionalLight("#fff4e2", 1.7); sun.position.set(-14, 34, 16); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 5, far: 80 }); sun.shadow.bias = -.0008; scene.add(sun);
    const lambert = o => new T.MeshLambertMaterial(o);
    const paint = (w, h, draw) => { const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h); const x = new T.CanvasTexture(c); x.colorSpace = T.SRGBColorSpace; x.anisotropy = 4; return x; };
    const speckle = (g, w, h, base, n, tones) => { g.fillStyle = base; g.fillRect(0, 0, w, h); let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647; for (let i = 0; i < n; i++) { g.fillStyle = tones[i % tones.length]; const r = 4 + rnd() * 34; g.beginPath(); g.ellipse(rnd() * w, rnd() * h, r, r * (.4 + rnd()), rnd() * 3, 0, 7); g.fill(); } };
    const box = (w, h, d, mat, x, y, z, parent) => { const m = new T.Mesh(new T.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); parent.add(m); return m; };

    /* ---- building ---- */
    const navy = lambert({ color: "#3a4756" }), steel = lambert({ color: "#6b7b83" }), red = lambert({ color: "#d3151b", side: T.DoubleSide, emissive: "#7a0a0d" }), white = lambert({ color: "#f3f4f4" });
    const floorTex = paint(512, 512, (g, w, h) => speckle(g, w, h, "#9b9e9f", 160, ["rgba(255,255,255,.035)", "rgba(60,60,60,.035)"])); floorTex.wrapS = floorTex.wrapT = T.RepeatWrapping; floorTex.repeat.set(5, 5);
    const floor = new T.Mesh(new T.PlaneGeometry(2 * HX, 2 * HZ), lambert({ map: floorTex })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
    const concrete = paint(512, 512, (g, w, h) => { speckle(g, w, h, "#a8a399", 130, ["rgba(255,255,255,.05)", "rgba(80,74,64,.05)"]); g.fillStyle = "rgba(70,66,60,.5)"; g.fillRect(0, h - 3, w, 3); }); concrete.wrapS = concrete.wrapT = T.RepeatWrapping;
    const metal = paint(256, 64, (g, w, h) => { for (let i = 0; i < 16; i++) { g.fillStyle = i % 2 ? "#a9afb2" : "#8d9498"; g.fillRect(i * w / 16, 0, w / 16, h); } }); metal.wrapS = metal.wrapT = T.RepeatWrapping;
    const wallMat = () => { const x = concrete.clone(); x.needsUpdate = true; return lambert({ map: x }); };
    const sides = [];
    const side = (hidden, out) => { const g = new T.Group(); g.userData.hidden = hidden; g.userData.out = out; sides.push(g); scene.add(g); return g; };
    // Long walls (north and south, under the eaves) with an open light strip on top.
    // South wall, west end: roll-up door between the first two columns, then a narrow door, then the electrical panel beside the work desk.
    const BAY = (2 * HX - .26) / 6, DOORS = [[-HX + .4, -HX + BAY - .1, 4.2], [-HX + BAY + .35, -HX + BAY + 1.45, 2.9]];
    [[-1, c => c.z < -HZ], [1, c => c.z > HZ]].forEach(([s, hidden]) => {
      const g = side(hidden, [0, s]), m = wallMat(); m.map.repeat.set(.19, .4);
      const face = new T.Shape([[-HX, 0], [HX, 0], [HX, 5], [-HX, 5]].map(p => new T.Vector2(...p)));
      if (s > 0) DOORS.forEach(([a, b, h]) => face.holes.push(new T.Path([[-b, .01], [-a, .01], [-a, h], [-b, h]].map(p => new T.Vector2(...p)))));   // the wall is turned round, so x is mirrored
      const wall = new T.Mesh(new T.ShapeGeometry(face), m); wall.position.set(0, 0, s * HZ); wall.rotation.y = s < 0 ? 0 : Math.PI; wall.receiveShadow = true; g.add(wall);
      const strip = new T.Mesh(new T.PlaneGeometry(2 * HX, 1), new T.MeshBasicMaterial({ color: "#eaf5dc" })); strip.position.set(0, 5.5, s * HZ); strip.rotation.y = wall.rotation.y; g.add(strip);
      for (let i = 0; i <= 6; i++) box(.26, EAVE, .22, navy, -HX + .13 + i * (2 * HX - .26) / 6, EAVE / 2, s * (HZ - .11), g);
      [1.55, 3.3, 5].forEach(y => { const from = s < 0 || y > 4.2 ? -HX : y > 2.9 ? DOORS[1][0] : DOORS[1][1]; box(HX - from, .14, .14, navy, (HX + from) / 2, y, s * (HZ - .08), g); });
      if (s > 0) {
        const [a, b, h] = DOORS[0], x = metal.clone(); x.needsUpdate = true; x.rotation = Math.PI / 2; x.repeat.set(1, 1);
        box(b - a, .9, .06, lambert({ map: x }), (a + b) / 2, h - .45, HZ - .02, g); box(b - a, .42, .42, steel, (a + b) / 2, h + .2, HZ - .28, g);
        DOORS.forEach(([l, n, top]) => [l, n].forEach(px => box(.1, top, .16, navy, px, top / 2, HZ - .06, g)));
        box(.75, 1.15, .22, white, DOORS[1][1] + .8, 2.1, HZ - .16, g); box(.06, .16, .03, navy, DOORS[1][1] + .62, 2.1, HZ - .285, g);
      }
    });
    const yard = new T.Mesh(new T.PlaneGeometry(DOORS[1][1] - DOORS[0][0] + .6, 3.6), new T.MeshBasicMaterial({ map: paint(512, 256, (g, w, h) => { speckle(g, w, h, "#dcd8cd", 40, ["rgba(255,255,255,.12)", "rgba(120,110,90,.06)"]); g.fillStyle = "#F78325"; g.beginPath(); [[210, 40], [165, 110], [193, 110], [193, 215], [227, 215], [227, 110], [255, 110]].forEach(p => g.lineTo(...p)); g.fill(); }) }));
    yard.rotation.x = -Math.PI / 2; yard.position.set((DOORS[0][0] + DOORS[1][1]) / 2, .005, HZ + 1.8); scene.add(yard);
    // Gable walls (west and east).
    [[-1, c => c.x < -HX], [1, c => c.x > HX]].forEach(([s, hidden]) => {
      const g = side(hidden, [s, 0]), shape = new T.Shape([[-HZ, 0], [HZ, 0], [HZ, EAVE], [0, RIDGE], [-HZ, EAVE]].map(p => new T.Vector2(...p))), m = wallMat(); m.map.repeat.set(.17, .3);
      const wall = new T.Mesh(new T.ShapeGeometry(shape), m); wall.rotation.y = s < 0 ? Math.PI / 2 : -Math.PI / 2; wall.position.x = s * HX; wall.receiveShadow = true; g.add(wall);
      for (let i = 0; i <= 6; i++) { const z = -HZ + .13 + i * (2 * HZ - .26) / 6, h = RIDGE - Math.abs(z) / HZ * (RIDGE - EAVE); box(.22, h, .26, i === 3 ? red : navy, s * (HX - .11), h / 2, z, g); }
      [1.55, 3.3, 5].forEach(y => box(.14, .14, 2 * HZ, navy, s * (HX - .08), y, 0, g));
    });
    // Roof: seen only from inside.
    const roof = new T.Group(); scene.add(roof);
    const slope = Math.atan2(RIDGE - EAVE, HZ), slant = Math.hypot(HZ, RIDGE - EAVE);
    [-1, 1].forEach(s => { const x = metal.clone(); x.needsUpdate = true; x.repeat.set(14, 1); const p = new T.Mesh(new T.PlaneGeometry(2 * HX, slant), lambert({ map: x, side: T.DoubleSide, emissive: "#4d5254" })); p.position.set(0, (EAVE + RIDGE) / 2 + .15, s * HZ / 2); p.rotation.x = Math.PI / 2 + s * slope; roof.add(p); });
    const bars = [], bar = (a, b, r) => bars.push([a, b, r]), roofY = z => RIDGE - Math.abs(z) / HZ * (RIDGE - EAVE);
    for (let i = 1; i < 6; i++) { const x = -HX + i * 2 * HX / 6, n = 22; let prev = null;
      for (let k = 0; k <= n; k++) { const z = -HZ + k * 2 * HZ / n, top = new T.Vector3(x, roofY(z) - .1, z), low = new T.Vector3(x, roofY(z) - .85, z); if (prev) { bar(prev[0], top, .05); bar(prev[1], low, .05); bar(k % 2 ? prev[0] : prev[1], k % 2 ? low : top, .03); } prev = [top, low]; } }
    for (let k = -7; k <= 7; k++) { const z = k * HZ / 7.5; bar(new T.Vector3(-HX, roofY(z) - .02, z), new T.Vector3(HX, roofY(z) - .02, z), .04); }
    const rods = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), steel, bars.length), M4 = new T.Matrix4(), Q = new T.Quaternion(), UP = new T.Vector3(0, 1, 0);
    bars.forEach(([a, b, r], i) => { const v = b.clone().sub(a), len = v.length(); rods.setMatrixAt(i, M4.compose(a.clone().add(b).multiplyScalar(.5), Q.setFromUnitVectors(UP, v.normalize()), new T.Vector3(r * 2, len, r * 2))); }); rods.frustumCulled = false; roof.add(rods);
    // Red castellated ridge beam with hexagon openings, as in the photo.
    const beam = new T.Shape([[-HX, 0], [HX, 0], [HX, .8], [-HX, .8]].map(p => new T.Vector2(...p)));
    for (let x = -HX + .7; x < HX - .5; x += .95) { const h = new T.Path(); for (let k = 0; k <= 6; k++) h[k ? "lineTo" : "moveTo"](x + .28 * Math.cos(k * Math.PI / 3), .4 + .25 * Math.sin(k * Math.PI / 3)); beam.holes.push(h); }
    const web = new T.Mesh(new T.ShapeGeometry(beam), red); web.position.set(0, RIDGE - 1.75, 0); roof.add(web); [0, .8].forEach(y => box(2 * HX, .05, .3, red, 0, RIDGE - 1.75 + y, 0, roof));
    const lamp = new T.MeshBasicMaterial({ color: "#ffffff" }); for (let i = 1; i < 6; i++) for (let k = -3; k <= 3; k++) { const z = k * HZ / 3.6; box(.07, .07, 1.3, lamp, -HX + i * 2 * HX / 6 + .2, roofY(z) - 1, z, roof); }

    /* ---- column letters and row numbers on the floor ---- */
    const strip = (n, vertical, text) => { const K = 64, tex = paint(vertical ? K : n * K, vertical ? n * K : K, (g) => { g.fillStyle = "#f2f3f3"; g.font = "600 36px system-ui,sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; for (let i = 0; i < n; i++) g.fillText(text(i), vertical ? K / 2 : (i + .5) * K, vertical ? (i + .5) * K : K / 2); }); return new T.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }); };
    const flat = (w, d, mat, x, z, y = .02) => { const m = new T.Mesh(new T.PlaneGeometry(w, d), mat); m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); scene.add(m); return m; };
    const letters = strip(COLS, false, i => cellName(i, 0).replace(/\d+/, "")), numbers = strip(ROWS, true, i => cellName(0, i).slice(1));
    flat(W, C, letters, 0, Z0 - .8); flat(W, C, letters, 0, -Z0 + .8); flat(C, D, numbers, X0 - .8, 0); flat(C, D, numbers, -X0 + .8, 0);
    const lines = []; for (let i = 0; i <= COLS; i++) lines.push(X0 + i * C, 0, Z0, X0 + i * C, 0, -Z0); for (let i = 0; i <= ROWS; i++) lines.push(X0, 0, Z0 + i * C, -X0, 0, Z0 + i * C);
    const grid = new T.LineSegments(new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute(lines, 3)), new T.LineBasicMaterial({ color: "#ffffff", transparent: true, opacity: .55 })); grid.position.y = .015; grid.visible = false; scene.add(grid);
    const cursor = flat(1, 1, new T.MeshBasicMaterial({ color: "#F78325", transparent: true, opacity: .55, depthWrite: false }), 0, 0, .03); cursor.visible = false;

    /* ---- pallets ---- */
    const cartons = paint(256, 128, (g, w, h) => { for (let i = 0; i < 2; i++) { const x = i * w / 2; g.fillStyle = i ? "#c79a68" : "#cda170"; g.fillRect(x, 0, w / 2, h); g.fillStyle = "rgba(255,236,205,.5)"; g.fillRect(x, h * .44, w / 2, h * .09); g.strokeStyle = "rgba(92,60,28,.75)"; g.lineWidth = 4; g.strokeRect(x + 1, 1, w / 2 - 2, h - 2); g.fillStyle = "rgba(70,44,20,.8)"; g.font = "700 20px system-ui,sans-serif"; g.fillText("SWEEO", x + 12, 40); g.fillStyle = "#f6f3ec"; g.fillRect(x + w / 2 - 42, h - 48, 28, 24); } }); cartons.wrapS = cartons.wrapT = T.RepeatWrapping;
    const sideMat = {}, sideOf = (layers, zone, state) => sideMat[`${layers}|${zone}|${state}`] ||= (() => { const x = cartons.clone(); x.needsUpdate = true; x.repeat.set(1, layers); return lambert({ map: x, color: zone ? "#b9d0e8" : "#ffffff", emissive: state === "hit" ? "#a34a00" : "#000000", emissiveIntensity: .55, transparent: state === "dim", opacity: state === "dim" ? .14 : 1, depthWrite: state !== "dim" }); })();
    const wood = lambert({ color: "#b98d55" }), woodDim = lambert({ color: "#b98d55", transparent: true, opacity: .2, depthWrite: false }), roomMat = lambert({ color: "#f4f5f5" }), roomDim = lambert({ color: "#f4f5f5", transparent: true, opacity: .2, depthWrite: false }), glass = lambert({ color: "#20262d" });
    const geo = {}, boxGeo = (w, h, d) => geo[`${w}|${h}|${d}`] ||= new T.BoxGeometry(w, h, d), planeGeo = {}, plane = (w, d) => planeGeo[`${w}|${d}`] ||= new T.PlaneGeometry(w, d);
    const fit = (g, text, max, size, weight) => { do g.font = `${weight} ${size}px "IBM Plex Sans Thai",system-ui,sans-serif`; while (g.measureText(text).width > max && --size > 11); };
    const label = s => paint(192 * Math.min(3, s.w), 192 * Math.min(3, s.d), (g, w, h) => {
      g.fillStyle = s.color || "#ffffff"; g.fillRect(0, 0, w, h); g.strokeStyle = s.empty ? "#C8321E" : "rgba(40,44,48,.55)"; g.lineWidth = s.empty ? 10 : 5; if (s.empty) g.setLineDash([20, 14]); g.strokeRect(5, 5, w - 10, h - 10);
      const rows = String(s.label || "").split("\n").slice(0, 3), sub = s.sub || ""; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#1d2125"; const size = rows.length > 1 ? 40 : 62, step = size * 1.12, total = rows.length * step + (sub ? 38 : 0); let y = h / 2 - total / 2 + step / 2;
      rows.forEach(r => { fit(g, r, w - 26, size, 700); g.fillText(r, w / 2, y); y += step; }); if (sub) { g.fillStyle = s.empty ? "#C8321E" : "#3c434a"; fit(g, sub, w - 22, 36, 600); g.fillText(sub, w / 2, y - step / 2 + 22); }
    });
    const stock = new T.Group(); scene.add(stock);
    const nodes = new Map(); let marked = null, selected = "", edit = false;
    const isDesk = s => s.kind === "room" && s.d === 1 && /desk|table|โต๊ะ|桌/i.test(s.label || "");
    const pair = (color) => [lambert({ color }), lambert({ color, transparent: true, opacity: .2, depthWrite: false })], deskWood = pair("#b5692f"), dark = pair("#2b2f34"), carton = pair("#c79a68"), blue = pair("#1d4f9c"), grey = pair("#c9cdd0");
    // Work desk: one wooden table per cell, an office chair, a printer and a few cartons, as in the photos.
    function desk(g, w, d) {
      const add = (mats, sx, sy, sz, x, y, z) => { const m = box(sx, sy, sz, mats[0], x, y, z, g); m.userData.part = "prop"; m.userData.mats = mats; m.castShadow = m.receiveShadow = true; return m; };
      const n = Math.max(1, Math.round(w / C)), tw = w / n;
      for (let i = 0; i < n; i++) { const cx = -w / 2 + (i + .5) * tw; add(deskWood, tw - .06, .06, d * .72, cx, .75, d * .12); for (const lx of [-1, 1]) for (const lz of [-1, 1]) add(deskWood, .08, .72, .08, cx + lx * (tw / 2 - .1), .36, d * .12 + lz * (d * .36 - .06)); }
      add(dark, .44, .26, .34, -w / 2 + .32, .91, d * .3);
      add(carton, .42, .3, .42, w / 2 - .34, .93, d * .26); add(carton, .42, .3, .42, w / 2 - .34, 1.23, d * .26); add(blue, .62, .1, .26, w / 2 - .95, .83, d * .34);
      const cx = w / 4, cz = -d * .42; add(dark, .46, .08, .44, cx, .46, cz); add(dark, .44, .5, .06, cx, .78, cz - .22); add(dark, .06, .4, .06, cx, .24, cz); add(grey, .5, .04, .07, cx, .05, cz); add(grey, .07, .04, .5, cx, .05, cz);
    }
    const topOf = s => isDesk(s) ? .78 : s.kind === "room" ? (s.d === 1 ? .8 : 2.7) : .14 + Math.max(1, s.layers || 0) * LAYER;
    function build(s) {
      const g = new T.Group(), w = s.w * C - .16, d = s.d * C - .16, top = topOf(s), bodyH = s.kind === "room" ? top : top - .14; g.userData.id = s.id;
      g.position.set(X0 + (s.x + s.w / 2) * C, 0, Z0 + (s.y + s.d / 2) * C);
      if (s.kind !== "room") { const base = new T.Mesh(boxGeo(w, .13, d), wood); base.position.y = .065; base.userData.part = "wood"; base.receiveShadow = true; g.add(base); }
      if (isDesk(s)) desk(g, w, d);
      else if (!s.empty) { const body = new T.Mesh(boxGeo(w, bodyH, d), roomMat); body.position.y = top - bodyH / 2; body.userData.part = s.kind === "room" ? "room" : "body"; body.castShadow = body.receiveShadow = true; g.add(body); }
      if (s.kind === "room" && s.d > 1) { box(.9, 1.9, .05, glass, -w / 4, .95, -d / 2 - .02, g); box(w * .4, 1, .05, glass, w / 5, 1.6, -d / 2 - .02, g); }
      const small = isDesk(s) ? .5 : 1, tag = new T.Mesh(plane((w - .06) * small, (d - .06) * small), new T.MeshBasicMaterial({ map: label(s), transparent: true })); tag.rotation.x = -Math.PI / 2; tag.position.y = (s.empty ? .14 : top) + .012; if (small < 1) tag.position.set(-w * .015, top + .012, 0); tag.userData.part = "tag"; g.add(tag);
      stock.add(g); return g;
    }
    const drop = n => { stock.remove(n.group); n.group.children.forEach(m => { if (m.userData.part === "tag") { m.material.map.dispose(); m.material.dispose(); } }); };
    function look() {
      for (const [id, n] of nodes) { const hit = id === selected || !!marked?.has(id), dim = !!marked && !hit, zone = n.slot.kind === "zone";
        n.group.children.forEach(m => { const p = m.userData.part; if (p === "wood") m.material = dim ? woodDim : wood; else if (p === "prop") { m.material = m.userData.mats[dim ? 1 : 0]; m.castShadow = !dim; } else if (p === "room") m.material = dim ? roomDim : roomMat; else if (p === "body") { m.material = sideOf(n.slot.layers || 1, zone, hit ? "hit" : dim ? "dim" : ""); m.castShadow = !dim; } else if (p === "tag") m.material.opacity = dim ? .25 : 1; }); }
      renderer.shadowMap.needsUpdate = true; draw();
    }
    function setSlots(list) {
      const keep = new Set(list.map(s => s.id)); for (const [id, n] of nodes) if (!keep.has(id)) { drop(n); nodes.delete(id); }
      for (const s of list) { const key = JSON.stringify(s), n = nodes.get(s.id); if (n?.key === key) continue; if (n) drop(n); nodes.set(s.id, { key, slot: s, group: build(s) }); }
      look();
    }

    /* ---- camera ---- */
    const eye = { x: 0, y: 0, z: 0, r: 40, a: 0, p: 1 };   // target, distance, heading, tilt from vertical
    let frame = 0, anim = null, walk = false, dragMoves = false, tick = 0;   // walk: standing inside, turning looks around instead of circling
    const held = new Set(), offset = () => ({ x: eye.r * Math.sin(eye.p) * Math.sin(eye.a), y: eye.r * Math.cos(eye.p), z: eye.r * Math.sin(eye.p) * Math.cos(eye.a) }), within = (v, m) => Math.min(m, Math.max(-m, v));
    function place() {
      if (walk) {
        eye.p = Math.min(2.1, Math.max(.7, eye.p)); eye.r = 2.5; const o = offset(), z = within(eye.z + o.z, HZ - .7), x = within(eye.x + o.x, HX - .7), y = Math.min(roofY(z) - 1.3, Math.max(.6, eye.y + o.y));
        eye.x = x - o.x; eye.y = y - o.y; eye.z = z - o.z; camera.position.set(x, y, z); camera.up.set(0, 1, 0); camera.lookAt(eye.x, eye.y, eye.z); return;
      }
      eye.y = Math.min(14, Math.max(0, eye.y));
      eye.p = Math.min(1.52, Math.max(.001, eye.p)); eye.r = Math.min(95, Math.max(2.5, eye.r)); eye.x = Math.min(HX, Math.max(-HX, eye.x)); eye.z = Math.min(HZ, Math.max(-HZ, eye.z));
      camera.position.set(eye.x + eye.r * Math.sin(eye.p) * Math.sin(eye.a), eye.y + eye.r * Math.cos(eye.p), eye.z + eye.r * Math.sin(eye.p) * Math.cos(eye.a)); camera.up.set(0, 1, 0); if (eye.p < .01) camera.up.set(-Math.sin(eye.a), 0, -Math.cos(eye.a)); camera.lookAt(eye.x, eye.y, eye.z);
    }
    function render() { frame = 0; if (anim) { const k = Math.min(1, (performance.now() - anim.t) / 450), e = 1 - (1 - k) ** 3; for (const f of Object.keys(anim.to)) eye[f] = anim.from[f] + (anim.to[f] - anim.from[f]) * e; if (k < 1) draw(); else { walk = !!anim.walk; anim = null; } }
      if (held.size) { const now = performance.now(), dt = Math.min(.05, tick ? (now - tick) / 1000 : .016); tick = now; held.forEach(d => step(d, dt)); draw(); } else tick = 0;
      place(); const inside = camera.position.y < EAVE - .3; roof.visible = inside && Math.abs(camera.position.x) < HX && Math.abs(camera.position.z) < HZ; const above = camera.position.y > EAVE; sides.forEach(g => { const [ox, oz] = g.userData.out; g.visible = !g.userData.hidden(camera.position) && !(above && (camera.position.x - eye.x) * ox + (camera.position.z - eye.z) * oz > 4); }); /* the near walls would cover the pallets */ renderer.render(scene, camera); }
    function draw() { if (!frame && canvas.clientWidth) frame = requestAnimationFrame(render); }
    const go = (to, thenWalk = false) => { walk = false; if (root.matchMedia?.("(prefers-reduced-motion: reduce)").matches) Object.assign(eye, to), anim = null, walk = thenWalk; else anim = { t: performance.now(), from: { ...eye }, to, walk: thenWalk }; draw(); };
    const settle = () => { if (anim) { if (anim.walk) { Object.assign(eye, anim.to); walk = true; } anim = null; } };
    // Moving along the three axes, seen from where the viewer stands: left/right, forward/back, up/down.
    function step(dir, dt) {
      const far = (walk ? 5 : Math.max(4, eye.r * .55)) * dt, s = Math.sin(eye.a), c = Math.cos(eye.a), by = { left: [-c, 0, s], right: [c, 0, -s], forward: [-s, 0, -c], back: [s, 0, c], up: [0, .6, 0], down: [0, -.6, 0] }[dir];
      if (by) { eye.x += by[0] * far; eye.y += by[1] * far; eye.z += by[2] * far; } else if (dir === "in" || dir === "out") dolly(Math.exp((dir === "in" ? -1.1 : 1.1) * dt)); else if (dir === "turnLeft" || dir === "turnRight") turn((dir === "turnLeft" ? 1 : -1) * 220 * dt * (walk ? 1 : -1), 0);
    }
    function dolly(k) { if (!walk) { eye.r *= k; return; } const m = -Math.log(k) * 5; eye.x -= Math.sin(eye.a) * m; eye.z -= Math.cos(eye.a) * m; }
    function turn(dx, dy) { if (!walk) { eye.a -= dx * .006; eye.p -= dy * .005; return; } const o = offset(); eye.a += dx * .004; eye.p = Math.min(2.1, Math.max(.7, eye.p + dy * .003)); const n = offset(); eye.x += o.x - n.x; eye.y += o.y - n.y; eye.z += o.z - n.z; }
    const move = (dir, on) => { if (on) { settle(); held.add(dir); } else held.delete(dir); draw(); }, halt = () => held.clear();
    const nudge = dir => { settle(); step(dir, .25); draw(); };
    let left = 0;   // pixels on the left covered by the search panel: views are centred in the rest
    const beside = to => { const m = left / 2 * 2 * to.r * Math.tan(25 * Math.PI / 180) / Math.max(200, canvas.clientHeight), a = to.a ?? eye.a; return { ...to, x: to.x - Math.cos(a) * m, z: to.z + Math.sin(a) * m }; };
    function view(name) {
      const tall = camera.aspect < 1, spread = Math.max(1, 1.05 / camera.aspect);
      if (name === "top") go(beside({ x: 0, y: 0, z: 0, a: 0, p: .001, r: Math.min(90, 46 * Math.max(1, .93 * canvas.clientHeight / Math.max(1, canvas.clientWidth - left))) }));
      else if (name === "inside") go({ x: -HX + 4.24, y: 3.5, z: 5.8, a: -1.12, p: 1.4, r: 2.5 }, true);
      else go({ x: 0, y: 0, z: tall ? 1 : 3, a: -.5, p: .82, r: Math.min(95, 47 * spread) });
    }
    function focus(ids) { const list = ids.map(id => nodes.get(id)?.slot).filter(Boolean); if (!list.length) return; const xs = list.flatMap(s => [s.x, s.x + s.w]), ys = list.flatMap(s => [s.y, s.y + s.d]), a = Math.min(...xs), b = Math.max(...xs), c = Math.min(...ys), d = Math.max(...ys);
      go(beside({ x: X0 + (a + b) / 2 * C, y: 0, z: Z0 + (c + d) / 2 * C, r: Math.min(60, Math.max(11, Math.max(b - a, d - c) * C * 1.7) * Math.max(1, .9 / camera.aspect)), p: Math.min(eye.p, .85) })); }
    function resize() { const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); draw(); }

    /* ---- touch and mouse: one finger turns, two fingers move and zoom, tap picks, dragging the selected pallet moves it ---- */
    const at = e => { const b = canvas.getBoundingClientRect(); ray.setFromCamera(new T.Vector2((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2), camera); };
    const ground = new T.Plane(UP, 0), hitPoint = new T.Vector3();
    const cellAt = e => { at(e); if (!ray.ray.intersectPlane(ground, hitPoint)) return null; const x = Math.floor((hitPoint.x - X0) / C), y = Math.floor((hitPoint.z - Z0) / C); return x >= 0 && y >= 0 && x < COLS && y < ROWS ? { x, y } : null; };
    const slotUnder = e => { at(e); const hit = ray.intersectObjects(stock.children, true)[0]; let o = hit?.object; while (o && !o.userData.id) o = o.parent; return o?.userData.id || ""; };
    const fingers = new Map(); let press = null, pinch = null, drag = null;
    const showCursor = (cell, w = 1, d = 1) => { cursor.visible = !!cell; if (cell) { cursor.scale.set(w * C, d * C, 1); cursor.position.set(X0 + (cell.x + w / 2) * C, .03, Z0 + (cell.y + d / 2) * C); } draw(); };
    const measure = () => { const [a, b] = [...fingers.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, turn: Math.atan2(b.y - a.y, b.x - a.x) }; };
    const pan = (dx, dy) => { const k = (walk ? 8 : eye.r) * .0016 * (700 / Math.max(300, canvas.clientHeight)), s = Math.sin(eye.a), c = Math.cos(eye.a); eye.x -= (dx * c + dy * s) * k; eye.z -= (-dx * s + dy * c) * k; };
    const endDrag = () => { if (!drag) return; const n = nodes.get(drag.id); if (n) n.group.position.y = 0; drag = null; showCursor(null); };
    canvas.addEventListener("pointerdown", e => {
      canvas.setPointerCapture?.(e.pointerId); fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); settle();
      if (fingers.size === 1) { press = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false, pan: e.button === 2 || e.shiftKey }; if (edit && selected && !press.pan && slotUnder(e) === selected) { const s = nodes.get(selected).slot, c = cellAt(e); drag = { id: selected, slot: s, dx: c ? Math.max(0, Math.min(s.w - 1, c.x - s.x)) : 0, dy: c ? Math.max(0, Math.min(s.d - 1, c.y - s.y)) : 0, cell: null }; } }
      else { endDrag(); press = null; pinch = fingers.size === 2 ? measure() : null; }
    });
    canvas.addEventListener("pointermove", e => {
      const f = fingers.get(e.pointerId); if (!f) return; const dx = e.clientX - f.x, dy = e.clientY - f.y;
      if (press && !press.moved && Math.hypot(e.clientX - press.x, e.clientY - press.y) < 7) return;
      if (press) press.moved = true; f.x = e.clientX; f.y = e.clientY;
      if (fingers.size === 2 && pinch) { const m = measure(); dolly(pinch.d / m.d); pan(m.x - pinch.x, m.y - pinch.y); let turn = m.turn - pinch.turn; if (Math.abs(turn) < .5 && !walk) eye.a += turn; pinch = m; draw(); }
      else if (drag) { const c = cellAt(e); if (c) { drag.cell = { x: c.x - drag.dx, y: c.y - drag.dy }; const g = nodes.get(drag.id)?.group; if (g) { g.position.set(X0 + (drag.cell.x + drag.slot.w / 2) * C, .35, Z0 + (drag.cell.y + drag.slot.d / 2) * C); } showCursor(drag.cell, drag.slot.w, drag.slot.d); } }
      else if (press && (press.pan || dragMoves)) { pan(dx, dy); draw(); }
      else if (press) { turn(dx, dy); draw(); }
    });
    const up = cancelled => e => {
      if (!fingers.delete(e.pointerId)) return; const p = press; if (fingers.size < 2) pinch = null; if (fingers.size) { press = null; return; } press = null;
      if (drag) { const d = drag, n = nodes.get(d.id); if (n) n.group.position.set(X0 + (d.slot.x + d.slot.w / 2) * C, 0, Z0 + (d.slot.y + d.slot.d / 2) * C); endDrag(); if (!cancelled && p?.moved) { if (d.cell) onMove(d.id, d.cell.x, d.cell.y); return; } }
      if (!cancelled && p && !p.moved && performance.now() - p.t < 700) onPick({ id: slotUnder(e), cell: cellAt(e) });
    };
    canvas.addEventListener("pointerup", up(false)); canvas.addEventListener("pointercancel", up(true));
    // Without this the browser also sends a click after the tap, and it lands on whatever button the tap just opened there.
    canvas.addEventListener("touchend", e => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    canvas.addEventListener("contextmenu", e => e.preventDefault());
    canvas.addEventListener("wheel", e => { e.preventDefault(); settle(); dolly(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * .0022)); draw(); }, { passive: false });
    // Keyboard: arrows or WASD move, Q/E go down/up, Shift + left/right turn, + and - zoom.
    const keyOf = e => { if (e.ctrlKey || e.metaKey || e.altKey) return ""; if (e.shiftKey && e.code === "ArrowLeft") return "turnLeft"; if (e.shiftKey && e.code === "ArrowRight") return "turnRight"; return { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "forward", ArrowDown: "back", KeyA: "left", KeyD: "right", KeyW: "forward", KeyS: "back", KeyE: "up", KeyQ: "down", PageUp: "up", PageDown: "down", Equal: "in", NumpadAdd: "in", Minus: "out", NumpadSubtract: "out" }[e.code] || ""; };
    canvas.addEventListener("keydown", e => { const d = keyOf(e); if (d) { e.preventDefault(); if (!e.repeat) { halt(); nudgeSmall(d); move(d, true); } } });
    const nudgeSmall = d => { settle(); step(d, .05); };
    canvas.addEventListener("keyup", halt); canvas.addEventListener("blur", halt); root.addEventListener("blur", halt); document.addEventListener("visibilitychange", halt);
    canvas.addEventListener("webglcontextlost", e => { e.preventDefault(); onLost?.(); }); canvas.addEventListener("webglcontextrestored", () => { renderer.shadowMap.needsUpdate = true; draw(); });
    if (root.ResizeObserver) new ResizeObserver(resize).observe(canvas); else root.addEventListener("resize", resize);
    resize(); view("overview"); if (anim) { Object.assign(eye, anim.to); anim = null; }
    return { setSlots, view, focus, resize, draw, move, nudge, halt, inset(px) { left = px; }, dragMode(on) { dragMoves = on; }, where: () => { place(); return { x: camera.position.x, y: camera.position.y, z: camera.position.z, a: eye.a }; }, cursor: showCursor, select(id) { selected = id || ""; look(); }, mark(ids) { marked = ids && ids.length ? new Set(ids) : null; look(); }, setEdit(on) { edit = on; grid.visible = on; if (!on) showCursor(null); draw(); },
      // Screen position of a cell, for tests and for nothing else.
      project(x, y, h = 0) { place(); camera.updateMatrixWorld(); const v = new T.Vector3(X0 + (x + .5) * C, h, Z0 + (y + .5) * C).project(camera), b = canvas.getBoundingClientRect(); return { x: b.left + (v.x + 1) / 2 * b.width, y: b.top + (1 - v.y) / 2 * b.height }; } };
  }
  root.SWEEO_WAREHOUSE_3D = { create };
})(window);
