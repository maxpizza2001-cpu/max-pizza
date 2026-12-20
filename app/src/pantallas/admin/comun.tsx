import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { rpc, sb } from '../../lib/supabase';
import { useEnVivo } from '../../lib/datos';

export type Sede = { id: string; nombre: string; activa: boolean; tipo?: 'local' | 'centro' };
export type SedeSel = string | 'todas';

/** Permisos de quien está en Administración: CEO (todo) o admin de ciertas sedes. El servidor lo valida igual. */
export type Permisos = { esCeo: boolean; adminDe: string[] };
export function usePermisos(perfil: string): Permisos {
  const [p, setP] = useState<Permisos>({ esCeo: false, adminDe: [] });
  useEffect(() => {
    sb.from('accesos_sede').select('sede_id, rol').eq('perfil_id', perfil).in('rol', ['admin', 'ceo']).then(({ data }) => {
      const l = data ?? [];
      setP({ esCeo: l.some((a: any) => a.rol === 'ceo'), adminDe: l.filter((a: any) => a.rol === 'admin').map((a: any) => a.sede_id) });
    });
  }, [perfil]);
  return p;
}

/** Lista de sedes y centros de producción (activos e inactivos) en vivo. tipo = 'centro' para los centros. */
export function useSedes() {
  const [sedes, setSedes] = useState<Sede[]>([]);
  const cargar = useCallback(async () => {
    const { data } = await sb.from('sedes').select('id, nombre, activa, tipo').order('creada_en');
    setSedes(data ?? []);
  }, []);
  useEnVivo('admin-sedes', [], cargar);
  useEffect(() => { cargar(); }, [cargar]);
  return { sedes, recargar: cargar };
}

/** Consulta que se repite cuando cambian las tablas indicadas (y al guardar algo en esta pantalla) */
export function useConsulta<T>(nombre: string, fn: () => Promise<T>, deps: unknown[], tablas: string[] = []) {
  const [datos, setDatos] = useState<T | null>(null);
  const [error, setError] = useState('');
  const cargar = useCallback(async () => {
    try { setDatos(await fn()); setError(''); } catch (e) { setError((e as Error).message); }
  }, deps);
  useEnVivo(nombre + JSON.stringify(deps), tablas.map((tabla) => ({ tabla })), cargar);
  useEffect(() => { cargar(); }, [cargar]);
  return { datos, error, recargar: cargar };
}

/** Lanza error si Supabase respondió con error (para usar dentro de useConsulta) */
export async function q<T>(p: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return (data ?? []) as T;
}

/** Guarda directo en una tabla (Administración) y devuelve un error en español */
export async function guardar(p: PromiseLike<{ error: { message: string } | null }>) {
  const { error } = await p;
  if (error) {
    if (/duplicate key|unique/i.test(error.message)) throw new Error('Ya existe un registro con esos datos.');
    if (/row-level security|permission/i.test(error.message)) throw new Error('No tienes permiso para este cambio.');
    throw new Error(error.message);
  }
  window.dispatchEvent(new Event('mp:cambio'));
}

/** Encabezado igual en todas las secciones: título, una línea que explica para qué sirve y el botón principal a la derecha */
export function Titulo({ children, accion, sub }: { children: ReactNode; accion?: ReactNode; sub?: ReactNode }) {
  return (
    <header className="encabezado">
      <div className="encabezado-txt">
        <h2>{children}</h2>
        {sub && <p>{sub}</p>}
      </div>
      {accion && <div className="encabezado-acc">{accion}</div>}
    </header>
  );
}

/** Selector de sede dentro de un formulario (cuando arriba está "Todas las sedes") */
export function ElegirSede({ sedes, valor, onCambio, todas = false }: { sedes: Sede[]; valor: string; onCambio: (v: string) => void; todas?: boolean }) {
  return (
    <select value={valor} onChange={(e) => onCambio(e.target.value)}>
      {todas && <option value="todas">Todas las sedes</option>}
      {sedes.map((s) => <option key={s.id} value={s.id}>{s.nombre}{s.activa ? '' : ' (inactiva)'}</option>)}
    </select>
  );
}

export const UBICACIONES: Record<string, string> = {
  produccion: 'Producción', tortas: 'Tortas', armado: 'Armado', nevera_rapidas: 'Nevera comidas rápidas',
  servicio: 'Servicio y aseo', bodega: 'Bodega',
};

