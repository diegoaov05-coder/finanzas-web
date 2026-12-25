"use strict";
/* Finanzas web · el motor: corre motor/fin.py (Python) en un hilo aparte, para que la pantalla nunca se trabe.
   Este archivo es público y no tiene datos: los archivos llegan de la página, ya bajados.
   Python (Pyodide) viene de su CDN una sola vez: se compara con su huella y queda guardado en el equipo. */
const PYODIDE = "https://cdn.jsdelivr.net/pyodide/v0.27.7/full/", CAJA_MOTOR = "fin-motor-0.27.7";
const PIEZAS = {   // nombre → [bytes, huella sha256, tipo]
  "pyodide.js": [14913, "b4cb23a53aba19c221659b9fb40a2f18281d685691dc06647fb0afd0681baf98", "text/javascript"],
  "pyodide.asm.js": [1255688, "6b4c90de5b7172873f04f21884d0e9d2274e305fe32116558fe3e4fbe3618d51", "text/javascript"],
  "pyodide.asm.wasm": [10105545, "a50dd1843f805a0b7c45b61037ee0d7b26dfe85efe0e18ef95a34ad24e401f5f", "application/wasm"],
  "python_stdlib.zip": [2360737, "16611534726e5d8ac2bd8f926410b2dcb8d6f49aa24913463533b457a2115c16", "application/zip"],
  "pyodide-lock.json": [112205, "9c45b916001a750f4102fc287494f3eab215909c7535c626a20db80fd6333e2c", "application/json"] };
const TOTAL = Object.values(PIEZAS).reduce((s, x) => s + x[0], 0);
const dec = new TextDecoder(), enc = new TextEncoder(), F = "/fin/";
const DATOS = p => /^(datos|ibkr|cierres)\//.test(p) || p === "log/cambios.jsonl" || p === "motor/config.json";
let PY = null, BASE = {}, bajados = 0;   // BASE: los datos tal como están en GitHub (texto)

const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
async function pieza(nombre, origen) {
  const [tam, huella, tipo] = PIEZAS[nombre], clave = PYODIDE + nombre;
  const caja = self.caches ? await caches.open(CAJA_MOTOR).catch(() => null) : null;
  const hay = caja && await caja.match(clave);
  if (hay) { const b = await hay.arrayBuffer(); if (b.byteLength === tam) { avance(tam); return b; } }
  const r = await fetch(origen + nombre, { cache: "default", credentials: "omit", referrerPolicy: "no-referrer" });
  if (!r.ok) throw new Error("No pude bajar el motor (" + r.status + ").");
  const lector = r.body.getReader(), trozos = []; let n = 0;
  for (;;) { const { done, value } = await lector.read(); if (done) break; trozos.push(value); n += value.length; avance(value.length); }
  const b = new Uint8Array(n); let i = 0; for (const t of trozos) { b.set(t, i); i += t.length; }
  if (hex(await crypto.subtle.digest("SHA-256", b)) !== huella) throw new Error("El motor que llegó no es el esperado: no lo usé.");
  if (caja) await caja.put(clave, new Response(b, { headers: { "Content-Type": tipo } })).catch(() => {});
  return b.buffer;
}
const avance = n => { bajados += n; postMessage({ avance: bajados / TOTAL }); };

