// Administración → Catálogo: tarjetas con foto, buscador y filtros, formulario por secciones con vista previa
// de la tienda, duplicar, agotado, precios de varios productos, copiar precios entre sedes, ordenar y carga por Excel.
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { rpc, sb } from '../../lib/supabase';
import { hora, plata } from '../../lib/formato';
import { Ventana } from '../../componentes/Piezas';
import { MitadMitadAdmin } from './MitadMitadAdmin';
import { guardar, q, Titulo, UBICACIONES, useAviso, useConsulta, type Sede, type SedeSel } from './comun';

const FORMATOS: Record<string, string> = { porcion: 'Porción', personal: 'Personal', unidad: 'Unidad' };
const ESTACIONES: Record<string, string> = { horno: 'Horno (cola de Caja)', rapidas: 'Comidas rápidas (tablet)', armado: 'Armado (pizzas personales)', ninguna: 'Ninguna (sale directo)' };
const corta = (e: string) => (ESTACIONES[e] ?? e).split(' (')[0];
const EMOJI: Record<string, string> = { pizza: '🍕', rapida: '🍔', bebida: '🥤' };

type Prod = { id: string; nombre: string; categoria_id: string; formato: string; estacion: string; activo: boolean; foto_url: string | null; destacado: boolean; orden: number; descripcion: string | null };
type PS = { producto_id: string; sede_id: string; precio: number; disponible: boolean; online: boolean };
type Cat = { id: string; nombre: string; tipo: string };

