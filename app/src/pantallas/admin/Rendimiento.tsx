// Análisis → Rendimiento del catálogo: ventas REALES por producto (unidades, ingresos, participación, ganancia donde hay costo),
// por período, sede, canal (mesa, mostrador, para llevar, tienda online), categoría y producto.
import { useMemo, useState } from 'react';
import { rpc } from '../../lib/supabase';
import { plata } from '../../lib/formato';
import { BarrasH, BarrasSedes, COLORES, Dona, Lineas } from '../../componentes/Graficas';
import { useConsulta, type Sede, type SedeSel } from './comun';

const CANALES: Record<string, string> = { mesa: 'Mesa', mostrador: 'Mostrador', llevar: 'Para llevar', online: 'Tienda online' };
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MIN_UNIDADES = 10;   // menos que esto: "pocos registros para concluir"

type Periodo = 'dia' | 'semana' | 'mes' | 'anio' | 'rango';
type Fila = { periodo: string; sede_id: string; sede: string; canal: string; producto_id: string; producto: string; categoria: string; unidades: number; ingresos: number };
type Costo = { producto_id: string; sede_id: string; costo: number | null; faltan: string[] };

// Fechas en hora de Colombia (UTC−5 fijo)
const co = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d, 5));
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const hoyCo = () => ymd(new Date(Date.now() - 5 * 3600e3));
function rango(p: Periodo, atras: number, r: { desde: string; hasta: string }) {
  const hoy = new Date(Date.now() - 5 * 3600e3);
  const Y = hoy.getUTCFullYear(), M = hoy.getUTCMonth(), D = hoy.getUTCDate();
  if (p === 'dia') return { desde: co(Y, M, D - atras), hasta: co(Y, M, D - atras + 1), paso: 'dia' as const };
  if (p === 'semana') { const l = D - ((hoy.getUTCDay() + 6) % 7) - 7 * atras; return { desde: co(Y, M, l), hasta: co(Y, M, l + 7), paso: 'dia' as const }; }
  if (p === 'mes') return { desde: co(Y, M - atras, 1), hasta: co(Y, M - atras + 1, 1), paso: 'dia' as const };
  if (p === 'anio') return { desde: co(Y - atras, 0, 1), hasta: co(Y - atras + 1, 0, 1), paso: 'mes' as const };
  const [a, b] = [r.desde, r.hasta].sort();
  const d1 = new Date(a + 'T05:00:00Z'), d2 = new Date(new Date(b + 'T05:00:00Z').getTime() + 86400e3);
  const largo = d2.getTime() - d1.getTime();
  return { desde: new Date(d1.getTime() - atras * largo), hasta: new Date(d2.getTime() - atras * largo), paso: (largo > 62 * 86400e3 ? 'mes' : 'dia') as 'dia' | 'mes' };
}
function nombreRango(p: Periodo, atras: number, r: { desde: string; hasta: string }) {
  const { desde, hasta } = rango(p, atras, r);
  const fin = new Date(hasta.getTime() - 86400e3);
  const f = (d: Date) => `${d.getUTCDate()} ${MESES[d.getUTCMonth()]}`;
  if (p === 'anio') return String(desde.getUTCFullYear());
  if (p === 'mes') return MESES[desde.getUTCMonth()] + ' ' + desde.getUTCFullYear();
  if (p === 'dia') return atras === 0 ? 'Hoy' : atras === 1 ? 'Ayer' : f(desde);
  return `${f(desde)} – ${f(fin)}`;
}
function etiquetasDe(p: Periodo, atras: number, r: { desde: string; hasta: string }) {
  const { desde, hasta, paso } = rango(p, atras, r);
  const out: { clave: string; texto: string }[] = [];
  if (paso === 'mes') for (let d = new Date(desde); d < hasta; d = co(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)) out.push({ clave: ymd(d).slice(0, 7), texto: MESES[d.getUTCMonth()] });
  else for (let d = new Date(desde); d < hasta; d = new Date(d.getTime() + 86400e3)) out.push({ clave: ymd(d), texto: p === 'semana' ? ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'][out.length] : String(d.getUTCDate()) });
  return out;
}
const pct = (a: number, b: number) => (b > 0 ? Math.round((100 * (a - b)) / b) : null);
const num = (n: number) => (Math.round(n * 10) / 10).toLocaleString('es-CO');

export function Rendimiento({ sede, sedes, onVerConsumo }: { sede: SedeSel; sedes: Sede[]; onVerConsumo: () => void }) {
  const [periodo, setPeriodo] = useState<Periodo>('semana');
  const [atras, setAtras] = useState(0);
  const [r, setR] = useState({ desde: hoyCo(), hasta: hoyCo() });
  const [canal, setCanal] = useState('');
  const [cat, setCat] = useState('');
  const [producto, setProducto] = useState('');
  const [verTabla, setVerTabla] = useState(false);
  const sedesQ = sede === 'todas' ? null : [sede];

  const pedir = (a: number) => { const x = rango(periodo, a, r); return rpc<Fila[]>('rendimiento_catalogo', { p_sedes: sedesQ, p_desde: x.desde.toISOString(), p_hasta: x.hasta.toISOString(), p_paso: x.paso }); };
  const { datos, error } = useConsulta('rendimiento', async () => {
    const [ahora, antes, costos] = await Promise.all([pedir(atras), pedir(atras + 1), rpc<Costo[]>('costo_productos', { p_sedes: sedesQ })]);
    const n = (x: Fila[]) => (x ?? []).map((f) => ({ ...f, unidades: +f.unidades, ingresos: +f.ingresos }));
    return { ahora: n(ahora), antes: n(antes), costos: (costos ?? []).map((c) => ({ ...c, costo: c.costo == null ? null : +c.costo })) };
  }, [sede, periodo, atras, r.desde, r.hasta], ['lineas_pedido']);

  const filtrar = (x: Fila[]) => x.filter((f) => (!canal || f.canal === canal) && (!cat || f.categoria === cat) && (!producto || f.producto_id === producto));
  const ahora = filtrar(datos?.ahora ?? []), antes = filtrar(datos?.antes ?? []);
  const sum = (x: Fila[], k: 'unidades' | 'ingresos') => x.reduce((a, f) => a + f[k], 0);
  const totI = sum(ahora, 'ingresos'), totU = sum(ahora, 'unidades');
  const varI = pct(totI, sum(antes, 'ingresos'));
  const pocos = totU < MIN_UNIDADES;

  const opciones = useMemo(() => {
    const cats = new Set<string>(), prods = new Map<string, string>();
    for (const f of [...(datos?.ahora ?? []), ...(datos?.antes ?? [])]) { cats.add(f.categoria); prods.set(f.producto_id, f.producto); }
    return { cats: [...cats].sort(), prods: [...prods.entries()].sort((a, b) => a[1].localeCompare(b[1], 'es')) };
  }, [datos]);

  // Costo unitario por producto (promedio de las sedes donde está completo) y qué falta
  const costoDe = (pid: string) => {
    const cs = (datos?.costos ?? []).filter((c) => c.producto_id === pid);
    const completos = cs.filter((c) => c.costo != null && c.faltan.length === 0);
    return { costo: completos.length ? completos.reduce((a, c) => a + (c.costo ?? 0), 0) / completos.length : null,
      faltan: [...new Set(cs.flatMap((c) => c.faltan))], sinReceta: cs.length === 0 };
  };

  // Por producto
  type P = { id: string; nombre: string; categoria: string; u: number; i: number; uAntes: number; iAntes: number };
  const porProd = new Map<string, P>();
  for (const f of ahora) { const x = porProd.get(f.producto_id) ?? { id: f.producto_id, nombre: f.producto, categoria: f.categoria, u: 0, i: 0, uAntes: 0, iAntes: 0 }; x.u += f.unidades; x.i += f.ingresos; porProd.set(f.producto_id, x); }
  for (const f of antes) { const x = porProd.get(f.producto_id) ?? { id: f.producto_id, nombre: f.producto, categoria: f.categoria, u: 0, i: 0, uAntes: 0, iAntes: 0 }; x.uAntes += f.unidades; x.iAntes += f.ingresos; porProd.set(f.producto_id, x); }
  const prods = [...porProd.values()];
  const conVentas = prods.filter((p) => p.u > 0);
  const porU = [...conVentas].sort((a, b) => b.u - a.u);
  const porI = [...conVentas].sort((a, b) => b.i - a.i);
  const part = (p: P) => (totI > 0 ? Math.round((1000 * p.i) / totI) / 10 : 0);
  const estrella = porU[0], masIngreso = porI[0];

  // Agrupaciones
  const agrupar = (k: 'categoria' | 'canal' | 'sede_id', nombre: (v: string) => string) => {
    const m = new Map<string, number>(); for (const f of ahora) m.set(f[k], (m.get(f[k]) ?? 0) + f.ingresos);
    return [...m.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([c, v], i) => ({ clave: c, nombre: nombre(c), valor: v, color: COLORES[i % COLORES.length] }));
  };
  const porCat = agrupar('categoria', (c) => c);
  const porCanal = agrupar('canal', (c) => CANALES[c] ?? c);
  const sedesCon = sedes.map((s, i) => ({ id: s.id, nombre: s.nombre, color: COLORES[i % COLORES.length] })).filter((s) => ahora.some((f) => f.sede_id === s.id));

  // Evolución
  const etq = etiquetasDe(periodo, atras, r);
  const serie = (x: Fila[]) => etq.map((e) => x.filter((f) => f.periodo.startsWith(e.clave)).reduce((a, f) => a + f.ingresos, 0));
  const series = sede === 'todas' && sedesCon.length > 1
    ? sedesCon.map((s) => ({ nombre: s.nombre, color: s.color, valores: serie(ahora.filter((f) => f.sede_id === s.id)) }))
    : [{ nombre: 'Ingresos', color: COLORES[0], valores: serie(ahora) }];

  // Lo que dicen los números (solo con datos suficientes)
  const conclusiones: string[] = [];
  if (!pocos) {
    if (estrella && masIngreso && estrella.id !== masIngreso.id)
      conclusiones.push(`El que más se vende (${estrella.nombre}, ${num(estrella.u)} und.) no es el que más plata deja: ${masIngreso.nombre} trae ${plata(masIngreso.i)} (${part(masIngreso)} % de las ventas).`);
    const bajan = prods.filter((p) => p.uAntes >= 5 && p.u < p.uAntes * 0.8).sort((a, b) => (a.u / a.uAntes) - (b.u / b.uAntes)).slice(0, 3);
    if (bajan.length) conclusiones.push('Bajaron frente al período anterior: ' + bajan.map((p) => `${p.nombre} (${num(p.uAntes)} → ${num(p.u)})`).join(', ') + '.');
    const suben = prods.filter((p) => p.uAntes >= 5 && p.u > p.uAntes * 1.2).sort((a, b) => (b.u / b.uAntes) - (a.u / a.uAntes)).slice(0, 3);
    if (suben.length) conclusiones.push('Subieron: ' + suben.map((p) => `${p.nombre} (${num(p.uAntes)} → ${num(p.u)})`).join(', ') + '.');
    if (porCat[0]) conclusiones.push(`La categoría más comercial es ${porCat[0].nombre}: ${Math.round((100 * porCat[0].valor) / totI)} % de los ingresos.`);
    const lentos = prods.filter((p) => p.u > 0 && p.u <= 2);
    const nada = prods.filter((p) => p.u === 0 && p.uAntes > 0);
    if (lentos.length || nada.length) conclusiones.push(`Baja rotación: ${[...nada.map((p) => `${p.nombre} (0 ahora)`), ...lentos.map((p) => `${p.nombre} (${num(p.u)})`)].slice(0, 5).join(', ')}.`);
    if (sedesCon.length > 1 && estrella) {
      const enSede = sedesCon.map((s) => ({ s, u: ahora.filter((f) => f.sede_id === s.id && f.producto_id === estrella.id).reduce((a, f) => a + f.unidades, 0) }));
      const [mx, mn] = [enSede.reduce((a, b) => (b.u > a.u ? b : a)), enSede.reduce((a, b) => (b.u < a.u ? b : a))];
      if (mx.u > 0 && mx.s.id !== mn.s.id) conclusiones.push(`${estrella.nombre} se vende más en ${mx.s.nombre} (${num(mx.u)}) que en ${mn.s.nombre} (${num(mn.u)}).`);
    }
  }

  const barraU = (p: P, color = COLORES[0]) => {
    const v = pct(p.u, p.uAntes);
    return { clave: p.id, nombre: p.nombre, valor: p.u, texto: `${num(p.u)} und.`, color,
      extra: `${plata(p.i)} · ${part(p)} % de las ventas${v !== null ? ` · ${v >= 0 ? '▲' : '▼'} ${Math.abs(v)} % vs. antes` : ''}` };
  };

  return (
    <div className="pila">
      <div className="tarjeta pila" style={{ gap: 10 }}>
        <div className="fila envolver" style={{ gap: 6 }}>
          {([['dia', 'Día'], ['semana', 'Semana'], ['mes', 'Mes'], ['anio', 'Año'], ['rango', 'Rango']] as const).map(([k, n]) => (
            <button key={k} className={'pastilla' + (periodo === k ? ' activa' : '')} onClick={() => { setPeriodo(k); setAtras(0); }}>{n}</button>
          ))}
          {periodo === 'rango' ? (
            <span className="fila envolver" style={{ gap: 6, marginLeft: 'auto' }}>
              <input type="date" value={r.desde} max={hoyCo()} onChange={(e) => setR({ ...r, desde: e.target.value })} aria-label="Desde" />
              <span className="texto-sec">a</span>
              <input type="date" value={r.hasta} max={hoyCo()} onChange={(e) => setR({ ...r, hasta: e.target.value })} aria-label="Hasta" />
            </span>
          ) : (
            <span className="fila" style={{ gap: 4, marginLeft: 'auto' }}>
              <button className="btn btn-suave" style={{ padding: '6px 12px' }} onClick={() => setAtras(atras + 1)} aria-label="Período anterior">‹</button>
              <b style={{ minWidth: 120, textAlign: 'center' }}>{nombreRango(periodo, atras, r)}</b>
              <button className="btn btn-suave" style={{ padding: '6px 12px' }} disabled={atras === 0} onClick={() => setAtras(atras - 1)} aria-label="Período siguiente">›</button>
            </span>
          )}
        </div>
        <div className="fila envolver" style={{ gap: 6 }}>
          <select value={canal} onChange={(e) => setCanal(e.target.value)} aria-label="Canal">
            <option value="">Todos los canales</option>{Object.entries(CANALES).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
          <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Categoría">
            <option value="">Todas las categorías</option>{opciones.cats.map((c) => <option key={c} value={c}>{c}</option>)}</select>
          <select value={producto} onChange={(e) => setProducto(e.target.value)} aria-label="Producto">
            <option value="">Todos los productos</option>{opciones.prods.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
        </div>
        <div className="texto-sec" style={{ fontSize: 12.5 }}>
          Sede: {sede === 'todas' ? 'todas tus sedes' : sedes.find((s) => s.id === sede)?.nombre} (se cambia en el menú). Ventas reales: no cuentan cancelados; los precios son los cobrados, antes de descuentos.
        </div>
      </div>

      {error && <div className="error">{error}</div>}
      {datos && ahora.length === 0 && <div className="aviso">No hay ventas registradas en este período con estos filtros.</div>}

      {ahora.length > 0 && <>
        <div className="cifras cuatro">
          <div><span>💵 Ingresos</span><b>{plata(totI)}</b>{varI !== null && <small className={varI < 0 ? 'txt-rojo' : 'txt-verde'}>{varI >= 0 ? '▲' : '▼'} {Math.abs(varI)} % vs. anterior</small>}</div>
          <div><span>🧾 Unidades vendidas</span><b>{num(totU)}</b></div>
          <div><span>⭐ Más vendido</span><b style={{ fontSize: 17 }}>{estrella?.nombre ?? '—'}</b><small className="texto-sec">{estrella ? `${num(estrella.u)} und.` : ''}</small></div>
          <div><span>💰 Más ingresos</span><b style={{ fontSize: 17 }}>{masIngreso?.nombre ?? '—'}</b><small className="texto-sec">{masIngreso ? `${plata(masIngreso.i)} · ${part(masIngreso)} %` : ''}</small></div>
        </div>

        <div className="tarjeta">
          <h2 style={{ marginBottom: 8 }}>💡 Lo que dicen los números</h2>
          {pocos ? <div className="aviso">Pocos registros para concluir: hay {num(totU)} {totU === 1 ? 'unidad vendida' : 'unidades vendidas'} en este período (se necesitan al menos {MIN_UNIDADES}). Prueba con un período más largo.</div>
            : conclusiones.length ? <ul className="conclusiones">{conclusiones.map((c, i) => <li key={i}>{c}</li>)}</ul>
            : <div className="texto-sec">No hay cambios importantes frente al período anterior.</div>}
        </div>

        <div className="tarjeta">
          <h2 style={{ marginBottom: 8 }}>📈 Evolución de ventas{series.length > 1 ? ' por sede' : ''}</h2>
          <Lineas etiquetas={etq.map((e) => e.texto)} series={series} formato={(n) => plata(n)} />
        </div>

        <div className="dos-columnas">
          <div className="tarjeta"><h2 style={{ marginBottom: 8 }}>⭐ Más vendidos (unidades)</h2><BarrasH datos={porU.slice(0, 8).map((p) => barraU(p))} /></div>
          <div className="tarjeta"><h2 style={{ marginBottom: 8 }}>🐢 Menos vendidos</h2>
            <BarrasH datos={[...prods].sort((a, b) => a.u - b.u).slice(0, 6).map((p) => barraU(p, COLORES[1]))} /></div>
        </div>

        <div className="tarjeta">
          <h2 style={{ marginBottom: 8 }}>💰 Productos que más ingresos dejan · participación en las ventas</h2>
          <BarrasH datos={porI.slice(0, 10).map((p) => ({ clave: p.id, nombre: p.nombre, valor: p.i, texto: `${plata(p.i)} · ${part(p)} %`, color: COLORES[2], extra: `${num(p.u)} und.` }))} />
        </div>

        <div className="dos-columnas">
          <div className="tarjeta"><h2 style={{ marginBottom: 8 }}>Por categoría (ingresos)</h2><Dona datos={porCat} formato={plata} /></div>
          <div className="tarjeta"><h2 style={{ marginBottom: 8 }}>Por canal (ingresos)</h2><Dona datos={porCanal} formato={plata} /></div>
        </div>

        {sede === 'todas' && sedesCon.length > 1 && (
          <div className="tarjeta">
            <h2 style={{ marginBottom: 8 }}>🏪 Comparación entre sedes</h2>
            <BarrasH datos={agrupar('sede_id', (id) => sedes.find((s) => s.id === id)?.nombre ?? '').map((x) => ({ ...x, texto: plata(x.valor) }))} />
            <h2 style={{ margin: '14px 0 8px', fontSize: 16 }}>Productos más vendidos, por sede (unidades)</h2>
            <BarrasSedes productos={porU.slice(0, 6).map((p) => p.nombre)} sedes={sedesCon}
              valor={(nombre, sid) => ahora.filter((f) => f.producto === nombre && f.sede_id === sid).reduce((a, f) => a + f.unidades, 0)} formato={(n) => `${num(n)} und.`} />
          </div>
        )}

        <div className="tarjeta">
          <div className="fila entre envolver" style={{ marginBottom: 8 }}>
            <h2>📋 Detalle por producto · ganancia</h2>
            <button className="enlace" onClick={() => setVerTabla(!verTabla)}>{verTabla ? 'Ocultar' : 'Ver tabla'}</button>
          </div>
          <div className="texto-sec" style={{ fontSize: 13 }}>
            La ganancia se calcula con la receta y el precio más bajo de tus proveedores. Si a un ingrediente le falta precio, no se inventa: dice cuál falta (se completa en Proveedores).
          </div>
          {verTabla && (
            <div style={{ overflowX: 'auto', marginTop: 8 }}>
              <table className="tabla-simple">
                <thead><tr><th>Producto</th><th>Categoría</th><th>Unidades</th><th>Ingresos</th><th>% ventas</th><th>vs. antes</th><th>Costo und.</th><th>Ganancia</th><th>Margen</th></tr></thead>
                <tbody>
                  {porI.map((p) => {
                    const c = costoDe(p.id); const v = pct(p.u, p.uAntes);
                    const gan = c.costo != null ? p.i - p.u * c.costo : null;
                    return (
                      <tr key={p.id}>
                        <td><b>{p.nombre}</b></td><td>{p.categoria}</td><td>{num(p.u)}</td><td>{plata(p.i)}</td><td>{part(p)} %</td>
                        <td className={v !== null && v < 0 ? 'txt-rojo' : ''}>{v === null ? '—' : `${v >= 0 ? '▲' : '▼'} ${Math.abs(v)} %`}</td>
                        {c.costo != null ? <>
                          <td>{plata(c.costo)}</td><td>{plata(gan!)}</td><td>{p.i > 0 ? `${Math.round((100 * gan!) / p.i)} %` : '—'}</td>
                        </> : <td colSpan={3} className="texto-sec" style={{ whiteSpace: 'normal', fontSize: 12.5 }}>
                          {c.sinReceta ? 'Sin receta registrada' : `Falta el precio de: ${c.faltan.slice(0, 4).join(', ')}${c.faltan.length > 4 ? '…' : ''}`}</td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="tarjeta fila entre envolver" style={{ gap: 10 }}>
          <span className="texto-sec">Para comparar estas ventas con los ingredientes que se gastaron y lo que se compró, mira el consumo de insumos.</span>
          <button className="btn btn-suave" onClick={onVerConsumo}>📦 Ver consumo de insumos</button>
        </div>
      </>}
    </div>
  );
}
