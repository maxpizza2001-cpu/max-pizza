import { useEffect, useState } from 'react';
import { nuevaOperacion, rpc } from '../lib/supabase';
import { cant } from '../lib/formato';
import { MisTareas, type Tarea } from '../componentes/MisTareas';
import { MiTurno } from '../componentes/MiTurno';
import { TarjetaSaldo, useSaldos } from '../componentes/Inventario';
import { Traslado } from './Rapidas';
import { useComandas } from '../lib/datos';
import { AlarmaCocina } from '../componentes/AlarmaCocina';
import { TarjetaComanda, Ventana } from '../componentes/Piezas';
import { ElegirMitades, useMitades, type SaborMitad } from '../componentes/MitadMitad';
import type { Saldo } from '../componentes/Inventario';
import { useAbrir } from '../lib/abrir';

type Pestana = 'pedidos' | 'ruedas' | 'personales' | 'retirar' | 'tareas';
const sabor = (nombre: string) => nombre.replace(/^(Porciones|Personales) /, '');
const sinTilde = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
type SaborCat = { producto_id: string; sabor: string; insumo_id: string; insumo_codigo: string; insumo: string; disponible: number };

/** Sabores = pizzas activas del Catálogo (categoría Pizzas). Se recargan cuando cambia el catálogo. */
function useSaboresCatalogo(sede: string, tipo: 'rueda' | 'personales') {
  const [lista, setLista] = useState<SaborCat[] | null>(null);
  useEffect(() => {
    let vivo = true;
    const cargar = () => rpc<SaborCat[]>('sabores_armado', { p_sede: sede, p_tipo: tipo }).then((r) => { if (vivo) setLista(r ?? []); }).catch(() => undefined);
    cargar();
    const t = setInterval(cargar, 60000);
    return () => { vivo = false; clearInterval(t); };
  }, [sede, tipo]);
  return lista;
}
/** Lista del catálogo con la cantidad en vivo de Armado; si el catálogo aún no carga, usa lo que hay en inventario. */
function delCatalogo(cat: SaborCat[] | null, saldos: Saldo[]) {
  if (!cat) return saldos;
  const vistos = new Set<string>();
  return cat.filter((c) => (vistos.has(c.insumo_id) ? false : (vistos.add(c.insumo_id), true))).map((c) => {
    const s = saldos.find((x) => x.insumo_id === c.insumo_id);
    return { insumo_id: c.insumo_id, insumo_codigo: c.insumo_codigo, insumo: c.insumo, disponible: s ? s.disponible : Number(c.disponible) };
  });
}

