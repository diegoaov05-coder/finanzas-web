"use strict";
/* Finanzas web · guarda en el equipo SOLO estos archivos públicos, para abrir sin internet y al instante.
   No ve ni guarda datos, y nunca toca lo que va a api.github.com. herramientas/armar_web.py pone las huellas. */
const ARCHIVOS = {
 "iconos/apple-touch-icon-180.png": "f677150c234c5bfe4ce81612972299d353c6ae6eaf2c3568055ee2f0359f1ef5",
 "iconos/favicon-32.png": "b1d1763a293c76e164ae30f33254c2730f9031f2b2bbd1fd7a6b344621c5b523",
 "iconos/icon-192.png": "65483f94cc48adc64a8fa34b34a65a279a77616462740796ae31d5dcda278497",
 "iconos/icon-512.png": "a32d61bbe15347ed11efbfb34b2d014baa7d97f1cb780c370a464a0592836751",
 "iconos/maskable-192.png": "5fed009cd357907c623c78fc607aa2b269dfbb3327e2f0bb9bc9d522258c857b",
 "iconos/maskable-512.png": "1fa96ba50d98d367126c01b9af6133701685e77f432e0455d4a9cad51ba958e4",
 "iconos/shortcut-96.png": "5ecb85f798d293c1e4a9287dc3127a4ac9f0e2fa904d8d987f4f432240ef70b6",
 "index.html": "475dd19a7af4d858fb5b5c13f16b3468bad2d56ee6a3c22419676233995383be",
 "manifest.webmanifest": "8607bda57d109ce540f2a0abb6c933bcc06d8f3e8ec2a7c33e7bc99e18845f2d",
 "obrero.js": "03dcf7aa0e9396dec9f3904ab19c98aa3216fa33e0358af980c00f779fe4937e"
};   // nombre → sha256
const VERSION = "9ec29eaef3", CAJA = "fin-web", BASE = new URL("./", self.location).href;
const clave = p => BASE + p + "?h=" + ARCHIVOS[p];
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
async function bajar(p) {
  const r = await fetch(BASE + p + "?v=" + ARCHIVOS[p].slice(0, 12), { cache: "reload", credentials: "omit" });
  if (!r.ok) throw new Error(p + ": " + r.status);
  const b = await r.arrayBuffer();
  if (hex(await crypto.subtle.digest("SHA-256", b)) !== ARCHIVOS[p]) throw new Error(p + ": todavía no llegó la versión nueva");   // publicación a medias: se reintenta después
  const res = new Response(b, { headers: { "Content-Type": r.headers.get("Content-Type") || "application/octet-stream" } });
  await (await caches.open(CAJA)).put(clave(p), res.clone()); return res;
}
const preguntar = (c, ms) => new Promise(ok => { const ch = new MessageChannel(), t = setTimeout(() => ok("nada"), ms); ch.port1.onmessage = e => { clearTimeout(t); ok(e.data); }; c.postMessage({ tipo: "hay-version", version: VERSION }, [ch.port2]); });
let mudas = [];
self.addEventListener("install", e => e.waitUntil((async () => {
  const caja = await caches.open(CAJA);
  await Promise.all(Object.keys(ARCHIVOS).map(async p => { if (!await caja.match(clave(p))) await bajar(p); }));
  // ¿se puede cambiar ya? Si alguien está escribiendo, espera; si una página no contesta (se rompió), se cambia igual.
  const cs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const rs = self.registration.active ? await Promise.all(cs.map(c => preguntar(c, 4000))) : [];
  mudas = cs.filter((c, i) => rs[i] === "nada").map(c => c.id);
  if (!rs.includes("luego")) await self.skipWaiting();
})()));
self.addEventListener("activate", e => e.waitUntil((async () => {
  const caja = await caches.open(CAJA), sirven = new Set(Object.keys(ARCHIVOS).map(clave));
  for (const r of await caja.keys()) if (!sirven.has(r.url)) await caja.delete(r);
  await self.clients.claim();
  for (const c of await self.clients.matchAll({ type: "window" })) if (mudas.includes(c.id)) c.navigate(c.url).catch(() => {});
})()));
self.addEventListener("message", e => { if (e.data === "activar") self.skipWaiting(); else if (e.data === "version" && e.ports[0]) e.ports[0].postMessage(VERSION); });
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url); if (e.request.method !== "GET" || !u.href.startsWith(BASE)) return;
  let p = u.pathname.slice(new URL(BASE).pathname.length); if (p === "") p = "index.html";
  if (!(p in ARCHIVOS)) return;
  e.respondWith((async () => (await (await caches.open(CAJA)).match(clave(p))) || bajar(p).catch(() => fetch(e.request)))());
});
