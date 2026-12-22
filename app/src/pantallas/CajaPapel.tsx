// Caja · Comandas de papel: cuando no hubo luz, ni internet, ni nada, se trabajó con el talonario.
// Al volver todo, Caja pasa cada comanda: se registra la venta, se descuenta el inventario y el cobro (si ya pagaron).
// No sale a la cocina (ya se preparó) y el mismo número de talonario del mismo día no se puede pasar dos veces.
import { useEffect, useRef, useState } from 'react';
import { nuevaOperacion, rpc, sb } from '../lib/supabase';
import { hora, mesa2, plata } from '../lib/formato';
import { useGuardado, type LineaCarrito, type Producto } from '../lib/datos';
import { MEDIOS, Productos, Resumen, totalCarrito, Ventana } from '../componentes/Piezas';

type Borrador = { op: string; tipo: 'mesa' | 'mostrador' | 'llevar'; mesa: string; talonario: string; fecha: string; horaTxt: string;
  medio: string; lineas: LineaCarrito[] };
const ahoraCo = () => {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
    .formatToParts(new Date()).reduce<Record<string, string>>((a, x) => ({ ...a, [x.type]: x.value }), {});
  return { fecha: `${p.year}-${p.month}-${p.day}`, hora: `${p.hour === '24' ? '00' : p.hour}:${p.minute}` };
};
const vacio = (): Borrador => { const a = ahoraCo(); return { op: nuevaOperacion(), tipo: 'mesa', mesa: '', talonario: '', fecha: a.fecha, horaTxt: a.hora, medio: '', lineas: [] }; };
const SIN_PAGAR = 'sin_pagar';

