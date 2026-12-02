// Avisos en la app instalada (APK) con Firebase: suenan aunque el celular esté bloqueado o la app cerrada.
// El celular se registra en Firebase y su "token" se guarda en push_suscripciones como "fcm:<token>".
import { PushNotifications } from '@capacitor/push-notifications';
import { rpc } from './supabase';
import { pedirAbrir } from './abrir';

export const esApk = () => !!(window as any).Capacitor?.isNativePlatform?.();
type Destino = { sede: string; rol: string };

let token: string | null = null;
let listo: Promise<string> | null = null;
let oyentesPuestos = false;

/** Se llama al abrir la app instalada: así un aviso tocado con la app cerrada también abre lo correcto. */
export function iniciarAvisosApk() { if (esApk()) ponerOyentes(); }

function ponerOyentes() {
  if (oyentesPuestos) return;
  oyentesPuestos = true;
  // Al tocar el aviso: abre justo lo que dice (el pedido, la tarea, el stock)
  PushNotifications.addListener('pushNotificationActionPerformed', (a) => {
    const url = (a.notification.data as any)?.url;
    if (url) {
      const abrir = new URL(url, location.origin).searchParams.get('abrir');
      if (abrir) pedirAbrir(abrir);
    }
  });
}

/** Pide permiso, registra el celular en Firebase y devuelve su token. */
async function registrar(): Promise<string> {
  if (token) return token;
  if (listo) return listo;
  listo = (async () => {
    ponerOyentes();
    let p = await PushNotifications.checkPermissions();
    if (p.receive === 'prompt' || p.receive === 'prompt-with-rationale') p = await PushNotifications.requestPermissions();
    if (p.receive !== 'granted') throw new Error('permiso');
    // Canal con sonido y vibración fuertes (Android 8+)
    await PushNotifications.createChannel({ id: 'avisos', name: 'Avisos de Max Pizza', description: 'Pedidos listos, domicilios, tareas y stock bajo',
      importance: 5, visibility: 1, sound: 'default', vibration: true, lights: true }).catch(() => {});
    return await new Promise<string>((ok, mal) => {
      const t = setTimeout(() => mal(new Error('Firebase no respondió')), 20000);
      PushNotifications.addListener('registration', (r) => { clearTimeout(t); token = r.value; ok(r.value); });
      PushNotifications.addListener('registrationError', (e) => { clearTimeout(t); mal(new Error(e.error)); });
      PushNotifications.register();
    });
  })();
  try { return await listo; } finally { listo = null; }
}

export async function permisoApk(): Promise<'granted' | 'denied' | 'prompt'> {
  const p = await PushNotifications.checkPermissions();
  return p.receive === 'granted' ? 'granted' : p.receive === 'denied' ? 'denied' : 'prompt';
}

/** Activa los avisos de este celular para cada sede/área. */
export async function activarApk(destinos: Destino[]) {
  const t = await registrar();
  for (const d of destinos) await rpc('push_guardar', { p_sede: d.sede, p_rol: d.rol, p_endpoint: 'fcm:' + t, p_p256dh: 'fcm', p_auth: 'fcm' });
}