let antes = null;
const bajar = ({ origen }) => { antes = traerPiezas(origen); antes.catch(() => { antes = null; bajados = 0; }); };
async function traerPiezas(origen) { const B = {}; await Promise.all(Object.keys(PIEZAS).map(async n => { B[n] = await pieza(n, origen || PYODIDE); })); return B; }
async function iniciar({ archivos, origen }) {
  const B = await (antes || traerPiezas(origen)); antes = null;
  self.fetch = async u => { const n = String(u && u.url || u).split("/").pop(); if (!B[n]) throw new Error("sin red"); return new Response(B[n], { headers: { "Content-Type": PIEZAS[n][2] } }); };
  for (const n of ["pyodide.js", "pyodide.asm.js"]) { const u = URL.createObjectURL(new Blob([B[n]], { type: "text/javascript" })); importScripts(u); URL.revokeObjectURL(u); }
  PY = await loadPyodide({ indexURL: PYODIDE });
  // desde aquí el motor no puede hablar con nadie: ni fetch ni nada parecido
  const no = () => { throw new Error("El motor no usa la red."); };
  self.fetch = no; for (const k of ["XMLHttpRequest", "WebSocket", "EventSource", "WebTransport", "importScripts"]) try { self[k] = no; } catch (_) {}
  for (const n in B) delete B[n];
  for (const p in archivos) { escribirFS(p, archivos[p]); if (DATOS(p)) BASE[p] = dec.decode(archivos[p]); }
  PY.runPython(`
import os, sys, json
os.environ["FIN_WEB"] = "1"; os.environ["FIN_FOTO"] = "1"; os.environ["FIN_SYNC"] = "0"
sys.path.insert(0, "/fin/motor"); sys.argv = ["fin.py"]
import fin
def fin_web(tipo, ruta, arg):
    try:
        a = json.loads(arg)
        if tipo == "get":
            r = fin.api_get(ruta, a)
        elif tipo == "excel":
            p = fin.exportar_excel(aguinaldo=a.get("aguinaldo") == "1")
            return json.dumps({"ok": {"ruta": p}})
        else:
            r = fin.api_post(ruta, a)
        return json.dumps({"ok": r}, ensure_ascii=False, default=str)
    except Exception as e:
        return json.dumps({"error": str(e) or e.__class__.__name__}, ensure_ascii=False)
`);
}
function escribirFS(path, bytes) { const d = (F + path).replace(/\/[^/]+$/, ""); PY.FS.mkdirTree(d); PY.FS.writeFile(F + path, bytes); }
function leerFS(path) { try { return PY.FS.readFile(F + path); } catch (_) { return null; } }
function listarFS(dir) { const out = [];
  const rec = rel => { let ns; try { ns = PY.FS.readdir(F + rel); } catch (_) { return; }
    for (const n of ns) { if (n === "." || n === "..") continue; const r = rel + "/" + n, st = PY.FS.stat(F + r); if (PY.FS.isDir(st.mode)) rec(r); else out.push(r); } };
  rec(dir); return out; }
function fotoDatos() { const m = {};
  for (const d of ["datos", "ibkr", "cierres"]) for (const p of listarFS(d)) m[p] = dec.decode(leerFS(p));
  for (const p of ["log/cambios.jsonl", "motor/config.json"]) { const b = leerFS(p); if (b) m[p] = dec.decode(b); }
  return m; }
function reponer() { const ahora = fotoDatos();   // vuelve a lo que está en GitHub
  for (const p in ahora) if (!(p in BASE)) PY.FS.unlink(F + p);
  for (const p in BASE) if (ahora[p] !== BASE[p]) escribirFS(p, enc.encode(BASE[p])); }
function py(tipo, ruta, arg) { const j = JSON.parse(PY.globals.get("fin_web")(tipo, ruta, JSON.stringify(arg || {})));
  if (j.error) throw new Error(j.error); return j.ok; }

const HACER = {
  bajar, iniciar,
  get: ({ ruta, arg }) => py("get", ruta, arg),
  /* corre una escritura y devuelve qué archivos cambiarían; queda "a prueba" hasta confirmar() o reponer() */
  escribir({ ruta, body }) { reponer(); let res; try { res = py("post", ruta, body); } catch (e) { reponer(); throw e; }
    const d = fotoDatos(), cambios = [];
    for (const p in d) if (d[p] !== BASE[p]) cambios.push({ path: p, texto: d[p] });
    for (const p in BASE) if (!(p in d)) cambios.push({ path: p, texto: null });
    return { res, cambios }; },
  confirmar({ cambios }) { for (const c of cambios) if (c.texto == null) delete BASE[c.path]; else BASE[c.path] = c.texto; },
  reponer,
  /* llegó algo nuevo de GitHub: {path: bytes | null} */
  poner({ archivos }) { reponer(); for (const p in archivos) { if (archivos[p] === null) { try { PY.FS.unlink(F + p); } catch (_) {} delete BASE[p]; } else { escribirFS(p, archivos[p]); if (DATOS(p)) BASE[p] = dec.decode(archivos[p]); } } },
  excel({ arg }) { const r = py("excel", "", arg); return PY.FS.readFile(r.ruta); },
};
let fila = Promise.resolve();
onmessage = e => { const { id, tipo, datos } = e.data;
  fila = fila.then(async () => { try { postMessage({ id, ok: await HACER[tipo](datos || {}) }); } catch (x) { postMessage({ id, error: (x && x.message) || String(x) }); } }); };
