// Max Pizza · función "avisar" (Supabase Edge Function)
// La llama la base cuando nace una notificación. Busca los celulares suscritos a ese rol y sede y les manda el aviso:
//  · Chrome / app agregada a inicio → Web Push (llaves VAPID_PUBLIC y VAPID_PRIVATE)
//  · App instalada (APK) → Firebase (llave FIREBASE_SERVICE_ACCOUNT: el JSON de la cuenta de servicio)
// Todas las llaves van en los "Secrets" de Supabase, nunca en el código.
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

// ───────── Firebase: permiso de 1 hora firmado con la cuenta de servicio ─────────
type Cuenta = { project_id: string; client_email: string; private_key: string };
let permiso: { token: string; vence: number } | null = null;
const b64url = (b: ArrayBuffer | string) => btoa(typeof b === 'string' ? b : String.fromCharCode(...new Uint8Array(b)))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function cuentaFirebase(): Cuenta | null {
  const crudo = Deno.env.get('FIREBASE_SERVICE_ACCOUNT');
  if (!crudo) return null;
  try { const c = JSON.parse(crudo.trim()); return c.client_email && c.private_key ? c : null; } catch { return null; }
}

async function tokenFirebase(c: Cuenta): Promise<string> {
  if (permiso && permiso.vence > Date.now() + 60_000) return permiso.token;
  const ahora = Math.floor(Date.now() / 1000);
  const cabeza = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const cuerpo = b64url(JSON.stringify({ iss: c.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token', iat: ahora, exp: ahora + 3600 }));
  const pem = c.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const llave = await crypto.subtle.importKey('pkcs8', Uint8Array.from(atob(pem), (x) => x.charCodeAt(0)),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const firma = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', llave, new TextEncoder().encode(`${cabeza}.${cuerpo}`));
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${cabeza}.${cuerpo}.${b64url(firma)}` }),
  });
  const j = await r.json();
  if (!j.access_token) throw new Error('Firebase no dio permiso: ' + JSON.stringify(j));
  permiso = { token: j.access_token, vence: Date.now() + (j.expires_in ?? 3600) * 1000 };
  return permiso.token;
}

/** Manda un aviso por Firebase. Devuelve 'ok', 'borrar' (el celular ya no existe) o 'error'. */
async function enviarFirebase(c: Cuenta, token: string, titulo: string, cuerpo: string, datos: Record<string, string>, ttl: number) {
  const r = await fetch(`https://fcm.googleapis.com/v1/projects/${c.project_id}/messages:send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await tokenFirebase(c)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: {
      token, notification: { title: titulo, body: cuerpo }, data: datos,
      android: { priority: 'HIGH', ttl: `${ttl}s`,
        notification: { channel_id: 'avisos', sound: 'default', default_vibrate_timings: true, notification_priority: 'PRIORITY_MAX', tag: datos.id } },
    } }),
  });
  if (r.ok) return 'ok';
  const t = await r.text();
  return r.status === 404 || /UNREGISTERED|registration-token-not-registered|INVALID_ARGUMENT.*token/i.test(t) ? 'borrar' : 'error';
}

Deno.serve(async (req) => {
  try {
    // Limpia la llave por si se pegó con el nombre, comillas, espacios o "=" de más
    const limpia = (v?: string) => (v ?? '').trim().replace(/^VAPID_(PUBLIC|PRIVATE)\s*=\s*/i, '').replace(/["'\s]/g, '').replace(/=+$/, '');
    const pub = limpia(Deno.env.get('VAPID_PUBLIC')), priv = limpia(Deno.env.get('VAPID_PRIVATE'));
    if (pub && priv) webpush.setVapidDetails('https://max-pizza-roan.vercel.app', pub, priv);
    const firebase = cuentaFirebase();
    const { id } = await req.json();
    // Solo se avisa de notificaciones reales y recientes (nadie puede inventar el texto desde afuera)
    const { data: n } = await sb.from('notificaciones').select('*').eq('id', id).maybeSingle();
    if (!n || Date.now() - new Date(n.creada_en).getTime() > 5 * 60_000) return new Response('sin aviso', { status: 200 });

    // A quién le llega y qué abre lo decide la base (push_destinos): quien pidió, el área, o el admin solo con stock bajo
    const { data: subs, error } = await sb.rpc('push_destinos', { p_id: id });
    if (error) return new Response(error.message, { status: 500 });

    const ttl = n.tipo === 'listo' ? 3600 : 86400;   // celular apagado: le llega al prenderlo (hasta 1 h / 24 h)
    let enviados = 0, fallidos = 0;
    await Promise.all(((subs ?? []) as { endpoint: string; p256dh: string; auth: string; titulo: string; cuerpo: string; url: string }[]).map(async (s) => {
      try {
        if (s.endpoint.startsWith('fcm:')) {
          if (!firebase) { fallidos++; return; }
          const r = await enviarFirebase(firebase, s.endpoint.slice(4), s.titulo, s.cuerpo ?? '', { url: s.url ?? '/', id: String(n.id), tipo: String(n.tipo) }, ttl);
          if (r === 'ok') enviados++;
          else { fallidos++; if (r === 'borrar') await sb.from('push_suscripciones').delete().eq('endpoint', s.endpoint); }
          return;
        }
        if (!pub || !priv) { fallidos++; return; }
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify({ titulo: s.titulo, cuerpo: s.cuerpo ?? '', tipo: n.tipo, id: n.id, url: s.url }),
          { TTL: ttl, urgency: 'high' });
        enviados++;
      } catch (e) {
        fallidos++;
        // El celular ya no existe o quitó el permiso: se borra
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await sb.from('push_suscripciones').delete().eq('endpoint', s.endpoint);
      }
    }));
    return new Response(JSON.stringify({ enviados, fallidos, firebase: !!firebase }), { headers: { 'Content-Type': 'application/json' } });
  } catch (e) {
    return new Response(String(e), { status: 400 });
  }
});
