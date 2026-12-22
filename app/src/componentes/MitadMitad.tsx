// Pizza personal de uno o dos sabores. Los sabores son las personales del Catálogo; precio, inventario y reglas los pone el servidor.
import { useCallback, useEffect, useState } from 'react';
import { sb } from '../lib/supabase';
import { plata } from '../lib/formato';
import { useEnVivo, type LineaCarrito, type Producto } from '../lib/datos';
import { Ventana } from './Piezas';
import { agregarLinea, sumarConOpciones, useEleccion, type Opciones } from './SelectorCaja';

export type SaborMitad = { id: string; sabor: string; permite: boolean; disponible: boolean; precio: number | null };
export type InfoMitades = {
  producto_id: string | null; activa: boolean; tarifa: number | null; regla: 'mayor' | 'tarifa' | 'combinacion'; tortas: number;
  sabores: SaborMitad[]; precios: { a: string; b: string; precio: number }[]; listas: { a: string; b: string; disponible: number }[];
};
const par = (x: { a: string; b: string }, a: string, b: string) => (x.a === a && x.b === b) || (x.a === b && x.b === a);

export function useMitades(sede: string) {
  const [info, setInfo] = useState<InfoMitades | null>(null);
  const cargar = useCallback(async () => {
    try { setInfo(await sinAviso<InfoMitades>('mitades_info', { p_sede: sede })); } catch { /* sin señal: queda lo último */ }
  }, [sede]);
  useEnVivo(`mitades-${sede}`, [{ tabla: 'saldos_stock', filtro: `sede_id=eq.${sede}` }], cargar);
  useEffect(() => { cargar(); }, [cargar]);
  return info;
}
/** Para Caja y Mesero: el producto de la modalidad y si se puede ofrecer en esta sede */
export function useOfertaMitades(sede: string, productos: Producto[]) {
  const info = useMitades(sede);
  const mix = productos.find((p) => p.es_mitades);
  const conMitades = !!info?.activa && !!mix && info.sabores.filter((s) => s.permite && s.disponible && Number(s.precio) > 0).length >= 2;
  return { info, mix, conMitades };
}
// rpc() avisa "hubo un cambio" y recarga las pantallas: para solo leer se usa la llamada directa
async function sinAviso<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await sb.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

/** Lo que cobraría el servidor (solo para mostrarlo) */
export function precioMitades(i: InfoMitades, a: string, b: string) {
  const p = (id: string) => Number(i.sabores.find((s) => s.id === id)?.precio ?? 0);
  const mayor = Math.max(p(a), p(b));
  if (i.regla === 'tarifa' && i.tarifa) return Number(i.tarifa);
  if (i.regla === 'combinacion') return Number(i.precios.find((x) => par(x, a, b))?.precio ?? mayor);
  return mayor;
}
export const listasMitades = (i: InfoMitades, a: string, b: string) => Number(i.listas.find((x) => par(x, a, b))?.disponible ?? 0);

/** Dibujo de la pizza partida */
export function PizzaPartida({ a, b }: { a?: string; b?: string }) {
  return (
    <div className="pizza-partida" role="img" aria-label={`Mitad ${a ?? 'sin escoger'}, mitad ${b ?? 'sin escoger'}`}>
      <span className="pizza-lado">{a ?? '1ª mitad'}</span>
      <svg viewBox="0 0 120 120" width="120" height="120" aria-hidden>
        <circle cx="60" cy="60" r="57" fill="#C98A0C" />
        <path d="M58 10 A50 50 0 0 0 58 110 Z" fill={a ? '#E3A21A' : '#EFE7D6'} />
        <path d="M62 10 A50 50 0 0 1 62 110 Z" fill={b ? '#141414' : '#EFE7D6'} />
        <text x="35" y="70" textAnchor="middle" fontSize="28" fontWeight="800" fill={a ? '#141414' : '#A79F90'}>½</text>
        <text x="85" y="70" textAnchor="middle" fontSize="28" fontWeight="800" fill={b ? '#E3A21A' : '#A79F90'}>½</text>
      </svg>
      <span className="pizza-lado">{b ?? '2ª mitad'}</span>
    </div>
  );
}

/** Dos espacios: primera y segunda mitad, siempre sabores diferentes */
export function ElegirMitades({ sabores, a, b, onA, onB }: { sabores: SaborMitad[]; a: string; b: string; onA: (id: string) => void; onB: (id: string) => void }) {
  const Fila = ({ titulo, valor, otro, on }: { titulo: string; valor: string; otro: string; on: (id: string) => void }) => (
    <div className="pila" style={{ gap: 6 }}>
      <div className="texto-sec" style={{ fontWeight: 800 }}>{titulo}</div>
      <div className="fila envolver" style={{ gap: 8 }}>
        {sabores.map((s) => (
          <button key={s.id} className={'pastilla opcion-caja' + (valor === s.id ? ' activa' : '')} aria-pressed={valor === s.id} disabled={otro === s.id}
            onClick={() => on(valor === s.id ? '' : s.id)}>{valor === s.id ? '✓ ' : ''}{s.sabor}</button>
        ))}
      </div>
    </div>
  );
  const n = (id: string) => sabores.find((s) => s.id === id)?.sabor;
  return (
    <>
      <PizzaPartida a={n(a)} b={n(b)} />
      <Fila titulo="Primera mitad" valor={a} otro={b} on={onA} />
      <Fila titulo="Segunda mitad" valor={b} otro={a} on={onB} />
    </>
  );
}

