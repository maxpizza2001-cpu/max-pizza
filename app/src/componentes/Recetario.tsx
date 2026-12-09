// Recetario de preparación (salsas, carnes, aliños): ingredientes con calculadora y pasos.
// Lo ve el equipo de Producción; Administración además crea y edita.
import { useState } from 'react';
import { rpc, sb } from '../lib/supabase';
import { Ventana } from './Piezas';
import { q, useConsulta } from '../pantallas/admin/comun';

type Item = { id?: string; orden: number; ingrediente: string; cantidad: number | null; unidad: string; nota: string | null };
type Receta = { id: string; nombre: string; grupo: string; base_cantidad: number; base_unidad: string; rinde: string | null;
  pasos: string[]; activa: boolean; recetas_prep_items: Item[] };

const num = (n: number) => {
  const r = Math.round(n * 100) / 100;
  return r.toLocaleString('es-CO', { maximumFractionDigits: 2 });
};
const leer = (s: string) => Number(s.replace(',', '.'));

export function Recetario({ editar = false }: { editar?: boolean }) {
  const { datos, recargar } = useConsulta('recetario', () => q<Receta[]>(sb.from('recetas_prep')
    .select('*, recetas_prep_items(*)').order('orden')), [], ['recetas_prep', 'recetas_prep_items']);
  const [abierta, setAbierta] = useState<Receta | null>(null);
  const [editando, setEditando] = useState<Receta | 'nueva' | null>(null);
  const [buscar, setBuscar] = useState('');
  const lista = (datos ?? []).filter((r) => (editar || r.activa) && r.nombre.toLowerCase().includes(buscar.toLowerCase()));
  const grupos = [...new Set(lista.map((r) => r.grupo))];
  return (
    <div className="pila">
      <div className="fila" style={{ gap: 8 }}>
        <input style={{ flex: 1 }} placeholder="🔎 Buscar receta" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
        {editar && <button className="btn btn-principal" onClick={() => setEditando('nueva')}>+ Nueva receta</button>}
      </div>
      {datos && !lista.length && <div className="tarjeta texto-sec">No hay recetas.</div>}
      {grupos.map((g) => (
        <div key={g} className="pila" style={{ gap: 8 }}>
          <h3 style={{ margin: '6px 0 0' }}>{g === 'Salsas' ? '🥫' : g === 'Carnes' ? '🥩' : '📖'} {g}</h3>
          <div className="rejilla-saldos">
            {lista.filter((r) => r.grupo === g).map((r) => (
              <button key={r.id} className="tarjeta" style={{ textAlign: 'left', cursor: 'pointer', opacity: r.activa ? 1 : 0.55 }} onClick={() => setAbierta(r)}>
                <b style={{ fontSize: 17 }}>{r.nombre}</b>
                <div className="texto-sec" style={{ fontSize: 13 }}>Base: {num(r.base_cantidad)} {r.base_unidad} · {r.recetas_prep_items.length} ingredientes</div>
                {r.rinde && <div className="texto-sec" style={{ fontSize: 13 }}>📦 {r.rinde}</div>}
                {!r.activa && <span className="chip">Oculta</span>}
              </button>
            ))}
          </div>
        </div>
      ))}
      {abierta && <VerReceta r={abierta} onCerrar={() => setAbierta(null)}
        onEditar={editar ? () => { setEditando(abierta); setAbierta(null); } : undefined} />}
      {editando && <EditarReceta r={editando === 'nueva' ? null : editando} onCerrar={() => { setEditando(null); recargar(); }} />}
    </div>
  );
}