export function Catalogo({ sede, sedes }: { sede: SedeSel; sedes: Sede[] }) {
  const aviso = useAviso();
  const [editar, setEditar] = useState<string | 'nuevo' | null>(null);
  const [herramienta, setHerramienta] = useState<'' | 'precios' | 'copiar' | 'ordenar' | 'importar' | 'mitades'>('');
  const [buscar, setBuscar] = useState('');
  const [fCat, setFCat] = useState('');
  const [fEst, setFEst] = useState('');
  const [fSede, setFSede] = useState(sede !== 'todas' ? sede : sedes[0]?.id ?? '');
  const [fEstado, setFEstado] = useState<'' | 'activo' | 'inactivo' | 'agotado' | 'sin_tienda'>('');

  const { datos, error } = useConsulta('catalogo', async () => {
    const [cats, prods, precios] = await Promise.all([
      q<Cat[]>(sb.from('categorias').select('id, nombre, tipo').order('orden')),
      q<Prod[]>(sb.from('productos').select('id, nombre, categoria_id, formato, estacion, activo, foto_url, destacado, orden, descripcion').eq('es_mitades', false).order('orden').order('nombre')),
      q<PS[]>(sb.from('productos_sede').select('producto_id, sede_id, precio, disponible, online')),
    ]);
    return { cats, prods, precios };
  }, [], ['productos', 'productos_sede']);

  const ps = (pid: string, sid: string) => datos?.precios.find((x) => x.producto_id === pid && x.sede_id === sid);
  const lista = useMemo(() => {
    if (!datos) return [];
    const t = buscar.trim().toLowerCase();
    return datos.prods.filter((p) => {
      const x = ps(p.id, fSede);
      if (t && !p.nombre.toLowerCase().includes(t)) return false;
      if (fCat && p.categoria_id !== fCat) return false;
      if (fEst && p.estacion !== fEst) return false;
      if (fEstado === 'activo' && !p.activo) return false;
      if (fEstado === 'inactivo' && p.activo) return false;
      if (fEstado === 'agotado' && !(p.activo && x && !x.disponible)) return false;
      if (fEstado === 'sin_tienda' && !(x && !x.online)) return false;
      return true;
    });
  }, [datos, buscar, fCat, fEst, fSede, fEstado]);

  const recargar = () => window.dispatchEvent(new Event('mp:cambio'));
  async function duplicar(p: Prod) {
    try { const id = await rpc<string>('producto_duplicar', { p_id: p.id }); recargar(); aviso.ok(`✓ Se creó "${p.nombre} (copia)"`); setEditar(id); }
    catch (e) { aviso.error(e); }
  }
  async function agotar(p: Prod, x: PS) {
    try { await guardar(sb.from('productos_sede').update({ disponible: !x.disponible }).eq('producto_id', p.id).eq('sede_id', x.sede_id)); recargar(); }
    catch (e) { aviso.error(e); }
  }
  async function eliminar(p: Prod) {
    if (!confirm(`¿Eliminar "${p.nombre}"?\n\nSi ya tuvo ventas, no se borra: se DESACTIVA y su historial se conserva.`)) return;
    try {
      const r = await rpc<string>('producto_eliminar', { p_id: p.id });
      aviso.ok(r === 'eliminado' ? '✓ Producto eliminado (nunca se había vendido)' : '✓ Producto desactivado: ya tenía ventas, su historial se conserva');
      recargar();
    } catch (e) { aviso.error(e); }
  }

  const nombreSede = sedes.find((s) => s.id === fSede)?.nombre;
  const activos = datos?.prods.filter((p) => p.activo).length ?? 0;

  return (
    <div className="pila">
      <Titulo accion={<button className="btn btn-principal" onClick={() => setEditar('nuevo')}>＋ Nuevo producto</button>} sub="Todo lo que vendes: fotos, precios por sede, receta y si sale en la tienda online.">Catálogo</Titulo>
      <div className="fila envolver" style={{ gap: 8 }}>
        <button className="btn btn-suave" onClick={() => setHerramienta('precios')}>💲 Cambiar precios</button>
        <button className="btn btn-suave" onClick={() => setHerramienta('copiar')} disabled={sedes.length < 2}>⇄ Copiar precios entre sedes</button>
        <button className="btn btn-suave" onClick={() => setHerramienta('ordenar')}>↕ Ordenar la tienda</button>
        <button className="btn btn-suave" onClick={() => setHerramienta('importar')}>📥 Cargar desde Excel</button>
        <button className="btn btn-suave" onClick={() => setHerramienta('mitades')}>½ Mitad y mitad</button>
      </div>

      <div className="tarjeta pila" style={{ gap: 10 }}>
        <input className="cat-buscar" placeholder="🔍 Buscar producto…" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
        <div className="cat-filtros">
          <select value={fCat} onChange={(e) => setFCat(e.target.value)} aria-label="Categoría">
            <option value="">Todas las categorías</option>{datos?.cats.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select>
          <select value={fEst} onChange={(e) => setFEst(e.target.value)} aria-label="Estación">
            <option value="">Todas las estaciones</option>{Object.keys(ESTACIONES).map((k) => <option key={k} value={k}>{corta(k)}</option>)}</select>
          <select value={fSede} onChange={(e) => setFSede(e.target.value)} aria-label="Sede">
            {sedes.map((s) => <option key={s.id} value={s.id}>Precios de {s.nombre}</option>)}</select>
          <select value={fEstado} onChange={(e) => setFEstado(e.target.value as typeof fEstado)} aria-label="Estado">
            <option value="">Todos los estados</option><option value="activo">Activos</option><option value="inactivo">Inactivos</option>
            <option value="agotado">Agotados en {nombreSede}</option><option value="sin_tienda">Sin tienda online</option></select>
        </div>
        <div className="texto-sec" style={{ fontSize: 13.5 }}>
          <b style={{ color: 'var(--negro)' }}>{lista.length}</b> {lista.length === 1 ? 'producto' : 'productos'} en pantalla · {datos?.prods.length ?? 0} registrados · {activos} activos
        </div>
      </div>
      {herramienta === 'mitades' && <MitadMitadAdmin sedes={sedes} sedeInicial={fSede} onCerrar={() => setHerramienta('')} />}
      {aviso.vista}
      {error && <div className="error">{error}</div>}
      {datos && lista.length === 0 && <div className="texto-sec">No hay productos con esos filtros.</div>}

      {datos?.cats.map((c) => {
        const prods = lista.filter((p) => p.categoria_id === c.id);
        if (!prods.length) return null;
        return (
          <section key={c.id} className="pila" style={{ gap: 10 }}>
            <h2>{c.nombre} <span className="texto-sec" style={{ fontSize: 14 }}>· {prods.length}</span></h2>
            <div className="cat-grid">
              {prods.map((p) => {
                const x = ps(p.id, fSede);
                const vende = datos.precios.filter((y) => y.producto_id === p.id && y.disponible);
                const estado = !p.activo ? ['Inactivo', 'estado-proceso'] : x && !x.disponible ? ['Agotado', 'estado-alta'] : !x ? ['Sin precio aquí', 'estado-media'] : ['Activo', 'estado-baja'];
                return (
                  <article key={p.id} className={'cat-card' + (p.activo ? '' : ' apagado')}>
                    <button className="cat-foto" onClick={() => setEditar(p.id)} aria-label={'Editar ' + p.nombre}>
                      {p.foto_url ? <img src={p.foto_url} alt="" loading="lazy" /> : <span aria-hidden>{EMOJI[c.tipo] ?? '🍽'}</span>}
                      {p.destacado && <span className="cat-sello">★ Portada</span>}
                    </button>
                    <div className="cat-cuerpo">
                      <div className="fila entre" style={{ alignItems: 'start', gap: 8 }}>
                        <div><b className="cat-nombre">{p.nombre}</b>
                          <div className="texto-sec" style={{ fontSize: 13 }}>{c.nombre} · {FORMATOS[p.formato] ?? p.formato} · {corta(p.estacion)}</div></div>
                        <b className="cat-precio">{x ? plata(x.precio) : '—'}</b>
                      </div>
                      <div className="fila envolver" style={{ gap: 5 }}>
                        <span className={'estado ' + estado[1]}>{estado[0]}</span>
                        {x && (x.online ? <span className="estado estado-baja">🛒 En tienda</span> : <span className="estado estado-proceso">No sale en tienda</span>)}
                      </div>
                      <div className="texto-sec" style={{ fontSize: 12.5 }}>
                        {vende.length ? 'Se vende en: ' + vende.map((y) => sedes.find((s) => s.id === y.sede_id)?.nombre).filter(Boolean).join(', ') : 'No se vende en ninguna sede'}
                      </div>
                      <div className="cat-acciones">
                        <button className="btn btn-suave" onClick={() => setEditar(p.id)}>✏️ Editar</button>
                        <button className="btn btn-suave" onClick={() => duplicar(p)}>⧉ Duplicar</button>
                        {x && p.activo && <button className="btn btn-suave" onClick={() => agotar(p, x)}>{x.disponible ? '⛔ Agotado' : '✓ Hay otra vez'}</button>}
                        <button className="btn btn-suave" onClick={() => eliminar(p)} aria-label={'Eliminar ' + p.nombre}>🗑</button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        );
      })}

      {editar && datos && <EditarProducto id={editar === 'nuevo' ? null : editar} cats={datos.cats} sedes={sedes} sedeVer={fSede} onCerrar={() => { setEditar(null); recargar(); }} />}
      {herramienta === 'precios' && datos && <PreciosMasivo prods={lista} cats={datos.cats} precios={datos.precios} sedes={sedes} sedeIni={fSede} onCerrar={() => { setHerramienta(''); recargar(); }} />}
      {herramienta === 'copiar' && datos && <CopiarPrecios prods={lista} total={datos.prods.length} sedes={sedes} onCerrar={() => { setHerramienta(''); recargar(); }} />}
      {herramienta === 'ordenar' && datos && <Ordenar cats={datos.cats} prods={datos.prods} onCerrar={() => { setHerramienta(''); recargar(); }} />}
      {herramienta === 'importar' && datos && <Importar cats={datos.cats} prods={datos.prods} precios={datos.precios} sedes={sedes} onCerrar={() => { setHerramienta(''); recargar(); }} />}
    </div>
  );
}

// ───────── Piezas pequeñas ─────────
function Interruptor({ valor, onCambio, children }: { valor: boolean; onCambio: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="interruptor">
      <input type="checkbox" checked={valor} onChange={(e) => onCambio(e.target.checked)} />
      <span className="interruptor-riel" aria-hidden /><span>{children}</span>
    </label>
  );
}
function Seccion({ letra, titulo, children }: { letra: string; titulo: string; children: ReactNode }) {
  return (
    <section className="cat-seccion">
      <h3><span className="cat-letra">{letra}</span>{titulo}</h3>
      <div className="pila" style={{ gap: 10 }}>{children}</div>
    </section>
  );
}
function Chips({ sedes, valor, onCambio }: { sedes: Sede[]; valor: string[]; onCambio: (v: string[]) => void }) {
  return (
    <div className="fila envolver" style={{ gap: 6 }}>
      {sedes.map((s) => {
        const on = valor.includes(s.id);
        return <button key={s.id} className={'pastilla' + (on ? ' activa' : '')} onClick={() => onCambio(on ? valor.filter((v) => v !== s.id) : [...valor, s.id])}>{on ? '✓ ' : ''}{s.nombre}</button>;
      })}
      <button className="enlace" onClick={() => onCambio(valor.length === sedes.length ? [] : sedes.map((s) => s.id))}>{valor.length === sedes.length ? 'Ninguna' : 'Todas'}</button>
    </div>
  );
}

// ───────── Crear / editar ─────────
function EditarProducto({ id, cats, sedes, sedeVer, onCerrar }: { id: string | null; cats: Cat[]; sedes: Sede[]; sedeVer: string; onCerrar: () => void }) {
  const aviso = useAviso();
  const { datos } = useConsulta('prod-' + id, async () => {
    if (!id) return null;
    const [p, ps, rec, hist] = await Promise.all([
      q<any>(sb.from('productos').select('*').eq('id', id).single()),
      q<any[]>(sb.from('productos_sede').select('sede_id, precio, disponible, online').eq('producto_id', id)),
      q<any[]>(sb.from('recetas').select('id, version, receta_detalles(insumo_id, cantidad, ubicacion)').eq('producto_id', id).eq('vigente', true)),
      q<any[]>(sb.from('precios_historial').select('sede_id, precio_ant, precio_nuevo, creado_en, perfiles(nombre)').eq('producto_id', id).order('creado_en', { ascending: false }).limit(10)),
    ]);
    return { p, ps, rec: rec[0], hist };
  }, [id]);
  const { datos: insumos } = useConsulta('insumos-cat', () => q<any[]>(sb.from('insumos').select('id, nombre, unidad').eq('activo', true).order('nombre')), []);

  if (id && !datos) return null;
  return <FormProducto key={id ?? 'nuevo'} id={id} datos={datos} cats={cats} sedes={sedes} sedeVer={sedeVer} insumos={insumos ?? []} aviso={aviso} onCerrar={onCerrar} />;
}

function FormProducto({ id, datos, cats, sedes, sedeVer, insumos, aviso, onCerrar }: any) {
  const p = datos?.p;
  const [f, setF] = useState({
    nombre: p?.nombre ?? '', categoria_id: p?.categoria_id ?? cats[0]?.id, formato: p?.formato ?? 'unidad',
    estacion: p?.estacion ?? 'rapidas', foto_url: p?.foto_url ?? '', activo: p?.activo ?? true,
    descripcion: p?.descripcion ?? '', destacado: p?.destacado ?? false,
  });
  const [precios, setPrecios] = useState<Record<string, { precio: string; disponible: boolean; online: boolean }>>(() =>
    Object.fromEntries(sedes.map((s: Sede) => {
      const x = datos?.ps.find((y: any) => y.sede_id === s.id);
      return [s.id, { precio: x ? String(Number(x.precio)) : '', disponible: x ? x.disponible : true, online: x ? x.online : true }];
    })));
  const [receta, setReceta] = useState<{ insumo_id: string; cantidad: string; ubicacion: string }[]>(
    () => datos?.rec?.receta_detalles?.map((d: any) => ({ insumo_id: d.insumo_id, cantidad: String(Number(d.cantidad)), ubicacion: d.ubicacion })) ?? []);
  const recetaOriginal = JSON.stringify(datos?.rec?.receta_detalles?.map((d: any) => [d.insumo_id, Number(d.cantidad), d.ubicacion]) ?? []);
  const [sedePrev, setSedePrev] = useState<string>(sedeVer || sedes[0]?.id);
  const [guardando, setGuardando] = useState(false);
  const cambiarPrecio = (sid: string, c: Partial<{ precio: string; disponible: boolean; online: boolean }>) => setPrecios((x) => ({ ...x, [sid]: { ...x[sid], ...c } }));
  const conPrecio = (sedes as Sede[]).filter((s) => precios[s.id]?.precio !== '');
  const onlineTodas = conPrecio.length > 0 && conPrecio.every((s) => precios[s.id].online);

  const [subiendo, setSubiendo] = useState(false);
  async function subirFoto(archivo: File) {
    setSubiendo(true);
    try {
      // La foto se achica antes de subirla (máx. 900 px, WebP): carga rápido en el celular del cliente
      const liviana = await achicarFoto(archivo).catch(() => null);
      const subir = liviana ?? archivo;
      const ext = liviana ? 'webp' : (archivo.name.split('.').pop() || 'jpg').toLowerCase();
      const ruta = `${crypto.randomUUID()}.${ext}`;
      const { error } = await sb.storage.from('productos').upload(ruta, subir, { contentType: liviana ? 'image/webp' : archivo.type, upsert: false, cacheControl: '31536000' });
      if (error) throw new Error('No se pudo subir la foto: ' + error.message);
      setF((x) => ({ ...x, foto_url: sb.storage.from('productos').getPublicUrl(ruta).data.publicUrl }));
    } catch (e) { aviso.error(e); } finally { setSubiendo(false); }
  }

  async function guardarTodo() {
    if (guardando) return;   // doble toque: no duplica
    setGuardando(true);
    try {
      let pid = id;
      const fila = { ...f, nombre: f.nombre.trim(), foto_url: f.foto_url.trim() || null, descripcion: f.descripcion.trim() || null };
      if (id) await guardar(sb.from('productos').update(fila).eq('id', id));
      else {
        const { data, error } = await sb.from('productos').insert(fila).select('id').single();
        if (error) throw new Error(/duplicate/.test(error.message) ? 'Ya existe un producto con ese nombre en esa categoría' : error.message);
        pid = data.id;
      }
      for (const s of sedes as Sede[]) {
        const v = precios[s.id]; if (!v || v.precio === '') continue;
        const antes = datos?.ps.find((y: any) => y.sede_id === s.id);
        if (!antes) await guardar(sb.from('productos_sede').insert({ producto_id: pid, sede_id: s.id, precio: Number(v.precio), disponible: v.disponible, online: v.online }));
        else if (Number(antes.precio) !== Number(v.precio) || antes.disponible !== v.disponible || antes.online !== v.online)
          await guardar(sb.from('productos_sede').update({ precio: Number(v.precio), disponible: v.disponible, online: v.online }).eq('producto_id', pid).eq('sede_id', s.id));
      }
      const nueva = receta.filter((r) => r.insumo_id && Number(r.cantidad) > 0);
      if (JSON.stringify(nueva.map((r) => [r.insumo_id, Number(r.cantidad), r.ubicacion])) !== recetaOriginal && nueva.length)
        await rpc('guardar_receta', { p_producto: pid, p_detalles: nueva.map((r) => ({ ...r, cantidad: Number(r.cantidad) })) });
      window.dispatchEvent(new Event('mp:cambio'));
      onCerrar();
    } catch (e) { aviso.error(e); setGuardando(false); }
  }

  const ubicacionPorDefecto = f.estacion === 'horno' || f.estacion === 'armado' ? 'armado' : f.estacion === 'rapidas' ? 'nevera_rapidas' : 'bodega';
  const cat = cats.find((c: Cat) => c.id === f.categoria_id);
  const vp = precios[sedePrev];

  return (
    <Ventana titulo={id ? `Editar · ${p.nombre}` : 'Nuevo producto'} onCerrar={onCerrar} ancho={1060}>
      <div className="cat-form">
        <div className="pila" style={{ gap: 14 }}>
          <Seccion letra="A" titulo="Información básica">
            <div className="fila envolver" style={{ gap: 10 }}>
              <div className="campo" style={{ flex: 2, minWidth: 200 }}><label>Nombre del producto</label><input value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} placeholder="Ej: Pizza Hawaiana" /></div>
              <div className="campo" style={{ flex: 1, minWidth: 140 }}><label>Categoría</label>
                <select value={f.categoria_id} onChange={(e) => setF({ ...f, categoria_id: e.target.value })}>{cats.map((c: Cat) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></div>
              <div className="campo" style={{ flex: 1, minWidth: 120 }}><label>Formato de venta</label>
                <select value={f.formato} onChange={(e) => setF({ ...f, formato: e.target.value })}>{Object.entries(FORMATOS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></div>
            </div>
            <div className="campo"><label>Descripción (la ve el cliente en la tienda)</label>
              <textarea rows={2} placeholder="Ingredientes, ej. queso mozzarella, piña y jamón" value={f.descripcion} onChange={(e) => setF({ ...f, descripcion: e.target.value })} /></div>
          </Seccion>

          <Seccion letra="B" titulo="Fotografía">
            <div className="fila envolver" style={{ gap: 12, alignItems: 'center' }}>
              <div className="cat-foto-prev">{f.foto_url ? <img src={f.foto_url} alt="" /> : <span aria-hidden>{EMOJI[cat?.tipo] ?? '🍽'}</span>}</div>
              <div className="pila" style={{ gap: 8 }}>
                <div className="fila envolver" style={{ gap: 8 }}>
                  <label className="btn btn-principal">{subiendo ? 'Subiendo…' : f.foto_url ? '📷 Cambiar foto' : '📷 Subir foto'}
                    <input type="file" accept="image/*" hidden disabled={subiendo} onChange={(e) => { const a = e.target.files?.[0]; e.target.value = ''; if (a) subirFoto(a); }} /></label>
                  {f.foto_url && <button className="btn btn-suave" onClick={() => setF({ ...f, foto_url: '' })}>Quitar foto</button>}
                </div>
                <div className="texto-sec" style={{ fontSize: 12.5 }}>Se achica sola para que cargue rápido en el celular del cliente.</div>
              </div>
            </div>
            <details><summary className="texto-sec" style={{ cursor: 'pointer', fontSize: 13 }}>Pegar el enlace de una foto</summary>
              <input placeholder="https://…" value={f.foto_url} onChange={(e) => setF({ ...f, foto_url: e.target.value })} style={{ marginTop: 6, width: '100%' }} /></details>
          </Seccion>

          <Seccion letra="C" titulo="Preparación">
            <div className="campo"><label>Estación que lo prepara</label>
              <select value={f.estacion} onChange={(e) => setF({ ...f, estacion: e.target.value })}>{Object.entries(ESTACIONES).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></div>
          </Seccion>

          <Seccion letra="D" titulo="Visibilidad">
            <Interruptor valor={f.activo} onCambio={(v) => setF({ ...f, activo: v })}>Producto activo <span className="texto-sec">· si lo apagas no sale en ningún pedido</span></Interruptor>
            <Interruptor valor={f.destacado} onCambio={(v) => setF({ ...f, destacado: v })}>★ Portada giratoria de la tienda online</Interruptor>
            <Interruptor valor={onlineTodas} onCambio={(v) => conPrecio.forEach((s) => cambiarPrecio(s.id, { online: v }))}>
              🛒 En la tienda online en todas las sedes <span className="texto-sec">· también se puede por sede abajo</span></Interruptor>
          </Seccion>

          <Seccion letra="E" titulo="Precios y sedes">
            <div className="cat-tabla-sedes">
              <div className="cat-tabla-cab"><span>Sede</span><span>Precio</span><span>Se vende aquí</span><span>Tienda online</span></div>
              {(sedes as Sede[]).map((s) => (
                <div key={s.id} className="cat-tabla-fila">
                  <b>{s.nombre}</b>
                  <input className="entrada" inputMode="numeric" placeholder="$0" value={precios[s.id]?.precio ?? ''}
                    onChange={(e) => cambiarPrecio(s.id, { precio: e.target.value.replace(/\D/g, '') })} aria-label={'Precio en ' + s.nombre} />
                  <Interruptor valor={precios[s.id]?.disponible ?? true} onCambio={(v) => cambiarPrecio(s.id, { disponible: v })}><span className="solo-celu">Se vende aquí</span></Interruptor>
                  <Interruptor valor={precios[s.id]?.online ?? true} onCambio={(v) => cambiarPrecio(s.id, { online: v })}><span className="solo-celu">Tienda online</span></Interruptor>
                </div>
              ))}
            </div>
            {(sedes as Sede[]).length > 1 && conPrecio.length > 0 && (
              <button className="enlace" style={{ justifySelf: 'start' }} onClick={() => {
                const base = precios[conPrecio[0].id];
                (sedes as Sede[]).forEach((s) => cambiarPrecio(s.id, { precio: base.precio }));
              }}>Usar el precio de {conPrecio[0].nombre} en todas las sedes</button>
            )}
            <div className="texto-sec" style={{ fontSize: 12.5 }}>Deja el precio vacío si esa sede no maneja el producto. Las ventas ya hechas conservan su precio.</div>
          </Seccion>

          <Seccion letra="F" titulo="Receta e inventario">
            <div className="texto-sec" style={{ fontSize: 13 }}>Qué gasta cada unidad vendida. Se descuenta sola del inventario.</div>
            <BuscadorReceta receta={receta} setReceta={setReceta} insumos={insumos} ubicacionPorDefecto={ubicacionPorDefecto} />
            {datos?.rec && <div className="texto-sec" style={{ fontSize: 12.5 }}>Receta versión {datos.rec.version}. Si la cambias se guarda como versión nueva; las ventas anteriores conservan la suya.</div>}
          </Seccion>

          {aviso.vista}
          <div className="fila envolver" style={{ gap: 8 }}>
            <button className="btn btn-principal btn-grande" style={{ flex: 2 }} disabled={!f.nombre.trim() || guardando} onClick={guardarTodo}>{guardando ? 'Guardando…' : id ? 'Guardar cambios' : 'Crear producto'}</button>
            <button className="btn btn-suave" style={{ flex: 1 }} onClick={onCerrar}>Cancelar</button>
          </div>
          {id && <button className="btn btn-negro btn-ancho" onClick={async () => {
            if (!confirm(`¿Eliminar "${f.nombre}"?\n\nSi ya tuvo ventas, no se borra: se DESACTIVA para que no salga en pedidos nuevos, y sus ventas, recetas y precios viejos se conservan.`)) return;
            try {
              const r = await rpc<string>('producto_eliminar', { p_id: id });
              alert(r === 'eliminado' ? '✓ Producto eliminado (nunca se había vendido)' : '✓ Producto desactivado: ya tenía ventas, su historial se conserva');
              onCerrar();
            } catch (e) { aviso.error(e); }
          }}>Eliminar producto</button>}

          {datos?.hist?.length > 0 && <details>
            <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Historial de precios</summary>
            {datos.hist.map((h: any, i: number) => (
              <div key={i} className="texto-sec linea" style={{ fontSize: 13 }}>
                {new Date(h.creado_en).toLocaleDateString('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'short' })} {hora(h.creado_en)} ·
                {' '}{(sedes as Sede[]).find((s) => s.id === h.sede_id)?.nombre}: {h.precio_ant != null ? `${plata(h.precio_ant)} → ` : ''}{plata(h.precio_nuevo)}{h.perfiles ? ` · ${h.perfiles.nombre}` : ''}
              </div>
            ))}
          </details>}
        </div>

        {/* Vista previa: así lo ve el cliente en la tienda */}
        <aside className="cat-vista">
          <div className="fila entre" style={{ gap: 6 }}>
            <b style={{ fontSize: 13.5 }}>👀 Así lo ve el cliente</b>
            <select value={sedePrev} onChange={(e) => setSedePrev(e.target.value)} aria-label="Sede de la vista previa" style={{ fontSize: 13 }}>
              {(sedes as Sede[]).map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select>
          </div>
          <div className="cat-vista-card">
            <div className="cat-vista-foto">
              {f.foto_url ? <img src={f.foto_url} alt="" /> : <span aria-hidden>{EMOJI[cat?.tipo] ?? '🍽'}</span>}
              {f.destacado && <span className="cat-sello">★ Destacado</span>}
            </div>
            <div className="pila" style={{ gap: 4, padding: 14 }}>
              <span className="texto-sec" style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase' }}>{cat?.nombre}</span>
              <b style={{ fontFamily: 'Montserrat, sans-serif', fontSize: 18 }}>{f.nombre.trim() || 'Nombre del producto'}</b>
              <span className="texto-sec" style={{ fontSize: 13.5 }}>{f.descripcion.trim() || 'Aquí sale la descripción.'}</span>
              <div className="fila entre" style={{ marginTop: 8 }}>
                <b style={{ fontSize: 20 }}>{vp?.precio ? plata(Number(vp.precio)) : '$ —'}</b>
                <button className="btn btn-principal" disabled>＋ Agregar al carrito</button>
              </div>
            </div>
          </div>
          {(!f.activo || !vp?.precio || !vp.disponible || !vp.online) && (
            <div className="estado estado-alta" style={{ whiteSpace: 'normal' }}>
              No sale en la tienda de esta sede: {!f.activo ? 'el producto está inactivo' : !vp?.precio ? 'no tiene precio aquí' : !vp.disponible ? 'no se vende aquí' : 'la tienda online está apagada'}.
            </div>
          )}
        </aside>
      </div>
    </Ventana>
  );
}

// ───────── Cambiar precios de varios productos ─────────
function PreciosMasivo({ prods, cats, precios, sedes, sedeIni, onCerrar }: { prods: Prod[]; cats: Cat[]; precios: PS[]; sedes: Sede[]; sedeIni: string; onCerrar: () => void }) {
  const aviso = useAviso();
  const [sel, setSel] = useState<string[]>(prods.map((p) => p.id));
  const [sedesSel, setSedesSel] = useState<string[]>([sedeIni]);
  const [modo, setModo] = useState<'porcentaje' | 'valor' | 'fijo'>('porcentaje');
  const [valor, setValor] = useState('');
  const [enviando, setEnviando] = useState(false);
  const v = Number(valor.replace(',', '.'));
  const nuevo = (precio: number) => Math.max(0, Math.round((modo === 'fijo' ? v : modo === 'porcentaje' ? precio * (1 + v / 100) : precio + v) / 100) * 100);
  const afectados = precios.filter((x) => sel.includes(x.producto_id) && sedesSel.includes(x.sede_id));
  async function aplicar() {
    if (!confirm(`¿Cambiar ${afectados.length} precios?`)) return;
    setEnviando(true);
    try { const n = await rpc<number>('precios_masivo', { p_productos: sel, p_sedes: sedesSel, p_modo: modo, p_valor: v }); alert(`✓ ${n} precios cambiados`); onCerrar(); }
    catch (e) { aviso.error(e); setEnviando(false); }
  }
  return (
    <Ventana titulo="💲 Cambiar precios de varios productos" onCerrar={onCerrar} ancho={720}>
      <div className="pila">
        <div className="campo"><label>En qué sedes</label><Chips sedes={sedes} valor={sedesSel} onCambio={setSedesSel} /></div>
        <div className="fila envolver" style={{ gap: 6 }}>
          {([['porcentaje', 'Subir/bajar %'], ['valor', 'Subir/bajar $'], ['fijo', 'Poner un precio']] as const).map(([k, n]) =>
            <button key={k} className={'pastilla' + (modo === k ? ' activa' : '')} onClick={() => setModo(k)}>{n}</button>)}
        </div>
        <div className="campo"><label>{modo === 'porcentaje' ? 'Porcentaje (usa - para bajar, ej: -5)' : modo === 'valor' ? 'Pesos (usa - para bajar, ej: -1000)' : 'Precio nuevo'}</label>
          <input inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value.replace(/[^\d.,-]/g, ''))} placeholder={modo === 'porcentaje' ? '10' : '1000'} /></div>
        <div className="fila entre"><b>Productos ({sel.length})</b>
          <button className="enlace" onClick={() => setSel(sel.length === prods.length ? [] : prods.map((p) => p.id))}>{sel.length === prods.length ? 'Ninguno' : 'Todos'}</button></div>
        <div className="texto-sec" style={{ fontSize: 12.5, marginTop: -8 }}>Salen los productos que dejaste filtrados en el catálogo.</div>
        <div className="cat-lista-scroll">
          {prods.map((p) => {
            const x = precios.find((y) => y.producto_id === p.id && y.sede_id === sedesSel[0]);
            return (
              <label key={p.id} className="fila entre linea" style={{ gap: 8, cursor: 'pointer' }}>
                <span className="fila" style={{ gap: 8 }}><input type="checkbox" checked={sel.includes(p.id)} onChange={(e) => setSel(e.target.checked ? [...sel, p.id] : sel.filter((i) => i !== p.id))} />
                  {p.nombre} <span className="texto-sec" style={{ fontSize: 12 }}>· {cats.find((c) => c.id === p.categoria_id)?.nombre}</span></span>
                <span>{x ? <>{plata(x.precio)}{valor !== '' && !isNaN(v) && sel.includes(p.id) && <b> → {plata(nuevo(Number(x.precio)))}</b>}</> : <span className="texto-sec">—</span>}</span>
              </label>
            );
          })}
        </div>
        <div className="texto-sec" style={{ fontSize: 12.5 }}>Se redondea a $100. Cada cambio queda en el historial de precios.</div>
        {aviso.vista}
        <button className="btn btn-principal btn-ancho" disabled={enviando || !afectados.length || valor === '' || isNaN(v)} onClick={aplicar}>
          {enviando ? 'Cambiando…' : `Cambiar ${afectados.length} precios`}</button>
      </div>
    </Ventana>
  );
}

// ───────── Copiar precios entre sedes ─────────
function CopiarPrecios({ prods, total, sedes, onCerrar }: { prods: Prod[]; total: number; sedes: Sede[]; onCerrar: () => void }) {
  const aviso = useAviso();
  const [origen, setOrigen] = useState(sedes[0]?.id ?? '');
  const [destinos, setDestinos] = useState<string[]>(sedes.slice(1).map((s) => s.id));
  const [soloFiltrados, setSoloFiltrados] = useState(prods.length < total);
  const [enviando, setEnviando] = useState(false);
  async function copiar() {
    const n1 = sedes.find((s) => s.id === origen)?.nombre;
    if (!confirm(`¿Copiar los precios de ${n1} a ${destinos.length} sede(s)? Se reemplazan los precios que ya tengan.`)) return;
    setEnviando(true);
    try {
      const n = await rpc<number>('precios_copiar', { p_origen: origen, p_destinos: destinos.filter((d) => d !== origen), p_productos: soloFiltrados ? prods.map((p) => p.id) : null });
      alert(`✓ ${n} precios copiados`); onCerrar();
    } catch (e) { aviso.error(e); setEnviando(false); }
  }
  return (
    <Ventana titulo="⇄ Copiar precios entre sedes" onCerrar={onCerrar}>
      <div className="pila">
        <div className="campo"><label>Copiar los precios de</label>
          <select value={origen} onChange={(e) => { setOrigen(e.target.value); setDestinos(destinos.filter((d) => d !== e.target.value)); }}>
            {sedes.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select></div>
        <div className="campo"><label>A estas sedes</label><Chips sedes={sedes.filter((s) => s.id !== origen)} valor={destinos} onCambio={setDestinos} /></div>
        <Interruptor valor={soloFiltrados} onCambio={setSoloFiltrados}>Solo los {prods.length} productos filtrados {soloFiltrados ? '' : `(si no, los ${total})`}</Interruptor>
        <div className="texto-sec" style={{ fontSize: 12.5 }}>Si una sede no tenía el producto, se le crea con el mismo precio. El historial de precios se guarda.</div>
        {aviso.vista}
        <button className="btn btn-principal btn-ancho" disabled={enviando || !destinos.length} onClick={copiar}>{enviando ? 'Copiando…' : 'Copiar precios'}</button>
      </div>
    </Ventana>
  );
}

// ───────── Ordenar como sale en la tienda ─────────
function Ordenar({ cats, prods, onCerrar }: { cats: Cat[]; prods: Prod[]; onCerrar: () => void }) {
  const aviso = useAviso();
  const [orden, setOrden] = useState<Record<string, Prod[]>>(() =>
    Object.fromEntries(cats.map((c) => [c.id, prods.filter((p) => p.categoria_id === c.id && p.activo)])));
  const [enviando, setEnviando] = useState(false);
  const mover = (cid: string, i: number, d: number) => setOrden((o) => {
    const l = [...o[cid]]; const j = i + d; if (j < 0 || j >= l.length) return o;
    [l[i], l[j]] = [l[j], l[i]]; return { ...o, [cid]: l };
  });
  async function guardarOrden() {
    setEnviando(true);
    try { await rpc('productos_ordenar', { p_ids: cats.flatMap((c) => orden[c.id].map((p) => p.id)) }); aviso.ok('✓ Orden guardado'); setTimeout(onCerrar, 700); }
    catch (e) { aviso.error(e); setEnviando(false); }
  }
  return (
    <Ventana titulo="↕ Ordenar como sale en la tienda" onCerrar={onCerrar} ancho={620}>
      <div className="pila">
        <div className="texto-sec">Usa las flechas. Arriba = sale primero en la página web. Las categorías salen en su orden de siempre.</div>
        {cats.map((c) => orden[c.id]?.length ? (
          <div key={c.id} className="tarjeta" style={{ padding: 12 }}>
            <b>{c.nombre}</b>
            {orden[c.id].map((p, i) => (
              <div key={p.id} className="fila entre linea" style={{ gap: 8 }}>
                <span className="fila" style={{ gap: 10 }}><span className="cat-letra">{i + 1}</span>{p.nombre}{p.destacado && <span className="texto-sec"> ★</span>}</span>
                <span className="fila" style={{ gap: 4 }}>
                  <button className="btn btn-suave" style={{ padding: '4px 10px' }} disabled={i === 0} onClick={() => mover(c.id, i, -1)} aria-label="Subir">↑</button>
                  <button className="btn btn-suave" style={{ padding: '4px 10px' }} disabled={i === orden[c.id].length - 1} onClick={() => mover(c.id, i, 1)} aria-label="Bajar">↓</button>
                </span>
              </div>
            ))}
          </div>
        ) : null)}
        {aviso.vista}
        <button className="btn btn-principal btn-ancho" disabled={enviando} onClick={guardarOrden}>{enviando ? 'Guardando…' : 'Guardar orden'}</button>
      </div>
    </Ventana>
  );
}

// ───────── Carga masiva (Excel → CSV) ─────────
const COLS = ['nombre', 'categoria', 'formato', 'estacion', 'descripcion', 'tienda_online'];
function Importar({ cats, prods, precios, sedes, onCerrar }: { cats: Cat[]; prods: Prod[]; precios: PS[]; sedes: Sede[]; onCerrar: () => void }) {
  const aviso = useAviso();
  const [filas, setFilas] = useState<any[] | null>(null);
  const [vista, setVista] = useState<{ fila: number; nombre: string; accion: string; detalle: string | null }[] | null>(null);
  const [enviando, setEnviando] = useState(false);

  function descargar(conProductos: boolean) {
    const cab = [...COLS, ...sedes.map((s) => 'Precio ' + s.nombre)];
    const cuerpo = conProductos ? prods.map((p) => [p.nombre, cats.find((c) => c.id === p.categoria_id)?.nombre ?? '', FORMATOS[p.formato] ?? p.formato,
      corta(p.estacion), p.descripcion ?? '', precios.some((x) => x.producto_id === p.id && x.online) ? 'si' : 'no',
      ...sedes.map((s) => { const x = precios.find((y) => y.producto_id === p.id && y.sede_id === s.id); return x ? String(Number(x.precio)) : ''; })])
      : [['Pizza Hawaiana', cats[0]?.nombre ?? 'Pizzas', 'Porción', 'Horno', 'Queso, piña y jamón', 'si', ...sedes.map(() => '7000')]];
    const csv = '﻿' + [cab, ...cuerpo].map((f) => f.map((v) => /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v).join(';')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = conProductos ? 'catalogo-max-pizza.csv' : 'plantilla-productos.csv';
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  async function leer(archivo: File) {
    aviso.limpiar(); setVista(null);
    try {
      if (/\.xlsx?$/i.test(archivo.name)) throw new Error('En Excel usa "Guardar como" → "CSV UTF-8 (delimitado por comas)" y sube ese archivo.');
      const t = (await archivo.text()).replace(/^﻿/, '');
      const sep = (t.split('\n')[0].match(/;/g)?.length ?? 0) >= (t.split('\n')[0].match(/,/g)?.length ?? 0) ? ';' : ',';
      const tabla = parsearCSV(t, sep).filter((f) => f.some((v) => v.trim()));
      const cab = tabla[0].map((h) => h.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''));
      const idx = (n: string) => cab.indexOf(n);
      if (idx('nombre') < 0 || idx('categoria') < 0) throw new Error('El archivo debe tener las columnas "nombre" y "categoria". Descarga la plantilla.');
      const colSedes = cab.map((h, i) => [h, i] as const).filter(([h]) => h.startsWith('precio '));
      const datos = tabla.slice(1).map((f) => {
        const on = (f[idx('tienda_online')] ?? '').trim().toLowerCase();
        return {
          nombre: f[idx('nombre')], categoria: f[idx('categoria')], formato: f[idx('formato')] ?? '', estacion: f[idx('estacion')] ?? '',
          descripcion: f[idx('descripcion')] ?? '', online: on === '' ? null : /^(s|si|sí|1|x|true)$/.test(on),
          precios: Object.fromEntries(colSedes.map(([h, i]) => [tabla[0][i].trim().replace(/^precio\s+/i, ''), (f[i] ?? '').replace(/[^\d]/g, '')])),
        };
      });
      if (!datos.length) throw new Error('El archivo no tiene productos');
      setFilas(datos);
      setVista(await rpc('productos_importar', { p_filas: datos, p_aplicar: false }));
    } catch (e) { aviso.error(e); }
  }
  async function aplicar() {
    setEnviando(true);
    try { await rpc('productos_importar', { p_filas: filas, p_aplicar: true }); alert('✓ Productos cargados'); onCerrar(); }
    catch (e) { aviso.error(e); setEnviando(false); }
  }
  const cuenta = (a: string) => vista?.filter((x) => x.accion === a).length ?? 0;

  return (
    <Ventana titulo="📥 Cargar productos desde Excel" onCerrar={onCerrar} ancho={760}>
      <div className="pila">
        <ol className="texto-sec" style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 4 }}>
          <li>Descarga la plantilla (o tu catálogo actual) y ábrela en Excel.</li>
          <li>Llena una fila por producto. Una columna de precio por sede. Deja vacío el precio de una sede que no lo venda.</li>
          <li>Guárdala como <b>CSV UTF-8</b> y súbela aquí. Antes de guardar te muestro qué se crea y qué se actualiza.</li>
        </ol>
        <div className="fila envolver" style={{ gap: 8 }}>
          <button className="btn btn-suave" onClick={() => descargar(false)}>⬇ Plantilla vacía</button>
          <button className="btn btn-suave" onClick={() => descargar(true)}>⬇ Mi catálogo actual</button>
          <label className="btn btn-principal">📂 Subir archivo
            <input type="file" accept=".csv,text/csv,.txt,.xlsx,.xls" hidden onChange={(e) => { const a = e.target.files?.[0]; e.target.value = ''; if (a) leer(a); }} /></label>
        </div>
        <div className="texto-sec" style={{ fontSize: 12.5 }}>Si el producto ya existe (mismo nombre y categoría) se actualiza: nunca se duplica. Las recetas y las fotos se manejan en cada producto.</div>
        {aviso.vista}
        {vista && <>
          <div className="fila envolver" style={{ gap: 6 }}>
            <span className="estado estado-baja">＋ {cuenta('crear')} nuevos</span>
            <span className="estado estado-media">✎ {cuenta('actualizar')} se actualizan</span>
            {cuenta('error') > 0 && <span className="estado estado-alta">✕ {cuenta('error')} con error (no se cargan)</span>}
          </div>
          <div className="cat-lista-scroll">
            <table className="tabla-simple"><tbody>
              {vista.map((x) => (
                <tr key={x.fila}><td className="texto-sec">{x.fila}</td><td><b>{x.nombre || '—'}</b></td>
                  <td>{x.accion === 'crear' ? <span className="estado estado-baja">Nuevo</span> : x.accion === 'actualizar' ? <span className="estado estado-media">Actualiza</span> : <span className="estado estado-alta">Error</span>}</td>
                  <td className="texto-sec" style={{ fontSize: 12.5 }}>{x.detalle}</td></tr>
              ))}
            </tbody></table>
          </div>
          <button className="btn btn-principal btn-ancho" disabled={enviando || cuenta('crear') + cuenta('actualizar') === 0} onClick={aplicar}>
            {enviando ? 'Cargando…' : `Cargar ${cuenta('crear') + cuenta('actualizar')} productos`}</button>
        </>}
      </div>
    </Ventana>
  );
}

/** CSV con comillas ("a;b", comillas dobles "") y saltos de línea dentro de comillas. */
function parsearCSV(t: string, sep: string): string[][] {
  const filas: string[][] = []; let f: string[] = []; let v = ''; let com = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (com) { if (c === '"' && t[i + 1] === '"') { v += '"'; i++; } else if (c === '"') com = false; else v += c; }
    else if (c === '"') com = true;
    else if (c === sep) { f.push(v); v = ''; }
    else if (c === '\n') { f.push(v.replace(/\r$/, '')); filas.push(f); f = []; v = ''; }
    else v += c;
  }
  if (v || f.length) { f.push(v.replace(/\r$/, '')); filas.push(f); }
  return filas;
}

/** Reduce la foto a máx. 900 px por lado y la guarda en WebP (una foto de celular pasa de ~4 MB a ~100 KB). */
async function achicarFoto(archivo: File, lado = 900, calidad = 0.82): Promise<Blob> {
  const img = await createImageBitmap(archivo);
  const k = Math.min(1, lado / Math.max(img.width, img.height));
  const lienzo = document.createElement('canvas');
  lienzo.width = Math.round(img.width * k); lienzo.height = Math.round(img.height * k);
  lienzo.getContext('2d')!.drawImage(img, 0, 0, lienzo.width, lienzo.height);
  const blob = await new Promise<Blob | null>((ok) => lienzo.toBlob(ok, 'image/webp', calidad));
  if (!blob || blob.size >= archivo.size) throw new Error('sin ganancia');
  return blob;
}

// ───────── Receta: ingredientes con buscador (escribe, toca y queda agregado) ─────────
const UNIDAD_RECETA: Record<string, string> = { g: 'gramos', ml: 'ml', und: 'und', porcion: 'porciones', torta: 'tortas' };
const sinTildes = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

function BuscadorReceta({ receta, setReceta, insumos, ubicacionPorDefecto }: {
  receta: { insumo_id: string; cantidad: string; ubicacion: string }[]; setReceta: (r: any[]) => void; insumos: any[]; ubicacionPorDefecto: string }) {
  const [texto, setTexto] = useState('');
  const [creados, setCreados] = useState<any[]>([]);
  const [nuevo, setNuevo] = useState<{ unidad: string; categoria: string } | null>(null);
  const [error, setError] = useState('');
  const todos = [...insumos, ...creados.filter((c) => !insumos.some((x) => x.id === c.id))];
  const yaEsta = (id: string) => receta.some((r) => r.insumo_id === id);
  const palabras = sinTildes(texto.trim()).split(/\s+/).filter(Boolean);
  const resultados = palabras.length ? todos
    .map((x) => { const n = sinTildes(x.nombre); return { x, puntos: n.startsWith(palabras[0]) ? 2 : palabras.every((w) => n.includes(w)) ? 1 : palabras.some((w) => w.length > 2 && n.includes(w)) ? 0.5 : 0 }; })
    .filter((r) => r.puntos > 0).sort((a, b) => b.puntos - a.puntos || a.x.nombre.localeCompare(b.x.nombre)).slice(0, 8).map((r) => r.x) : [];
  const exacto = todos.some((x) => sinTildes(x.nombre) === sinTildes(texto.trim()));
  const entrada = useRef<HTMLInputElement>(null);
  const agregar = (id: string) => {
    if (yaEsta(id)) return;
    setReceta([...receta, { insumo_id: id, cantidad: '', ubicacion: ubicacionPorDefecto }]);
    setTexto(''); setNuevo(null); entrada.current?.focus();
  };
  const cambiar = (i: number, c: any) => { const n = [...receta]; n[i] = { ...n[i], ...c }; setReceta(n); };
  const crear = async () => {
    try {
      setError('');
      const nombre = texto.trim();
      const codigo = sinTildes(nombre).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
      const { data, error: e } = await sb.from('insumos').insert({ nombre, codigo, unidad: nuevo!.unidad, categoria: nuevo!.categoria }).select('id, nombre, unidad').single();
      if (e) throw new Error(/permission|policy|row-level/i.test(e.message) ? 'No tienes permiso para crear ingredientes' : /duplicate|unique/i.test(e.message) ? 'Ya existe un ingrediente con ese nombre' : e.message);
      setCreados([...creados, data]); agregar(data.id);
    } catch (x) { setError((x as Error).message); }
  };
  return (
    <div className="pila" style={{ gap: 8 }}>
      {receta.filter((r) => r.insumo_id).length === 0 && <div className="texto-sec">Todavía no tiene ingredientes. Búscalos abajo.</div>}
      {receta.map((r, i) => {
        if (!r.insumo_id) return null;
        const ins = todos.find((x) => x.id === r.insumo_id);
        return (
          <div key={r.insumo_id} className="fila envolver" style={{ gap: 6, alignItems: 'center' }}>
            <b style={{ flex: 2, minWidth: 140 }}>{ins?.nombre ?? 'Ingrediente'}</b>
            <input className="entrada" style={{ width: 90 }} inputMode="decimal" placeholder="0" value={r.cantidad} autoFocus={r.cantidad === ''}
              onChange={(e) => cambiar(i, { cantidad: e.target.value.replace(',', '.').replace(/[^\d.]/g, '') })} aria-label={'Cantidad de ' + (ins?.nombre ?? '')} />
            <span className="texto-sec" style={{ width: 70 }}>{UNIDAD_RECETA[ins?.unidad] ?? ins?.unidad}</span>
            <select value={r.ubicacion} onChange={(e) => cambiar(i, { ubicacion: e.target.value })}>
              {Object.entries(UBICACIONES).map(([k, n]) => <option key={k} value={k}>desde {n}</option>)}</select>
            <button className="enlace" onClick={() => setReceta(receta.filter((_, j) => j !== i))} aria-label={'Quitar ' + (ins?.nombre ?? '')}>✕</button>
          </div>
        );
      })}
      <input ref={entrada} className="entrada" placeholder="🔍 Agregar ingrediente: escribe, ej. queso" value={texto} onChange={(e) => { setTexto(e.target.value); setNuevo(null); setError(''); }} />
      {resultados.length > 0 && (
        <div className="fila envolver" style={{ gap: 6 }}>
          {resultados.map((x) => (
            <button key={x.id} type="button" className={'pastilla' + (yaEsta(x.id) ? ' activa' : '')} disabled={yaEsta(x.id)} onClick={() => agregar(x.id)}
              style={{ padding: '7px 12px', fontSize: 14 }}>{yaEsta(x.id) ? '✓ ' : '＋ '}{x.nombre} <span className="texto-sec">({UNIDAD_RECETA[x.unidad] ?? x.unidad})</span></button>
          ))}
        </div>
      )}
      {texto.trim().length > 1 && !exacto && !nuevo && (
        <button type="button" className="enlace" style={{ justifySelf: 'start' }} onClick={() => setNuevo({ unidad: 'g', categoria: 'ingredientes' })}>
          {resultados.length ? 'No es ninguno: ' : 'No existe: '}crear nuevo ingrediente «{texto.trim()}»</button>
      )}
      {nuevo && (
        <div className="fila envolver" style={{ gap: 6 }}>
          <span>Nuevo «{texto.trim()}» se mide en</span>
          <select value={nuevo.unidad} onChange={(e) => setNuevo({ ...nuevo, unidad: e.target.value })}>
            <option value="g">gramos</option><option value="ml">ml (líquido)</option><option value="und">unidades</option><option value="porcion">porciones</option></select>
          <select value={nuevo.categoria} onChange={(e) => setNuevo({ ...nuevo, categoria: e.target.value })}>
            {['ingredientes', 'produccion', 'porciones', 'empaques', 'bebidas', 'masa'].map((c) => <option key={c} value={c}>{c}</option>)}</select>
          <button type="button" className="btn btn-principal" style={{ padding: '6px 12px' }} onClick={crear}>Crear y agregar</button>
        </div>
      )}
      {error && <div className="error">{error}</div>}
      {receta.some((r) => r.insumo_id && !(Number(r.cantidad) > 0)) && <div className="aviso">Escribe la cantidad de cada ingrediente: los que queden sin cantidad no se guardan en la receta.</div>}
    </div>
  );
}
