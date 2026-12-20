// Administración → Equipo: las cuentas del equipo en tarjetas, con buscador, filtros, turnos y administradores.
import { useState } from 'react';
import { rpc, sb } from '../../lib/supabase';
import { hora, ROLES } from '../../lib/formato';
import { Ventana } from '../../componentes/Piezas';
import { guardar, q, Titulo, useAviso, useConsulta, ZonaEliminar, type Permisos, type Sede, type SedeSel } from './comun';

type Persona = { id: string; nombre: string; correo: string; activo: boolean; accesos: { id: string; sede_id: string; rol: string }[] };

const duracion = (a: string, b?: string | null) => {
  const m = Math.round(((b ? new Date(b).getTime() : Date.now()) - new Date(a).getTime()) / 60000);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
};
const iniciales = (n: string) => n.trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('');

export function Equipo({ sede, sedes, perfil, permisos }: { sede: SedeSel; sedes: Sede[]; perfil: string; permisos: Permisos }) {
  // Sedes donde esta persona puede dar roles: el CEO en todas; un admin solo en las suyas, y nunca roles de administración
  const editables = permisos.esCeo ? sedes : sedes.filter((s) => permisos.adminDe.includes(s.id));
  const sel = { sedes: editables, esCeo: permisos.esCeo };
  const [nuevo, setNuevo] = useState(false);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [vista, setVista] = useState<'gente' | 'turnos' | 'admins'>('gente');
  const [buscar, setBuscar] = useState('');
  const [fRol, setFRol] = useState('');
  const [fEstado, setFEstado] = useState<'' | 'activos' | 'inactivos' | 'turno'>('');
  const nombreSede = (id: string) => sedes.find((s) => s.id === id)?.nombre ?? '';

  const { datos: gente } = useConsulta('equipo', async () => {
    const [ps, as] = await Promise.all([
      q<any[]>(sb.from('perfiles').select('id, nombre, correo, activo').order('nombre')),
      q<any[]>(sb.from('accesos_sede').select('id, perfil_id, sede_id, rol')),
    ]);
    return ps.map((p) => ({ ...p, accesos: as.filter((a) => a.perfil_id === p.id) })) as Persona[];
  }, [], ['perfiles', 'accesos_sede']);
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const { datos: turnos } = useConsulta('equipo-turnos', () => {
    let x = sb.from('turnos').select('id, perfil_id, sede_id, rol, inicio, fin, perfiles(nombre)')
      .or(`fin.is.null,inicio.gte.${hoy.toISOString()}`).order('inicio', { ascending: false });
    if (sede !== 'todas') x = x.eq('sede_id', sede);
    return q<any[]>(x);
  }, [sede], ['turnos']);

  const deSede = (gente ?? []).filter((p) => (permisos.esCeo || p.accesos.length > 0) && (sede === 'todas' || p.accesos.some((a) => a.sede_id === sede)));
  const enTurno = (turnos ?? []).filter((t) => !t.fin);
  const terminaron = (turnos ?? []).filter((t) => t.fin);
  const turnoDe = (id: string) => enTurno.find((t) => t.perfil_id === id);
  const t = buscar.trim().toLowerCase();
  const visibles = deSede.filter((p) =>
    (!t || p.nombre.toLowerCase().includes(t) || p.correo.toLowerCase().includes(t)) &&
    (!fRol || p.accesos.some((a) => a.rol === fRol)) &&
    (fEstado === '' || (fEstado === 'activos' ? p.activo : fEstado === 'inactivos' ? !p.activo : !!turnoDe(p.id))));
  const persona = (gente ?? []).find((p) => p.id === abierto);
  const Pestana = ({ k, children }: { k: typeof vista; children: string }) => (
    <button role="tab" aria-selected={vista === k} className={vista === k ? 'activa' : ''} onClick={() => setVista(k)}>{children}</button>
  );

  return (
    <div className="pila">
      <Titulo accion={<button className="btn btn-principal" onClick={() => setNuevo(true)}>＋ Nuevo integrante</button>}
        sub={<>Las cuentas de tu equipo: quién entra, a qué área y en qué sede · {sede === 'todas' ? 'Todas tus sedes' : nombreSede(sede)}</>}>Equipo</Titulo>

      <div className="cifras cuatro">
        <button onClick={() => { setVista('gente'); setFEstado(''); }}><span>👥 Integrantes</span><b>{deSede.length}</b></button>
        <button onClick={() => { setVista('gente'); setFEstado('activos'); }}><span>✓ Cuentas activas</span><b>{deSede.filter((p) => p.activo).length}</b></button>
        <button onClick={() => setVista('turnos')}><span>🟢 En turno ahora</span><b className={enTurno.length ? 'txt-verde' : ''}>{enTurno.length}</b></button>
        <button onClick={() => setVista('turnos')}><span>🕒 Terminaron hoy</span><b>{terminaron.length}</b></button>
      </div>

      <div className="pestanas" role="tablist">
        <Pestana k="gente">👥 Integrantes</Pestana>
        <Pestana k="turnos">🕒 Turnos de hoy</Pestana>
        {permisos.esCeo && <Pestana k="admins">🔑 Administradores</Pestana>}
      </div>

      {vista === 'gente' && <>
        <div className="tarjeta eq-filtros">
          <input placeholder="🔍 Buscar por nombre o correo…" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
          <select value={fRol} onChange={(e) => setFRol(e.target.value)} aria-label="Cargo">
            <option value="">Todos los cargos</option>{Object.entries(ROLES).map(([r, n]) => <option key={r} value={r}>{n}</option>)}</select>
          <select value={fEstado} onChange={(e) => setFEstado(e.target.value as typeof fEstado)} aria-label="Estado">
            <option value="">Todos</option><option value="activos">Activos</option><option value="turno">En turno ahora</option><option value="inactivos">Desactivados</option></select>
        </div>
        <div className="texto-sec" style={{ fontSize: 13.5 }}><b style={{ color: 'var(--negro)' }}>{visibles.length}</b> {visibles.length === 1 ? 'persona' : 'personas'} · toca una para ver y cambiar su cuenta</div>
        {gente && visibles.length === 0 && <div className="texto-sec">No hay personas con esos filtros.</div>}
        <div className="eq-grid">
          {visibles.map((p) => {
            const tu = turnoDe(p.id);
            const accesos = p.accesos.filter((a) => sede === 'todas' || a.sede_id === sede);
            return (
              <button key={p.id} className={'eq-card' + (p.activo ? '' : ' apagado')} onClick={() => setAbierto(p.id)}>
                <div className="fila" style={{ gap: 12, alignItems: 'center' }}>
                  <span className={'avatar' + (p.activo ? '' : ' gris')} aria-hidden>{iniciales(p.nombre)}</span>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <b className="eq-nombre">{p.nombre}{p.id === perfil ? ' (tú)' : ''}</b>
                    <div className="texto-sec eq-correo">{p.correo}</div>
                  </div>
                </div>
                <div>
                  {!p.activo ? <span className="estado estado-proceso">Desactivado</span>
                    : tu ? <span className="estado estado-baja">🟢 En turno · {ROLES[tu.rol]}</span>
                    : <span className="estado estado-proceso">Fuera de turno</span>}
                </div>
                <div className="fila envolver" style={{ gap: 4 }}>
                  {accesos.length === 0 && <span className="texto-sec" style={{ fontSize: 12.5 }}>Sin área asignada</span>}
                  {accesos.map((a) => (
                    <span key={a.id} className={'chip-rol' + (ROLES_ADMIN.includes(a.rol) ? ' admin' : '')}>{ROLES[a.rol]}{sede === 'todas' ? ` · ${nombreSede(a.sede_id)}` : ''}</span>
                  ))}
                </div>
              </button>
            );
          })}
        </div>
      </>}

      {vista === 'turnos' && (
        <div className="dos-columnas">
          <ListaTurnos titulo={`🟢 En turno ahora · ${enTurno.length}`} vacio="Nadie en turno." filas={enTurno} nombreSede={nombreSede} />
          <ListaTurnos titulo={`🕒 Terminaron hoy · ${terminaron.length}`} vacio="Nadie ha terminado turno hoy." filas={terminaron} nombreSede={nombreSede} />
        </div>
      )}

      {vista === 'admins' && permisos.esCeo && <PermisosAdmin />}

      {persona && (
        <Ventana titulo={persona.nombre} onCerrar={() => setAbierto(null)} ancho={760}>
          <DetallePersona key={persona.id} p={persona} sel={sel} yo={perfil} turno={turnoDe(persona.id)} />
        </Ventana>
      )}
      {nuevo && <NuevoIntegrante sel={sel} sede={sede} onCerrar={() => setNuevo(false)} />}
    </div>
  );
}

