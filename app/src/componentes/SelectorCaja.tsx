// Selector de productos de Caja: categoría → subcategoría → producto. Todo sale del catálogo (nada escrito a mano):
// la categoría principal es el tipo de la categoría del catálogo y la subcategoría es la categoría misma.
import { useEffect, useRef, useState } from 'react';
import { sb } from '../lib/supabase';
import { plata } from '../lib/formato';
import { emojiProducto, type LineaCarrito, type Producto } from '../lib/datos';
import { sumar, Ventana } from './Piezas';
import { useMitades, VentanaPersonal } from './MitadMitad';

export type Opcion = { id: string; nombre: string; precio_extra: number };
export type Opciones = Map<string, Opcion[]>;

const PRINCIPALES: Record<string, string> = { pizza: 'Pizzas', rapida: 'Comidas rápidas', bebida: 'Bebidas' };
const FORMATOS: Record<string, string> = { porcion: 'Por porción', personal: 'Personales', unidad: 'Otras' };
const sinTilde = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const subDe = (p: Producto) => p.categoria || 'Otros';
// Solo adorno para lo que no tiene foto; una categoría nueva sale con el dibujo de su grupo
const DIBUJOS: [RegExp, string][] = [[/hambur/, '🍔'], [/perro/, '🌭'], [/salchi/, '🍟'], [/picada/, '🍖'], [/arepa/, '🫓'], [/empaquet/, '🥡'], [/asado/, '🥩'],
  [/ensalada/, '🥗'], [/helad/, '🍨'], [/jugo/, '🧃'], [/limonada/, '🍋'], [/cafe|caliente/, '☕'], [/postre/, '🍰']];
const dibujo = (p: Producto) => DIBUJOS.find(([r]) => r.test(sinTilde(subDe(p))))?.[1] ?? emojiProducto(p);
const cuantos = (n: number) => `${n} ${n === 1 ? 'producto' : 'productos'}`;

/** Sabores y adicionales activos de cada producto */
export function useOpciones(): Opciones {
  const [m, setM] = useState<Opciones>(new Map());
  useEffect(() => {
    sb.from('producto_opciones').select('id, producto_id, nombre, precio_extra, activo').order('orden').then(({ data }) => {
      const n: Opciones = new Map();
      (data ?? []).filter((o: any) => o.activo !== false).forEach((o: any) =>
        n.set(o.producto_id, [...(n.get(o.producto_id) ?? []), { id: o.id, nombre: o.nombre, precio_extra: Number(o.precio_extra ?? 0) }]));
      setM(n);
    });
  }, []);
  return m;
}

/** Suma uno al pedido con lo escogido (si ya hay una línea igual y sin nota, le sube la cantidad) */
export function sumarConOpciones(lineas: LineaCarrito[], producto_id: string, elegidas: Opcion[]): LineaCarrito[] {
  return elegidas.length ? agregarLinea(lineas, { producto_id, elegidas }) : sumar(lineas, producto_id);
}
/** Lo mismo, y además la combinación de dos sabores. ajuste = diferencia con el precio del producto (solo para mostrar el total) */
export function agregarLinea(lineas: LineaCarrito[], n: { producto_id: string; elegidas: Opcion[]; texto?: string; ajuste?: number; mitad_a?: string; mitad_b?: string }): LineaCarrito[] {
  const fijo = [n.texto, ...n.elegidas.map((o) => (o.precio_extra > 0 ? '+ ' : '') + o.nombre)].filter(Boolean).join(' · ');
  const i = lineas.findIndex((l) => l.producto_id === n.producto_id && l.fijo === fijo && l.observacion === fijo);
  return i >= 0 ? lineas.map((l, j) => (j === i ? { ...l, cantidad: l.cantidad + 1 } : l))
    : [...lineas, { producto_id: n.producto_id, cantidad: 1, observacion: fijo, fijo, opciones: n.elegidas.map((o) => o.id),
      extra: (n.ajuste ?? 0) + n.elegidas.reduce((t, o) => t + o.precio_extra, 0), ...(n.mitad_a ? { mitad_a: n.mitad_a, mitad_b: n.mitad_b } : {}) }];
}

