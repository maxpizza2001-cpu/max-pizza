// Administración → Datos de prueba (solo Administrador CEO): borrar ventas y registros de caja de la etapa de pruebas.
// Se escoge qué borrar, la app muestra exactamente qué se va, y se borra todo junto (con copia de respaldo en la base).
import { useEffect, useState } from 'react';
import { nuevaOperacion, rpc } from '../../lib/supabase';
import { hora, mesa2, plata } from '../../lib/formato';
import { Titulo, type SedeSel } from './comun';

type Venta = { id: string; sede: string; tipo: string; mesa: number | null; estado: string; total: number; pagado: number; abierta_en: string; productos: number; online: boolean };
type Turno = { id: string; sede: string; cajero: string | null; abierto_en: string; cerrado_en: string | null; base: number; cobrado: number; gastos: number; movimientos: number; ventas: number };
type Resumen = Record<string, number>;

const dia = (iso: string) => new Date(iso).toLocaleDateString('es-CO', { timeZone: 'America/Bogota', day: '2-digit', month: 'short' });
const ESTADO: Record<string, string> = { abierta: 'Abierta', pagada: 'Pagada', cerrada: 'Cerrada', anulada: 'Anulada' };

export function DatosPrueba({ sede }: { sede: SedeSel }) {
  const [vista, setVista] = useState<'ventas' | 'caja'>('ventas');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [ventas, setVentas] = useState<Venta[] | null>(null);
  const [turnos, setTurnos] = useState<Turno[] | null>(null);
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [resumen, setResumen] = useState<Resumen | null>(null);
  const [hecho, setHecho] = useState<Resumen | null>(null);
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [op, setOp] = useState(nuevaOperacion);

  const cargar = async () => {
    setError('');
    const args = { p_sede: sede === 'todas' ? null : sede, p_desde: desde || null, p_hasta: hasta || null };
    try {
      if (vista === 'ventas') setVentas(await rpc<Venta[]>('ventas_listar', args));
      else setTurnos(await rpc<Turno[]>('caja_listar', args));
    } catch (e) { setError((e as Error).message); }
  };
  useEffect(() => { setMarcadas(new Set()); setResumen(null); cargar(); }, [vista, sede, desde, hasta]);

  const lista: { id: string }[] = (vista === 'ventas' ? ventas : turnos) ?? [];
  const todas = lista.length > 0 && lista.every((x) => marcadas.has(x.id));
  const marcar = (id: string) => { const m = new Set(marcadas); m.has(id) ? m.delete(id) : m.add(id); setMarcadas(m); setResumen(null); };
  const args = () => {
    const ids = `{${[...marcadas].join(',')}}`;
    return vista === 'ventas' ? { p_cuentas: ids, p_turnos: '{}' } : { p_cuentas: '{}', p_turnos: ids };
  };
  const revisar = async () => { setError(''); setHecho(null); try { setResumen(await rpc<Resumen>('borrar_prueba_resumen', args())); } catch (e) { setError((e as Error).message); } };
  const borrar = async () => {
    setOcupado(true); setError('');
    try {
      const r = await rpc<Resumen>('borrar_prueba', { p_op: op, ...args() });
      setHecho(r); setResumen(null); setMarcadas(new Set()); setOp(nuevaOperacion());
      window.dispatchEvent(new Event('mp:cambio')); cargar();
    } catch (e) { setError((e as Error).message); }
    setOcupado(false);
  };

  return (
    <div className="pila">
      <Titulo sub="Para dejar la app limpia antes de empezar de verdad. Solo lo ve el Administrador CEO. El catálogo, el inventario y la configuración no se tocan.">🧹 Datos de prueba</Titulo>
      <div className="fila" style={{ gap: 6 }}>
        <button className={'pastilla' + (vista === 'ventas' ? ' activa' : '')} onClick={() => setVista('ventas')}>🧾 Ventas</button>
        <button className={'pastilla' + (vista === 'caja' ? ' activa' : '')} onClick={() => setVista('caja')}>💵 Registros de caja</button>
      </div>
      <div className="fila envolver" style={{ gap: 8, alignItems: 'end' }}>
        <div className="campo"><label>Desde</label><input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></div>
        <div className="campo"><label>Hasta</label><input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} /></div>
        {lista.length > 0 && <button className="btn btn-suave" onClick={() => { setMarcadas(todas ? new Set() : new Set(lista.map((x) => x.id))); setResumen(null); }}>
          {todas ? 'Desmarcar todas' : `Marcar todas (${lista.length})`}</button>}
      </div>
      <div className="texto-sec" style={{ fontSize: 13 }}>{vista === 'ventas'
        ? 'Cada venta se borra con sus pedidos, productos, comandas de cocina y pagos.'
        : 'Cada registro de caja se borra con sus gastos, entradas y salidas, y las ventas que se cobraron en él.'}</div>

      {(vista === 'ventas' ? ventas : turnos) === null && <div className="texto-sec">Cargando…</div>}
      {lista.length === 0 && (vista === 'ventas' ? ventas : turnos) !== null && <div className="tarjeta texto-sec">No hay {vista === 'ventas' ? 'ventas' : 'registros de caja'} en estas fechas. ✓</div>}

      <div className="pila" style={{ gap: 6, maxHeight: 460, overflowY: 'auto' }}>
        {vista === 'ventas' && ventas?.map((v) => (
          <label key={v.id} className="tarjeta fila entre" style={{ gap: 10, padding: '10px 14px', cursor: 'pointer', borderColor: marcadas.has(v.id) ? '#D9463B' : undefined }}>
            <span className="fila" style={{ gap: 10 }}>
              <input type="checkbox" checked={marcadas.has(v.id)} onChange={() => marcar(v.id)} style={{ width: 22, height: 22 }} />
              <span><b>{v.mesa != null ? `Mesa ${mesa2(v.mesa)}` : v.tipo === 'llevar' ? 'Para llevar' : 'Mostrador'}{v.online ? ' · online' : ''}</b>
                <span className="texto-sec"> · {dia(v.abierta_en)} {hora(v.abierta_en)} · {v.productos} prod. · {v.sede} · {ESTADO[v.estado] ?? v.estado}</span></span>
            </span>
            <b>{plata(v.total)}</b>
          </label>
        ))}
        {vista === 'caja' && turnos?.map((t) => (
          <label key={t.id} className="tarjeta fila entre" style={{ gap: 10, padding: '10px 14px', cursor: 'pointer', borderColor: marcadas.has(t.id) ? '#D9463B' : undefined }}>
            <span className="fila" style={{ gap: 10 }}>
              <input type="checkbox" checked={marcadas.has(t.id)} onChange={() => marcar(t.id)} style={{ width: 22, height: 22 }} />
              <span><b>Caja {dia(t.abierto_en)} {hora(t.abierto_en)}{t.cerrado_en ? '' : ' · ABIERTA'}</b>
                <span className="texto-sec"> · {t.cajero ?? '—'} · {t.sede} · {t.ventas} ventas · gastos {plata(t.gastos)}</span></span>
            </span>
            <b>{plata(t.cobrado)}</b>
          </label>
        ))}
      </div>

      {marcadas.size > 0 && !resumen && (
        <button className="btn btn-ancho" style={{ background: '#fff', color: '#D9463B', border: '2px solid #D9463B' }} onClick={revisar}>
          🗑 Revisar qué se borra ({marcadas.size} {vista === 'ventas' ? (marcadas.size === 1 ? 'venta' : 'ventas') : (marcadas.size === 1 ? 'registro' : 'registros')})</button>
      )}

      {resumen && (
        <div className="tarjeta pila" style={{ borderColor: '#D9463B', borderWidth: 2, gap: 8 }}>
          <b style={{ fontSize: 18 }}>Esto se va a borrar:</b>
          <ul style={{ margin: 0, paddingLeft: 20, lineHeight: 1.7 }}>
            <li><b>{resumen.ventas}</b> ventas por {plata(resumen.plata)}</li>
            <li>{resumen.pedidos} pedidos · {resumen.productos} productos · {resumen.comandas} comandas de cocina</li>
            <li>{resumen.pagos} pagos</li>
            {resumen.turnos > 0 && <li>{resumen.turnos} registros de caja · {resumen.gastos} gastos · {resumen.movimientos} entradas/salidas</li>}
          </ul>
          {resumen.turnos_abiertos > 0 && <div className="aviso">⚠ {resumen.turnos_abiertos} de esos registros de caja está ABIERTO ahora. Si lo borras, el cajero tendrá que registrar la base de nuevo.</div>}
          {resumen.pagos_de_otros_turnos > 0 && <div className="aviso">⚠ {resumen.pagos_de_otros_turnos} pagos de estas ventas están en otro registro de caja: también se borran y ese registro cambia.</div>}
          <div className="texto-sec">No se toca: catálogo, inventario, recetas, sedes, equipo ni configuración. Queda una copia de respaldo en la base de datos. <b>Desde la app no se puede deshacer.</b></div>
          <div className="fila" style={{ gap: 8 }}>
            <button className="btn" style={{ background: '#D9463B', color: '#fff' }} disabled={ocupado} onClick={borrar}>{ocupado ? 'Borrando…' : `Sí, borrar ${resumen.ventas} ventas`}</button>
            <button className="btn btn-suave" onClick={() => setResumen(null)}>Cancelar</button>
          </div>
        </div>
      )}

      {hecho && (
        <div className="ok">✓ Listo. Se borraron {hecho.ventas ?? 0} ventas, {hecho.pedidos ?? 0} pedidos, {hecho.productos ?? 0} productos, {hecho.comandas ?? 0} comandas y {hecho.pagos ?? 0} pagos
          {(hecho.turnos ?? 0) > 0 ? `, ${hecho.turnos} registros de caja, ${hecho.gastos ?? 0} gastos y ${hecho.movimientos ?? 0} entradas/salidas` : ''}.</div>
      )}
      {error && <div className="error">{error}</div>}
    </div>
  );
}