export function Armado({ sede, perfil }: { sede: string; perfil: string }) {
  // Pizzas personales que pidieron Caja o Mesero: el armador las toma y las marca listas
  const { comandas: pedidos } = useComandas(sede, { estacion: 'armado', estados: ['nueva', 'en_preparacion'] });
  const [pestana, setPestana] = useState<Pestana>(() => 'ruedas');
  const [vistos, setVistos] = useState(0);
  useEffect(() => { if (pedidos.length > vistos) setPestana('pedidos'); setVistos(pedidos.length); }, [pedidos.length]);
  const [abrirComanda, listo] = useAbrir('comanda');
  const [abrirTarea] = useAbrir('tarea');
  useEffect(() => { if (abrirComanda) { setPestana('pedidos'); listo(); } }, [abrirComanda]);
  useEffect(() => { if (abrirTarea) setPestana('tareas'); }, [abrirTarea]);
  const [errorPedido, setErrorPedido] = useState('');
  async function cambiarPedido(id: string, estado: string) {
    setErrorPedido('');
    try { await rpc('comanda_estado', { p_comanda: id, p_estado: estado }); } catch (e) { setErrorPedido((e as Error).message); }
  }
  const [inicial, setInicial] = useState<{ codigo?: string; tarea?: string }>({});
  const [retirar, setRetirar] = useState<null | { codigo?: string }>(null);
  const { saldos, de } = useSaldos(sede, ['armado', 'tortas']);
  const porciones = saldos.filter((s) => s.ubicacion === 'armado' && s.insumo_codigo.startsWith('porc_'));
  const personales = saldos.filter((s) => s.ubicacion === 'armado' && s.insumo_codigo.startsWith('pers_') && (!s.insumo_codigo.startsWith('pers_mix_') || s.disponible > 0));
  const mitades = useMitades(sede);
  const rueda = useSaboresCatalogo(sede, 'rueda');
  const pers = useSaboresCatalogo(sede, 'personales');
  const ingredientes = saldos.filter((s) => s.ubicacion === 'armado' && !/^(porc|pers|torta)_/.test(s.insumo_codigo));
  // Tortas: las que hay en Producción de tortas y las que Armado ya cogió (de esas se gastan al registrar)
  const grandes = de('armado', 'torta_grande');
  const pequenas = de('armado', 'torta_pequena');
  const [coger, setCoger] = useState(false);

  function desdeTarea(accion: string, t: Tarea) {
    if (accion.startsWith('rueda:')) { setInicial({ codigo: accion.split(':')[1], tarea: t.id }); setPestana('ruedas'); }
    if (accion.startsWith('retirar:')) setRetirar({ codigo: accion.split(':')[1] });
  }

  return (
    <main className="contenido pila" style={{ maxWidth: 640 }}>
      <AlarmaCocina comandas={pedidos} />
      <h1>Armado de ruedas</h1>
      <div className="tortas-grid">
        <TarjetaTorta titulo="Tortas grandes" prod={de('tortas', 'torta_grande')} mias={grandes?.disponible ?? 0} />
        <TarjetaTorta titulo="Tortas pequeñas" prod={de('tortas', 'torta_pequena')} mias={pequenas?.disponible ?? 0} />
      </div>
      <button className="btn btn-principal btn-ancho" onClick={() => setCoger(true)}>⬇ Coger tortas de Producción</button>
      <div className="pestanas" role="tablist">
        {([['pedidos', `🍕 Pedidos${pedidos.length ? ' · ' + pedidos.length : ''}`], ['ruedas', 'Ruedas'], ['personales', 'Pizzas personales'], ['retirar', 'Retirar insumo'], ['tareas', 'Mis tareas']] as const).map(([k, t]) => (
          <button key={k} className={pestana === k ? 'activa' : ''} onClick={() => setPestana(k)}>{t}</button>
        ))}
      </div>

      {pestana === 'pedidos' && <>
        <h2>Pizzas personales pedidas</h2>
        {errorPedido && <div className="error">{errorPedido}</div>}
        {pedidos.length === 0 && <div className="texto-sec">No hay pizzas personales pendientes. 🎉</div>}
        <div className="pila" style={{ gap: 10 }}>
          {pedidos.map((c) => <TarjetaComanda key={c.id} c={c} onEstado={cambiarPedido} />)}
        </div>
      </>}

      {pestana === 'ruedas' && <>
        <RegistrarArmado key={inicial.codigo + (inicial.tarea ?? '')} sede={sede} tipo="rueda" sabores={delCatalogo(rueda, porciones)}
          tortas={grandes?.disponible ?? 0} codigoInicial={inicial.codigo} tarea={inicial.tarea} onListo={() => setInicial({})} />
        <h2>Porciones disponibles</h2>
        <div className="rejilla-saldos">{porciones.map((s) => <TarjetaSaldo key={s.insumo_id} s={{ ...s, insumo: sabor(s.insumo) }} />)}</div>
      </>}

      {pestana === 'personales' && <>
        <RegistrarArmado sede={sede} tipo="personales" sabores={delCatalogo(pers, personales.filter((s) => !s.insumo_codigo.startsWith('pers_mix_')))}
          mitades={mitades?.activa ? mitades.sabores.filter((s) => s.permite && s.disponible) : []} tortas={pequenas?.disponible ?? 0} />
        <h2>Personales disponibles</h2>
        <div className="rejilla-saldos">{personales.map((s) => <TarjetaSaldo key={s.insumo_id} s={{ ...s, insumo: sabor(s.insumo) }} />)}</div>
      </>}

      {pestana === 'retirar' && <>
        <button className="btn btn-principal btn-ancho btn-grande" onClick={() => setRetirar({})}>⬇ Retirar insumo de Producción</button>
        <h2>Ingredientes en Armado</h2>
        <div className="rejilla-saldos">{ingredientes.map((s) => <TarjetaSaldo key={s.insumo_id} s={s} />)}</div>
      </>}

      {pestana === 'tareas' && <>
        <MiTurno sede={sede} rol="armado" perfil={perfil} />
        <MisTareas sede={sede} rol="armado" perfil={perfil} onAccion={desdeTarea} />
      </>}

      {coger && <CogerTortas sede={sede} grandes={de('tortas', 'torta_grande')} pequenas={de('tortas', 'torta_pequena')} onCerrar={() => setCoger(false)} />}
      {retirar && (
        <Traslado sede={sede} origen="produccion" destino="armado" titulo="Retirar insumo" boton="Retirar a Armado"
          codigoInicial={retirar.codigo} soloCodigos={ingredientes.map((s) => s.insumo_codigo)} onCerrar={() => setRetirar(null)} />
      )}
    </main>
  );
}

