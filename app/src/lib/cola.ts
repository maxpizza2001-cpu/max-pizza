// Cola de envíos sin señal: si se cae el internet, el pedido se guarda en el celular y se manda solo cuando vuelve.
// Es seguro reintentar: cada envío lleva su número de operación (op) y la base nunca lo registra dos veces.
import { useEffect, useSyncExternalStore } from 'react';
import { sb } from './supabase';

export type Envio = {
  op: string; fn: string; args: Record<string, unknown>;
  etiqueta: string;            // lo que ve la persona: "Mesa 04 · 3 productos"
  creado: string; intentos: number; error?: string;   // error = la base lo rechazó (no es falta de señal)
};

const CLAVE = 'mp.cola.envios';
const oyentes = new Set<() => void>();
let cache: Envio[] = leer();
function leer(): Envio[] { try { return JSON.parse(localStorage.getItem(CLAVE) ?? '[]'); } catch { return []; } }
function guardar(l: Envio[]) { cache = l; localStorage.setItem(CLAVE, JSON.stringify(l)); oyentes.forEach((f) => f()); }

export const esFaltaDeSenal = (m: string) => /Failed to fetch|NetworkError|network|Sin conexión|Load failed|fetch/i.test(m) || !navigator.onLine;

/** Guarda un envío para mandarlo cuando haya señal (si ya estaba, no lo repite). */
export function encolar(e: Omit<Envio, 'creado' | 'intentos'>) {
  if (cache.some((x) => x.op === e.op)) return;
  guardar([...cache, { ...e, creado: new Date().toISOString(), intentos: 0 }]);
  setTimeout(procesar, 500);
}
export function descartar(op: string) { guardar(cache.filter((x) => x.op !== op)); }

let trabajando = false;
/** Intenta mandar todo lo pendiente, en orden. Se detiene si no hay señal. */
export async function procesar() {
  if (trabajando || !cache.length || !navigator.onLine) return;
  trabajando = true;
  try {
    for (const e of [...cache]) {
      if (e.error) continue;   // rechazado: espera a que la persona lo revise
      const { error } = await sb.rpc(e.fn, e.args);
      if (!error) { guardar(cache.filter((x) => x.op !== e.op)); window.dispatchEvent(new Event('mp:cambio')); continue; }
      if (esFaltaDeSenal(error.message)) {
        guardar(cache.map((x) => (x.op === e.op ? { ...x, intentos: x.intentos + 1 } : x)));
        break;
      }
      guardar(cache.map((x) => (x.op === e.op ? { ...x, error: error.message } : x)));
    }
  } finally { trabajando = false; }
}
export function reintentar(op: string) { guardar(cache.map((x) => (x.op === op ? { ...x, error: undefined } : x))); procesar(); }

/** Lista de envíos pendientes (se actualiza sola). Además deja corriendo los reintentos. */
export function useCola() {
  const lista = useSyncExternalStore((f) => { oyentes.add(f); return () => oyentes.delete(f); }, () => cache);
  useEffect(() => {
    const t = setInterval(procesar, 15000);
    window.addEventListener('online', procesar);
    document.addEventListener('visibilitychange', procesar);
    procesar();
    return () => { clearInterval(t); window.removeEventListener('online', procesar); document.removeEventListener('visibilitychange', procesar); };
  }, []);
  return lista;
}
