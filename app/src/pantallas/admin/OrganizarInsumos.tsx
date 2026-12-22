// Inventario → Agregar insumo a una ubicación (CEO): marcar insumos → Organizar en categoría → Guardar.
// Con uno solo marcado también se le puede poner la cantidad (el ajuste de stock de siempre).
import { useState } from 'react';
import { rpc, sb } from '../../lib/supabase';
import { cant } from '../../lib/formato';
import { Ventana } from '../../componentes/Piezas';
import { q, useAviso, useConsulta } from './comun';

const sinTilde = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const cuantos = (n: number) => `${n} ${n === 1 ? 'insumo seleccionado' : 'insumos seleccionados'}`;

export function OrganizarInsumos({ sede, onCantidad, onCerrar }: { sede: string; onCantidad: (insumo: string) => void; onCerrar: () => void }) {
  const aviso = useAviso();
  const [buscar, setBuscar] = useState('');
  const [marcados, setMarcados] = useState<string[]>([]);
  const [paso, setPaso] = useState<'lista' | 'categoria'>('lista');
  const [cat, setCat] = useState('');
  const [guardando, setGuardando] = useState(false);
  const { datos, error, recargar } = useConsulta('organizar-insumos', async () => {
    const [insumos, cats, saldos] = await Promise.all([
      q<any[]>(sb.from('insumos').select('id, nombre, unidad, categoria_insumo_id').eq('activo', true).order('nombre')),
      q<{ id: string; nombre: string }[]>(sb.from('categorias_insumo').select('id, nombre').order('orden').order('nombre')),
      q<any[]>(sb.from('v_saldos').select('insumo_id, disponible').eq('sede_id', sede)),
    ]);
    const hay = new Map<string, number>();
    for (const s of saldos) hay.set(s.insumo_id, (hay.get(s.insumo_id) ?? 0) + Number(s.disponible));
    return { insumos, cats, hay };
  }, [sede], ['saldos_stock']);

  const nombreCat = (id: string | null) => datos?.cats.find((c) => c.id === id)?.nombre ?? 'Sin categoría';
  const palabras = sinTilde(buscar.trim()).split(/\s+/).filter(Boolean);
  const visibles = (datos?.insumos ?? []).filter((i) => { const t = sinTilde(`${i.nombre} ${nombreCat(i.categoria_insumo_id)}`); return palabras.every((p) => t.includes(p)); });
  const todos = visibles.length > 0 && visibles.every((i) => marcados.includes(i.id));
  const marcarTodos = () => setMarcados(todos ? marcados.filter((id) => !visibles.some((i) => i.id === id)) : [...new Set([...marcados, ...visibles.map((i) => i.id)])]);

  async function guardar() {
    if (guardando) return;
    setGuardando(true);
    try {
      await rpc('insumos_organizar', { p_insumos: marcados, p_categoria: cat });
      await recargar();
      aviso.ok(`✓ ¡Listo! ${marcados.length} ${marcados.length === 1 ? 'insumo quedó' : 'insumos quedaron'} en ${nombreCat(cat)}`);
      setMarcados([]); setCat(''); setBuscar(''); setPaso('lista');
    } catch (e) { aviso.error(e); }
    setGuardando(false);
  }

  return (
    <Ventana titulo={paso === 'lista' ? 'Insumos' : '¿En qué categoría van?'} onCerrar={onCerrar} ancho={640}>
      {paso === 'lista' ? (
        <div className="pila" style={{ gap: 12 }}>
          <input className="entrada" placeholder="🔍 Buscar insumo…" aria-label="Buscar insumo" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
          {aviso.vista}
          {error && <div className="error">{error}</div>}
          {visibles.length > 0 && (
            <label className="org-fila org-todos"><input type="checkbox" checked={todos} onChange={marcarTodos} /><b>Seleccionar todos{palabras.length ? ` (${visibles.length})` : ''}</b></label>
          )}
          <div className="org-lista">
            {visibles.map((i) => {
              const si = marcados.includes(i.id);
              return (
                <label key={i.id} className={'org-fila' + (si ? ' marcada' : '')}>
                  <input type="checkbox" checked={si} onChange={() => setMarcados(si ? marcados.filter((x) => x !== i.id) : [...marcados, i.id])} />
                  <span className="org-nombre"><b>{i.nombre}</b><span className="texto-sec">{nombreCat(i.categoria_insumo_id)}</span></span>
                  {datos!.hay.has(i.id) && <span className="org-cant">{cant(datos!.hay.get(i.id)!, i.unidad)}</span>}
                </label>
              );
            })}
            {datos && !visibles.length && <div className="texto-sec" style={{ padding: 14 }}>No hay insumos con “{buscar.trim()}”.</div>}
            {!datos && !error && <div className="texto-sec" style={{ padding: 14 }}>Cargando…</div>}
          </div>
          <div className="org-pie">
            <div className="fila entre" style={{ minHeight: 26 }}>
              <b>{marcados.length ? cuantos(marcados.length) : <span className="texto-sec">Marca los insumos que quieras organizar</span>}</b>
              {marcados.length === 1 && <button className="enlace" onClick={() => onCantidad(marcados[0])}>Poner cantidad</button>}
            </div>
            <button className="btn btn-principal btn-ancho btn-grande" disabled={!marcados.length} onClick={() => { aviso.limpiar(); setPaso('categoria'); }}>Organizar en categoría</button>
          </div>
        </div>
      ) : (
        <div className="pila" style={{ gap: 12 }}>
          <div className="fila entre"><b>{cuantos(marcados.length)}</b><button className="btn btn-suave btn-volver" onClick={() => setPaso('lista')}>← Volver</button></div>
          <div className="org-cats">
            {datos?.cats.map((c) => <button key={c.id} className={'opcion' + (cat === c.id ? ' activa' : '')} aria-pressed={cat === c.id} onClick={() => setCat(c.id)}><b>{cat === c.id ? '✓ ' : ''}{c.nombre}</b></button>)}
          </div>
          {aviso.vista}
          <button className="btn btn-principal btn-ancho btn-grande" disabled={!cat || guardando} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar'}</button>
        </div>
      )}
    </Ventana>
  );
}