function RegistrarArmado({ sede, tipo, sabores, mitades = [], tortas, codigoInicial, tarea, onListo }: {
  sede: string; tipo: 'rueda' | 'personales'; sabores: { insumo_id: string; insumo_codigo: string; insumo: string; disponible: number }[];
  mitades?: SaborMitad[]; tortas: number; codigoInicial?: string; tarea?: string; onListo?: () => void;
}) {
  const [elegido, setElegido] = useState('');
  const [dos, setDos] = useState(false);   // personal de dos sabores
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const nombreDe = (id: string) => mitades.find((x) => x.id === id)?.sabor ?? '';
  const [buscar, setBuscar] = useState('');
  const [porciones, setPorciones] = useState<4 | 8>(8);
  const [cantidad, setCantidad] = useState('1');
  const [usadas, setUsadas] = useState('1');
  const [op, setOp] = useState(nuevaOperacion);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (!elegido && codigoInicial) { const s = sabores.find((x) => x.insumo_codigo === codigoInicial); if (s) setElegido(s.insumo_id); }
  }, [sabores, codigoInicial]);
  // Bases sugeridas: ½ rueda = ½ torta, 1 rueda = 1 torta; personales = 1 torta pequeña cada una (se puede corregir)
  useEffect(() => { if (tipo === 'rueda') setUsadas(porciones === 4 ? '0.5' : '1'); }, [porciones, tipo]);
  useEffect(() => { if (tipo === 'personales') setUsadas(cantidad); }, [cantidad, tipo]);

  const s = sabores.find((x) => x.insumo_id === elegido);
  const n = tipo === 'rueda' ? porciones : Number(cantidad || 0);
  const bases = Number(usadas.replace(',', '.') || 0);

  const que = dos ? (a && b ? `Mitad ${nombreDe(a)} / Mitad ${nombreDe(b)}` : '') : s ? sabor(s.insumo) : '';

  async function guardar() {
    setMsg({}); setEnviando(true);
    try {
      if (dos) await rpc('registrar_armado_mitades', { p_op: op, p_sede: sede, p_a: a, p_b: b, p_cantidad: n, p_tortas: bases });
      else await rpc('registrar_armado', { p_op: op, p_sede: sede, p_tipo: tipo, p_resultado: elegido, p_cantidad: n, p_tortas: bases });
      if (tarea) await rpc('tarea_completar', { p_tarea: tarea }).catch(() => undefined);
      setMsg({ ok: `✓ ${n} ${tipo === 'rueda' ? 'porciones' : 'personales'} de ${que} registradas` });
      setOp(nuevaOperacion()); onListo?.();
    } catch (e) { setMsg({ error: (e as Error).message }); setOp(nuevaOperacion()); }
    setEnviando(false);
  }

  const pasos = (d: number) => setUsadas(String(Math.max(0, bases + d)));

  return (
    <div className="tarjeta pila">
      <h2>{tipo === 'rueda' ? 'Registrar rueda' : 'Registrar personales'}</h2>
      {mitades.length >= 2 && (
        <div className="fila" style={{ gap: 8 }}>
          <button className={'opcion' + (!dos ? ' activa' : '')} aria-pressed={!dos} onClick={() => setDos(false)}><b>Un solo sabor</b><span>Toda la pizza igual</span></button>
          <button className={'opcion' + (dos ? ' activa' : '')} aria-pressed={dos} onClick={() => setDos(true)}><b>Dos sabores</b><span>Mitad y mitad</span></button>
        </div>
      )}
      {dos ? <>
        <ElegirMitades sabores={mitades} a={a} b={b} onA={setA} onB={setB} />
        <div className="aviso">Regístralas aquí solo si las dejas listas por adelantado. Las que ya pidieron se descuentan solas en 🍕 Pedidos.</div>
      </> : <>
      <div className="texto-sec" style={{ fontWeight: 700 }}>Elige el sabor</div>
      {sabores.length > 6 && <input className="entrada" placeholder="🔍 Buscar sabor…" value={buscar} onChange={(e) => setBuscar(e.target.value)} />}
      {!sabores.length && <div className="aviso">No hay pizzas activas en el Catálogo (categoría Pizzas). Actívalas en Administración → Catálogo.</div>}
      <div className="fila envolver" style={{ gap: 6 }}>
        {sabores.filter((x) => !buscar.trim() || sinTilde(sabor(x.insumo)).includes(sinTilde(buscar.trim()))).map((x) => (
          <button key={x.insumo_id} className={'pastilla' + (elegido === x.insumo_id ? ' activa' : '')} style={{ fontSize: 16, padding: '10px 16px' }} onClick={() => setElegido(x.insumo_id)}>
            {sabor(x.insumo)} · {x.disponible}
          </button>
        ))}
      </div>
      </>}
      {tipo === 'rueda' ? (
        <div className="fila" style={{ gap: 8 }}>
          <button className={'opcion' + (porciones === 4 ? ' activa' : '')} onClick={() => setPorciones(4)}><b>½ rueda</b><span>4 porciones</span></button>
          <button className={'opcion' + (porciones === 8 ? ' activa' : '')} onClick={() => setPorciones(8)}><b>1 rueda</b><span>8 porciones</span></button>
        </div>
      ) : (
        <div className="campo"><label>¿Cuántas personales armaste?</label>
          <input inputMode="numeric" value={cantidad} onChange={(e) => setCantidad(e.target.value.replace(/\D/g, ''))} /></div>
      )}
      <div className="campo">
        <label>{tipo === 'rueda' ? 'Tortas grandes usadas de verdad' : 'Tortas pequeñas usadas'} · tienes {cant(tortas, 'torta')} en Armado</label>
        <div className="contador" style={{ alignSelf: 'start' }}>
          <button onClick={() => pasos(tipo === 'rueda' ? -0.5 : -1)} aria-label="Menos">−</button>
          <input style={{ width: 60 }} inputMode="decimal" value={usadas} onChange={(e) => setUsadas(e.target.value.replace(/[^\d.,]/g, ''))} />
          <button onClick={() => pasos(tipo === 'rueda' ? 0.5 : 1)} aria-label="Más">+</button>
        </div>
      </div>
      {bases > tortas && <div className="aviso">Tienes {cant(tortas, 'torta')} en Armado. Coge más tortas de Producción antes de registrar.</div>}
      {msg.error && <div className="error">{msg.error}</div>}
      {msg.ok && <div className="ok">{msg.ok}</div>}
      <button className="btn btn-principal btn-ancho btn-grande" disabled={!que || !n || enviando} onClick={guardar}>
        {enviando ? 'Guardando…' : que ? `Registrar ${n} ${tipo === 'rueda' ? 'porciones' : 'personales'} de ${que}` : dos ? 'Elige los dos sabores' : 'Elige el sabor'}
      </button>
    </div>
  );
}

