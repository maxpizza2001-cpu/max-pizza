// Sede Central (centro de distribución): la sede que produce y abastece a otras sedes.
// El CEO ve y administra todos; el administrador de una sede ve solo la Sede Central de su sede (y mueve solo si es la productora).
import { useState } from 'react';
import { nuevaOperacion, rpc } from '../../lib/supabase';
import { cant, hora } from '../../lib/formato';
import { Ventana } from '../../componentes/Piezas';
import { factor, unidadEscrita } from '../../componentes/Inventario';
import { Ajuste } from './InventarioAdmin';
import { Titulo, UBICACIONES, useAviso, useConsulta, type Permisos, type Sede, type SedeSel } from './comun';

type Cede = { id: string; nombre: string; sede_id: string; sede: string; activo: boolean; notas: string | null; puede_mover: boolean;
  sedes: { id: string; nombre: string; productora: boolean; autorizada: boolean }[] };
type Vista = 'inventario' | 'produccion' | 'envios' | 'consumos' | 'movimientos' | 'historial';

const VISTAS: [Vista, string][] = [['inventario', '📦 Inventario'], ['produccion', '🏭 Producción'], ['envios', '🚚 Envíos'],
  ['consumos', '🍽 Consumos'], ['movimientos', '↕ Movimientos'], ['historial', '🕓 Historial']];
const TIPO_MOV: Record<string, string> = { produccion: 'Producción', consumo: 'Consumo', traslado_salida: 'Salida', traslado_entrada: 'Entrada',
  venta: 'Venta', merma: 'Merma', ajuste: 'Ajuste', recepcion: 'Compra recibida', armado: 'Usado en armado' };
const ACCION: Record<string, string> = { cede_crear: 'Sede Central creada', cede_editar: 'Sede Central editada', cede_vincular: 'Sede vinculada',
  cede_desvincular: 'Sede desvinculada', cede_envio: 'Envío a sede', cede_devolucion: 'Devolución', ajuste_stock: 'Ajuste de inventario' };
const RANGOS: [string, number][] = [['Hoy', 0], ['7 días', 7], ['30 días', 30], ['90 días', 90]];
const desdeDias = (d: number) => { const f = new Date(); f.setHours(0, 0, 0, 0); f.setDate(f.getDate() - d); return f.toISOString(); };
const n = Number;

