// Centros de producción: lugar propio (con su inventario) que produce y abastece a las sedes.
// El CEO ve y administra todos; el responsable mueve su centro; el admin de una sede ve el centro que la abastece.
import { useState } from 'react';
import { nuevaOperacion, rpc, sb } from '../../lib/supabase';
import { cant, hora } from '../../lib/formato';
import { Ventana } from '../../componentes/Piezas';
import { factor, unidadEscrita } from '../../componentes/Inventario';
import { Ajuste } from './InventarioAdmin';
import { Titulo, UBICACIONES, useAviso, useConsulta, type Permisos, type Sede, type SedeSel } from './comun';

type Cede = { id: string; nombre: string; sede_id: string; ubicacion: string | null; sede_fisica: string | null; responsable_id: string | null;
  responsable: string | null; activo: boolean; notas: string | null; puede_mover: boolean;
  sedes: { id: string; nombre: string; mismo_lugar: boolean; autorizada: boolean }[] };
type Vista = 'inventario' | 'produccion' | 'envios' | 'consumos' | 'movimientos' | 'historial';

const VISTAS: [Vista, string][] = [['inventario', '📦 Inventario'], ['produccion', '🏭 Producción'], ['envios', '🚚 Envíos'],
  ['consumos', '🍽 Consumos'], ['movimientos', '↕ Movimientos'], ['historial', '🕓 Historial']];
const TIPO_MOV: Record<string, string> = { produccion: 'Producción', consumo: 'Consumo', traslado_salida: 'Salida', traslado_entrada: 'Entrada',
  venta: 'Venta', merma: 'Merma', ajuste: 'Ajuste', recepcion: 'Compra recibida', armado: 'Usado en armado' };
const ACCION: Record<string, string> = { cede_crear: 'Centro creado', cede_editar: 'Centro editado', cede_vincular: 'Sedes que abastece',
  cede_desvincular: 'Sede desvinculada', cede_envio: 'Despacho a sede', cede_devolucion: 'Devolución', ajuste_stock: 'Ajuste de inventario' };
const CATEGORIA: Record<string, string> = { produccion: 'Preparados', porciones: 'Porciones', masa: 'Masa y tortas', ingredientes: 'Ingredientes',
  aseo: 'Aseo', empaques: 'Empaques', bebidas: 'Bebidas', otros: 'Otros' };
const RANGOS: [string, number][] = [['Hoy', 0], ['7 días', 7], ['30 días', 30], ['90 días', 90]];
const desdeDias = (d: number) => { const f = new Date(); f.setHours(0, 0, 0, 0); f.setDate(f.getDate() - d); return f.toISOString(); };
const n = Number;