// ───────── Tortas: tarjeta grande con color (verde / amarillo en el mínimo de Stock bajo / rojo agotado) ─────────
function TarjetaTorta({ titulo, prod, mias }: { titulo: string; prod?: Saldo; mias: number }) {
  const hay = prod?.disponible ?? 0;
  const estado = hay <= 0 ? ['rojo', 'Agotadas'] : prod?.minimo != null && hay <= prod.minimo ? ['amarillo', 'Stock bajo'] : ['verde', 'Disponibles'];
  return (
    <div className={'torta-card ' + estado[0]}>
      <div className="fila entre"><b>{titulo}</b><span className="torta-estado">{estado[0] === 'verde' ? '●' : estado[0] === 'amarillo' ? '▲' : '✕'} {estado[1]}</span></div>
      <div className="torta-num">{cant(hay, 'torta').replace(/ tortas?$/, '')}</div>
      <div className="torta-sub">en Producción de tortas{prod?.minimo != null ? ` · mínimo ${cant(prod.minimo, 'torta')}` : ''}</div>
      <div className="torta-mias">Tú tienes: <b>{cant(mias, 'torta')}</b></div>
    </div>
  );
}

// ───────── Coger tortas de Producción: tipo + cantidad + confirmar ─────────
function CogerTortas({ sede, grandes, pequenas, onCerrar }: { sede: string; grandes?: Saldo; pequenas?: Saldo; onCerrar: () => void }) {
  const [tipo, setTipo] = useState<'grande' | 'pequena'>('grande');
  const [n, setN] = useState(1);
  const [op, setOp] = useState(nuevaOperacion);
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  const s = tipo === 'grande' ? grandes : pequenas;
  const hay = s?.disponible ?? 0;
  const nombre = tipo === 'grande' ? (n === 1 ? 'torta grande' : 'tortas grandes') : (n === 1 ? 'torta pequeña' : 'tortas pequeñas');
  async function confirmar() {
    if (!s || enviando) return;
    setError(''); setEnviando(true);
    try {
      await rpc('trasladar', { p_op: op, p_sede: sede, p_origen: 'tortas', p_destino: 'armado', p_items: [{ insumo_id: s.insumo_id, cantidad: n }] });
      onCerrar();
    } catch (e) { setError((e as Error).message); setOp(nuevaOperacion()); setEnviando(false); }
  }
  return (
    <Ventana titulo="Coger tortas de Producción" onCerrar={onCerrar}>
      <div className="pila">
        <div className="fila" style={{ gap: 8 }}>
          <button className={'opcion' + (tipo === 'grande' ? ' activa' : '')} onClick={() => { setTipo('grande'); setN(1); }}><b>Grandes</b><span>hay {cant(grandes?.disponible ?? 0, 'torta')}</span></button>
          <button className={'opcion' + (tipo === 'pequena' ? ' activa' : '')} onClick={() => { setTipo('pequena'); setN(1); }}><b>Pequeñas</b><span>hay {cant(pequenas?.disponible ?? 0, 'torta')}</span></button>
        </div>
        <div className="campo" style={{ justifyItems: 'center' }}>
          <label>¿Cuántas vas a coger?</label>
          <div className="contador contador-grande">
            <button onClick={() => setN(Math.max(1, n - 1))} aria-label="Menos" disabled={n <= 1}>−</button>
            <input inputMode="numeric" value={n} onChange={(e) => setN(Math.max(0, Number(e.target.value.replace(/\D/g, '')) || 0))} aria-label="Cantidad" />
            <button onClick={() => setN(Math.min(Math.floor(hay), n + 1))} aria-label="Más" disabled={n >= hay}>+</button>
          </div>
          <div className="texto-sec">{n > hay ? <span className="txt-rojo">Solo hay {cant(hay, 'torta')} en Producción</span> : <>En Producción quedan <b>{cant(Math.max(0, hay - n), 'torta')}</b></>}</div>
        </div>
        {error && <div className="error">{error}</div>}
        <button className="btn btn-principal btn-ancho btn-grande" disabled={!s || n <= 0 || n > hay || enviando} onClick={confirmar}>
          {enviando ? 'Guardando…' : `Coger ${n} ${nombre}`}
        </button>
      </div>
    </Ventana>
  );
}