function ListaTurnos({ titulo, vacio, filas, nombreSede }: { titulo: string; vacio: string; filas: any[]; nombreSede: (id: string) => string }) {
  return (
    <div className="tarjeta">
      <h2 style={{ marginBottom: 6 }}>{titulo}</h2>
      {filas.length === 0 && <div className="texto-sec">{vacio}</div>}
      {filas.map((x) => (
        <div key={x.id} className="fila entre linea" style={{ gap: 10 }}>
          <span className="fila" style={{ gap: 10 }}>
            <span className={'avatar chico' + (x.fin ? ' gris' : '')} aria-hidden>{iniciales(x.perfiles?.nombre ?? '?')}</span>
            <span><b>{x.perfiles?.nombre}</b><div className="texto-sec" style={{ fontSize: 13 }}>{ROLES[x.rol]} · {nombreSede(x.sede_id)}</div></span>
          </span>
          <span className="texto-sec" style={{ textAlign: 'right', fontSize: 13 }}>
            {x.fin ? `${hora(x.inicio)}–${hora(x.fin)}` : `desde ${hora(x.inicio)}`}<br /><b style={{ color: 'var(--negro)' }}>{duracion(x.inicio, x.fin)}</b>
          </span>
        </div>
      ))}
    </div>
  );
}

