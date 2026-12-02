// Botón "Activar avisos": deja este celular suscrito para que le lleguen los avisos aunque esté bloqueado.
import { useEffect, useState } from 'react';
import { rpc } from '../lib/supabase';
import { activarApk, esApk, permisoApk } from '../lib/avisosApk';

const LLAVE = import.meta.env.VITE_VAPID_PUBLIC as string | undefined;   // llave pública (no es secreta)

function aBytes(base64: string) {
  const p = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(p), (c) => c.charCodeAt(0));
}

const soporta = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const esIphone = () => /iphone|ipad/i.test(navigator.userAgent);
const instalada = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone;

type Destino = { sede: string; rol: string };
const TEXTO: Record<string, string> = {
  domiciliario: 'cuando haya un domicilio', mesero: 'cuando tu pedido esté listo', armado: 'cuando pidan una pizza personal o falte stock',
  caja: 'cuando una pizza personal esté lista', admin: 'cuando haya stock bajo', ceo: 'cuando haya stock bajo en cualquier sede',
};

/** Activa los avisos de este celular. Con varios destinos (admin de varias sedes) lo suscribe a todos. */
export function ActivarAvisos({ sede, rol, destinos, silencioso }: { sede?: string; rol?: string; destinos?: Destino[]; silencioso?: boolean }) {
  const lista: Destino[] = destinos ?? (sede && rol ? [{ sede, rol }] : []);
  const clave = lista.map((d) => d.sede + d.rol).join(',');
  const que = TEXTO[lista[0]?.rol ?? ''] ?? 'cuando te asignen o recuerden una tarea';
  const [estado, setEstado] = useState<'cargando' | 'activos' | 'apagados' | 'bloqueados' | 'no'>('cargando');
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      if (!lista.length) return setEstado('no');
      if (esApk()) {   // App instalada: avisos por Firebase
        const p = await permisoApk().catch(() => 'prompt' as const);
        if (p === 'denied') return setEstado('bloqueados');
        if (p === 'granted') { await activarApk(lista).catch(() => {}); return setEstado('activos'); }
        return setEstado('apagados');
      }
      if (!LLAVE || !soporta()) return setEstado('no');
      if (Notification.permission === 'denied') return setEstado('bloqueados');
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub && Notification.permission === 'granted') {
        await guardar(sub).catch(() => {});   // por si cambió de sede o de rol
        setEstado('activos');
      } else setEstado('apagados');
    })();
  }, [clave]);

  async function guardar(sub: PushSubscription) {
    const j = sub.toJSON();
    for (const d of lista) await rpc('push_guardar', { p_sede: d.sede, p_rol: d.rol, p_endpoint: j.endpoint, p_p256dh: j.keys?.p256dh, p_auth: j.keys?.auth });
  }

  async function activar() {
    setError('');
    try {
      if (esApk()) { await activarApk(lista); return setEstado('activos'); }
      const permiso = await Notification.requestPermission();
      if (permiso !== 'granted') return setEstado(permiso === 'denied' ? 'bloqueados' : 'apagados');
      const reg = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: aBytes(LLAVE!) });
      await guardar(sub);
      setEstado('activos');
    } catch (e) {
      const m = (e as Error).message;
      if (m === 'permiso') return setEstado('bloqueados');
      setError(m || 'No se pudo activar.');
    }
  }

  if (estado === 'cargando' || estado === 'activos') {
    return estado === 'activos' && !silencioso ? <div className="ok">🔔 Avisos activos: te suena aunque el celular esté bloqueado.</div> : null;
  }
  if (estado === 'no') {
    if (esIphone() && !instalada()) return <div className="aviso">🔕 En iPhone: toca <b>Compartir → Agregar a pantalla de inicio</b>, abre Max Pizza desde ese ícono y activa los avisos.</div>;
    return null;
  }
  if (estado === 'bloqueados') return <div className="aviso">🔕 Los avisos están bloqueados. {esApk()
    ? <>En el celular: <b>Ajustes → Aplicaciones → Max Pizza → Notificaciones → Permitir</b>, y vuelve a abrir la app.</>
    : <>En el navegador: candado/ajustes del sitio → Notificaciones → Permitir, y recarga.</>}</div>;
  return (
    <div className="aviso pila" style={{ gap: 8 }}>
      <div>🔔 Activa los avisos para que te suene {que} y con tus tareas, <b>aunque tengas el celular bloqueado</b>.</div>
      {error && <div className="error">{error}</div>}
      <button className="btn btn-principal btn-ancho" onClick={activar}>Activar avisos</button>
    </div>
  );
}

/** Campanita en la barra de arriba: dice si los avisos están activos en este celular y deja mandar un aviso de prueba */
export function EstadoAvisos() {
  const [abierto, setAbierto] = useState(false);
  const [msg, setMsg] = useState('');
  const [permisoNativo, setPermisoNativo] = useState<string>('prompt');
  useEffect(() => { if (esApk()) permisoApk().then(setPermisoNativo).catch(() => {}); }, [abierto]);
  const permiso = esApk() ? permisoNativo : typeof Notification !== 'undefined' ? Notification.permission : 'default';
  const activos = esApk() ? permiso === 'granted' : soporta() && permiso === 'granted';
  async function probar() {
    setMsg('Enviando…');
    try {
      const n = await rpc<number>('push_probar', {});
      setMsg(n ? `✓ Aviso enviado. Debe llegarte en unos segundos (${n} ${n === 1 ? 'celular' : 'celulares'}).` : 'Este celular todavía no tiene los avisos activos.');
    } catch (e) { setMsg((e as Error).message); }
  }
  return (
    <>
      <button className="chip-sede" onClick={() => { setAbierto(!abierto); setMsg(''); }} aria-label="Estado de los avisos">{activos ? '🔔' : '🔕'}</button>
      {abierto && (
        <div className="avisos-pop" role="dialog">
          <b>{activos ? '🔔 Avisos activos en este celular' : '🔕 Avisos apagados en este celular'}</b>
          <div className="texto-sec" style={{ fontSize: 13 }}>
            {esApk() ? (activos ? 'Toca "Probar" para comprobar que llegan, aunque el celular esté bloqueado.'
                : permiso === 'denied' ? 'Están bloqueados: Ajustes → Aplicaciones → Max Pizza → Notificaciones → Permitir.'
                : 'Toca "Activar avisos" en tu pantalla de trabajo.')
              : !soporta() ? (esIphone() && !instalada() ? 'En iPhone primero agrégala a la pantalla de inicio.' : 'Este navegador no recibe avisos.')
              : permiso === 'denied' ? 'Están bloqueados: actívalos en los ajustes del sitio (candado → Notificaciones).'
              : activos ? 'Toca "Probar" para comprobar que llegan.' : 'Toca "Activar avisos" en tu pantalla de trabajo.'}
          </div>
          {activos && <button className="btn btn-principal" onClick={probar}>Probar aviso</button>}
          {msg && <div style={{ fontSize: 13 }}>{msg}</div>}
        </div>
      )}
    </>
  );
}