export function ComandasPapel({ sede, productos: catalogo, onCerrar }: { sede: string; productos: Producto[]; onCerrar: () => void }) {
  // Todos los productos activos de la sede, también los marcados como agotados (en papel sí se pudieron vender)
  const [todos, setTodos] = useState<Producto[] | null>(null);
  useEffect(() => {
    sb.from('productos_sede').select('precio, productos!inner(id, nombre, foto_url, formato, estacion, activo, categorias(tipo, orden))')
      .eq('sede_id', sede).eq('productos.activo', true).eq('productos.es_mitades', false)
      .then(({ data, error }) => {
        if (error || !data) return;
        setTodos((data as any[]).map((x) => ({ id: x.productos.id, nombre: x.productos.nombre, foto_url: x.productos.foto_url, formato: x.productos.formato,
          estacion: x.productos.estacion, tipo: x.productos.categorias?.tipo ?? 'pizza', precio: Number(x.precio), disponible: null, _o: x.productos.categorias?.orden ?? 0 }))
          .sort((a: any, b: any) => a._o - b._o || a.nombre.localeCompare(b.nombre, 'es')) as Producto[]);
      });
  }, [sede]);
  const productos = todos ?? catalogo.filter((p) => !p.es_mitades);
  const [b, setB] = useGuardado<Borrador>(`mp.caja.papel.${sede}`, vacio());
  const [mesas, setMesas] = useState<number[]>([]);
  const [tipoProd, setTipoProd] = useState<'pizza' | 'rapida' | 'bebida'>('pizza');
  const [paso, setPaso] = useState<'llenar' | 'revisar'>('llenar');
  const [estado, setEstado] = useState<'' | 'enviando'>('');
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const [hechas, setHechas] = useState<{ pedido_id: string; talonario: string; hora: string; destino: string; total: number; pagado: number }[]>([]);
  const ocupado = useRef(false);

  const cargarHechas = () => sb.rpc('comandas_papel', { p_sede: sede, p_desde: new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10) })
    .then(({ data }) => setHechas(((data ?? []) as any[]).map((x) => ({ ...x, total: +x.total, pagado: +x.pagado }))));
  useEffect(() => {
    sb.from('mesas').select('numero').eq('sede_id', sede).eq('activa', true).order('numero').then(({ data }) => setMesas((data ?? []).map((m: any) => m.numero)));
    cargarHechas();
  }, [sede]);

  const total = totalCarrito(b.lineas, productos);
  const unidades = b.lineas.reduce((t, l) => t + l.cantidad, 0);
  const horaIso = new Date(`${b.fecha}T${b.horaTxt}:00-05:00`).toISOString();
  const pagaYa = b.tipo !== 'mesa';
  const listo = b.talonario.trim() && b.lineas.length && (b.tipo !== 'mesa' || b.mesa) && b.medio && (!pagaYa || b.medio !== SIN_PAGAR);
  const destino = b.tipo === 'mesa' ? `Mesa ${b.mesa ? mesa2(Number(b.mesa)) : '—'}` : b.tipo === 'mostrador' ? 'Mostrador' : 'Para llevar';
  const nombreMedio = b.medio === SIN_PAGAR ? 'Todavía no paga (queda en Por cobrar)' : MEDIOS.find(([v]) => v === b.medio)?.[1] ?? '—';

  async function registrar() {
    if (ocupado.current) return;
    ocupado.current = true; setError(''); setEstado('enviando');
    try {
      const r = await rpc<{ pedido_id: string }>('registrar_comanda_papel', {
        p_op: b.op, p_sede: sede, p_tipo: b.tipo, p_mesa: b.tipo === 'mesa' ? Number(b.mesa) : null, p_lineas: b.lineas,
        p_talonario: b.talonario.trim(), p_hora: horaIso, p_medio: b.medio === SIN_PAGAR ? null : b.medio });
      void r;
      setOk(`✓ Comanda ${b.talonario.trim().toUpperCase()} registrada · ${destino} · ${plata(total)}`);
      const sigue = vacio(); setB({ ...sigue, fecha: b.fecha, horaTxt: b.horaTxt });   // la siguiente suele ser del mismo rato
      setPaso('llenar'); cargarHechas();
    } catch (e) {
      const m = (e as Error).message;
      setError(/conexión|fetch/i.test(m) ? 'Sin conexión. Vuelve a tocar "Registrar": no se duplica.' : m);
      if (!/conexión|fetch/i.test(m)) setB({ ...b, op: nuevaOperacion() });   // rechazada: la próxima es otra operación
    } finally { setEstado(''); ocupado.current = false; }
  }

  return (
    <Ventana titulo="📝 Comandas de papel" onCerrar={onCerrar} ancho={900}>
      <div className="pila">
        <div className="aviso" style={{ fontWeight: 500 }}>
          Para cuando se trabajó con <b>talonario</b> porque no hubo luz ni internet. Pasa cada comanda aquí: se registra la venta, se descuenta el inventario y el cobro.
          <b> No se manda a la cocina</b> (ya se preparó). Regístralas <b>antes de cerrar la caja</b> de ese turno.
        </div>
        {ok && <div className="ok">{ok}</div>}

        {paso === 'llenar' ? <>
          <div className="papel-datos">
            <div className="campo"><label>N.º de la comanda (talonario)</label>
              <input value={b.talonario} onChange={(e) => setB({ ...b, talonario: e.target.value.toUpperCase().slice(0, 20) })} placeholder="Ej: 015" autoFocus /></div>
            <div className="campo"><label>Día</label><input type="date" value={b.fecha} onChange={(e) => setB({ ...b, fecha: e.target.value })} /></div>
            <div className="campo"><label>Hora de la comanda</label><input type="time" value={b.horaTxt} onChange={(e) => setB({ ...b, horaTxt: e.target.value })} /></div>
          </div>

          <div className="pestanas" role="tablist">
            {([['mesa', '🍽 Mesa'], ['mostrador', '🧾 Mostrador'], ['llevar', '🛍 Para llevar']] as const).map(([k, n]) => (
              <button key={k} className={b.tipo === k ? 'activa' : ''} onClick={() => setB({ ...b, tipo: k, medio: k !== 'mesa' && b.medio === SIN_PAGAR ? '' : b.medio })}>{n}</button>
            ))}
          </div>
          {b.tipo === 'mesa' && (
            <div className="fila envolver" style={{ gap: 6 }}>
              {mesas.map((m) => <button key={m} className={'pastilla' + (b.mesa === String(m) ? ' activa' : '')} onClick={() => setB({ ...b, mesa: String(m) })}>Mesa {mesa2(m)}</button>)}
            </div>
          )}

          <div className="fila" style={{ gap: 6 }}>
            {([['pizza', 'Pizzas'], ['rapida', 'Comidas rápidas'], ['bebida', 'Bebidas']] as const).map(([t, n]) => (
              <button key={t} className={'pastilla' + (tipoProd === t ? ' activa' : '')} onClick={() => setTipoProd(t)}>{n}</button>
            ))}
          </div>
          <Productos productos={productos.filter((x) => x.tipo === tipoProd)} carrito={b.lineas} onCambio={(l) => setB({ ...b, lineas: l })} />
          <Resumen productos={productos} carrito={b.lineas} onCambio={(l) => setB({ ...b, lineas: l })} />

          <div className="campo">
            <label>¿Cómo pagó?</label>
            <div className="fila envolver" style={{ gap: 6 }}>
              {MEDIOS.map(([v, t]) => <button key={v} className={'pastilla' + (b.medio === v ? ' activa' : '')} onClick={() => setB({ ...b, medio: v })}>{t}</button>)}
              {!pagaYa && <button className={'pastilla' + (b.medio === SIN_PAGAR ? ' activa' : '')} onClick={() => setB({ ...b, medio: SIN_PAGAR })}>Todavía no paga</button>}
            </div>
          </div>
          {error && <div className="error">{error}</div>}
          <button className="btn btn-principal btn-ancho btn-grande" disabled={!listo} onClick={() => { setOk(''); setError(''); setPaso('revisar'); }}>
            Revisar antes de registrar · {plata(total)}</button>
        </> : (
          <div className="pila">
            <h2>Revisa que sea igual al papel</h2>
            <div className="tarjeta pila" style={{ gap: 6 }}>
              <div className="fila entre"><span className="texto-sec">Comanda</span><b>{b.talonario.trim().toUpperCase()}</b></div>
              <div className="fila entre"><span className="texto-sec">Día y hora</span><b>{new Date(horaIso).toLocaleDateString('es-CO', { timeZone: 'America/Bogota', weekday: 'short', day: 'numeric', month: 'short' })} · {hora(horaIso)}</b></div>
              <div className="fila entre"><span className="texto-sec">Para</span><b>{destino}</b></div>
              {b.lineas.map((l, i) => {
                const p = productos.find((x) => x.id === l.producto_id);
                return <div key={i} className="fila entre linea"><span>{l.cantidad} × {p?.nombre}{l.observacion ? ` · ${l.observacion}` : ''}</span><span>{plata((p?.precio ?? 0) * l.cantidad)}</span></div>;
              })}
              <div className="fila entre total"><span>Total · {unidades} {unidades === 1 ? 'producto' : 'productos'}</span><span>{plata(total)}</span></div>
              <div className="fila entre"><span className="texto-sec">Pago</span><b>{nombreMedio}</b></div>
            </div>
            {error && <div className="error">{error}</div>}
            <div className="fila envolver" style={{ gap: 8 }}>
              <button className="btn btn-suave" style={{ flex: 1 }} onClick={() => setPaso('llenar')}>← Corregir</button>
              <button className="btn btn-principal btn-grande" style={{ flex: 2 }} disabled={estado === 'enviando'} onClick={registrar}>
                {estado === 'enviando' ? 'Registrando…' : `Registrar comanda ${b.talonario.trim().toUpperCase()}`}</button>
            </div>
          </div>
        )}

        {hechas.length > 0 && (
          <details>
            <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Comandas de papel registradas (últimos 7 días) · {hechas.length}</summary>
            {hechas.map((x) => (
              <div key={x.pedido_id} className="fila entre linea" style={{ gap: 8 }}>
                <span><b>{x.talonario}</b> <span className="texto-sec">· {new Date(x.hora).toLocaleDateString('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'short' })} {hora(x.hora)} · {x.destino}</span></span>
                <span>{plata(x.total)} {x.pagado >= x.total ? <span className="estado estado-baja">Pagada</span> : <span className="estado estado-media">Por cobrar</span>}</span>
              </div>
            ))}
          </details>
        )}
      </div>
    </Ventana>
  );
}