function VerReceta({ r, onCerrar, onEditar }: { r: Receta; onCerrar: () => void; onEditar?: () => void }) {
  const [cant, setCant] = useState(String(r.base_cantidad).replace('.', ','));
  const factor = leer(cant) > 0 ? leer(cant) / Number(r.base_cantidad) : 1;
  const items = [...r.recetas_prep_items].sort((a, b) => a.orden - b.orden);
  const rapidos = [0.5, 1, 2, 3].map((x) => Number(r.base_cantidad) * x);
  return (
    <Ventana titulo={r.nombre} onCerrar={onCerrar} ancho={620}>
      <div className="pila">
        <div className="tarjeta" style={{ background: '#F7F3EA' }}>
          <label style={{ fontWeight: 700 }}>¿Cuánto vas a preparar?</label>
          <div className="fila" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 6 }}>
            <input inputMode="decimal" style={{ width: 110, fontSize: 20, fontWeight: 800 }} value={cant}
              onChange={(e) => setCant(e.target.value.replace(/[^\d.,]/g, ''))} />
            <b>{r.base_unidad}</b>
          </div>
          <div className="fila" style={{ gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
            {rapidos.map((x) => <button key={x} className="btn btn-suave" style={{ padding: '6px 12px' }} onClick={() => setCant(num(x))}>{num(x)}</button>)}
          </div>
          {r.rinde && <div className="texto-sec" style={{ marginTop: 8 }}>📦 {r.rinde}</div>}
        </div>
        <div>
          <h3 style={{ marginTop: 0 }}>Ingredientes</h3>
          {items.map((it, i) => (
            <div key={i} className="fila entre linea" style={{ gap: 10 }}>
              <span>{it.ingrediente}{it.nota && <span className="texto-sec"> · {it.nota}</span>}</span>
              <b style={{ whiteSpace: 'nowrap', fontSize: 17 }}>{it.cantidad == null ? 'Al gusto' : `${num(Number(it.cantidad) * factor)} ${it.unidad}`}</b>
            </div>
          ))}
        </div>
        {r.pasos.length > 0 && (
          <div>
            <h3>Preparación</h3>
            <ol style={{ paddingLeft: 20, margin: 0 }}>{r.pasos.map((p, i) => <li key={i} style={{ marginBottom: 6 }}>{p}</li>)}</ol>
          </div>
        )}
        {onEditar && <button className="btn btn-suave btn-ancho" onClick={onEditar}>✏️ Editar receta</button>}
      </div>
    </Ventana>
  );
}

type Fila = { ingrediente: string; cantidad: string; unidad: string; nota: string };

