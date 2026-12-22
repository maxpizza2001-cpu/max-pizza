// Administración → Catálogo → ½ Mitad y mitad: si se vende, cómo se cobra y qué personales se pueden combinar.
import { useEffect, useState } from 'react';
import { rpc } from '../../lib/supabase';
import { plata } from '../../lib/formato';
import { Ventana } from '../../componentes/Piezas';
import { precioMitades, type InfoMitades } from '../../componentes/MitadMitad';
import type { Sede } from './comun';

const REGLAS = [
  ['mayor', 'El precio mayor', 'Se cobra la más cara de las dos'],
  ['tarifa', 'Un precio fijo', 'Todas las combinaciones valen lo mismo'],
  ['combinacion', 'Precio por combinación', 'Tú pones el valor de cada mezcla'],
] as const;
const clave = (a: string, b: string) => [a, b].sort().join('|');

export function MitadMitadAdmin({ sedes, sedeInicial, onCerrar }: { sedes: Sede[]; sedeInicial: string; onCerrar: () => void }) {
  const [sede, setSede] = useState(sedeInicial || sedes[0]?.id || '');
  const [i, setI] = useState<InfoMitades | null>(null);
  const [tarifa, setTarifa] = useState('');
  const [precios, setPrecios] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [guardando, setGuardando] = useState(false);

  async function cargar() {
    try {
      const r = await rpc<InfoMitades>('mitades_info', { p_sede: sede });
      setI(r); setTarifa(r.tarifa ? String(Number(r.tarifa)) : '');
      setPrecios(Object.fromEntries(r.precios.map((x) => [clave(x.a, x.b), String(Number(x.precio))])));
    } catch (e) { setMsg({ error: (e as Error).message }); }
  }
  useEffect(() => { setI(null); setMsg({}); if (sede) cargar(); }, [sede]);

  const combinables = i?.sabores.filter((s) => s.permite && s.disponible && Number(s.precio) > 0) ?? [];
  const pares = combinables.flatMap((x, n) => combinables.slice(n + 1).map((y) => [x, y] as const));

  async function guardar() {
    if (!i || guardando) return;
    setGuardando(true); setMsg({});
    try {
      await rpc('mitades_guardar', { p_sede: sede, p_activa: i.activa, p_regla: i.regla, p_tarifa: Number(tarifa) || null,
        p_precios: Object.entries(precios).filter(([, v]) => Number(v) > 0).map(([k, v]) => ({ a: k.split('|')[0], b: k.split('|')[1], precio: Number(v) })),
        p_sabores: i.sabores.filter((s) => s.permite).map((s) => s.id) });
      await cargar(); setMsg({ ok: '✓ Guardado. Caja ya cobra con esta regla.' });
    } catch (e) { setMsg({ error: (e as Error).message }); }
    setGuardando(false);
  }

  return (
    <Ventana titulo="½ Personal mitad y mitad" onCerrar={onCerrar} ancho={680}>
      <div className="pila">
        {sedes.length > 1 && <div className="campo"><label>Sede</label><select value={sede} onChange={(e) => setSede(e.target.value)}>{sedes.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select></div>}
        {i && <>
          <label className="fila" style={{ gap: 10, fontWeight: 700 }}><input type="checkbox" checked={i.activa} onChange={(e) => setI({ ...i, activa: e.target.checked })} /> Se vende mitad y mitad en esta sede</label>
          <div className="texto-sec" style={{ fontWeight: 800 }}>¿Cuánto se cobra?</div>
          <div className="fila envolver" style={{ gap: 8 }}>
            {REGLAS.map(([k, t, d]) => <button key={k} className={'opcion' + (i.regla === k ? ' activa' : '')} style={{ minWidth: 170 }} aria-pressed={i.regla === k} onClick={() => setI({ ...i, regla: k })}><b style={{ fontSize: 16 }}>{t}</b><span>{d}</span></button>)}
          </div>
          {i.regla === 'tarifa' && <div className="campo"><label>Precio de cualquier mitad y mitad</label><input inputMode="numeric" placeholder="$0" value={tarifa} onChange={(e) => setTarifa(e.target.value.replace(/\D/g, ''))} /></div>}
          {i.regla === 'combinacion' && <div className="pila" style={{ gap: 6 }}>
            {pares.map(([x, y]) => { const k = clave(x.id, y.id); return (
              <div key={k} className="fila entre" style={{ gap: 8 }}><span><b>{x.sabor}</b> / <b>{y.sabor}</b></span>
                <input style={{ width: 130 }} inputMode="numeric" aria-label={`Precio ${x.sabor} y ${y.sabor}`} placeholder={plata(precioMitades({ ...i, regla: 'mayor' }, x.id, y.id))}
                  value={precios[k] ?? ''} onChange={(e) => setPrecios({ ...precios, [k]: e.target.value.replace(/\D/g, '') })} /></div>); })}
            <div className="texto-sec" style={{ fontSize: 13 }}>La que dejes vacía cobra el precio mayor de los dos sabores.</div>
          </div>}
          <div className="texto-sec" style={{ fontWeight: 800 }}>Sabores que se pueden combinar <span style={{ fontWeight: 500 }}>(en todas las sedes)</span></div>
          <div className="fila envolver" style={{ gap: 8 }}>
            {i.sabores.map((s) => <button key={s.id} className={'pastilla opcion-caja' + (s.permite ? ' activa' : '')} aria-pressed={s.permite}
              onClick={() => setI({ ...i, sabores: i.sabores.map((x) => (x.id === s.id ? { ...x, permite: !x.permite } : x)) })}>{s.permite ? '✓ ' : ''}{s.sabor}{s.precio ? ` · ${plata(Number(s.precio))}` : ''}</button>)}
          </div>
          <div className="texto-sec" style={{ fontSize: 13 }}>Salen solas las pizzas personales activas del Catálogo. Las ventas ya hechas conservan su precio.</div>
        </>}
        {msg.error && <div className="error">{msg.error}</div>}
        {msg.ok && <div className="ok">{msg.ok}</div>}
        <button className="btn btn-principal btn-ancho btn-grande" disabled={!i || guardando || (i.regla === 'tarifa' && !Number(tarifa))} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar regla'}</button>
      </div>
    </Ventana>
  );
}