type Sel = { sedes: Sede[]; esCeo: boolean };
const ROLES_ADMIN = ['ceo', 'admin'];

function SelectorAccesos({ sel: { sedes, esCeo }, valor, onCambio }: { sel: Sel; valor: { sede_id: string; rol: string }[]; onCambio: (v: { sede_id: string; rol: string }[]) => void }) {
  const tiene = (s: string, r: string) => valor.some((a) => a.sede_id === s && a.rol === r);
  const alternar = (s: string, r: string) => onCambio(tiene(s, r) ? valor.filter((a) => !(a.sede_id === s && a.rol === r)) : [...valor, { sede_id: s, rol: r }]);
  return (
    <div className="pila" style={{ gap: 10 }}>
      {sedes.filter((s) => s.activa).map((s) => (
        <div key={s.id}>
          <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>{s.tipo === 'centro' ? '🏭' : '📍'} {s.nombre}</div>
          <div className="fila envolver" style={{ gap: 5 }}>
            {Object.entries(ROLES).filter(([r]) => (esCeo || !ROLES_ADMIN.includes(r)) && (s.tipo !== 'centro' || ['admin', 'tortas', 'insumos'].includes(r))).map(([r, n]) => (
              <button key={r} type="button" className={'pastilla' + (tiene(s.id, r) ? ' activa' : '')} style={{ padding: '6px 10px', fontSize: 13 }} onClick={() => alternar(s.id, r)}>{tiene(s.id, r) ? '✓ ' : ''}{n}</button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function Seccion({ n, titulo, children }: { n: number; titulo: string; children: React.ReactNode }) {
  return <section className="cat-seccion"><h3><span className="cat-letra">{n}</span>{titulo}</h3><div className="pila" style={{ gap: 10 }}>{children}</div></section>;
}

function DetallePersona({ p, sel, yo, turno }: { p: Persona; sel: Sel; yo: string; turno?: any }) {
  const aviso = useAviso();
  const [clave, setClave] = useState('');
  const [datosP, setDatosP] = useState({ nombre: p.nombre, correo: p.correo });
  const { datos: actividad } = useConsulta('act-' + p.id, async () => {
    const [ts, tareas] = await Promise.all([
      q<any[]>(sb.from('turnos').select('id, rol, sede_id, inicio, fin').eq('perfil_id', p.id).order('inicio', { ascending: false }).limit(8)),
      q<any[]>(sb.from('tareas').select('id, titulo, terminada_en').eq('terminada_por', p.id).order('terminada_en', { ascending: false }).limit(8)),
    ]);
    return { ts, tareas };
  }, [p.id]);

  async function cambiarAccesos(nuevos: { sede_id: string; rol: string }[]) {
    try {
      const quitar = p.accesos.filter((a) => !nuevos.some((n) => n.sede_id === a.sede_id && n.rol === a.rol));
      const poner = nuevos.filter((n) => !p.accesos.some((a) => n.sede_id === a.sede_id && n.rol === a.rol));
      for (const a of quitar) await guardar(sb.from('accesos_sede').delete().eq('id', a.id));
      if (poner.length) await guardar(sb.from('accesos_sede').insert(poner.map((n) => ({ ...n, perfil_id: p.id }))));
      aviso.ok('✓ Áreas y sedes actualizadas');
      window.dispatchEvent(new Event('mp:cambio'));
    } catch (e) { aviso.error(e); }
  }

  return (
    <div className="pila">
      <div className="fila" style={{ gap: 14, alignItems: 'center' }}>
        <span className={'avatar grande' + (p.activo ? '' : ' gris')} aria-hidden>{iniciales(p.nombre)}</span>
        <div>
          <div className="texto-sec">{p.correo}</div>
          <div style={{ marginTop: 6 }}>
            {!p.activo ? <span className="estado estado-proceso">Cuenta desactivada</span>
              : turno ? <span className="estado estado-baja">🟢 En turno desde {hora(turno.inicio)} · {ROLES[turno.rol]}</span>
              : <span className="estado estado-proceso">Fuera de turno</span>}
          </div>
        </div>
      </div>
      {aviso.vista}

      <Seccion n={1} titulo="Datos de la cuenta">
        <div className="fila envolver" style={{ gap: 8, alignItems: 'end' }}>
          <div className="campo" style={{ flex: 1, minWidth: 160 }}><label>Nombre</label><input value={datosP.nombre} onChange={(e) => setDatosP({ ...datosP, nombre: e.target.value })} /></div>
          <div className="campo" style={{ flex: 1, minWidth: 200 }}><label>Correo (con este entra)</label><input type="email" value={datosP.correo} onChange={(e) => setDatosP({ ...datosP, correo: e.target.value })} /></div>
          <button className="btn btn-principal" disabled={datosP.nombre.trim() === p.nombre && datosP.correo.trim().toLowerCase() === p.correo}
            onClick={async () => { try { await rpc('admin_editar_usuario', { p_perfil: p.id, p_nombre: datosP.nombre, p_correo: datosP.correo }); aviso.ok('✓ Datos guardados'); window.dispatchEvent(new Event('mp:cambio')); } catch (e) { aviso.error(e); } }}>Guardar datos</button>
        </div>
      </Seccion>

      <Seccion n={2} titulo="Áreas y sedes">
        <div className="texto-sec" style={{ fontSize: 13, marginTop: -6 }}>Toca para dar o quitar un área. Se guarda solo.</div>
        <SelectorAccesos sel={sel} valor={p.accesos} onCambio={cambiarAccesos} />
      </Seccion>

      <Seccion n={3} titulo="Clave y acceso">
        <div className="fila envolver" style={{ gap: 8, alignItems: 'end' }}>
          <div className="campo" style={{ flex: 1, minWidth: 180 }}><label>Nueva clave (mínimo 6)</label><input value={clave} onChange={(e) => setClave(e.target.value)} /></div>
          <button className="btn btn-suave" disabled={clave.length < 6}
            onClick={async () => { try { await rpc('admin_cambiar_clave', { p_perfil: p.id, p_clave: clave }); setClave(''); aviso.ok('✓ Clave cambiada. Dísela a la persona.'); } catch (e) { aviso.error(e); } }}>Restablecer clave</button>
        </div>
        {p.id !== yo && (
          <button className={'btn ' + (p.activo ? 'btn-negro' : 'btn-principal')} style={{ justifySelf: 'start' }}
            onClick={async () => {
              if (p.activo && !confirm(`¿Desactivar la cuenta de ${p.nombre}? No podrá entrar; su historial se conserva.`)) return;
              try { await rpc('admin_activar_usuario', { p_perfil: p.id, p_activo: !p.activo }); window.dispatchEvent(new Event('mp:cambio')); } catch (e) { aviso.error(e); }
            }}>{p.activo ? 'Desactivar cuenta' : 'Activar cuenta'}</button>
        )}
        {sel.esCeo && p.id !== yo && <ZonaEliminar tipo="integrante" id={p.id} nombre={p.nombre} onHecho={(m) => aviso.ok(m)} />}
      </Seccion>

      <Seccion n={4} titulo="Actividad reciente">
        <div className="dos-columnas">
          <div>
            <b>Últimos turnos</b>
            {actividad?.ts.map((t) => (
              <div key={t.id} className="texto-sec linea" style={{ fontSize: 13 }}>
                {new Date(t.inicio).toLocaleDateString('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'short' })} · {ROLES[t.rol]} · {hora(t.inicio)}–{t.fin ? hora(t.fin) : 'en turno'} · {duracion(t.inicio, t.fin)}
              </div>
            ))}
            {actividad?.ts.length === 0 && <div className="texto-sec">Sin turnos.</div>}
          </div>
          <div>
            <b>Últimas tareas terminadas</b>
            {actividad?.tareas.map((t) => <div key={t.id} className="texto-sec linea" style={{ fontSize: 13 }}>✓ {t.titulo} · {hora(t.terminada_en)}</div>)}
            {actividad?.tareas.length === 0 && <div className="texto-sec">Sin tareas.</div>}
          </div>
        </div>
      </Seccion>
    </div>
  );
}

function NuevoIntegrante({ sel, sede, onCerrar }: { sel: Sel; sede: SedeSel; onCerrar: () => void }) {
  const [f, setF] = useState({ nombre: '', correo: '', clave: '' });
  const [accesos, setAccesos] = useState<{ sede_id: string; rol: string }[]>(sede !== 'todas' && sel.sedes.some((s) => s.id === sede) ? [{ sede_id: sede, rol: 'mesero' }] : []);
  const [enviando, setEnviando] = useState(false);
  const aviso = useAviso();
  async function crear() {
    if (enviando) return;
    setEnviando(true);
    try {
      await rpc('admin_crear_usuario', { p_correo: f.correo, p_clave: f.clave, p_nombre: f.nombre, p_accesos: accesos });
      window.dispatchEvent(new Event('mp:cambio'));
      onCerrar();
    } catch (e) { aviso.error(e); setEnviando(false); }
  }
  return (
    <Ventana titulo="Nuevo integrante" onCerrar={onCerrar} ancho={680}>
      <div className="pila">
        <Seccion n={1} titulo="Datos de la cuenta">
          <div className="campo"><label>Nombre</label><input autoFocus value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} placeholder="Ej: Juan Pérez" /></div>
          <div className="fila envolver" style={{ gap: 8 }}>
            <div className="campo" style={{ flex: 2, minWidth: 200 }}><label>Correo (con este entra)</label><input type="email" value={f.correo} onChange={(e) => setF({ ...f, correo: e.target.value })} /></div>
            <div className="campo" style={{ flex: 1, minWidth: 150 }}><label>Clave inicial (mínimo 6)</label><input value={f.clave} onChange={(e) => setF({ ...f, clave: e.target.value })} /></div>
          </div>
        </Seccion>
        <Seccion n={2} titulo="Áreas y sedes">
          <SelectorAccesos sel={sel} valor={accesos} onCambio={setAccesos} />
        </Seccion>
        {aviso.vista}
        <button className="btn btn-principal btn-ancho btn-grande" disabled={enviando || !f.nombre || !f.correo || f.clave.length < 6 || !accesos.length} onClick={crear}>
          {enviando ? 'Creando…' : 'Crear cuenta'}</button>
      </div>
    </Ventana>
  );
}

/** Solo para el CEO: quién tiene permisos de administración y en qué sedes */
function PermisosAdmin() {
  const { datos } = useConsulta('ceo-admins', () => q<any[]>(sb.rpc('ceo_administradores') as any), [], ['accesos_sede']);
  return (
    <div className="tarjeta">
      <h2 style={{ marginBottom: 6 }}>🔑 Permisos de administración</h2>
      <div className="texto-sec" style={{ marginBottom: 8 }}>Para nombrar un administrador o cambiar sus sedes, abre a la persona en Integrantes y marca "Administración" en cada sede.</div>
      {(datos ?? []).map((a) => (
        <div key={a.perfil_id + a.rol} className="fila entre linea envolver" style={{ gap: 10 }}>
          <span className="fila" style={{ gap: 10 }}>
            <span className={'avatar chico' + (a.activo ? '' : ' gris')} aria-hidden>{iniciales(a.nombre ?? '?')}</span>
            <span><b>{a.nombre}</b> {!a.activo && <span className="estado estado-proceso">Desactivado</span>}
              <div className="texto-sec" style={{ fontSize: 13 }}>{a.correo}</div></span>
          </span>
          <span className={'estado ' + (a.rol === 'ceo' ? 'estado-alta' : 'estado-media')}>
            {a.rol === 'ceo' ? 'CEO · todas las sedes' : 'Admin · ' + a.sedes.join(', ')}</span>
        </div>
      ))}
    </div>
  );
}
