/* Load rarely used libraries only when a feature needs them, so the app opens faster.
   xlsx (Excel export, ~880 KB) and marked + DOMPurify (user manual) used to load in <head> on every start. */
(function (root) {
  "use strict";
  const libraries = {
    xlsx: { url: "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js", ready: () => typeof root.XLSX?.utils?.book_new === "function" },
    marked: { url: "https://cdnjs.cloudflare.com/ajax/libs/marked/12.0.2/marked.min.js", ready: () => typeof root.marked?.parse === "function" },
    three: { url: "./assets/vendor/three-0.158.min.js", ready: () => typeof root.THREE?.WebGLRenderer === "function" },   // 3D warehouse
    dompurify: { url: "https://cdnjs.cloudflare.com/ajax/libs/dompurify/3.1.6/purify.min.js", ready: () => typeof root.DOMPurify?.sanitize === "function" }
  };
  const pending = new Map();
  function load(name, doc = root.document) {
    const lib = libraries[name];
    if (!lib) return Promise.reject(new Error(`unknown library ${name}`));
    if (lib.ready()) return Promise.resolve();
    if (pending.has(name)) return pending.get(name);
    const promise = new Promise((resolve, reject) => {
      const script = doc.createElement("script");
      script.src = lib.url;
      script.async = true;
      script.crossOrigin = "anonymous";
      script.referrerPolicy = "no-referrer";
      script.onload = () => lib.ready() ? resolve() : reject(new Error(`${name} unavailable`));
      script.onerror = () => reject(new Error(`โหลด ${name} ไม่สำเร็จ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่`));
      doc.head.appendChild(script);
    }).catch(error => { pending.delete(name); throw error; });
    pending.set(name, promise);
    return promise;
  }
  const loadAll = (...names) => Promise.all(names.map(n => load(n)));
  root.SWEEO_LAZY = { load, loadAll, libraries };
})(typeof window === "undefined" ? globalThis : window);