export function Cedes({ sede, sedes, permisos }: { sede: SedeSel; sedes: Sede[]; permisos: Permisos }) {
  const { datos: cedes, error, recargar } = useConsulta('mis-cedes', () => rpc<Cede[]>('mis_cedes'), [], ['cedes', 'sedes']);
  const [elegido, setElegido] = useState('');
  const [vista, setVista] = useState<Vista>('inventario');
  const [editar, setEditar] = useState<Cede | 'nuevo' | null>(null);
  const [enviar, setEnviar] = useState(false);
  const [abastecer, setAbastecer] = useState(false);
  // Si arriba se escogió una sede, se abre el centro que la abastece
  const lista = cedes ?? [];
  const porSede = sede !== 'todas' ? lista.find((c) => c.sedes.some((s) => s.id === sede)) : undefined;
  const c = lista.find((x) => x.id === elegido) ?? porSede ?? lista[0];

  return (
    <div className="pila">
      <Titulo sub={permisos.esCeo ? 'Donde se produce y se guarda lo que abastece a las sedes. Cada centro tiene su propio inventario.' : 'El centro que abastece tu sede: lo que tiene, lo que produce y lo que manda.'}
        accion={permisos.esCeo && <button className="btn btn-principal" onClick={() => setEditar('nuevo')}>+ Nuevo centro</button>}>
        Centros de producción
      </Titulo>
      {error && <div className="error">{error}</div>}
      {cedes && !lista.length && <div className="tarjeta texto-sec">Ningún centro de producción abastece tu sede todavía.</div>}
      {lista.length > 1 && (
        <div className="pestanas" role="tablist">
          {lista.map((x) => <button key={x.id} role="tab" aria-selected={x.id === c?.id} className={x.id === c?.id ? 'activa' : ''} onClick={() => setElegido(x.id)}>{x.nombre}</button>)}
        </div>
      )}
      {c && (
        <>
          <div className="tarjeta">
            <div className="fila entre" style={{ flexWrap: 'wrap', gap: 10 }}>
              <div>
                <h3 style={{ margin: 0 }}>🏭 {c.nombre} {!c.activo && <span className="chip">Inactivo</span>}</h3>
                <div className="texto-sec">{c.ubicacion ? <>📍 {c.sede_fisica ? 'Dentro de ' : ''}<b>{c.ubicacion}</b></> : '📍 Sin ubicación'}{c.responsable ? <> · Responsable: <b>{c.responsable}</b></> : ''}</div>
                <div className="fila" style={{ gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                  {c.sedes.map((s) => <span key={s.id} className="chip">🏪 {s.nombre}{s.mismo_lugar ? ' · mismo edificio' : ''}</span>)}
                </div>
              </div>
              <div className="fila" style={{ gap: 8, flexWrap: 'wrap' }}>
                {c.puede_mover && c.activo && c.sedes.some((s) => !s.mismo_lugar) && <button className="btn btn-principal" onClick={() => setEnviar(true)}>+ Nuevo despacho</button>}
                {c.activo && c.sedes.some((s) => !s.mismo_lugar) && <button className="btn btn-suave" onClick={() => setAbastecer(true)}>📋 Abastecer sede</button>}
                {permisos.esCeo && <button className="btn btn-suave" onClick={() => setEditar(c)}>Editar centro</button>}
              </div>
            </div>
            {!c.puede_mover && <div className="texto-sec" style={{ marginTop: 8, fontSize: 13 }}>👀 Puedes consultar este centro. Los despachos y ajustes los hace su responsable o el CEO.</div>}
          </div>
          <div className="pestanas" role="tablist">
            {VISTAS.map(([k, t]) => <button key={k} role="tab" aria-selected={vista === k} className={vista === k ? 'activa' : ''} onClick={() => setVista(k)}>{t}</button>)}
          </div>
          {vista === 'inventario' && <Inventario c={c} />}
          {vista === 'produccion' && <Produccion c={c} />}
          {vista === 'envios' && <Envios c={c} />}
          {vista === 'consumos' && <Consumos c={c} />}
          {vista === 'movimientos' && <Movimientos c={c} />}
          {vista === 'historial' && <Historial c={c} />}
          {enviar && <Enviar c={c} onCerrar={() => setEnviar(false)} />}
          {abastecer && <Abastecer c={c} onCerrar={() => setAbastecer(false)} />}
        </>
      )}
      {editar && <EditarCede c={editar === 'nuevo' ? null : editar} sedes={sedes} onCerrar={() => { setEditar(null); recargar(); }} />}
    </div>
  );
}

function Rango({ valor, onCambio }: { valor: number; onCambio: (d: number) => void }) {
  return (
    <div className="fila" style={{ gap: 6, flexWrap: 'wrap' }}>
      {RANGOS.map(([t, d]) => <button key={d} className={'btn ' + (valor === d ? 'btn-principal' : 'btn-suave')} style={{ padding: '6px 12px' }} onClick={() => onCambio(d)}>{t}</button>)}
    </div>
  );
}

function Inventario({ c }: { c: Cede }) {
  const { datos } = useConsulta('cede-inv', () => rpc<any[]>('cede_inventario', { p_cede: c.id }), [c.id], ['saldos_stock']);
  const [soloBajo, setSoloBajo] = useState(false);
  const [ajuste, setAjuste] = useState<any | null>(null);
  const filas = (datos ?? []).filter((x) => !soloBajo || x.bajo);
  const bajos = (datos ?? []).filter((x) => x.bajo).length;
  const grupos = [...new Set(filas.map((x) => x.ubicacion))];
  return (
    <div className="pila">
      <div className="fila entre" style={{ flexWrap: 'wrap', gap: 8 }}>
        <label className="fila" style={{ gap: 8, fontWeight: 600 }}><input type="checkbox" checked={soloBajo} onChange={(e) => setSoloBajo(e.target.checked)} /> Solo niveles bajos</label>
        {bajos > 0 && <span className="chip" style={{ background: '#D9463B', color: '#fff' }}>⚠ {bajos} en nivel bajo</span>}
      </div>
      {!filas.length && <div className="tarjeta texto-sec">{soloBajo ? '✓ Nada en nivel bajo.' : 'Sin inventario registrado.'}</div>}
      {grupos.map((g) => (
        <div key={g} className="tarjeta">
          <h3 style={{ marginTop: 0 }}>{UBICACIONES[g] ?? g}</h3>
          <table className="tabla"><thead><tr><th>Insumo</th><th>Disponible</th><th>Mínimo</th><th>Estado</th>{c.puede_mover && <th></th>}</tr></thead>
            <tbody>{filas.filter((x) => x.ubicacion === g).map((x) => (
              <tr key={x.insumo_id}>
                <td>{x.insumo}</td><td><b>{cant(n(x.disponible), x.unidad)}</b></td>
                <td>{x.minimo != null ? cant(n(x.minimo), x.unidad) : '—'}</td>
                <td>{x.minimo == null ? '' : x.bajo ? <span style={{ color: '#D9463B', fontWeight: 700 }}>● Bajo</span> : <span style={{ color: '#2E8B57', fontWeight: 700 }}>✓ Bien</span>}</td>
                {c.puede_mover && <td><button className="enlace" onClick={() => setAjuste({ ...x, fisico: x.fisico })}>Ajustar</button></td>}
              </tr>))}</tbody></table>
        </div>
      ))}
      {ajuste && <Ajuste sede={c.sede_id} saldo={ajuste} onCerrar={() => setAjuste(null)} />}
    </div>
  );
}

function Produccion({ c }: { c: Cede }) {
  const [dias, setDias] = useState(7);
  const { datos } = useConsulta('cede-prod', () => rpc<any[]>('cede_produccion', { p_cede: c.id, p_desde: desdeDias(dias) }), [c.id, dias], ['lotes_produccion']);
  const total = new Map<string, { u: string; c: number }>();
  for (const x of datos ?? []) if (x.insumo) { const t = total.get(x.insumo) ?? { u: x.unidad, c: 0 }; t.c += n(x.cantidad); total.set(x.insumo, t); }
  return (
    <div className="pila">
      <Rango valor={dias} onCambio={setDias} />
      {total.size > 0 && <div className="tarjeta"><h3 style={{ marginTop: 0 }}>Total producido</h3>
        <div className="fila" style={{ gap: 8, flexWrap: 'wrap' }}>{[...total].map(([k, v]) => <span key={k} className="chip">{k}: <b>{cant(v.c, v.u)}</b></span>)}</div></div>}
      <div className="tarjeta">
        {!datos?.length ? <div className="texto-sec">Sin producción en este período.</div> : (
          <table className="tabla"><thead><tr><th>Cuándo</th><th>Qué</th><th>Cantidad</th><th>Quién</th></tr></thead>
            <tbody>{datos.map((x, i) => <tr key={i}><td>{hora(x.creado_en)}</td><td>{x.insumo ?? x.tipo}{x.notas ? <div className="texto-sec">{x.notas}</div> : null}</td><td>{x.insumo ? cant(n(x.cantidad), x.unidad) : n(x.cantidad)}</td><td>{x.quien ?? '—'}</td></tr>)}</tbody></table>
        )}
      </div>
    </div>
  );
}

function Envios({ c }: { c: Cede }) {
  const [dias, setDias] = useState(30);
  const { datos } = useConsulta('cede-env', () => rpc<any[]>('cede_envios', { p_cede: c.id, p_desde: desdeDias(dias) }), [c.id, dias], ['envios_cede']);
  const [devolver, setDevolver] = useState<any | null>(null);
  const [anular, setAnular] = useState<any | null>(null);
  return (
    <div className="pila">
      <Rango valor={dias} onCambio={setDias} />
      {!datos?.length && <div className="tarjeta texto-sec">Sin envíos en este período.</div>}
      {(datos ?? []).map((e) => (
        <div key={e.id} className="tarjeta">
          <div className="fila entre" style={{ flexWrap: 'wrap', gap: 8 }}>
            <div><b>{e.tipo === 'envio' ? '🚚 Envío a' : '↩ Devolución de'} {e.sede}</b>
              <div className="texto-sec">{hora(e.creado_en)} · {UBICACIONES[e.ubic_origen] ?? e.ubic_origen} → {UBICACIONES[e.ubic_destino] ?? e.ubic_destino} · {e.quien ?? '—'}</div></div>
            {e.tipo === 'envio' && (
              <div className="fila" style={{ gap: 6 }}>
                <span className={'estado ' + (e.estado === 'enviado' ? 'estado-media' : e.estado === 'anulado' ? 'estado-proceso' : 'estado-baja')}>
                  {e.estado === 'enviado' ? '🚚 En camino' : e.estado === 'anulado' ? 'Anulado' : '✓ Recibido'}</span>
                {e.devuelto ? <span className="chip">↩ Devuelto</span>
                  : c.puede_mover && e.estado === 'enviado' ? <button className="btn btn-suave" style={{ padding: '6px 12px' }} onClick={() => setAnular(e)}>Anular</button>
                  : c.puede_mover && e.estado === 'recibido' && <button className="btn btn-suave" style={{ padding: '6px 12px' }} onClick={() => setDevolver(e)}>Devolver</button>}
              </div>)}
          </div>
          <div className="fila" style={{ gap: 6, flexWrap: 'wrap', marginTop: 8 }}>{e.items.map((it: any) => <span key={it.insumo_id} className="chip">{it.nombre}: <b>{cant(n(it.cantidad), it.unidad)}</b></span>)}</div>
          {e.motivo && <div className="texto-sec" style={{ marginTop: 6 }}>Motivo: {e.motivo}</div>}
          {e.estado === 'recibido' && e.recibido_en && <div className="texto-sec" style={{ marginTop: 6 }}>Recibió {e.recibio ?? '—'} · {hora(e.recibido_en)}
            {(e.recibido_items ?? []).filter((it: any) => n(it.cantidad) < n(it.enviado)).map((it: any) => <span key={it.insumo_id}> · <b style={{ color: '#D9463B' }}>{it.nombre}: llegó {cant(n(it.cantidad), it.unidad)} de {cant(n(it.enviado), it.unidad)}</b></span>)}
            {e.nota_recepcion ? ` · ${e.nota_recepcion}` : ''}</div>}
          {e.estado === 'anulado' && e.nota_recepcion && <div className="texto-sec" style={{ marginTop: 6 }}>Anulado: {e.nota_recepcion}</div>}
        </div>
      ))}
      {devolver && <Devolver e={devolver} onCerrar={() => setDevolver(null)} />}
      {anular && <Anular e={anular} onCerrar={() => setAnular(null)} />}
    </div>
  );
}

function Anular({ e, onCerrar }: { e: any; onCerrar: () => void }) {
  const aviso = useAviso();
  const [motivo, setMotivo] = useState('');
  const [op] = useState(nuevaOperacion);
  const ok = async () => { try { await rpc('cede_anular', { p_op: op, p_envio: e.id, p_motivo: motivo.trim() }); window.dispatchEvent(new Event('mp:cambio')); onCerrar(); } catch (x) { aviso.error(x); } };
  return (
    <Ventana titulo={`Anular despacho a ${e.sede}`} onCerrar={onCerrar}>
      <div className="pila">
        <div className="texto-sec">Todavía no lo han recibido. Todo vuelve al inventario del centro y el despacho queda anulado (no se borra).</div>
        <div className="campo"><label>¿Por qué se anula?</label><input autoFocus placeholder="Ej: No salió el domicilio" value={motivo} onChange={(x) => setMotivo(x.target.value)} /></div>
        {aviso.vista}
        <button className="btn btn-principal btn-ancho" disabled={motivo.trim().length < 3} onClick={ok}>Confirmar anulación</button>
      </div>
    </Ventana>
  );
}

function Devolver({ e, onCerrar }: { e: any; onCerrar: () => void }) {
  const aviso = useAviso();
  const [motivo, setMotivo] = useState('');
  const [op] = useState(nuevaOperacion);
  const ok = async () => { try { await rpc('cede_devolver', { p_op: op, p_envio: e.id, p_motivo: motivo.trim() }); window.dispatchEvent(new Event('mp:cambio')); onCerrar(); } catch (x) { aviso.error(x); } };
  return (
    <Ventana titulo={`Devolver envío de ${e.sede}`} onCerrar={onCerrar}>
      <div className="pila">
        <div className="texto-sec">Se resta en {e.sede} y vuelve al centro todo lo del despacho. El envío no se borra: queda la devolución registrada.</div>
        <div className="campo"><label>Motivo (obligatorio)</label><input autoFocus placeholder="Ej: Se envió de más" value={motivo} onChange={(x) => setMotivo(x.target.value)} /></div>
        {aviso.vista}
        <button className="btn btn-principal btn-ancho" disabled={motivo.trim().length < 3} onClick={ok}>Confirmar devolución</button>
      </div>
    </Ventana>
  );
}

function Consumos({ c }: { c: Cede }) {
  const [dias, setDias] = useState(7);
  const { datos } = useConsulta('cede-cons', () => rpc<any[]>('cede_consumos', { p_cede: c.id, p_desde: desdeDias(dias) }), [c.id, dias], ['movimientos_stock']);
  const sedesC = [...new Set((datos ?? []).map((x) => x.sede))];
  return (
    <div className="pila">
      <Rango valor={dias} onCambio={setDias} />
      <div className="texto-sec" style={{ fontSize: 13 }}>Lo que cada sede recibió del centro y lo que gastó (ventas, armado, consumo y merma).</div>
      {!sedesC.length && <div className="tarjeta texto-sec">Sin consumos en este período.</div>}
      {sedesC.map((s) => (
        <div key={s} className="tarjeta"><h3 style={{ marginTop: 0 }}>🏪 {s}</h3>
          <table className="tabla"><thead><tr><th>Insumo</th><th>Recibido del centro</th><th>Gastado</th></tr></thead>
            <tbody>{datos!.filter((x) => x.sede === s).map((x) => <tr key={x.insumo}><td>{x.insumo}</td><td>{x.recibido ? cant(n(x.recibido), x.unidad) : '—'}</td><td>{x.gastado ? cant(n(x.gastado), x.unidad) : '—'}</td></tr>)}</tbody></table>
        </div>
      ))}
    </div>
  );
}

function Movimientos({ c }: { c: Cede }) {
  const [dias, setDias] = useState(0);
  const { datos } = useConsulta('cede-mov', () => rpc<any[]>('cede_movimientos', { p_cede: c.id, p_desde: desdeDias(dias) }), [c.id, dias], ['movimientos_stock']);
  return (
    <div className="pila">
      <Rango valor={dias} onCambio={setDias} />
      <div className="texto-sec" style={{ fontSize: 13 }}>Los movimientos no se borran ni se editan: si hubo un error se corrige con un ajuste o una devolución.</div>
      <div className="tarjeta">
        {!datos?.length ? <div className="texto-sec">Sin movimientos en este período.</div> : (
          <table className="tabla"><thead><tr><th>Cuándo</th><th>Insumo</th><th>Movimiento</th><th>Cantidad</th><th>Queda</th><th>Quién</th></tr></thead>
            <tbody>{datos.map((m, i) => <tr key={i}><td>{hora(m.creado_en)}</td><td>{m.insumo}<div className="texto-sec">{UBICACIONES[m.ubicacion] ?? m.ubicacion}</div></td>
              <td>{TIPO_MOV[m.tipo] ?? m.tipo}{m.motivo ? <div className="texto-sec">{m.motivo}</div> : null}</td>
              <td style={{ color: n(m.cantidad) < 0 ? '#D9463B' : '#2E8B57', fontWeight: 700 }}>{n(m.cantidad) > 0 ? '+' : ''}{cant(n(m.cantidad), m.unidad)}</td>
              <td>{m.saldo_nuevo != null ? cant(n(m.saldo_nuevo), m.unidad) : '—'}</td><td>{m.quien ?? '—'}</td></tr>)}</tbody></table>
        )}
      </div>
    </div>
  );
}

function Historial({ c }: { c: Cede }) {
  const { datos } = useConsulta('cede-hist', () => rpc<any[]>('cede_historial', { p_cede: c.id }), [c.id], ['envios_cede', 'cedes', 'sedes']);
  return (
    <div className="tarjeta">
      {!datos?.length ? <div className="texto-sec">Sin cambios registrados.</div> : (
        <table className="tabla"><thead><tr><th>Cuándo</th><th>Qué pasó</th><th>Detalle</th><th>Quién</th></tr></thead>
          <tbody>{datos.map((h, i) => <tr key={i}><td>{hora(h.creado_en)}</td><td>{ACCION[h.accion] ?? h.accion}</td>
            <td className="texto-sec" style={{ fontSize: 13 }}>{h.despues?.motivo ?? h.despues?.nombre ?? (h.despues?.saldo != null ? `${h.antes?.saldo} → ${h.despues.saldo}` : '')}</td><td>{h.quien ?? '—'}</td></tr>)}</tbody></table>
      )}
    </div>
  );
}

type Plantilla = { id: string; sede_id: string; nombre: string; ubic_origen: string; ubic_destino: string; items: { insumo_id: string; cantidad: number }[] };

/** Nuevo despacho. Con "inicial" llega cargado desde una plantilla; con "plantilla" guarda la plantilla en vez de despachar. */
function Enviar({ c, onCerrar, inicial, plantilla }: { c: Cede; onCerrar: () => void; inicial?: Plantilla; plantilla?: { id: string | null; nombre: string } }) {
  const aviso = useAviso();
  const destinos = c.sedes.filter((s) => !s.mismo_lugar);
  const [sedeD, setSedeD] = useState(inicial?.sede_id ?? destinos[0]?.id ?? '');
  const [origen, setOrigen] = useState(inicial?.ubic_origen ?? 'tortas');
  const [destino, setDestino] = useState(inicial?.ubic_destino ?? 'tortas');
  const [cants, setCants] = useState<Record<string, string>>({});
  const [nombreP, setNombreP] = useState(plantilla?.nombre ?? '');
  const [cargado, setCargado] = useState(false);
  const [buscar, setBuscar] = useState('');
  const [revisar, setRevisar] = useState(false);
  const [op] = useState(nuevaOperacion);
  const { datos } = useConsulta('cede-inv', () => rpc<any[]>('cede_inventario', { p_cede: c.id }), [c.id], ['saldos_stock']);
  // Las cantidades de la plantilla se pasan a kilos/litros cuando llega el inventario (para saber la unidad)
  if (inicial && datos && !cargado) {
    setCargado(true);
    setCants(Object.fromEntries(inicial.items.map((it) => {
      const u = datos.find((x) => x.insumo_id === it.insumo_id)?.unidad ?? 'und';
      return [it.insumo_id, String(n(it.cantidad) / factor(u))];
    })));
  }
  const disponibles = (datos ?? []).filter((x) => x.ubicacion === origen && (plantilla || n(x.disponible) > 0 || cants[x.insumo_id]));
  const visibles = disponibles.filter((x) => !buscar.trim() || x.insumo.toLowerCase().includes(buscar.trim().toLowerCase()))
    .sort((a, b) => (a.categoria ?? '').localeCompare(b.categoria ?? '') || a.insumo.localeCompare(b.insumo));
  const items = disponibles.map((x) => ({ x, v: Number((cants[x.insumo_id] ?? '').replace(',', '.')) })).filter((i) => i.v > 0);
  const pasado = plantilla ? undefined : items.find((i) => i.v * factor(i.x.unidad) > n(i.x.disponible));
  const guardarPlantilla = async () => {
    try {
      await rpc('plantilla_guardar', { p_id: plantilla?.id ?? null, p_cede: c.id, p_sede: sedeD, p_nombre: nombreP.trim(), p_origen: origen, p_destino: destino,
        p_items: items.map((i) => ({ insumo_id: i.x.insumo_id, cantidad: i.v * factor(i.x.unidad) })) });
      window.dispatchEvent(new Event('mp:cambio')); onCerrar();
    } catch (e) { aviso.error(e); }
  };
  const ok = async () => {
    try {
      await rpc('cede_enviar', { p_op: op, p_cede: c.id, p_sede: sedeD, p_origen: origen, p_destino: destino,
        p_items: items.map((i) => ({ insumo_id: i.x.insumo_id, cantidad: i.v * factor(i.x.unidad) })) });
      window.dispatchEvent(new Event('mp:cambio')); onCerrar();
    } catch (e) { aviso.error(e); setRevisar(false); }
  };
  const nombreSede = destinos.find((s) => s.id === sedeD)?.nombre ?? '';
  return (
    <Ventana titulo={plantilla ? (plantilla.id ? 'Editar plantilla' : 'Nueva plantilla') : inicial ? `Abastecer · ${inicial.nombre}` : 'Nuevo despacho'} onCerrar={onCerrar} ancho={620}>
      {!revisar ? (
        <div className="pila">
          {plantilla && <div className="campo"><label>Nombre de la plantilla</label><input autoFocus value={nombreP} onChange={(e) => setNombreP(e.target.value)} placeholder="Ej: Refugio – viernes" /></div>}
          <div className="fila" style={{ gap: 10, flexWrap: 'wrap' }}>
            <div className="campo" style={{ flex: 1 }}><label>Para</label>
              <select value={sedeD} onChange={(e) => setSedeD(e.target.value)}>{destinos.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select></div>
            <div className="campo" style={{ flex: 1 }}><label>Sale de (centro)</label>
              <select value={origen} onChange={(e) => { setOrigen(e.target.value); setDestino(e.target.value); setCants({}); }}>{Object.entries(UBICACIONES).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></div>
            <div className="campo" style={{ flex: 1 }}><label>Llega a</label>
              <select value={destino} onChange={(e) => setDestino(e.target.value)}>{Object.entries(UBICACIONES).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></div>
          </div>
          {!disponibles.length && <div className="texto-sec">No hay nada disponible en {UBICACIONES[origen]} del centro.</div>}
          <input placeholder="🔍 Buscar producto…" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
          {[...new Set(visibles.map((x) => x.categoria || 'otros'))].map((cat) => (
            <div key={cat} className="pila" style={{ gap: 8 }}>
              <div className="texto-sec" style={{ fontWeight: 800, textTransform: 'uppercase', fontSize: 12, letterSpacing: 0.5 }}>{CATEGORIA[cat] ?? cat}</div>
              {visibles.filter((x) => (x.categoria || 'otros') === cat).map((x) => {
                const v = Number((cants[x.insumo_id] ?? '').replace(',', '.')) || 0;
                const tope = plantilla ? Infinity : n(x.disponible) / factor(x.unidad);
                const poner = (nv: number) => setCants({ ...cants, [x.insumo_id]: nv > 0 ? String(Math.round(Math.min(nv, tope) * 100) / 100) : '' });
                return (
                  <div key={x.insumo_id} className="fila entre" style={{ gap: 8 }}>
                    <div style={{ flex: 1, minWidth: 0 }}><b>{x.insumo}</b><div className="texto-sec">Hay {cant(n(x.disponible), x.unidad)} · se escribe en {unidadEscrita(x.unidad)}</div></div>
                    <button type="button" className="btn btn-suave" style={{ padding: '8px 14px', fontSize: 18 }} disabled={v <= 0} onClick={() => poner(v - 1)} aria-label={'Menos ' + x.insumo}>–</button>
                    <input style={{ width: 70, textAlign: 'center' }} inputMode="decimal" placeholder="0" title={unidadEscrita(x.unidad)} value={cants[x.insumo_id] ?? ''}
                      onChange={(e) => setCants({ ...cants, [x.insumo_id]: e.target.value.replace(/[^\d.,]/g, '') })} />
                    <button type="button" className="btn btn-suave" style={{ padding: '8px 14px', fontSize: 18 }} disabled={v + 1 > tope} onClick={() => poner(v + 1)} aria-label={'Más ' + x.insumo}>+</button>
                  </div>
                );
              })}
            </div>
          ))}
          {buscar && !visibles.length && <div className="texto-sec">No hay productos con "{buscar}" en {UBICACIONES[origen]}.</div>}
          {pasado && <div className="error">No alcanza: de {pasado.x.insumo} hay {cant(n(pasado.x.disponible), pasado.x.unidad)}.</div>}
          {aviso.vista}
          {plantilla
            ? <button className="btn btn-principal btn-ancho" disabled={!sedeD || !items.length || nombreP.trim().length < 2} onClick={guardarPlantilla}>Guardar plantilla</button>
            : <button className="btn btn-principal btn-ancho" disabled={!sedeD || !items.length || !!pasado} onClick={() => setRevisar(true)}>Revisar despacho</button>}
        </div>
      ) : (
        <div className="pila">
          <div>Vas a mandar a <b>{nombreSede}</b> ({UBICACIONES[origen]} → {UBICACIONES[destino]}):</div>
          {items.map((i) => <div key={i.x.insumo_id} className="fila entre"><span>{i.x.insumo}</span><b>{cant(i.v * factor(i.x.unidad), i.x.unidad)}</b></div>)}
          <div className="texto-sec" style={{ fontSize: 13 }}>Sale ya del centro y queda 🚚 en camino. Se suma en {nombreSede} cuando su administrador confirme que lo recibió.</div>
          {aviso.vista}
          <div className="fila" style={{ gap: 8 }}>
            <button className="btn btn-suave" onClick={() => setRevisar(false)}>Corregir</button>
            <button className="btn btn-principal" style={{ flex: 1 }} onClick={ok}>Confirmar despacho</button>
          </div>
        </div>
      )}
    </Ventana>
  );
}

function EditarCede({ c, sedes, onCerrar }: { c: Cede | null; sedes: Sede[]; onCerrar: () => void }) {
  const aviso = useAviso();
  const [nombre, setNombre] = useState(c?.nombre ?? '');
  const [fisica, setFisica] = useState(c?.sede_fisica ?? '');
  const [ubicacion, setUbicacion] = useState(c && !c.sede_fisica ? c.ubicacion ?? '' : '');
  const [resp, setResp] = useState(c?.responsable_id ?? '');
  const [activo, setActivo] = useState(c?.activo ?? true);
  const [vinc, setVinc] = useState<Set<string>>(new Set((c?.sedes ?? []).map((s) => s.id)));
  const { datos: personas } = useConsulta('perfiles-resp', async () => (await sb.from('perfiles').select('id, nombre').order('nombre')).data ?? [], [], []);
  const locales = sedes.filter((s) => s.activa);
  const ok = async () => {
    try {
      await rpc<string>('cede_guardar', { p_id: c?.id ?? null, p_nombre: nombre.trim(), p_ubicacion: fisica ? null : ubicacion,
        p_sede_fisica: fisica || null, p_responsable: resp || null, p_sedes: [...vinc], p_activo: activo });
      window.dispatchEvent(new Event('mp:cambio')); onCerrar();
    } catch (e) { aviso.error(e); }
  };
  return (
    <Ventana titulo={c ? 'Editar centro de producción' : 'Nuevo centro de producción'} onCerrar={onCerrar}>
      <div className="pila">
        <div className="campo"><label>1. Nombre del centro</label><input autoFocus value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej: Centro de Producción Nariño" /></div>
        <div className="campo"><label>2. Ubicación</label>
          <select value={fisica} onChange={(e) => setFisica(e.target.value)}>
            <option value="">En otro lugar</option>
            {locales.map((s) => <option key={s.id} value={s.id}>Dentro de {s.nombre}</option>)}
          </select>
          {!fisica && <input style={{ marginTop: 6 }} value={ubicacion} onChange={(e) => setUbicacion(e.target.value)} placeholder="Dirección o referencia (opcional)" />}
          {fisica && <div className="texto-sec" style={{ fontSize: 13, marginTop: 4 }}>El equipo de esa sede coge directo de Producción y Tortas del centro, sin despachos.</div>}
        </div>
        <div className="campo"><label>3. Administrador responsable (opcional)</label>
          <select value={resp} onChange={(e) => setResp(e.target.value)}><option value="">Sin responsable (lo maneja el CEO)</option>
            {(personas ?? []).map((p: any) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select></div>
        <div className="campo"><label>4. Sedes que abastece</label>
          {locales.map((s) => (
            <label key={s.id} className="fila" style={{ gap: 8, fontWeight: 600, padding: '4px 0' }}>
              <input type="checkbox" checked={vinc.has(s.id)} onChange={(e) => { const v = new Set(vinc); e.target.checked ? v.add(s.id) : v.delete(s.id); setVinc(v); }} />
              {s.nombre}
            </label>
          ))}
        </div>
        <label className="fila" style={{ gap: 8, fontWeight: 600 }}><input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} /> 5. Activo</label>
        <div className="texto-sec" style={{ fontSize: 13 }}>Quitar una sede no borra nada: sus despachos y movimientos quedan en el historial.</div>
        {aviso.vista}
        <button className="btn btn-principal btn-ancho" disabled={nombre.trim().length < 2} onClick={ok}>{c ? 'Guardar cambios' : 'Crear centro'}</button>
      </div>
    </Ventana>
  );
}

/** En la sede: despachos del centro que faltan por recibir. Se confirma lo que llegó y solo eso entra al inventario. */
export function PorRecibir({ sedes }: { sedes: string[] }) {
  const { datos } = useConsulta('por-recibir', async () => (await Promise.all(sedes.filter(Boolean).map((s) =>
    rpc<any[]>('despachos_por_recibir', { p_sede: s })))).flat(), [sedes.join(',')], ['envios_cede']);
  const [abierto, setAbierto] = useState<any | null>(null);
  if (!datos?.length) return null;
  return (
    <div className="pila">
      {datos.map((e) => (
        <div key={e.id} className="tarjeta" style={{ borderColor: '#E3A21A', borderWidth: 2 }}>
          <div className="fila entre" style={{ flexWrap: 'wrap', gap: 10 }}>
            <div><b>📦 Tienes un despacho por recibir</b>
              <div className="texto-sec">De {e.centro} · {hora(e.creado_en)} · {e.items.length} {e.items.length === 1 ? 'producto' : 'productos'} para {UBICACIONES[e.ubic_destino] ?? e.ubic_destino}</div></div>
            <button className="btn btn-principal" onClick={() => setAbierto(e)}>Revisar y recibir</button>
          </div>
        </div>
      ))}
      {abierto && <Recibir e={abierto} onCerrar={() => setAbierto(null)} />}
    </div>
  );
}

function Recibir({ e, onCerrar }: { e: any; onCerrar: () => void }) {
  const aviso = useAviso();
  const [op] = useState(nuevaOperacion);
  const [cants, setCants] = useState<Record<string, string>>(() =>
    Object.fromEntries(e.items.map((it: any) => [it.insumo_id, String(n(it.cantidad) / factor(it.unidad))])));
  const [nota, setNota] = useState('');
  const filas = e.items.map((it: any) => ({ it, v: Number((cants[it.insumo_id] ?? '').replace(',', '.')) * factor(it.unidad) }));
  const malo = filas.find((f: any) => !(f.v >= 0) || f.v > n(f.it.cantidad) + 1e-9);
  const falta = filas.some((f: any) => f.v < n(f.it.cantidad) - 1e-9);
  const ok = async () => {
    try {
      await rpc('cede_recibir', { p_op: op, p_envio: e.id, p_items: filas.map((f: any) => ({ insumo_id: f.it.insumo_id, cantidad: f.v })), p_nota: nota });
      window.dispatchEvent(new Event('mp:cambio')); onCerrar();
    } catch (x) { aviso.error(x); }
  };
  return (
    <Ventana titulo={`Recibir despacho de ${e.centro}`} onCerrar={onCerrar} ancho={560}>
      <div className="pila">
        <div className="texto-sec">Cuenta lo que llegó. Si llegó todo, solo confirma. Si llegó menos, corrige el número.</div>
        {filas.map(({ it }: any) => (
          <div key={it.insumo_id} className="fila entre" style={{ gap: 10 }}>
            <div style={{ flex: 1 }}><b>{it.nombre}</b><div className="texto-sec">Mandaron {cant(n(it.cantidad), it.unidad)}</div></div>
            <input style={{ width: 110 }} inputMode="decimal" value={cants[it.insumo_id] ?? ''} placeholder={unidadEscrita(it.unidad)}
              onChange={(x) => setCants({ ...cants, [it.insumo_id]: x.target.value.replace(/[^\d.,]/g, '') })} />
          </div>
        ))}
        {malo && <div className="error">No puede llegar más de lo que mandaron: {malo.it.nombre}.</div>}
        {falta && <div className="campo"><label>Llegó menos: ¿qué pasó?</label><input autoFocus value={nota} onChange={(x) => setNota(x.target.value)} placeholder="Ej: Dos tortas llegaron partidas" /></div>}
        {aviso.vista}
        <button className="btn btn-principal btn-ancho" disabled={!!malo || (falta && nota.trim().length < 3)} onClick={ok}>
          {falta ? 'Confirmar recepción (llegó menos)' : 'Confirmar recepción completa'}</button>
      </div>
    </Ventana>
  );
}

/** Abastecer sede: escoger una plantilla, cargarla en un despacho, revisar y confirmar. También crear y editar plantillas. */
function Abastecer({ c, onCerrar }: { c: Cede; onCerrar: () => void }) {
  const destinos = c.sedes.filter((s) => !s.mismo_lugar);
  const [sedeD, setSedeD] = useState(destinos[0]?.id ?? '');
  const { datos } = useConsulta('plantillas', async () => (await sb.from('plantillas_abasto').select('*').eq('cede_id', c.id).eq('activa', true).order('nombre')).data ?? [],
    [c.id], ['plantillas_abasto']);
  const [cargar, setCargar] = useState<Plantilla | null>(null);
  const [editar, setEditar] = useState<{ p: Plantilla | null } | null>(null);
  const lista = (datos ?? []).filter((p: any) => p.sede_id === sedeD) as Plantilla[];
  if (cargar) return <Enviar c={c} inicial={cargar} onCerrar={onCerrar} />;
  if (editar) return <Enviar c={c} inicial={editar.p ?? undefined} plantilla={{ id: editar.p?.id ?? null, nombre: editar.p?.nombre ?? '' }} onCerrar={() => setEditar(null)} />;
  return (
    <Ventana titulo="Abastecer sede" onCerrar={onCerrar}>
      <div className="pila">
        <div className="campo"><label>Sede</label>
          <select value={sedeD} onChange={(e) => setSedeD(e.target.value)}>{destinos.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select></div>
        {!lista.length && <div className="texto-sec">Esta sede todavía no tiene plantillas. Crea una con lo que se le manda normalmente.</div>}
        {lista.map((p) => (
          <div key={p.id} className="tarjeta fila entre" style={{ gap: 10, flexWrap: 'wrap' }}>
            <div><b>📋 {p.nombre}</b><div className="texto-sec">{p.items.length} {p.items.length === 1 ? 'producto' : 'productos'} · {UBICACIONES[p.ubic_origen] ?? p.ubic_origen}</div></div>
            <div className="fila" style={{ gap: 6 }}>
              {c.puede_mover && <button className="btn btn-suave" onClick={() => setEditar({ p })}>Editar</button>}
              {c.puede_mover && <button className="btn btn-principal" onClick={() => setCargar(p)}>Cargar y revisar</button>}
            </div>
          </div>
        ))}
        {c.puede_mover && <button className="btn btn-suave btn-ancho" onClick={() => setEditar({ p: null })}>+ Nueva plantilla</button>}
        <div className="texto-sec" style={{ fontSize: 13 }}>Cargar una plantilla no mueve nada: puedes cambiar las cantidades y solo se despacha cuando confirmas.</div>
      </div>
    </Ventana>
  );
}
