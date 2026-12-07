// Cola de envíos sin señal: si se cae el internet, el pedido se guarda en el celular y se manda solo cuando vuelve.
// Es seguro reintentar: cada envío lleva su número de operación (op) y la base nunca lo registra dos veces.
import { useEffect, useSyncExternalStore } from 'react';
import { sb } from './supabase';

export type Envio = {
  op: string; fn: string; args: Record<string, unknown>;
  etiqueta: string;            // lo que ve la persona: "Mesa 04 · 3 productos"
  creado: string; intentos: number; error?: string;   // error = la base lo rechazó (no es falta de señal)
  confirmar?: boolean;   // pasó mucho tiempo sin señal: el mesero decide si va a cocina o ya se hizo en papel
};

const CLAVE = 'mp.cola.envios';
const oyentes = new Set<() => void>();
let cache: Envio[] = leer();
function leer(): Envio[] { try { return JSON.parse(localStorage.getItem(CLAVE) ?? '[]'); } catch { return []; } }
function guardar(l: Envio[]) { cache = l; localStorage.setItem(CLAVE, JSON.stringify(l)); oyentes.forEach((f) => f()); }

/** Más de esto sin señal: se pregunta antes de mandarlo (la cocina pudo haberlo hecho ya con comanda de papel). */
export const MINUTOS_PARA_PREGUNTAR = 5;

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
    await sb.auth.getSession();   // si la sesión venció mientras no había señal, se renueva antes de mandar
    for (const e of [...cache]) {
      if (e.error || e.confirmar) continue;   // rechazado o esperando que la persona decida
      if (Date.now() - new Date(e.creado).getTime() > MINUTOS_PARA_PREGUNTAR * 60000) {
        // ¿Ya había llegado (se cayó la señal justo en la respuesta)? Entonces no se pregunta ni se repite.
        const { data: ya, error: eq } = await sb.rpc('consultar_operacion', { p_op: e.op });
        if (eq) { if (esFaltaDeSenal(eq.message)) break; }
        else if (ya) { guardar(cache.filter((x) => x.op !== e.op)); window.dispatchEvent(new Event('mp:cambio')); continue; }
        guardar(cache.map((x) => (x.op === e.op ? { ...x, confirmar: true } : x)));
        continue;
      }
      const { error } = await sb.rpc(e.fn, e.args);
      if (!error) { guardar(cache.filter((x) => x.op !== e.op)); window.dispatchEvent(new Event('mp:cambio')); continue; }
      if (esFaltaDeSenal(error.message) || /JWT|token/i.test(error.message)) {
        guardar(cache.map((x) => (x.op === e.op ? { ...x, intentos: x.intentos + 1 } : x)));
        break;
      }
      guardar(cache.map((x) => (x.op === e.op ? { ...x, error: error.message } : x)));
    }
  } finally { trabajando = false; }
}
export function reintentar(op: string) { guardar(cache.map((x) => (x.op === op ? { ...x, error: undefined } : x))); procesar(); }

/** El mesero confirmó que SÍ va a cocina (no se hizo en papel): se manda ya, sin volver a preguntar. */
export async function mandarYa(op: string) {
  const e = cache.find((x) => x.op === op);
  if (!e) return;
  const { error } = await sb.rpc(e.fn, e.args);
  if (!error) { guardar(cache.filter((x) => x.op !== op)); window.dispatchEvent(new Event('mp:cambio')); return; }
  if (esFaltaDeSenal(error.message)) throw new Error('Todavía no hay señal. Intenta en un momento.');
  guardar(cache.map((x) => (x.op === op ? { ...x, confirmar: false, error: error.message } : x)));
}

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