function EditarReceta({ r, onCerrar }: { r: Receta | null; onCerrar: () => void }) {
  const [nombre, setNombre] = useState(r?.nombre ?? '');
  const [grupo, setGrupo] = useState(r?.grupo ?? 'Salsas');
  const [base, setBase] = useState(r ? String(r.base_cantidad).replace('.', ',') : '1');
  const [unidad, setUnidad] = useState(r?.base_unidad ?? '');
  const [rinde, setRinde] = useState(r?.rinde ?? '');
  const [pasos, setPasos] = useState((r?.pasos ?? []).join('\n'));
  const [activa, setActiva] = useState(r?.activa ?? true);
  const [filas, setFilas] = useState<Fila[]>(r ? [...r.recetas_prep_items].sort((a, b) => a.orden - b.orden).map((i) => ({
    ingrediente: i.ingrediente, cantidad: i.cantidad == null ? '' : String(i.cantidad).replace('.', ','), unidad: i.unidad, nota: i.nota ?? '' }))
    : [{ ingrediente: '', cantidad: '', unidad: '', nota: '' }]);
  const [error, setError] = useState('');
  const cambiar = (i: number, k: keyof Fila, v: string) => setFilas(filas.map((f, j) => (j === i ? { ...f, [k]: v } : f)));
  async function guardar() {
    setError('');
    try {
      await rpc('receta_prep_guardar', { p_id: r?.id ?? null,
        p_datos: { nombre, grupo, base_cantidad: leer(base), base_unidad: unidad, rinde, activa, pasos: pasos.split('\n') },
        p_items: filas.filter((f) => f.ingrediente.trim()).map((f) => ({ ingrediente: f.ingrediente, cantidad: f.cantidad ? leer(f.cantidad) : '', unidad: f.unidad, nota: f.nota })) });
      window.dispatchEvent(new Event('mp:cambio'));
      onCerrar();
    } catch (e) { setError((e as Error).message); }
  }
  return (
    <Ventana titulo={r ? 'Editar receta' : 'Nueva receta'} onCerrar={onCerrar} ancho={680}>
      <div className="pila">
        <div className="fila" style={{ gap: 10, flexWrap: 'wrap' }}>
          <div className="campo" style={{ flex: 2, minWidth: 180 }}><label>Nombre</label><input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej: Salsa de piña" /></div>
          <div className="campo" style={{ flex: 1, minWidth: 120 }}><label>Grupo</label>
            <input list="grupos-receta" value={grupo} onChange={(e) => setGrupo(e.target.value)} />
            <datalist id="grupos-receta"><option value="Salsas" /><option value="Carnes" /><option value="Otras" /></datalist></div>
        </div>
        <div className="fila" style={{ gap: 10, flexWrap: 'wrap' }}>
          <div className="campo" style={{ width: 110 }}><label>Base</label><input inputMode="decimal" value={base} onChange={(e) => setBase(e.target.value.replace(/[^\d.,]/g, ''))} /></div>
          <div className="campo" style={{ flex: 1, minWidth: 150 }}><label>Unidad de la base</label><input value={unidad} onChange={(e) => setUnidad(e.target.value)} placeholder="kg de carne, jarra, pechugas…" /></div>
          <div className="campo" style={{ flex: 2, minWidth: 180 }}><label>Rinde / empaque</label><input value={rinde} onChange={(e) => setRinde(e.target.value)} placeholder="Ej: Bolsas de 1,200 kg" /></div>
        </div>
        <div className="campo"><label>Ingredientes (cantidades para la base) · deja la cantidad vacía si es "al gusto"</label>
          {filas.map((f, i) => (
            <div key={i} className="fila" style={{ gap: 6, marginBottom: 6 }}>
              <input style={{ flex: 2, minWidth: 0 }} placeholder="Ingrediente" value={f.ingrediente} onChange={(e) => cambiar(i, 'ingrediente', e.target.value)} />
              <input style={{ width: 70 }} inputMode="decimal" placeholder="Cant." value={f.cantidad} onChange={(e) => cambiar(i, 'cantidad', e.target.value.replace(/[^\d.,]/g, ''))} />
              <input style={{ width: 70 }} placeholder="Unidad" value={f.unidad} onChange={(e) => cambiar(i, 'unidad', e.target.value)} />
              <input style={{ flex: 1, minWidth: 0 }} placeholder="Nota" value={f.nota} onChange={(e) => cambiar(i, 'nota', e.target.value)} />
              <button className="btn btn-suave" style={{ padding: '6px 10px' }} aria-label="Quitar" onClick={() => setFilas(filas.filter((_, j) => j !== i))}>✕</button>
            </div>
          ))}
          <button className="enlace" onClick={() => setFilas([...filas, { ingrediente: '', cantidad: '', unidad: '', nota: '' }])}>+ Agregar ingrediente</button>
        </div>
        <div className="campo"><label>Preparación (un paso por línea)</label>
          <textarea rows={7} value={pasos} onChange={(e) => setPasos(e.target.value)} /></div>
        {r && <label className="fila" style={{ gap: 8, fontWeight: 600 }}><input type="checkbox" checked={activa} onChange={(e) => setActiva(e.target.checked)} /> Visible para Producción</label>}
        {error && <div className="error">{error}</div>}
        <button className="btn btn-principal btn-ancho" disabled={nombre.trim().length < 2 || !(leer(base) > 0) || !unidad.trim()} onClick={guardar}>{r ? 'Guardar receta' : 'Crear receta'}</button>
      </div>
    </Ventana>
  );
}