export function Cedes({ sede, sedes, permisos }: { sede: SedeSel; sedes: Sede[]; permisos: Permisos }) {
  const { datos: cedes, error, recargar } = useConsulta('mis-cedes', () => rpc<Cede[]>('mis_cedes'), [], ['cedes', 'sedes']);
  const [elegido, setElegido] = useState('');
  const [vista, setVista] = useState<Vista>('inventario');
  const [editar, setEditar] = useState<Cede | 'nuevo' | null>(null);
  const [enviar, setEnviar] = useState(false);
  // Si arriba se escogió una sede, se abre la Sede Central de esa sede
  const lista = cedes ?? [];
  const porSede = sede !== 'todas' ? lista.find((c) => c.sedes.some((s) => s.id === sede)) : undefined;
  const c = lista.find((x) => x.id === elegido) ?? porSede ?? lista[0];

  return (
    <div className="pila">
      <Titulo sub={permisos.esCeo ? 'Las sedes que producen y a quién le mandan. Tú los creas, editas y vinculas.' : 'El centro que produce para tu sede: lo que tiene, lo que produce y lo que manda.'}
        accion={permisos.esCeo && <button className="btn btn-principal" onClick={() => setEditar('nuevo')}>+ Nueva Sede Central</button>}>
        Sede Central
      </Titulo>
      {error && <div className="error">{error}</div>}
      {cedes && !lista.length && <div className="tarjeta texto-sec">Tu sede todavía no está vinculada a ninguna Sede Central.</div>}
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
                <div className="texto-sec">Produce en <b>{c.sede}</b>{c.notas ? ` · ${c.notas}` : ''}</div>
                <div className="fila" style={{ gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                  {c.sedes.map((s) => <span key={s.id} className="chip">{s.productora ? '🏭' : '🏪'} {s.nombre}</span>)}
                </div>
              </div>
              <div className="fila" style={{ gap: 8, flexWrap: 'wrap' }}>
                {c.puede_mover && c.activo && c.sedes.length > 1 && <button className="btn btn-principal" onClick={() => setEnviar(true)}>🚚 Enviar a sede</button>}
                {permisos.esCeo && <button className="btn btn-suave" onClick={() => setEditar(c)}>Editar Sede Central</button>}
              </div>
            </div>
            {!c.puede_mover && <div className="texto-sec" style={{ marginTop: 8, fontSize: 13 }}>👀 Puedes consultar esta Sede Central. Los envíos y ajustes los hace el administrador de {c.sede}.</div>}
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
        </>
      )}
      {editar && <EditarCede c={editar === 'nuevo' ? null : editar} cedes={lista} sedes={sedes} onCerrar={() => { setEditar(null); recargar(); }} />}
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
  return (
    <div className="pila">
      <Rango valor={dias} onCambio={setDias} />
      {!datos?.length && <div className="tarjeta texto-sec">Sin envíos en este período.</div>}
      {(datos ?? []).map((e) => (
        <div key={e.id} className="tarjeta">
          <div className="fila entre" style={{ flexWrap: 'wrap', gap: 8 }}>
            <div><b>{e.tipo === 'envio' ? '🚚 Envío a' : '↩ Devolución de'} {e.sede}</b>
              <div className="texto-sec">{hora(e.creado_en)} · {UBICACIONES[e.ubic_origen] ?? e.ubic_origen} → {UBICACIONES[e.ubic_destino] ?? e.ubic_destino} · {e.quien ?? '—'}</div></div>
            {e.tipo === 'envio' && (e.devuelto ? <span className="chip">↩ Devuelto</span>
              : c.puede_mover && <button className="btn btn-suave" style={{ padding: '6px 12px' }} onClick={() => setDevolver(e)}>Devolver</button>)}
          </div>
          <div className="fila" style={{ gap: 6, flexWrap: 'wrap', marginTop: 8 }}>{e.items.map((it: any) => <span key={it.insumo_id} className="chip">{it.nombre}: <b>{cant(n(it.cantidad), it.unidad)}</b></span>)}</div>
          {e.motivo && <div className="texto-sec" style={{ marginTop: 6 }}>Motivo: {e.motivo}</div>}
        </div>
      ))}
      {devolver && <Devolver e={devolver} onCerrar={() => setDevolver(null)} />}
    </div>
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
        <div className="texto-sec">Se resta en {e.sede} y vuelve a la Sede Central todo lo del envío. El envío no se borra: queda la devolución registrada.</div>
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
      <div className="texto-sec" style={{ fontSize: 13 }}>Lo que cada sede recibió de la Sede Central y lo que gastó (ventas, armado, consumo y merma).</div>
      {!sedesC.length && <div className="tarjeta texto-sec">Sin consumos en este período.</div>}
      {sedesC.map((s) => (
        <div key={s} className="tarjeta"><h3 style={{ marginTop: 0 }}>🏪 {s}</h3>
          <table className="tabla"><thead><tr><th>Insumo</th><th>Recibido de la Sede Central</th><th>Gastado</th></tr></thead>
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

function Enviar({ c, onCerrar }: { c: Cede; onCerrar: () => void }) {
  const aviso = useAviso();
  const destinos = c.sedes.filter((s) => !s.productora);
  const [sedeD, setSedeD] = useState(destinos[0]?.id ?? '');
  const [origen, setOrigen] = useState('tortas');
  const [destino, setDestino] = useState('tortas');
  const [cants, setCants] = useState<Record<string, string>>({});
  const [revisar, setRevisar] = useState(false);
  const [op] = useState(nuevaOperacion);
  const { datos } = useConsulta('cede-inv', () => rpc<any[]>('cede_inventario', { p_cede: c.id }), [c.id], ['saldos_stock']);
  const disponibles = (datos ?? []).filter((x) => x.ubicacion === origen && n(x.disponible) > 0);
  const items = disponibles.map((x) => ({ x, v: Number((cants[x.insumo_id] ?? '').replace(',', '.')) })).filter((i) => i.v > 0);
  const pasado = items.find((i) => i.v * factor(i.x.unidad) > n(i.x.disponible));
  const ok = async () => {
    try {
      await rpc('cede_enviar', { p_op: op, p_cede: c.id, p_sede: sedeD, p_origen: origen, p_destino: destino,
        p_items: items.map((i) => ({ insumo_id: i.x.insumo_id, cantidad: i.v * factor(i.x.unidad) })) });
      window.dispatchEvent(new Event('mp:cambio')); onCerrar();
    } catch (e) { aviso.error(e); setRevisar(false); }
  };
  const nombreSede = destinos.find((s) => s.id === sedeD)?.nombre ?? '';
  return (
    <Ventana titulo="Enviar a sede" onCerrar={onCerrar} ancho={620}>
      {!revisar ? (
        <div className="pila">
          <div className="fila" style={{ gap: 10, flexWrap: 'wrap' }}>
            <div className="campo" style={{ flex: 1 }}><label>Para</label>
              <select value={sedeD} onChange={(e) => setSedeD(e.target.value)}>{destinos.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select></div>
            <div className="campo" style={{ flex: 1 }}><label>Sale de (Sede Central)</label>
              <select value={origen} onChange={(e) => { setOrigen(e.target.value); setDestino(e.target.value); setCants({}); }}>{Object.entries(UBICACIONES).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></div>
            <div className="campo" style={{ flex: 1 }}><label>Llega a</label>
              <select value={destino} onChange={(e) => setDestino(e.target.value)}>{Object.entries(UBICACIONES).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></div>
          </div>
          {!disponibles.length && <div className="texto-sec">No hay nada disponible en {UBICACIONES[origen]} de la Sede Central.</div>}
          {disponibles.map((x) => (
            <div key={x.insumo_id} className="fila entre" style={{ gap: 10 }}>
              <div style={{ flex: 1 }}><b>{x.insumo}</b><div className="texto-sec">Hay {cant(n(x.disponible), x.unidad)}</div></div>
              <input style={{ width: 110 }} inputMode="decimal" placeholder={unidadEscrita(x.unidad)} value={cants[x.insumo_id] ?? ''}
                onChange={(e) => setCants({ ...cants, [x.insumo_id]: e.target.value.replace(/[^\d.,]/g, '') })} />
            </div>
          ))}
          {pasado && <div className="error">No alcanza: de {pasado.x.insumo} hay {cant(n(pasado.x.disponible), pasado.x.unidad)}.</div>}
          {aviso.vista}
          <button className="btn btn-principal btn-ancho" disabled={!sedeD || !items.length || !!pasado} onClick={() => setRevisar(true)}>Revisar envío</button>
        </div>
      ) : (
        <div className="pila">
          <div>Vas a mandar a <b>{nombreSede}</b> ({UBICACIONES[origen]} → {UBICACIONES[destino]}):</div>
          {items.map((i) => <div key={i.x.insumo_id} className="fila entre"><span>{i.x.insumo}</span><b>{cant(i.v * factor(i.x.unidad), i.x.unidad)}</b></div>)}
          <div className="texto-sec" style={{ fontSize: 13 }}>Se resta de la Sede Central y se suma en {nombreSede}. Queda registrado quién y a qué hora.</div>
          {aviso.vista}
          <div className="fila" style={{ gap: 8 }}>
            <button className="btn btn-suave" onClick={() => setRevisar(false)}>Corregir</button>
            <button className="btn btn-principal" style={{ flex: 1 }} onClick={ok}>Confirmar envío</button>
          </div>
        </div>
      )}
    </Ventana>
  );
}

function EditarCede({ c, cedes, sedes, onCerrar }: { c: Cede | null; cedes: Cede[]; sedes: Sede[]; onCerrar: () => void }) {
  const aviso = useAviso();
  const [nombre, setNombre] = useState(c?.nombre ?? '');
  const [sedeP, setSedeP] = useState(c?.sede_id ?? '');
  const [notas, setNotas] = useState(c?.notas ?? '');
  const [activo, setActivo] = useState(c?.activo ?? true);
  const [vinc, setVinc] = useState<Set<string>>(new Set((c?.sedes ?? []).map((s) => s.id)));
  const ocupadas = new Set(cedes.filter((x) => x.id !== c?.id).map((x) => x.sede_id));
  const deOtro = (id: string) => cedes.find((x) => x.id !== c?.id && x.sedes.some((s) => s.id === id));
  const ok = async () => {
    try {
      const id = await rpc<string>('cede_guardar', { p_id: c?.id ?? null, p_nombre: nombre.trim(), p_sede: sedeP, p_notas: notas, p_activo: activo });
      const antes = new Set((c?.sedes ?? []).map((s) => s.id));
      for (const s of sedes) {
        if (s.id === sedeP) continue;
        if (vinc.has(s.id) && !antes.has(s.id)) await rpc('cede_vincular', { p_sede: s.id, p_cede: id });
        if (!vinc.has(s.id) && antes.has(s.id)) await rpc('cede_vincular', { p_sede: s.id, p_cede: null });
      }
      window.dispatchEvent(new Event('mp:cambio')); onCerrar();
    } catch (e) { aviso.error(e); }
  };
  return (
    <Ventana titulo={c ? 'Editar Sede Central' : 'Nueva Sede Central'} onCerrar={onCerrar}>
      <div className="pila">
        <div className="campo"><label>Nombre</label><input autoFocus value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej: Sede Central" /></div>
        <div className="campo"><label>Sede que produce</label>
          <select value={sedeP} onChange={(e) => setSedeP(e.target.value)}><option value="">Elige…</option>
            {sedes.filter((s) => s.activa && !ocupadas.has(s.id)).map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select></div>
        <div className="campo"><label>Sedes que abastece</label>
          {sedes.filter((s) => s.id !== sedeP).map((s) => {
            const otro = deOtro(s.id);
            return (
              <label key={s.id} className="fila" style={{ gap: 8, fontWeight: 600, padding: '4px 0' }}>
                <input type="checkbox" checked={vinc.has(s.id)} onChange={(e) => { const v = new Set(vinc); e.target.checked ? v.add(s.id) : v.delete(s.id); setVinc(v); }} />
                {s.nombre} {otro && !vinc.has(s.id) && <span className="texto-sec" style={{ fontWeight: 400 }}>(hoy en {otro.nombre}; se pasa a este)</span>}
              </label>
            );
          })}
        </div>
        <div className="campo"><label>Notas</label><input value={notas} onChange={(e) => setNotas(e.target.value)} placeholder="Opcional" /></div>
        {c && <label className="fila" style={{ gap: 8, fontWeight: 600 }}><input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} /> Activo</label>}
        <div className="texto-sec" style={{ fontSize: 13 }}>Desvincular una sede no borra nada: sus envíos y movimientos quedan en el historial.</div>
        {aviso.vista}
        <button className="btn btn-principal btn-ancho" disabled={nombre.trim().length < 2 || !sedeP} onClick={ok}>{c ? 'Guardar cambios' : 'Crear Sede Central'}</button>
      </div>
    </Ventana>
  );
}
