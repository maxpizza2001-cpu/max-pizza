import { useEffect, useRef, useState } from 'react';
import { nombreDestino, type Comanda } from '../lib/datos';

/**
 * Alarma de cocina: cuando llega una comanda nueva, suena fuerte y se repite,
 * la pantalla parpadea con la mesa en grande y no para hasta que alguien toca "Recibido".
 * Además mantiene la pantalla encendida mientras esté abierta.
 */

// ── Sonido ──
let ctx: AudioContext | null = null;
function audio(): AudioContext | null {
  try {
    if (!ctx) ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  } catch { return null; }
}

/** Timbre fuerte de 3 tonos (tipo campana de cocina) */
function timbre() {
  const c = audio();
  if (!c) return;
  const ahora = c.currentTime;
  [988, 1319, 988, 1319, 1568].forEach((f, i) => {
    const o = c.createOscillator(); const g = c.createGain();
    o.type = 'square'; o.frequency.value = f;
    o.connect(g); g.connect(c.destination);
    const t = ahora + i * 0.16;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
    o.start(t); o.stop(t + 0.16);
  });
  navigator.vibrate?.([400, 150, 400, 150, 400]);
}

// ── Pantalla siempre encendida ──
function usePantallaEncendida() {
  useEffect(() => {
    let lock: any = null; let vivo = true;
    const pedir = async () => {
      try { if (vivo && document.visibilityState === 'visible') lock = await (navigator as any).wakeLock?.request('screen'); } catch { /* no soportado */ }
    };
    pedir();
    const alVolver = () => { if (document.visibilityState === 'visible') pedir(); };
    document.addEventListener('visibilitychange', alVolver);
    return () => { vivo = false; document.removeEventListener('visibilitychange', alVolver); lock?.release?.().catch?.(() => {}); };
  }, []);
}

export function AlarmaCocina({ comandas }: { comandas: Comanda[] }) {
  usePantallaEncendida();
  const vistas = useRef<Set<string> | null>(null);
  const [pendientes, setPendientes] = useState<Comanda[]>([]);
  const [sonidoListo, setSonidoListo] = useState(() => audio()?.state === 'running');

  // Detecta comandas nuevas (la primera carga no suena)
  useEffect(() => {
    const ids = new Set(comandas.map((c) => c.id));
    if (vistas.current) {
      const nuevas = comandas.filter((c) => !vistas.current!.has(c.id));
      if (nuevas.length) setPendientes((p) => [...p, ...nuevas.filter((n) => !p.some((x) => x.id === n.id))]);
    }
    vistas.current = ids;
    // Si la comanda ya la tomaron desde otro lado, deja de avisar por ella
    setPendientes((p) => p.filter((x) => ids.has(x.id)));
  }, [comandas]);

  // Suena cada 3 s mientras haya algo sin recibir
  const hay = pendientes.length > 0;
  useEffect(() => {
    if (!hay) return;
    timbre();
    const i = setInterval(timbre, 3000);
    return () => { clearInterval(i); navigator.vibrate?.(0); };
  }, [hay]);

  // El navegador no deja sonar hasta que alguien toque la pantalla una vez
  useEffect(() => {
    if (sonidoListo) return;
    const activar = () => { const c = audio(); if (c) c.resume().then(() => setSonidoListo(true)).catch(() => {}); };
    window.addEventListener('pointerdown', activar);
    return () => window.removeEventListener('pointerdown', activar);
  }, [sonidoListo]);

  return (
    <>
      {!sonidoListo && (
        <button className="alarma-activar" onClick={() => { audio()?.resume().then(() => setSonidoListo(true)); }}>
          🔇 Toca aquí para activar el sonido de pedidos
        </button>
      )}
      {hay && (
        <div className="alarma-cocina" role="alertdialog" aria-live="assertive">
          <div className="alarma-caja">
            <div className="alarma-titulo">🔔 NUEVO PEDIDO</div>
            {pendientes.map((c) => (
              <div key={c.id} className="alarma-pedido">
                <div className="alarma-mesa">{nombreDestino(c)} <span>#{c.numero}</span></div>
                <ul>
                  {c.lineas.filter((l) => !l.cancelada).map((l) => (
                    <li key={l.id}><b>{l.cantidad}×</b> {l.producto}{l.observacion ? <em> · {l.observacion}</em> : null}</li>
                  ))}
                </ul>
                {c.tomador && <div className="alarma-quien">Tomó: {c.tomador}</div>}
              </div>
            ))}
            <button className="alarma-recibido" onClick={() => setPendientes([])}>✓ Recibido</button>
          </div>
        </div>
      )}
    </>
  );
}