export function SelectorCaja({ sede, productos: todos, lineas, opciones, onCambio }: {
  sede: string; productos: Producto[]; lineas: LineaCarrito[]; opciones: Opciones; onCambio: (l: LineaCarrito[]) => void;
}) {
  const productos = todos.filter((p) => !p.es_mitades);
  const mix = todos.find((p) => p.es_mitades);
  const info = useMitades(sede);
  const conMitades = !!info?.activa && !!mix && info.sabores.filter((s) => s.permite && s.disponible && Number(s.precio) > 0).length >= 2;
  const [personal, setPersonal] = useState<null | { inicial?: string; dos?: boolean }>(null);
  const [tipo, setTipo] = useState<string | null>(null);
  const [sub, setSub] = useState<string | null>(null);
  const [buscar, setBuscar] = useState('');
  const [eligiendo, setEligiendo] = useState<Producto | null>(null);
  const arriba = useRef<HTMLDivElement>(null);
  const ir = (t: string | null, s: string | null) => {
    setTipo(t); setSub(s); setBuscar('');
    arriba.current?.scrollIntoView({ block: 'nearest' });
  };

  const tipos = [...new Set(productos.map((p) => p.tipo as string))];   // ya vienen en el orden del catálogo
  const delTipo = productos.filter((p) => p.tipo === tipo);
  const subs = [...new Set(delTipo.map(subDe))];
  const subActiva = subs.length === 1 ? subs[0] : sub && subs.includes(sub) ? sub : null;   // con una sola, se entra directo
  const palabras = sinTilde(buscar.trim()).split(/\s+/).filter(Boolean);
  const buscando = palabras.length > 0;
  const visibles = buscando
    ? productos.filter((p) => { const t = sinTilde(`${p.nombre} ${subDe(p)}`); return palabras.every((w) => t.includes(w)); })
    : subActiva ? delTipo.filter((p) => subDe(p) === subActiva) : [];
  const llevan = (ps: Producto[]) => lineas.filter((l) => ps.some((p) => p.id === l.producto_id)).reduce((t, l) => t + l.cantidad, 0);
  const foto = (ps: Producto[]) => ps.find((p) => p.foto_url)?.foto_url;

  const tocar = (p: Producto) => (p.formato === 'personal' && conMitades ? setPersonal({ inicial: p.id }) : opciones.get(p.id)?.length ? setEligiendo(p) : onCambio(sumar(lineas, p.id)));

  const Grupo = ({ nombre, detalle, ps, onClick, principal }: { nombre: string; detalle: string; ps: Producto[]; onClick: () => void; principal?: boolean }) => (
    <button className={'cat-caja' + (principal ? ' principal' : '')} onClick={onClick}>
      <span className="cat-caja-foto">{foto(ps) ? <img src={foto(ps)!} alt="" /> : principal ? emojiProducto(ps[0]) : dibujo(ps[0])}</span>
      <span className="cat-caja-texto"><b>{nombre}</b><span>{detalle}</span></span>
      {llevan(ps) > 0 && <span className="prod-cuenta">×{llevan(ps)}</span>}
    </button>
  );
  const Tarjeta = (p: Producto) => {
    const enCarrito = llevan([p]);
    const agotado = p.disponible !== null && p.disponible - enCarrito <= 0;
    return (
      <button key={p.id} className={'prod prod-caja' + (enCarrito ? ' elegido' : '')} disabled={agotado} onClick={() => tocar(p)}>
        {enCarrito > 0 && <span className="prod-cuenta">×{enCarrito}</span>}
        <span className="prod-foto">{p.foto_url ? <img src={p.foto_url} alt="" /> : dibujo(p)}</span>
        <span className="prod-nombre">{p.nombre}</span>
        <span className="prod-precio">{plata(p.precio)}
          {p.disponible !== null && !agotado && <span className={p.disponible <= 5 ? 'txt-rojo' : 'texto-sec'}>{p.disponible} disp.</span>}</span>
        <span className="prod-agregar">{agotado ? 'Agotado' : '＋ Agregar'}</span>
      </button>
    );
  };
  const TarjetaMitades = conMitades && (
    <button key="mitades" className={'prod prod-caja prod-mitades' + (llevan([mix!]) ? ' elegido' : '')} onClick={() => setPersonal({ dos: true })}>
      {llevan([mix!]) > 0 && <span className="prod-cuenta">×{llevan([mix!])}</span>}
      <span className="prod-foto">◐</span>
      <span className="prod-nombre">Mitad y mitad</span>
      <span className="texto-sec" style={{ fontSize: 13 }}>Dos sabores en una personal</span>
      <span className="prod-agregar">Elegir sabores</span>
    </button>
  );
  // Dentro de Pizzas se separan las porciones de las personales
  const formatos = !buscando && tipo === 'pizza' ? [...new Set(visibles.map((p) => p.formato))].sort((a, b) => Object.keys(FORMATOS).indexOf(a) - Object.keys(FORMATOS).indexOf(b)) : [];

  return (
    <div className="pila" style={{ gap: 12 }} ref={arriba}>
      <input className="entrada" placeholder="🔍 Buscar por nombre…" aria-label="Buscar producto" value={buscar} onChange={(e) => setBuscar(e.target.value)} />

      {buscando ? (
        <div className="fila entre">
          <span className="texto-sec">{visibles.length ? cuantos(visibles.length) : `No hay productos con "${buscar.trim()}"`}</span>
          <button className="btn btn-suave btn-volver" onClick={() => setBuscar('')}>✕ Quitar búsqueda</button>
        </div>
      ) : tipo && (
        <div className="fila envolver" style={{ gap: 8 }}>
          <button className="btn btn-suave btn-volver" onClick={() => ir(null, null)}>← Categorías</button>
          {subActiva && subs.length > 1 && <button className="btn btn-suave btn-volver" onClick={() => ir(tipo, null)}>← {PRINCIPALES[tipo] ?? tipo}</button>}
          <h2>{subActiva && subs.length > 1 ? subActiva : PRINCIPALES[tipo] ?? tipo}</h2>
        </div>
      )}

      {!buscando && !tipo && (
        <div className="rejilla-cat">
          {tipos.map((t) => {
            const ps = productos.filter((p) => p.tipo === t);
            const nombres = [...new Set(ps.map(subDe))];
            return <Grupo key={t} principal nombre={PRINCIPALES[t] ?? t} ps={ps} onClick={() => ir(t, null)}
              detalle={nombres.length > 1 ? nombres.join(' · ') : cuantos(ps.length)} />;
          })}
          {tipos.length === 0 && <div className="texto-sec">Cargando el catálogo…</div>}
        </div>
      )}
      {!buscando && tipo && !subActiva && (
        <div className="rejilla-cat">
          {subs.map((s) => { const ps = delTipo.filter((p) => subDe(p) === s); return <Grupo key={s} nombre={s} ps={ps} detalle={cuantos(ps.length)} onClick={() => ir(tipo, s)} />; })}
          {subs.length === 0 && <div className="texto-sec">No hay productos disponibles en esta categoría.</div>}
        </div>
      )}
      {formatos.length > 1
        ? formatos.map((f) => (
          <div key={f} className="pila" style={{ gap: 8 }}>
            <div className="texto-sec" style={{ fontWeight: 800 }}>{FORMATOS[f] ?? f}</div>
            <div className="rejilla-prod">{f === 'personal' && TarjetaMitades}{visibles.filter((p) => p.formato === f).map(Tarjeta)}</div>
          </div>))
        : visibles.length > 0 && <div className="rejilla-prod">{visibles.some((p) => p.formato === 'personal') && TarjetaMitades}{visibles.map(Tarjeta)}</div>}

      {personal && info && <VentanaPersonal inicial={personal.inicial} empezarEnDos={personal.dos} productos={todos} lineas={lineas} opciones={opciones} info={info}
        onCerrar={() => setPersonal(null)} onCambio={onCambio} />}
      {eligiendo && <ElegirOpciones p={eligiendo} opciones={opciones.get(eligiendo.id) ?? []} onCerrar={() => setEligiendo(null)} 
        onAgregar={(o) => { onCambio(sumarConOpciones(lineas, eligiendo.id, o)); setEligiendo(null); }} />}
    </div>
  );
}