/** Mensaje temporal de "✓ Guardado" o error */
export function useAviso() {
  const [aviso, setAviso] = useState<{ ok?: string; error?: string }>({});
  const ok = (m: string) => { setAviso({ ok: m }); setTimeout(() => setAviso({}), 3000); };
  const error = (e: unknown) => setAviso({ error: (e as Error).message ?? String(e) });
  const vista = (aviso.ok && <div className="ok">{aviso.ok}</div>) || (aviso.error && <div className="error">{aviso.error}</div>) || null;
  return { ok, error, vista, limpiar: () => setAviso({}) };
}

/** Zona roja "Eliminar" (solo CEO). Primero revisa en el servidor: sin historial → se borra del todo;
 *  con historial → solo se puede archivar y se explica por qué. Nada se borra sin confirmar. */
export function ZonaEliminar({ tipo, id, nombre, onHecho }: { tipo: 'integrante' | 'sede'; id: string; nombre: string; onHecho: (msg: string) => void }) {
  const [rev, setRev] = useState<null | { puede_borrar: boolean; texto: string }>(null);
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const fn = tipo === 'integrante' ? { revisar: 'equipo_revisar_eliminar', borrar: 'equipo_eliminar', p: 'p_perfil' } : { revisar: 'sede_revisar_eliminar', borrar: 'sede_eliminar', p: 'p_sede' };
  const revisar = async () => { setError(''); try { setRev(await rpc(fn.revisar, { [fn.p]: id })); } catch (e) { setError((e as Error).message); } };
  const hacer = async () => {
    setOcupado(true); setError('');
    try {
      const r = await rpc<{ resultado: string }>(fn.borrar, { [fn.p]: id });
      window.dispatchEvent(new Event('mp:cambio'));
      onHecho(r.resultado === 'eliminado' ? `✓ ${nombre} se eliminó` : `✓ ${nombre} quedó archivado(a). Su historial se conserva.`);
      setRev(null);
    } catch (e) { setError((e as Error).message); }
    setOcupado(false);
  };
  return (
    <div className="pila" style={{ gap: 8, marginTop: 18, paddingTop: 14, borderTop: '2px dashed #F0C9C5' }}>
      <div className="texto-sec" style={{ fontWeight: 800, color: '#D9463B', fontSize: 12, letterSpacing: 0.5 }}>ZONA DE ELIMINAR · SOLO CEO</div>
      {!rev && <button className="btn" style={{ justifySelf: 'start', background: '#fff', color: '#D9463B', border: '2px solid #D9463B' }} onClick={revisar}>🗑 Eliminar {tipo === 'integrante' ? 'integrante' : 'sede'}…</button>}
      {rev && rev.puede_borrar && (
        <div className="tarjeta pila" style={{ borderColor: '#D9463B', gap: 8 }}>
          <b>¿Eliminar a «{nombre}» del todo?</b>
          <div>{tipo === 'integrante' ? 'No tiene ventas, turnos ni registros. Se borra su cuenta y ya no podrá entrar.' : 'No tiene ventas, inventario ni personas asignadas. Se borra con sus mesas y su configuración.'} <b>No se puede deshacer.</b></div>
          <div className="fila" style={{ gap: 8 }}>
            <button className="btn" style={{ background: '#D9463B', color: '#fff' }} disabled={ocupado} onClick={hacer}>{ocupado ? 'Eliminando…' : 'Sí, eliminar'}</button>
            <button className="btn btn-suave" onClick={() => setRev(null)}>Cancelar</button>
          </div>
        </div>
      )}
      {rev && !rev.puede_borrar && (
        <div className="tarjeta pila" style={{ borderColor: '#E3A21A', gap: 8 }}>
          <b>«{nombre}» no se puede borrar: tiene historial</b>
          <div className="texto-sec">Tiene: {rev.texto}.</div>
          <div>Para no perder esa información, se puede <b>archivar</b>: {tipo === 'integrante' ? 'la cuenta queda desactivada, sale de todas las sedes y no puede entrar.' : 'la sede queda desactivada y deja de aparecer en la operación.'} Todo su historial se conserva.</div>
          <div className="fila" style={{ gap: 8 }}>
            <button className="btn btn-negro" disabled={ocupado} onClick={hacer}>{ocupado ? 'Archivando…' : 'Archivar'}</button>
            <button className="btn btn-suave" onClick={() => setRev(null)}>Cancelar</button>
          </div>
        </div>
      )}
      {error && <div className="error">{error}</div>}
    </div>
  );
}