/** Caja: "¿Cómo desea su pizza?" → un sabor o mitad y mitad → agregar */
export function VentanaPersonal({ inicial, empezarEnDos, productos, lineas, opciones, info, onCerrar, onCambio }: {
  inicial?: string; empezarEnDos?: boolean; productos: Producto[]; lineas: LineaCarrito[]; opciones: Opciones; info: InfoMitades;
  onCerrar: () => void; onCambio: (l: LineaCarrito[]) => void;
}) {
  const [modo, setModo] = useState<'' | 'uno' | 'dos'>(empezarEnDos ? 'dos' : '');
  const [uno, setUno] = useState(inicial ?? '');
  const combinables = info.sabores.filter((s) => s.permite && s.disponible && Number(s.precio) > 0);
  const [a, setA] = useState(combinables.some((s) => s.id === inicial) ? inicial! : '');
  const [b, setB] = useState('');
  const personales = productos.filter((p) => p.formato === 'personal' && !p.es_mitades);
  const mix = productos.find((p) => p.es_mitades);
  const enCarrito = (f: (l: LineaCarrito) => boolean) => lineas.filter(f).reduce((t, l) => t + l.cantidad, 0);
  const agotado = (p: Producto) => p.disponible !== null && p.disponible - enCarrito((l) => l.producto_id === p.id) <= 0;

  const elegido = personales.find((p) => p.id === uno);
  const prod = modo === 'uno' ? elegido : modo === 'dos' ? mix : undefined;
  const { vista, elegidas, completa, extra } = useEleccion(prod ? opciones.get(prod.id) ?? [] : []);

  const listo = modo === 'uno' ? !!elegido && !agotado(elegido) : !!a && !!b && a !== b;
  const mitades = enCarrito((l) => !!l.mitad_a);
  const armadas = a && b ? listasMitades(info, a, b) : 0;
  const alcanza = modo !== 'dos' || armadas + info.tortas - mitades > 0;
  const base = modo === 'uno' ? elegido?.precio ?? 0 : a && b ? precioMitades(info, a, b) : 0;

  function agregar() {
    if (modo === 'uno' && elegido) onCambio(sumarConOpciones(lineas, elegido.id, elegidas));
    if (modo === 'dos' && mix) {
      const n = (id: string) => combinables.find((s) => s.id === id)!.sabor;
      onCambio(agregarLinea(lineas, { producto_id: mix.id, mitad_a: a, mitad_b: b, texto: `Mitad ${n(a)} / Mitad ${n(b)}`, elegidas, ajuste: base - mix.precio }));
    }
    onCerrar();
  }

  return (
    <Ventana titulo="Pizza personal" onCerrar={onCerrar} ancho={640}>
      <div className="pila">
        {!modo ? (
          <>
            <div className="titulo" style={{ fontSize: 22 }}>¿Cómo desea su pizza?</div>
            <div className="fila" style={{ gap: 12 }}>
              <button className="opcion modo-pizza" onClick={() => setModo('uno')}><span className="modo-dibujo">🍕</span><b>Un solo sabor</b><span>Toda la pizza igual</span></button>
              <button className="opcion modo-pizza" disabled={combinables.length < 2} onClick={() => setModo('dos')}><span className="modo-dibujo">◐</span><b>Dos sabores</b><span>Mitad y mitad</span></button>
            </div>
          </>
        ) : (
          <>
            <button className="btn btn-suave btn-volver" style={{ justifySelf: 'start' }} onClick={() => setModo('')}>← {modo === 'uno' ? 'Un solo sabor' : 'Dos sabores'}</button>
            {modo === 'uno' ? (
              <div className="pila" style={{ gap: 6 }}>
                <div className="texto-sec" style={{ fontWeight: 800 }}>Elige el sabor</div>
                <div className="fila envolver" style={{ gap: 8 }}>
                  {personales.map((p) => (
                    <button key={p.id} className={'pastilla opcion-caja' + (uno === p.id ? ' activa' : '')} aria-pressed={uno === p.id} disabled={agotado(p)} onClick={() => setUno(p.id)}>
                      {uno === p.id ? '✓ ' : ''}{p.nombre.replace(/^Personal /, '')} · {agotado(p) ? 'Agotada' : plata(p.precio)}</button>
                  ))}
                </div>
              </div>
            ) : <ElegirMitades sabores={combinables} a={a} b={b} onA={setA} onB={setB} />}
            {listo && vista}
            {modo === 'dos' && listo && (alcanza
              ? <div className="texto-sec">{armadas > 0 ? `Hay ${armadas} ya armada${armadas === 1 ? '' : 's'} de esta combinación.` : 'Se arma al momento.'}</div>
              : <div className="aviso">No alcanza: Armado no tiene más tortas pequeñas. Pídele que coja de Producción.</div>)}
            <button className="btn btn-principal btn-ancho btn-grande" disabled={!listo || !completa || !alcanza} onClick={agregar}>
              {listo ? `Agregar · ${plata(base + extra)}` : modo === 'uno' ? 'Elige el sabor' : 'Elige los dos sabores'}</button>
          </>
        )}
      </div>
    </Ventana>
  );
}