/** Sabores (sin costo: se escoge uno) y adicionales con precio (opcionales, los que quiera) */
export function useEleccion(opciones: Opcion[], alEscogerSabor?: (o: Opcion) => void) {
  const sabores = opciones.filter((o) => !(o.precio_extra > 0));
  const extras = opciones.filter((o) => o.precio_extra > 0);
  const [saborId, setSabor] = useState('');
  const [marcados, setMarcados] = useState<string[]>([]);
  const sabor = sabores.find((o) => o.id === saborId);
  const elegidas = [...(sabor ? [sabor] : []), ...extras.filter((o) => marcados.includes(o.id))];
  const vista = opciones.length > 0 && <>
    {sabores.length > 0 && <>
      <div className="texto-sec" style={{ fontWeight: 800 }}>Escoge una opción</div>
      <div className="fila envolver" style={{ gap: 8 }}>
        {sabores.map((o) => (
          <button key={o.id} className={'pastilla opcion-caja' + (sabor?.id === o.id ? ' activa' : '')}
            onClick={() => (alEscogerSabor && !extras.length ? alEscogerSabor(o) : setSabor(o.id))}>{o.nombre}</button>
        ))}
      </div>
    </>}
    {extras.length > 0 && <>
      <div className="texto-sec" style={{ fontWeight: 800 }}>Adicionales (si los pide)</div>
      <div className="fila envolver" style={{ gap: 8 }}>
        {extras.map((o) => {
          const si = marcados.includes(o.id);
          return <button key={o.id} className={'pastilla opcion-caja' + (si ? ' activa' : '')} aria-pressed={si}
            onClick={() => setMarcados(si ? marcados.filter((x) => x !== o.id) : [...marcados, o.id])}>{si ? '✓ ' : ''}{o.nombre} · +{plata(o.precio_extra)}</button>;
        })}
      </div>
    </>}
  </>;
  return { vista, elegidas, completa: !sabores.length || !!sabor, extra: elegidas.reduce((t, o) => t + o.precio_extra, 0), hayExtras: extras.length > 0 };
}

export function ElegirOpciones({ p, opciones, onCerrar, onAgregar }: { p: Producto; opciones: Opcion[]; onCerrar: () => void; onAgregar: (elegidas: Opcion[]) => void }) {
  const { vista, elegidas, completa, extra, hayExtras } = useEleccion(opciones, (o) => onAgregar([o]));
  return (
    <Ventana titulo={p.nombre} onCerrar={onCerrar}>
      <div className="pila">
        {vista}
        {hayExtras && <button className="btn btn-principal btn-ancho" disabled={!completa} onClick={() => onAgregar(elegidas)}>Agregar · {plata(p.precio + extra)}</button>}
      </div>
    </Ventana>
  );
}
