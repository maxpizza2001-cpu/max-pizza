// Las 10 pruebas obligatorias del documento (sección 6) + flujos clave, contra la base real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nuevaBase, op } from './base.mjs';

async function preparar(opciones) {
  const b = await nuevaBase(opciones);
  const S = b.principal;
  const u = {
    admin:   await b.usuario('Admin',   [[S, 'admin']]),
    caja:    await b.usuario('Caja',    [[S, 'caja']]),
    mesero:  await b.usuario('Mesero',  [[S, 'mesero']]),
    rapidas: await b.usuario('Rapidas', [[S, 'rapidas']]),
    armado:  await b.usuario('Armado',  [[S, 'armado']]),
    tortas:  await b.usuario('Tortas',  [[S, 'tortas']]),
    insumos: await b.usuario('Insumos', [[S, 'insumos']]),
  };
  return { b, S, u };
}

// Armado coge tortas de Producción de tortas (traslado Tortas → Armado)
async function cogerTortas(b, S, codigo, cantidad) {
  return b.rpc('trasladar', { p_op: op(), p_sede: S, p_origen: 'tortas', p_destino: 'armado',
    p_items: JSON.stringify([{ insumo_id: await b.insumo(codigo), cantidad }]) });
}

// Deja solo las plantillas de ejemplo del montaje (sin las tareas operativas reales) para probar el mecanismo
async function soloPlantillasDeEjemplo(b) {
  await b.q(`delete from tareas where repeticion is not null`);
  await b.q(`update plantillas_checklist set activa = (orden < 10)`);
}

const linea = (producto_id, cantidad, observacion) => ({ producto_id, cantidad, observacion });

test('1 · Por cobrar muestra solo la mesa con pedido enviado y saldo', async () => {
  const { b, S, u } = await preparar();
  const haw = await b.producto('Porción Hawaiana');
  await b.como(u.mesero);
  await b.rpc('enviar_pedido_mesa', { p_op: op(), p_sede: S, p_mesa: 1, p_lineas: JSON.stringify([linea(haw, 1)]) });
  const r4 = await b.rpc('enviar_pedido_mesa', { p_op: op(), p_sede: S, p_mesa: 4, p_lineas: JSON.stringify([linea(haw, 2)]) });
  // mesa 7: sin pedido (no se toca)
  await b.como(u.caja);
  await b.rpc('confirmar_cobro', { p_op: op(), p_cuenta: r4.cuenta_id, p_monto: 14000, p_medio: 'efectivo' });

  const porCobrar = await b.q(`select mesa from v_por_cobrar where sede_id = $1`, [S]);
  assert.deepEqual(porCobrar.map((r) => r.mesa), [1]);
  const cuenta = await b.uno(`select total::float, pagado::float from v_por_cobrar where sede_id = $1 and mesa = 1`, [S]);
  assert.equal(cuenta.total, 7000);
});

test('2 · Mesa 02: pizzas a Caja, hamburguesa a la tablet, el agregado llega una vez, una sola cuenta', async () => {
  const { b, S, u } = await preparar();
  const haw = await b.producto('Porción Hawaiana');
  const ham = await b.producto('Hamburguesa');
  await b.como(u.mesero);
  const opA = op();
  const e1 = await b.rpc('enviar_pedido_mesa', { p_op: opA, p_sede: S, p_mesa: 2,
    p_lineas: JSON.stringify([linea(haw, 2), linea(ham, 1, 'Sin cebolla')]) });
  // Reintento del mismo envío (doble toque / mala señal): no duplica
  const e1b = await b.rpc('enviar_pedido_mesa', { p_op: opA, p_sede: S, p_mesa: 2,
    p_lineas: JSON.stringify([linea(haw, 2), linea(ham, 1, 'Sin cebolla')]) });
  assert.equal(e1b.pedido_id, e1.pedido_id);
  const e2 = await b.rpc('enviar_pedido_mesa', { p_op: op(), p_sede: S, p_mesa: 2, p_lineas: JSON.stringify([linea(haw, 1)]) });
  assert.equal(e2.cuenta_id, e1.cuenta_id, 'el agregado va a la misma cuenta');

  const comandas = await b.q(`
    select e.codigo estacion, pe.numero, sum(lp.cantidad)::float cant, string_agg(pr.nombre || coalesce(' (' || lp.observacion || ')',''), ', ') prods
    from comandas c join estaciones e on e.id = c.estacion_id join pedidos pe on pe.id = c.pedido_id
    join lineas_comanda lc on lc.comanda_id = c.id join lineas_pedido lp on lp.id = lc.linea_pedido_id join productos pr on pr.id = lp.producto_id
    where c.sede_id = $1 group by e.codigo, pe.numero order by pe.numero, e.codigo`, [S]);
  assert.deepEqual(comandas, [
    { estacion: 'horno', numero: 1, cant: 2, prods: 'Porción Hawaiana' },
    { estacion: 'rapidas', numero: 1, cant: 1, prods: 'Hamburguesa (Sin cebolla)' },
    { estacion: 'horno', numero: 2, cant: 1, prods: 'Porción Hawaiana' },
  ]);
  assert.equal((await b.saldo(S, 'armado', 'porc_hawaiana')).reservado, 3);

  // Preparación: el horno empieza → se descuenta la porción física; la tablet marca lista → consume receta de la nevera
  const [cHorno] = await b.q(`select c.id from comandas c join estaciones e on e.id=c.estacion_id where e.codigo='horno' and c.pedido_id=$1`, [e1.pedido_id]);
  const [cRap] = await b.q(`select c.id from comandas c join estaciones e on e.id=c.estacion_id where e.codigo='rapidas' and c.pedido_id=$1`, [e1.pedido_id]);
  await b.como(u.caja);
  await b.rpc('comanda_estado', { p_comanda: cHorno.id, p_estado: 'en_preparacion' });
  await b.rpc('comanda_estado', { p_comanda: cHorno.id, p_estado: 'lista' });
  await b.como(u.rapidas);
  await b.rpc('comanda_estado', { p_comanda: cRap.id, p_estado: 'en_preparacion' });
  await b.rpc('comanda_estado', { p_comanda: cRap.id, p_estado: 'lista' });
  await b.rpc('comanda_estado', { p_comanda: cRap.id, p_estado: 'lista' }); // doble toque
  const porc = await b.saldo(S, 'armado', 'porc_hawaiana');
  assert.deepEqual([porc.fisico, porc.reservado], [14, 1]);
  assert.equal((await b.saldo(S, 'nevera_rapidas', 'carne_hamburguesa')).fisico, 14, 'consumo de receta una sola vez');
  const avisos = await b.q(`select titulo from notificaciones where rol = 'mesero' and tipo = 'listo' order by creada_en`);
  assert.equal(avisos.length, 2);
  assert.match(avisos[0].titulo, /Mesa 02/);

  // Se cobra una sola cuenta al final (y el cobro no vuelve a descontar porciones)
  await b.como(u.caja);
  const pago = await b.rpc('confirmar_cobro', { p_op: op(), p_cuenta: e1.cuenta_id, p_monto: 39000, p_medio: 'nequi' });
  assert.equal(Number(pago.saldo), 0);
  assert.equal((await b.saldo(S, 'armado', 'porc_hawaiana')).fisico, 14);
  assert.equal((await b.q(`select 1 from v_por_cobrar where sede_id = $1`, [S])).length, 0);
  await b.como(u.mesero);
  await b.rpc('liberar_mesa', { p_cuenta: e1.cuenta_id });
  assert.equal((await b.uno(`select estado from cuentas where id = $1`, [e1.cuenta_id])).estado, 'cerrada');
});

test('3 · Mostrador vende 4 Hawaianas y Caja confirma dos veces: un pago, una comanda, una reducción', async () => {
  const { b, S, u } = await preparar();
  const haw = await b.producto('Porción Hawaiana');
  await b.como(u.caja);
  const o = op();
  const args = { p_op: o, p_sede: S, p_tipo: 'mostrador', p_lineas: JSON.stringify([linea(haw, 4)]), p_medio: 'efectivo' };
  const r1 = await b.rpc('cobrar_mostrador', args);
  const r2 = await b.rpc('cobrar_mostrador', args);
  assert.equal(r2.pago_id, r1.pago_id);
  assert.equal(r2.repetida, true);
  assert.equal((await b.uno(`select count(*)::int n from pagos`)).n, 1);
  assert.equal((await b.uno(`select count(*)::int n from comandas`)).n, 1);
  assert.equal((await b.uno(`select sum(lp.cantidad)::float n from lineas_comanda lc join lineas_pedido lp on lp.id = lc.linea_pedido_id`)).n, 4);
  const s = await b.saldo(S, 'armado', 'porc_hawaiana');
  assert.equal(s.disponible, 12, '16 − 4 una sola vez');
  assert.equal((await b.uno(`select total::float from cuentas`)).total, 28000);
  // Consulta de estado incierto: el cobro quedó registrado
  assert.ok(await b.rpc('consultar_operacion', { p_op: o }));
});

test('4 · Cocina retira carne, Producción queda en 7: tarea automática y Administración la ve', async () => {
  const { b, S, u } = await preparar();
  const carne = await b.insumo('carne_hamburguesa');
  await b.como(u.rapidas);
  await b.rpc('trasladar', { p_op: op(), p_sede: S, p_origen: 'produccion', p_destino: 'nevera_rapidas',
    p_items: JSON.stringify([{ insumo_id: carne, cantidad: 5 }]) });
  assert.equal((await b.saldo(S, 'produccion', 'carne_hamburguesa')).fisico, 7);
  assert.equal((await b.saldo(S, 'nevera_rapidas', 'carne_hamburguesa')).fisico, 20, 'resta y suma en la misma operación');

  const tareas = await b.tareasAbiertas(S, 'insumos', 'Preparar carne de hamburguesa');
  assert.equal(tareas.length, 1);
  assert.equal(tareas[0].origen, 'automatica');
  assert.match(tareas[0].detalle, /Quedan 7 porcion/);
  const aviso = await b.q(`select * from notificaciones where rol = 'admin' and tipo = 'stock_bajo'`);
  assert.equal(aviso.length, 1);

  // Sigue bajando 7 → 6 → 4: el mismo aviso y la misma tarea
  await b.rpc('trasladar', { p_op: op(), p_sede: S, p_origen: 'produccion', p_destino: 'nevera_rapidas',
    p_items: JSON.stringify([{ insumo_id: carne, cantidad: 1 }]) });
  await b.rpc('trasladar', { p_op: op(), p_sede: S, p_origen: 'produccion', p_destino: 'nevera_rapidas',
    p_items: JSON.stringify([{ insumo_id: carne, cantidad: 2 }]) });
  assert.equal((await b.tareasAbiertas(S, 'insumos', 'Preparar carne de hamburguesa')).length, 1);
  assert.equal((await b.uno(`select count(*)::int n from alertas_stock where estado='activa'`)).n, 1);
  assert.match((await b.tareasAbiertas(S, 'insumos', 'Preparar carne de hamburguesa'))[0].detalle, /Quedan 4/);

  // Producción guarda un lote de 20: sube el stock, la tarea queda lista y la alerta se cierra
  await b.como(u.insumos);
  await b.rpc('tarea_empezar', { p_tarea: tareas[0].id });
  await b.rpc('registrar_produccion', { p_op: op(), p_sede: S, p_insumo: carne, p_cantidad: 20 });
  assert.equal((await b.saldo(S, 'produccion', 'carne_hamburguesa')).fisico, 24);
  const t = await b.uno(`select estado, tomada_por, terminada_por from tareas where id = $1`, [tareas[0].id]);
  assert.deepEqual([t.estado, t.tomada_por, t.terminada_por], ['lista', u.insumos, u.insumos]);
  assert.equal((await b.uno(`select count(*)::int n from alertas_stock where estado='activa'`)).n, 0);
});

test('4b · Lote que no alcanza: el trabajo queda hecho y queda UNA reposición pendiente', async () => {
  const { b, S, u } = await preparar();
  const carne = await b.insumo('carne_res');           // mínimo 50 en Producción, hay 100
  await b.como(u.rapidas);
  await b.rpc('trasladar', { p_op: op(), p_sede: S, p_origen: 'produccion', p_destino: 'nevera_rapidas',
    p_items: JSON.stringify([{ insumo_id: carne, cantidad: 80 }]) });  // quedan 20
  await b.como(u.insumos);
  await b.rpc('registrar_produccion', { p_op: op(), p_sede: S, p_insumo: carne, p_cantidad: 10 }); // 30, sigue bajo
  const todas = await b.q(`select estado from tareas where titulo = 'Preparar carne de res' order by creada_en`);
  assert.deepEqual(todas.map((t) => t.estado), ['lista', 'pendiente']);
});

test('5 · Administración cambia el mínimo de 7 a 10 cuando quedan 8: se crea alerta y tarea', async () => {
  const { b, S, u } = await preparar();
  const carne = await b.insumo('carne_hamburguesa');
  await b.como(u.rapidas);
  await b.rpc('trasladar', { p_op: op(), p_sede: S, p_origen: 'produccion', p_destino: 'nevera_rapidas',
    p_items: JSON.stringify([{ insumo_id: carne, cantidad: 4 }]) });   // quedan 8
  assert.equal((await b.tareasAbiertas(S, 'insumos', 'Preparar carne de hamburguesa')).length, 0);
  await b.como(u.admin);
  await b.q(`update reglas_stock set minimo = 10 where sede_id = $1 and insumo_id = $2 and rol_destino = 'insumos'`, [S, carne]);
  const t = await b.tareasAbiertas(S, 'insumos', 'Preparar carne de hamburguesa');
  assert.equal(t.length, 1);
  assert.match(t[0].detalle, /Quedan 8 porcion.*mínimo 10/);
  // Pausar la regla cierra la alerta y retira el pendiente
  await b.q(`update reglas_stock set activa = false where sede_id = $1 and insumo_id = $2 and rol_destino = 'insumos'`, [S, carne]);
  assert.equal((await b.tareasAbiertas(S, 'insumos', 'Preparar carne de hamburguesa')).length, 0);
});

test('6 · 2 de 4 listas · 50 % y llega una automática → 2 de 5 · 40 %', async () => {
  const { b, S, u } = await preparar();
  await soloPlantillasDeEjemplo(b);
  await b.como(u.insumos);
  await b.rpc('iniciar_turno', { p_sede: S, p_rol: 'insumos' });           // 2 tareas de plantilla
  await b.como(u.admin);
  await b.rpc('tarea_crear', { p_sede: S, p_rol: 'insumos', p_titulo: 'Lavar ollas' });
  await b.rpc('tarea_crear', { p_sede: S, p_rol: 'insumos', p_titulo: 'Etiquetar salsas', p_prioridad: 'alta' });
  await b.como(u.insumos);
  const ts = await b.q(`select id from tareas where sede_id = $1 and rol = 'insumos' order by creada_en limit 2`, [S]);
  for (const t of ts) await b.rpc('tarea_completar', { p_tarea: t.id });
  const prog = async () => b.uno(`select * from progreso_tareas($1, 'insumos', $2)`, [S, u.insumos]);
  assert.deepEqual(await prog(), { listas: 2, total: 4, porcentaje: 50 });

  await b.como(u.rapidas);
  await b.rpc('trasladar', { p_op: op(), p_sede: S, p_origen: 'produccion', p_destino: 'nevera_rapidas',
    p_items: JSON.stringify([{ insumo_id: await b.insumo('carne_hamburguesa'), cantidad: 5 }]) });
  assert.deepEqual(await prog(), { listas: 2, total: 5, porcentaje: 40 });
  // Administración ve lo mismo (vista del área)
  assert.deepEqual(await b.uno(`select * from progreso_tareas($1, 'insumos')`, [S]), { listas: 2, total: 5, porcentaje: 40 });
});

test('7 · Armado registra media rueda y dos personales: saldos distintos y bases reales', async () => {
  const { b, S, u } = await preparar();
  await b.como(u.armado);
  await cogerTortas(b, S, 'torta_grande', 1);
  await cogerTortas(b, S, 'torta_pequena', 2);
  await b.rpc('registrar_armado', { p_op: op(), p_sede: S, p_tipo: 'rueda', p_resultado: await b.insumo('porc_hawaiana'), p_cantidad: 4, p_tortas: 0.5 });
  await b.rpc('registrar_armado', { p_op: op(), p_sede: S, p_tipo: 'personales', p_resultado: await b.insumo('pers_hawaiana'), p_cantidad: 2, p_tortas: 2 });
  assert.equal((await b.saldo(S, 'armado', 'porc_hawaiana')).fisico, 20);
  assert.equal((await b.saldo(S, 'armado', 'pers_hawaiana')).fisico, 6);
  assert.equal((await b.saldo(S, 'tortas', 'torta_grande')).fisico, 19);
  assert.equal((await b.saldo(S, 'tortas', 'torta_pequena')).fisico, 13);
  assert.equal((await b.saldo(S, 'armado', 'torta_grande')).fisico, 0.5, 'la media torta que sobró queda en Armado');
  assert.equal((await b.saldo(S, 'armado', 'torta_pequena')).fisico, 0);
  assert.equal((await b.saldo(S, 'armado', 'salsa_ajo')).fisico, 2000 - 4 * 10 - 2 * 30);
});

test('7b · Tortas grandes: 20 hechas, Armado usa 15, alerta desde 8 y actualiza hasta 5', async () => {
  const { b, S, u } = await preparar();
  await b.como(u.admin);
  await b.rpc('ajustar_stock', { p_op: op(), p_sede: S, p_ubicacion: 'tortas', p_insumo: await b.insumo('torta_grande'), p_nuevo: 0, p_motivo: 'Prueba desde cero' });
  await b.como(u.tortas);
  await b.rpc('registrar_tortas', { p_op: op(), p_sede: S, p_monjes_recibidos: 10, p_monjes_usados: 10, p_grandes: 20, p_pequenas: 0 });
  await b.como(u.armado);
  const haw = await b.insumo('porc_hawaiana');
  await cogerTortas(b, S, 'torta_grande', 12);
  for (let i = 0; i < 12; i++) await b.rpc('registrar_armado', { p_op: op(), p_sede: S, p_tipo: 'rueda', p_resultado: haw, p_cantidad: 8, p_tortas: 1 });
  let t = await b.tareasAbiertas(S, 'tortas', 'Reponer tortas grandes');
  assert.equal(t.length, 1);
  assert.match(t[0].detalle, /Quedan 8 /);
  await cogerTortas(b, S, 'torta_grande', 3);
  for (let i = 0; i < 3; i++) await b.rpc('registrar_armado', { p_op: op(), p_sede: S, p_tipo: 'rueda', p_resultado: haw, p_cantidad: 8, p_tortas: 1 });
  t = await b.tareasAbiertas(S, 'tortas', 'Reponer tortas grandes');
  assert.equal(t.length, 1);
  assert.match(t[0].detalle, /Quedan 5 /);
});

test('8 · Se piden 2 L de citronela y llega 1 L: entra 1 L y queda 1 L pendiente', async () => {
  const { b, S, u } = await preparar();
  await b.como(u.admin);
  const citro = await b.insumo('citronela');
  const antes = (await b.saldo(S, 'servicio', 'citronela')).fisico;
  const orden = await b.rpc('crear_orden_compra', { p_sede: S, p_proveedor: null,
    p_lineas: JSON.stringify([{ insumo_id: citro, cantidad: 2000, ubicacion: 'servicio' }]) });
  await b.rpc('marcar_orden_pedida', { p_orden: orden });
  const lc = await b.uno(`select id from lineas_compra where orden_id = $1`, [orden]);
  await b.rpc('recibir_compra', { p_op: op(), p_orden: orden, p_lineas: JSON.stringify([{ linea_compra_id: lc.id, cantidad: 1000 }]) });
  assert.equal((await b.saldo(S, 'servicio', 'citronela')).fisico, antes + 1000);
  const l = await b.uno(`select (cantidad - recibido)::float pendiente from lineas_compra where id = $1`, [lc.id]);
  assert.equal(l.pendiente, 1000);
  assert.equal((await b.uno(`select estado from ordenes_compra where id = $1`, [orden])).estado, 'parcial');
});

test('9 · Administración crea una tercera sede con mesas, estaciones, saldos y reglas propios', async () => {
  const { b, S, u } = await preparar();
  const jefe = await b.usuario('Jefe', [[S, 'ceo']]);
  await b.como(jefe);
  const norte = await b.rpc('crear_sede', { p_nombre: 'Sede Norte', p_mesas: 8 });
  const n = await b.uno(`select
      (select count(*)::int from mesas where sede_id = $1) mesas,
      (select count(*)::int from estaciones where sede_id = $1) estaciones,
      (select count(*)::int from ubicaciones_stock where sede_id = $1) ubicaciones,
      (select count(*)::int from reglas_stock where sede_id = $1) reglas,
      (select count(*)::int from productos_sede where sede_id = $1) productos`, [norte]);
  const p = await b.uno(`select count(*)::int reglas from reglas_stock where sede_id = $1`, [S]);
  assert.deepEqual(n, { mesas: 8, estaciones: 3, ubicaciones: 6, reglas: p.reglas, productos: 17 });   // 16 + la personal mitad y mitad
  assert.equal((await b.uno(`select ps.online from productos_sede ps join productos p on p.id = ps.producto_id where p.es_mitades and ps.sede_id = $1`, [norte])).online, false, 'la modalidad no sale en la tienda online');

  // Se asigna un mesero; su Mesa 02 es distinta de la Mesa 02 de Principal
  const meseroNorte = await b.usuario('MeseroNorte', [[norte, 'mesero']]);
  await b.como(jefe);
  await b.rpc('ajustar_stock', { p_op: op(), p_sede: norte, p_ubicacion: 'armado', p_insumo: await b.insumo('porc_hawaiana'), p_nuevo: 8, p_motivo: 'Saldo inicial' });
  const haw = await b.producto('Porción Hawaiana');
  await b.como(meseroNorte);
  const r = await b.rpc('enviar_pedido_mesa', { p_op: op(), p_sede: norte, p_mesa: 2, p_lineas: JSON.stringify([linea(haw, 1)]) });
  await b.como(u.mesero);
  const r2 = await b.rpc('enviar_pedido_mesa', { p_op: op(), p_sede: S, p_mesa: 2, p_lineas: JSON.stringify([linea(haw, 1)]) });
  assert.notEqual(r.cuenta_id, r2.cuenta_id);
  // El mesero de Norte no puede operar en Principal
  await b.como(meseroNorte);
  await assert.rejects(b.rpc('enviar_pedido_mesa', { p_op: op(), p_sede: S, p_mesa: 3, p_lineas: JSON.stringify([linea(haw, 1)]) }), /No tienes permiso/);
});

test('10 · Caja no puede cambiar precios ni ajustar stock; Administración sí y deja historial', async () => {
  const { b, S, u } = await preparar();
  const haw = await b.producto('Porción Hawaiana');
  const queso = await b.insumo('queso');
  await b.como(u.caja);
  await assert.rejects(b.rpc('cambiar_precio', { p_producto: haw, p_sede: S, p_precio: 1000 }), /Solo (Administración|el administrador)/);
  await assert.rejects(b.rpc('ajustar_stock', { p_op: op(), p_sede: S, p_ubicacion: 'armado', p_insumo: queso, p_nuevo: 1, p_motivo: 'robo' }), /Solo (Administración|el administrador)/);

  await b.como(u.admin);
  await assert.rejects(b.rpc('ajustar_stock', { p_op: op(), p_sede: S, p_ubicacion: 'armado', p_insumo: queso, p_nuevo: 4000, p_motivo: '' }), /motivo/);
  await b.rpc('cambiar_precio', { p_producto: haw, p_sede: S, p_precio: 7500 });
  await b.rpc('ajustar_stock', { p_op: op(), p_sede: S, p_ubicacion: 'armado', p_insumo: queso, p_nuevo: 4000, p_motivo: 'Conteo físico' });
  const h = await b.uno(`select precio_ant::float, precio_nuevo::float, perfil_id from precios_historial where producto_id = $1`, [haw]);
  assert.deepEqual(h, { precio_ant: 7000, precio_nuevo: 7500, perfil_id: u.admin });
  const m = await b.uno(`select saldo_ant::float, saldo_nuevo::float, motivo, perfil_id from movimientos_stock where tipo = 'ajuste' and motivo = 'Conteo físico'`);
  assert.deepEqual(m, { saldo_ant: 5000, saldo_nuevo: 4000, motivo: 'Conteo físico', perfil_id: u.admin });
  // Las ventas anteriores conservan su precio
  await b.como(u.mesero);
  const e = await b.rpc('enviar_pedido_mesa', { p_op: op(), p_sede: S, p_mesa: 5, p_lineas: JSON.stringify([linea(haw, 1)]) });
  assert.equal((await b.uno(`select precio_unit::float from lineas_pedido where pedido_id = $1`, [e.pedido_id])).precio_unit, 7500);
});

test('Extra · Mesero: portapizzas, falta de cartones y reportes a Administración', async () => {
  const { b, S, u } = await preparar();
  await b.como(u.admin);
  await b.rpc('ajustar_stock', { p_op: op(), p_sede: S, p_ubicacion: 'servicio', p_insumo: await b.insumo('portapizza'), p_nuevo: 25, p_motivo: 'Conteo' });
  const t = await b.tareasAbiertas(S, 'mesero', 'Armar portapizzas');
  assert.equal(t.length, 1);
  await b.como(u.mesero);
  await b.rpc('armar_portapizzas', { p_op: op(), p_sede: S, p_cantidad: 10 });
  assert.equal((await b.saldo(S, 'servicio', 'portapizza')).fisico, 35);
  assert.equal((await b.uno(`select estado from tareas where id = $1`, [t[0].id])).estado, 'lista', 'la hizo alguien del área');
  const r = await b.rpc('armar_portapizzas', { p_op: op(), p_sede: S, p_cantidad: 500 });
  assert.equal(r.ok, false);
  assert.equal((await b.tareasAbiertas(S, 'admin', 'Comprar cartones')).length, 1);
  await b.rpc('reportar_stock', { p_sede: S, p_ubicacion: 'servicio', p_insumo: await b.insumo('citronela'), p_tipo: 'queda_poco' });
  assert.equal((await b.tareasAbiertas(S, 'admin', 'Revisar compra · Citronela')).length, 1);
});

test('Extra · Cancelar: antes de preparar libera la reserva; después queda como merma', async () => {
  const { b, S, u } = await preparar();
  const haw = await b.producto('Porción Hawaiana');
  await b.como(u.mesero);
  const e = await b.rpc('enviar_pedido_mesa', { p_op: op(), p_sede: S, p_mesa: 3, p_lineas: JSON.stringify([linea(haw, 2)]) });
  const lp = await b.uno(`select id from lineas_pedido where pedido_id = $1`, [e.pedido_id]);
  await b.rpc('cancelar_linea', { p_linea: lp.id, p_motivo: 'Cliente cambió' });
  const s = await b.saldo(S, 'armado', 'porc_hawaiana');
  assert.deepEqual([s.fisico, s.reservado], [16, 0]);
  assert.equal((await b.uno(`select total::float from cuentas where id = $1`, [e.cuenta_id])).total, 0);
  assert.equal((await b.uno(`select estado from comandas where pedido_id = $1`, [e.pedido_id])).estado, 'cancelada');
});

test('Extra · Turnos, base de caja y gastos: efectivo esperado', async () => {
  const { b, S, u } = await preparar();
  await soloPlantillasDeEjemplo(b);
  await b.como(u.caja);
  await b.rpc('iniciar_turno', { p_sede: S, p_rol: 'caja' });
  const tBase = await b.uno(`select id from tareas where titulo = 'Registrar base' and sede_id = $1`, [S]);
  await b.rpc('registrar_base', { p_op: op(), p_sede: S, p_base: 100000 });
  assert.equal((await b.uno(`select estado from tareas where id = $1`, [tBase.id])).estado, 'lista');
  await b.rpc('registrar_gasto', { p_op: op(), p_sede: S, p_categoria: 'Insumos', p_concepto: 'Hielo', p_valor: 8000, p_responsable: 'Caja', p_medio: 'efectivo' });
  await b.rpc('cobrar_mostrador', { p_op: op(), p_sede: S, p_tipo: 'llevar', p_lineas: JSON.stringify([linea(await b.producto('Gaseosa'), 2)]), p_medio: 'efectivo' });
  const c = await b.uno(`select base::float, cobrado::float, gastos::float, efectivo_esperado::float from v_caja_turnos where sede_id = $1`, [S]);
  assert.deepEqual(c, { base: 100000, cobrado: 8000, gastos: 8000, efectivo_esperado: 100000 });
  assert.equal((await b.saldo(S, 'bodega', 'gaseosa')).fisico, 46);
  const turno = await b.uno(`select rol, fin from turnos where perfil_id = $1`, [u.caja]);
  assert.equal(turno.rol, 'caja');
  await b.rpc('finalizar_turno', {});
  assert.ok((await b.uno(`select fin from turnos where perfil_id = $1`, [u.caja])).fin);
});

test('Extra · Reposición: el área repone y su tarea queda lista; si se marca lista con stock bajo, nace otra', async () => {
  const { b, S, u } = await preparar();
  const haw = await b.insumo('porc_hawaiana');
  await b.como(u.admin);
  await b.rpc('ajustar_stock', { p_op: op(), p_sede: S, p_ubicacion: 'armado', p_insumo: haw, p_nuevo: 4, p_motivo: 'Prueba' });
  let [t] = await b.tareasAbiertas(S, 'armado', 'Armar Hawaiana');
  await b.como(u.armado);
  await b.rpc('tarea_empezar', { p_tarea: t.id });
  await cogerTortas(b, S, 'torta_grande', 1);
  await b.rpc('registrar_armado', { p_op: op(), p_sede: S, p_tipo: 'rueda', p_resultado: haw, p_cantidad: 8, p_tortas: 1 });
  assert.equal((await b.uno(`select estado, terminada_por from tareas where id = $1`, [t.id])).estado, 'lista');
  // Marcar lista a mano con stock bajo: la necesidad sigue visible
  await b.como(u.admin);
  await b.rpc('ajustar_stock', { p_op: op(), p_sede: S, p_ubicacion: 'armado', p_insumo: haw, p_nuevo: 3, p_motivo: 'Prueba' });
  [t] = await b.tareasAbiertas(S, 'armado', 'Armar Hawaiana');
  await b.como(u.armado);
  await b.rpc('tarea_completar', { p_tarea: t.id });
  const abiertas = await b.tareasAbiertas(S, 'armado', 'Armar Hawaiana');
  assert.equal(abiertas.length, 1);
  assert.notEqual(abiertas[0].id, t.id);
});

test('Fase 4 · Administración crea usuarios con rol y sede; Caja no puede', async () => {
  const { b, S, u } = await preparar();
  await b.como(u.caja);
  await assert.rejects(b.rpc('admin_crear_usuario', { p_correo: 'x@y.co', p_clave: '123456', p_nombre: 'X', p_accesos: '[]' }), /Solo Administración/);
  await b.como(u.admin);
  const id = await b.rpc('admin_crear_usuario', { p_correo: 'Nueva@MaxPizza.co', p_clave: 'clave123', p_nombre: 'Laura',
    p_accesos: JSON.stringify([{ sede_id: S, rol: 'mesero' }]) });
  const p = await b.uno(`select p.nombre, p.correo, a.rol from perfiles p join accesos_sede a on a.perfil_id = p.id where p.id = $1`, [id]);
  assert.deepEqual(p, { nombre: 'Laura', correo: 'nueva@maxpizza.co', rol: 'mesero' });
  await assert.rejects(b.rpc('admin_crear_usuario', { p_correo: 'nueva@maxpizza.co', p_clave: 'clave123', p_nombre: 'Otra', p_accesos: '[]' }), /Ya existe/);
  await b.rpc('admin_activar_usuario', { p_perfil: id, p_activo: false });
  assert.equal((await b.uno(`select activo from perfiles where id = $1`, [id])).activo, false);
  assert.ok((await b.uno(`select banned_until from auth.users where id = $1`, [id])).banned_until);
});

test('Fase 4 · Precio editado directo por Administración deja historial; análisis cuenta uso y merma', async () => {
  const { b, S, u } = await preparar();
  const haw = await b.producto('Porción Hawaiana');
  await b.como(u.admin);
  await b.q(`update productos_sede set precio = 8000 where producto_id = $1 and sede_id = $2`, [haw, S]);
  const h = await b.q(`select precio_ant::float, precio_nuevo::float from precios_historial where producto_id = $1 and sede_id = $2 and precio_ant is not null`, [haw, S]);
  assert.deepEqual(h, [{ precio_ant: 7000, precio_nuevo: 8000 }]);
  // Venta preparada y luego cancelada → merma de 2 porciones
  await b.como(u.mesero);
  const e = await b.rpc('enviar_pedido_mesa', { p_op: op(), p_sede: S, p_mesa: 9, p_lineas: JSON.stringify([{ producto_id: haw, cantidad: 2 }]) });
  const [c] = await b.q(`select id from comandas where pedido_id = $1`, [e.pedido_id]);
  await b.como(u.caja);
  await b.rpc('comanda_estado', { p_comanda: c.id, p_estado: 'en_preparacion' });
  await b.como(u.mesero);
  const lp = await b.uno(`select id from lineas_pedido where pedido_id = $1`, [e.pedido_id]);
  await b.rpc('cancelar_linea', { p_linea: lp.id, p_motivo: 'Se quemó' });
  await b.como(u.admin);
  const a = await b.uno(`select usado::float, merma::float, existencia::float from analisis_consumo($1, 7) where insumo = 'Porciones Hawaiana'`, [S]);
  assert.deepEqual(a, { usado: 2, merma: 2, existencia: 14 });
});

test('Tienda · Fase 1: el menú público sale del mismo catálogo, por sede, y respeta "se vende online"', async () => {
  const { b, S, u } = await preparar();
  const R = b.sedes['El Refugio'];
  await b.como(null);   // cliente sin cuenta
  const sedes = await b.q(`select nombre from tienda_sedes()`);
  assert.deepEqual(sedes.map((s) => s.nombre).sort(), ['El Refugio', 'Sede Principal']);
  const menu = await b.q(`select nombre, precio::float from tienda_catalogo($1)`, [S]);
  assert.equal(menu.length, 16);
  const haw = await b.producto('Porción Hawaiana');
  await b.como(u.admin);
  await b.q(`update productos_sede set online = false where producto_id = $1 and sede_id = $2`, [haw, S]);
  await b.q(`update productos_sede set precio = 9000 where producto_id = $1 and sede_id = $2`, [haw, R]);
  await b.como(null);
  assert.equal((await b.q(`select 1 from tienda_catalogo($1) where id = $2`, [S, haw])).length, 0);
  assert.equal((await b.uno(`select precio::float from tienda_catalogo($1) where id = $2`, [R, haw])).precio, 9000);
});

test('Tienda · Fase 2: ajustes, zonas y adicionales por sede, públicos y de solo lectura', async () => {
  const { b, S } = await preparar();
  await b.como(null);
  const info = (await b.uno(`select tienda_info($1) as i`, [S])).i;
  assert.equal(info.ajustes.abierta, true);
  assert.deepEqual(info.ajustes.medios, ['efectivo', 'nequi', 'transferencia']);
  assert.equal(info.zonas.length, 3);
  const ham = await b.producto('Hamburguesa');
  assert.deepEqual(info.opciones.filter((o) => o.producto_id === ham).map((o) => o.nombre), ['Doble carne', 'Extra queso', 'Porción extra de papas']);
  const pers = await b.producto('Personal Hawaiana');
  assert.equal(info.opciones.find((o) => o.producto_id === pers).nombre, 'Extra queso');
});

test('Tienda · Fase 3: el pedido online entra al mismo motor, precio del servidor, idempotente', async () => {
  const { b, S, u } = await preparar();
  await b.como(null);
  const info = (await b.uno(`select tienda_info($1) as i`, [S])).i;
  const pers = await b.producto('Personal Hawaiana');
  const ham = await b.producto('Hamburguesa');
  const queso = info.opciones.find((o) => o.producto_id === pers).id;
  const zona = info.zonas.find((z) => +z.tarifa === 5000).id;
  const datos = { nombre: 'Ana Pérez', celular: '300 123 4567', entrega: 'domicilio', direccion: 'Calle 10 # 5-20',
    barrio: 'Centro', zona_id: zona, medio: 'efectivo', paga_con: '70000' };
  // El navegador manda un precio inventado: el servidor lo ignora
  const lineas = [{ producto_id: pers, cantidad: 2, opciones: [queso], nota: 'Sin piña', precio: 1 }, { producto_id: ham, cantidad: 1, opciones: [] }];
  const o = op();
  const r = await b.rpc('tienda_crear_pedido', { p_op: o, p_sede: S, p_lineas: JSON.stringify(lineas), p_datos: JSON.stringify(datos) });
  assert.equal(r.subtotal, 2 * 19000 + 18000);
  assert.equal(r.total, 2 * 19000 + 18000 + 5000);
  assert.match(r.codigo, /^[A-Z2-9]{6}$/);
  const r2 = await b.rpc('tienda_crear_pedido', { p_op: o, p_sede: S, p_lineas: JSON.stringify(lineas), p_datos: JSON.stringify(datos) });
  assert.equal(r2.codigo, r.codigo, 'doble toque no duplica');

  await b.como(u.caja);
  const ped = await b.uno(`select count(*)::int n, sum(total)::float total from pedidos_online where sede_id = $1`, [S]);
  assert.deepEqual(ped, { n: 1, total: 61000 });
  const com = await b.q(`select e.codigo est, lp.observacion obs, lp.precio_unit::float precio from comandas c join estaciones e on e.id = c.estacion_id
    join lineas_comanda lc on lc.comanda_id = c.id join lineas_pedido lp on lp.id = lc.linea_pedido_id where c.sede_id = $1 order by e.codigo`, [S]);
  assert.deepEqual(com, [
    { est: 'armado', obs: 'ONLINE · + Extra queso · Sin piña', precio: 19000 },
    { est: 'rapidas', obs: 'ONLINE', precio: 18000 },
  ]);

  // Validaciones del servidor
  await b.como(null);
  const mal = (d, l = lineas) => b.rpc('tienda_crear_pedido', { p_op: op(), p_sede: S, p_lineas: JSON.stringify(l), p_datos: JSON.stringify({ ...datos, ...d }) });
  await assert.rejects(mal({ celular: '123' }), /celular/);
  await assert.rejects(mal({ zona_id: '' }), /zona/);
  await assert.rejects(mal({ paga_con: '20000' }), /no alcanza/);
  await assert.rejects(mal({}, [{ producto_id: ham, cantidad: 1, opciones: [queso] }]), /adicional/);
  const vistos = await b.q(`select 1 from pedidos_online where puede_ver_sede(sede_id)`);
  assert.equal(vistos.length, 0, "un cliente no ve pedidos de otros");
});

test('Tienda · Fase 4: Caja confirma, cobra y entrega; la cocina avanza el estado; adicionales descuentan; cancelar libera', async () => {
  const { b, S, u } = await preparar();
  await b.como(null);
  const info = (await b.uno(`select tienda_info($1) as i`, [S])).i;
  const pers = await b.producto('Personal Hawaiana');
  const queso = info.opciones.find((o) => o.producto_id === pers).id;
  const zona = info.zonas[0].id;
  const datos = { nombre: 'Ana Pérez', celular: '3001234567', entrega: 'domicilio', direccion: 'Calle 10 # 5-20', barrio: 'Centro', zona_id: zona, medio: 'nequi' };
  const quesoId = await b.insumo('queso');
  const saldo = async () => +(await b.uno(`select fisico from saldos_stock s join ubicaciones_stock u on u.id = s.ubicacion_id
    where u.sede_id = $1 and u.codigo = 'armado' and s.insumo_id = $2`, [S, quesoId])).fisico;
  const antes = await saldo();
  const pedir = () => b.rpc('tienda_crear_pedido', { p_op: op(), p_sede: S,
    p_lineas: JSON.stringify([{ producto_id: pers, cantidad: 2, opciones: [queso] }]), p_datos: JSON.stringify(datos) });
  const r = await pedir();
  assert.equal(await saldo(), antes - 160, 'extra queso × 2 = 160 g');

  const po = await b.uno(`select id, cuenta_id, estado, comprobante_estado from pedidos_online where codigo = $1`, [r.codigo]);
  assert.equal(po.comprobante_estado, 'pendiente');
  await b.como(u.mesero);
  await assert.rejects(b.rpc('online_estado', { p_id: po.id, p_estado: 'confirmado' }), /permiso/);
  await b.como(u.caja);
  await b.rpc('online_comprobante', { p_id: po.id, p_ok: true });
  await b.rpc('online_estado', { p_id: po.id, p_estado: 'confirmado' });
  const com = await b.uno(`select id from comandas where pedido_id = (select pedido_id from pedidos_online where id = $1)`, [po.id]);
  await b.como(u.armado);   // la pizza personal la prepara Armado
  await b.rpc('comanda_estado', { p_comanda: com.id, p_estado: 'en_preparacion' });
  assert.equal((await b.uno(`select estado from pedidos_online where id = $1`, [po.id])).estado, 'en_preparacion');
  await b.rpc('comanda_estado', { p_comanda: com.id, p_estado: 'lista' });
  assert.equal((await b.uno(`select estado from pedidos_online where id = $1`, [po.id])).estado, 'listo');
  await b.como(u.caja);
  await b.rpc('online_estado', { p_id: po.id, p_estado: 'en_camino', p_domiciliario: 'Carlos' });
  await assert.rejects(b.rpc('online_estado', { p_id: po.id, p_estado: 'confirmado' }), /ya pasó/);
  await b.rpc('confirmar_cobro', { p_op: op(), p_cuenta: po.cuenta_id, p_monto: r.total, p_medio: 'nequi' });
  await b.rpc('online_estado', { p_id: po.id, p_estado: 'entregado' });
  const fin = await b.uno(`select o.estado, o.domiciliario, c.estado cuenta from pedidos_online o join cuentas c on c.id = o.cuenta_id where o.id = $1`, [po.id]);
  assert.deepEqual(fin, { estado: 'entregado', domiciliario: 'Carlos', cuenta: 'pagada' });

  // Cancelar uno sin preparar: libera las porciones reservadas
  await b.como(null);
  const r2 = await pedir();
  await b.como(u.caja);
  const po2 = await b.uno(`select id from pedidos_online where codigo = $1`, [r2.codigo]);
  const res = async () => +(await b.uno(`select coalesce(sum(cantidad),0) q from reservas_stock where estado = 'activa'`)).q;
  assert.ok(await res() > 0);
  await b.rpc('online_estado', { p_id: po2.id, p_estado: 'cancelado', p_motivo: 'Cliente no contestó' });
  assert.equal(await res(), 0);
  assert.equal((await b.uno(`select estado from cuentas where id = (select cuenta_id from pedidos_online where id = $1)`, [po2.id])).estado, 'anulada');
});

test('Tienda · Fase 5: el cliente sigue su pedido con código + celular; Administración ajusta la tarifa', async () => {
  const { b, S, u } = await preparar();
  await b.como(null);
  const info = (await b.uno(`select tienda_info($1) as i`, [S])).i;
  const ham = await b.producto('Hamburguesa');
  const r = await b.rpc('tienda_crear_pedido', { p_op: op(), p_sede: S,
    p_lineas: JSON.stringify([{ producto_id: ham, cantidad: 1, opciones: [], nota: 'Sin cebolla' }]),
    p_datos: JSON.stringify({ nombre: 'Ana Pérez', celular: '3001234567', entrega: 'domicilio', direccion: 'Calle 10 # 5-20', barrio: 'Centro', zona_id: info.zonas[0].id, medio: 'efectivo' }) });
  const seguir = (c, cel) => b.uno(`select tienda_seguimiento($1, $2) as s`, [c, cel]).then((x) => x.s);
  assert.equal(await seguir(r.codigo, '3009999999'), null, 'con otro celular no se ve');
  let s = await seguir(r.codigo.toLowerCase(), '300 123 4567');
  assert.equal(s.estado, 'recibido');
  assert.deepEqual(s.lineas, [{ nombre: 'Hamburguesa', cantidad: 1, detalle: 'Sin cebolla' }]);

  await b.como(u.rapidas);
  const com = await b.uno(`select id from comandas where pedido_id = (select pedido_id from pedidos_online where codigo = $1)`, [r.codigo]);
  await b.rpc('comanda_estado', { p_comanda: com.id, p_estado: 'en_preparacion' });
  await b.como(u.caja);
  const po = await b.uno(`select id from pedidos_online where codigo = $1`, [r.codigo]);
  await assert.rejects(b.rpc('online_ajustar', { p_id: po.id, p_domiciliario: 'X', p_notas: null, p_domicilio: 0 }), /Solo Administración/);
  await b.como(u.admin);
  await b.rpc('online_ajustar', { p_id: po.id, p_domiciliario: 'Carlos Ruiz', p_notas: 'Cliente frecuente', p_domicilio: 0 });
  await b.como(u.caja);
  await b.rpc('online_estado', { p_id: po.id, p_estado: 'en_camino' });
  await b.como(null);
  s = await seguir(r.codigo, '3001234567');
  assert.equal(s.estado, 'en_camino');
  assert.equal(s.domiciliario, 'Carlos');
  assert.equal(+s.total, 18000, 'domicilio gratis tras el ajuste');
  assert.deepEqual(s.historial.map((h) => h.estado), ['en_preparacion', 'en_camino']);
  assert.equal(+(await b.uno(`select total from cuentas where id = (select cuenta_id from pedidos_online where id = $1)`, [po.id])).total, 18000);
});

test('Tienda · Fase 6: Administración edita la tienda; promociones automáticas y con código se calculan en el servidor', async () => {
  const { b, S, u } = await preparar();
  await b.como(u.admin);
  await b.q(`update tienda_ajustes set pedido_minimo = 20000, medios = array['efectivo','nequi'], nequi_numero = '3110000000' where sede_id = $1`, [S]);
  await b.q(`insert into zonas_domicilio (sede_id, nombre, tarifa) values ($1, 'Vereda', 9000)`, [S]);
  await b.q(`insert into promociones (nombre, tipo, valor, minimo) values ('10% en pedidos de $30.000', 'porcentaje', 10, 30000)`);
  await b.q(`insert into promociones (sede_id, nombre, tipo, valor, codigo) values ($1, 'Bienvenida', 'valor', 5000, 'HOLA')`, [S]);
  await b.como(u.caja);
  assert.equal((await b.uno(`select es_admin() a`)).a, false, "Caja no edita la tienda (la política exige es_admin)");

  await b.como(null);
  const info = (await b.uno(`select tienda_info($1) as i`, [S])).i;
  assert.equal(+info.ajustes.pedido_minimo, 20000);
  assert.deepEqual(info.ajustes.medios, ['efectivo', 'nequi']);
  assert.ok(info.zonas.some((z) => z.nombre === 'Vereda'));
  assert.deepEqual(info.promos.map((p) => p.nombre), ['10% en pedidos de $30.000'], 'la de código no se revela');
  assert.equal(info.hay_codigos, true);

  const ham = await b.producto('Hamburguesa');
  const vereda = info.zonas.find((z) => z.nombre === 'Vereda').id;
  const pedir = (cant, extra = {}) => b.rpc('tienda_crear_pedido', { p_op: op(), p_sede: S,
    p_lineas: JSON.stringify([{ producto_id: ham, cantidad: cant, opciones: [] }]),
    p_datos: JSON.stringify({ nombre: 'Ana Pérez', celular: '3001234567', entrega: 'domicilio', direccion: 'Calle 10 # 5-20', barrio: 'Centro', zona_id: vereda, medio: 'efectivo', ...extra }) });
  await assert.rejects(pedir(1, { medio: 'transferencia' }), /Medio de pago/);
  const r1 = await pedir(2);                       // 36.000 → 10% = 3.600
  assert.deepEqual([+r1.descuento, +r1.total], [3600, 36000 + 9000 - 3600]);
  const r2 = await pedir(2, { codigo_promo: 'hola' });   // la mejor: 5.000 con código
  assert.deepEqual([+r2.descuento, r2.promocion], [5000, 'Bienvenida']);
  await assert.rejects(pedir(2, { codigo_promo: 'NOEXISTE' }), /código de promoción/);
  const prev = (await b.uno(`select tienda_promo($1, 18000, null) p`, [S])).p;
  assert.equal(prev, null, 'con $18.000 no alcanza el mínimo de la promo');
  await b.como(u.caja);
  assert.equal(+(await b.uno(`select total from cuentas where id = (select cuenta_id from pedidos_online where codigo = $1)`, [r1.codigo])).total, 41400);
});

test('Domiciliarios: el primero que toca "Yo lo llevo" se lo queda; sale con el pedido listo y lo entrega', async () => {
  const { b, S, u } = await preparar();
  const d1 = await b.usuario('Carlos Ruiz', [[S, 'domiciliario']]);
  const d2 = await b.usuario('Pedro Gómez', [[S, 'domiciliario']]);
  await b.como(null);
  const info = (await b.uno(`select tienda_info($1) as i`, [S])).i;
  const ham = await b.producto('Hamburguesa');
  const r = await b.rpc('tienda_crear_pedido', { p_op: op(), p_sede: S, p_lineas: JSON.stringify([{ producto_id: ham, cantidad: 1, opciones: [] }]),
    p_datos: JSON.stringify({ nombre: 'Ana Pérez', celular: '3001234567', entrega: 'domicilio', direccion: 'Calle 10 # 5-20', barrio: 'Centro', zona_id: info.zonas[0].id, medio: 'efectivo' }) });
  const po = await b.uno(`select id, pedido_id from pedidos_online where codigo = $1`, [r.codigo]);

  await b.como(d1);
  await assert.rejects(b.rpc('domicilio_tomar', { p_id: po.id }), /no está disponible/, 'sin confirmar por Caja no se puede tomar');
  await b.como(u.caja);
  await b.rpc('online_estado', { p_id: po.id, p_estado: 'confirmado' });
  assert.equal((await b.uno(`select count(*)::int n from notificaciones where rol = 'domiciliario'`)).n, 1);

  await b.como(d1);
  await b.rpc('domicilio_tomar', { p_id: po.id });
  await b.como(d2);
  await assert.rejects(b.rpc('domicilio_tomar', { p_id: po.id }), /Ya lo tomó Carlos Ruiz/);
  await assert.rejects(b.rpc('domicilio_avanzar', { p_id: po.id, p_estado: 'en_camino' }), /no es tuyo/);

  await b.como(d1);
  await assert.rejects(b.rpc('domicilio_avanzar', { p_id: po.id, p_estado: 'en_camino' }), /esté listo/);
  await b.como(u.rapidas);
  const com = await b.uno(`select id from comandas where pedido_id = $1`, [po.pedido_id]);
  await b.rpc('comanda_estado', { p_comanda: com.id, p_estado: 'lista' });
  await b.como(d1);
  await b.rpc('domicilio_avanzar', { p_id: po.id, p_estado: 'en_camino' });
  await b.rpc('domicilio_avanzar', { p_id: po.id, p_estado: 'entregado' });
  const fin = await b.uno(`select estado, domiciliario from pedidos_online where id = $1`, [po.id]);
  assert.deepEqual(fin, { estado: 'entregado', domiciliario: 'Carlos Ruiz' });
});

test('Avisos push: cada quien guarda su celular solo para un rol que tiene', async () => {
  const { b, S, u } = await preparar();
  const d1 = await b.usuario('Carlos Ruiz', [[S, 'domiciliario']]);
  await b.como(d1);
  await b.rpc('push_guardar', { p_sede: S, p_rol: 'domiciliario', p_endpoint: 'https://push.ejemplo/abc', p_p256dh: 'k', p_auth: 'a' });
  await b.rpc('push_guardar', { p_sede: S, p_rol: 'domiciliario', p_endpoint: 'https://push.ejemplo/abc', p_p256dh: 'k2', p_auth: 'a' });
  assert.equal((await b.uno(`select count(*)::int n from push_suscripciones`)).n, 1, 'el mismo celular no se repite');
  await assert.rejects(b.rpc('push_guardar', { p_sede: S, p_rol: 'caja', p_endpoint: 'https://push.ejemplo/x', p_p256dh: 'k', p_auth: 'a' }), /No tienes ese rol/);
  // Sin la dirección de la función configurada, las notificaciones siguen funcionando igual
  await b.como(u.admin);
  await b.q(`select notificar($1, 'domiciliario', null, 'prueba', 'Hola', null, null)`, [S]);
});

test('Combos: el combo se abre en sus productos, cada uno va a su cocina, y el total es el precio del combo', async () => {
  const { b, S, u } = await preparar();
  const pers = await b.producto('Personal Hawaiana');   // $16.000 · horno
  const gas = await b.producto('Gaseosa');              // $4.000 · sale de una vez
  const ham = await b.producto('Hamburguesa');          // $18.000 · tablet
  await b.como(u.admin);
  const c = await b.uno(`insert into combos (nombre, precio) values ('Personal + gaseosa', 18000) returning id`);
  await b.q(`insert into combo_items (combo_id, producto_id, cantidad) values ($1, $2, 1), ($1, $3, 1)`, [c.id, pers, gas]);
  await b.q(`update zonas_domicilio set minutos_min = 30, minutos_max = 45 where sede_id = $1`, [S]);
  await b.q(`update tienda_ajustes set whatsapp = '3001112233', banner_activo = true, banner_titulo = 'Noche de partido' where sede_id = $1`, [S]);

  await b.como(null);
  const info = (await b.uno(`select tienda_info($1) as i`, [S])).i;
  const combo = info.combos.find((x) => x.nombre === 'Personal + gaseosa');
  assert.equal(+combo.normal, 20000, 'por separado vale $20.000');
  assert.equal(info.ajustes.banner.titulo, 'Noche de partido');
  assert.equal(info.ajustes.whatsapp, '3001112233');
  assert.equal(info.zonas[0].minutos_max, 45);

  const r = await b.rpc('tienda_crear_pedido', { p_op: op(), p_sede: S,
    p_lineas: JSON.stringify([{ combo_id: c.id, cantidad: 2, nota: 'Bien fría' }, { producto_id: ham, cantidad: 1, opciones: [] }]),
    p_datos: JSON.stringify({ nombre: 'Ana Pérez', celular: '3001234567', entrega: 'recoger', medio: 'efectivo' }) });
  assert.equal(+r.subtotal, 2 * 18000 + 18000);

  await b.como(u.caja);
  const lineas = await b.q(`select pr.nombre, lp.cantidad::int cant, lp.precio_unit::float precio, lp.observacion obs from lineas_pedido lp
    join productos pr on pr.id = lp.producto_id join pedidos_online o on o.pedido_id = lp.pedido_id where o.codigo = $1 order by pr.nombre`, [r.codigo]);
  assert.deepEqual(lineas, [
    { nombre: 'Gaseosa', cant: 2, precio: 4000, obs: 'ONLINE · COMBO Personal + gaseosa' },
    { nombre: 'Hamburguesa', cant: 1, precio: 18000, obs: 'ONLINE' },
    { nombre: 'Personal Hawaiana', cant: 2, precio: 14000, obs: 'ONLINE · COMBO Personal + gaseosa · Bien fría' },
  ]);
  const est = await b.q(`select e.codigo from comandas c join estaciones e on e.id = c.estacion_id join pedidos_online o on o.pedido_id = c.pedido_id where o.codigo = $1 order by 1`, [r.codigo]);
  assert.deepEqual(est.map((x) => x.codigo), ['armado', 'rapidas'], 'la personal va a Armado');

  // Si un producto del combo deja de venderse en línea, el combo desaparece y no se puede pedir
  await b.como(u.admin);
  await b.q(`update productos_sede set online = false where producto_id = $1 and sede_id = $2`, [gas, S]);
  await b.como(null);
  assert.equal((await b.uno(`select tienda_info($1) as i`, [S])).i.combos.length, 0);
  await assert.rejects(b.rpc('tienda_crear_pedido', { p_op: op(), p_sede: S, p_lineas: JSON.stringify([{ combo_id: c.id, cantidad: 1 }]),
    p_datos: JSON.stringify({ nombre: 'Ana Pérez', celular: '3001234567', entrega: 'recoger', medio: 'efectivo' }) }), /del combo/);
});

test('Agotados: la tienda dice cuántas pizzas quedan; sin porciones sale en 0 y las comidas rápidas no tienen límite', async () => {
  const { b, S, u } = await preparar();
  await b.como(null);
  const ver = async (n) => (await b.uno(`select disponibles from tienda_catalogo($1) where nombre = $2`, [S, n])).disponibles;
  const antes = await ver('Personal Hawaiana');
  assert.ok(antes > 0);
  assert.equal(await ver('Hamburguesa'), null, 'comidas rápidas sin límite');
  // Se piden todas las que quedan → queda en 0 (reservadas)
  const pers = await b.producto('Personal Hawaiana');
  await b.como(u.mesero);
  await b.rpc('enviar_pedido_mesa', { p_op: op(), p_sede: S, p_mesa: 1, p_lineas: JSON.stringify([{ producto_id: pers, cantidad: antes }]) });
  await b.como(null);
  assert.equal(await ver('Personal Hawaiana'), 0);
});

test('V2 · Administrador CEO: ve todas las sedes y nombra admins; un admin solo ve y maneja sus sedes y no se da permisos', async () => {
  const b = await nuevaBase();
  const S = b.principal, R = b.sedes['El Refugio'];
  const ceo = await b.usuario('Jefe', [[S, 'ceo']]);
  const adm = await b.usuario('Admin Principal', [[S, 'admin']]);
  const mes = await b.usuario('Mesero Refugio', [[R, 'mesero']]);
  const app = async (sql, p = []) => { await b.q('begin'); try { await b.q('set local role authenticated'); const r = await b.q(sql, p); await b.q('commit'); return r; } catch (e) { await b.q('rollback'); throw e; } };
  const ver = async () => (await app(`select nombre from sedes order by nombre`)).map((x) => x.nombre);

  // CEO: todas las sedes, y puede crear una nueva
  await b.como(ceo);
  assert.deepEqual(await ver(), ['El Refugio', 'Sede Principal']);
  await b.rpc('crear_sede', { p_nombre: 'Sede 3', p_mesas: 5 });
  // Admin normal: solo su sede; no crea sedes
  await b.como(adm);
  assert.deepEqual(await ver(), ['Sede Principal']);
  await assert.rejects(b.rpc('crear_sede', { p_nombre: 'Sede 4', p_mesas: 5 }), /CEO/);
  // No se puede dar acceso a otra sede ni nombrarse/nombrar administradores
  await assert.rejects(app(`insert into accesos_sede (perfil_id, sede_id, rol) values ($1, $2, 'admin')`, [adm, R]));
  await assert.rejects(app(`insert into accesos_sede (perfil_id, sede_id, rol) values ($1, $2, 'caja')`, [adm, R]));
  await assert.rejects(b.rpc('admin_crear_usuario', { p_correo: 'otro@x.co', p_clave: '123456', p_nombre: 'Otro', p_accesos: JSON.stringify([{ sede_id: S, rol: 'admin' }]) }), /CEO/);
  // Sí crea personal en su sede, pero no toca personal de otra sede
  await b.rpc('admin_crear_usuario', { p_correo: 'cajero@x.co', p_clave: '123456', p_nombre: 'Cajero', p_accesos: JSON.stringify([{ sede_id: S, rol: 'caja' }]) });
  await assert.rejects(b.rpc('admin_activar_usuario', { p_perfil: mes, p_activo: false }), /No puedes/);
  await assert.rejects(b.rpc('configurar_mesas', { p_sede: R, p_total: 3 }), /administrador de esta sede/);
  assert.equal((await b.q(`select 1 from cuentas where sede_id = $1`, [R])).length, 0);

  // CEO nombra al admin también en El Refugio → ahora ve las dos
  await b.como(ceo);
  await app(`insert into accesos_sede (perfil_id, sede_id, rol) values ($1, $2, 'admin')`, [adm, R]);
  assert.equal((await b.q(`select * from ceo_administradores() where rol = 'admin'`))[0].sedes.length, 2);
  await b.como(adm);
  assert.deepEqual(await ver(), ['El Refugio', 'Sede Principal']);
  // Siempre queda al menos un CEO
  await b.como(ceo);
  await assert.rejects(app(`delete from accesos_sede where perfil_id = $1 and rol = 'ceo'`, [ceo]), /al menos un/);
});

test('V2 · Caja: resumen del turno separa efectivo y Nequi, calcula el esperado y el descuadre al cerrar', async () => {
  const { b, S, u } = await preparar();
  const haw = await b.producto('Porción Hawaiana');
  await b.como(u.caja);
  await b.rpc('registrar_base', { p_op: op(), p_sede: S, p_base: 100000 });
  const v = (n, m) => b.rpc('cobrar_mostrador', { p_op: op(), p_sede: S, p_tipo: 'mostrador', p_lineas: JSON.stringify([linea(haw, n)]), p_medio: m });
  await v(5, 'efectivo');   // 35.000
  await v(2, 'nequi');      // 14.000
  await b.rpc('registrar_gasto', { p_op: op(), p_sede: S, p_categoria: 'Aseo', p_concepto: 'Jabón', p_valor: 5000, p_responsable: null, p_medio: 'efectivo' });
  await b.rpc('registrar_gasto', { p_op: op(), p_sede: S, p_categoria: 'Aseo', p_concepto: 'Bolsas', p_valor: 3000, p_responsable: null, p_medio: 'nequi' });
  const opS = op();
  await b.rpc('caja_movimiento', { p_op: opS, p_sede: S, p_tipo: 'salida', p_monto: 10000, p_concepto: 'Retiro del dueño' });
  await b.rpc('caja_movimiento', { p_op: opS, p_sede: S, p_tipo: 'salida', p_monto: 10000, p_concepto: 'Retiro del dueño' }); // doble toque
  const mesa = await b.rpc('enviar_pedido_mesa', { p_op: op(), p_sede: S, p_mesa: 3, p_lineas: JSON.stringify([linea(haw, 1)]) });

  const r = await b.rpc('caja_resumen', { p_sede: S });
  assert.equal(+r.efectivo.ventas, 35000);
  assert.equal(+r.efectivo.gastos, 5000);
  assert.equal(+r.efectivo.salidas, 10000);
  assert.equal(+r.efectivo.esperado, 100000 + 35000 - 5000 - 10000, 'Nequi no entra al efectivo');
  assert.equal(r.nequi.length, 1);
  assert.equal(+r.nequi[0].monto, 14000);
  assert.equal(+r.vendido, 8 * 7000);
  assert.equal(+r.pendiente, 7000, 'la mesa 03 sin cobrar');
  assert.ok(mesa.cuenta_id);

  await assert.rejects(b.rpc('cerrar_caja', { p_sede: S, p_contado: 115000 }), /observación/);
  const c = await b.rpc('cerrar_caja', { p_sede: S, p_contado: 115000, p_observacion: 'Faltó un billete' });
  assert.equal(+c.diferencia, -5000);
  const t = await b.uno(`select efectivo_contado::float c, diferencia::float d, observacion from turnos_caja where sede_id = $1`, [S]);
  assert.deepEqual(t, { c: 115000, d: -5000, observacion: 'Faltó un billete' });
});

test('V2 · Avisos: personal va al armador, "lista" avisa solo a quien pidió, admin solo stock bajo, recordatorios a su hora', async () => {
  const { b, S, u } = await preparar();
  const mesero2 = await b.usuario('Mesero2', [[S, 'mesero']]);
  const pers = await b.producto('Personal Hawaiana');
  const haw = await b.producto('Porción Hawaiana');
  // Cada uno con su celular suscrito
  for (const [quien, rol] of [[u.mesero, 'mesero'], [mesero2, 'mesero'], [u.armado, 'armado'], [u.admin, 'admin'], [u.caja, 'caja']]) {
    await b.como(quien);
    await b.rpc('push_guardar', { p_sede: S, p_rol: rol, p_endpoint: `https://push.test/${rol}-${quien}`, p_p256dh: 'k', p_auth: 'a' });
  }
  const destinos = async (titulo) => {
    const n = await b.uno(`select id from notificaciones where titulo like $1 order by creada_en desc limit 1`, [titulo]);
    assert.ok(n, 'existe la notificación ' + titulo);
    return (await b.q(`select endpoint, titulo, cuerpo, url from push_destinos($1)`, [n.id]));
  };

  // Mesero pide 2 personales + 1 porción en la mesa 3
  await b.como(u.mesero);
  const e = await b.rpc('enviar_pedido_mesa', { p_op: op(), p_sede: S, p_mesa: 3, p_lineas: JSON.stringify([linea(pers, 2), linea(haw, 1)]) });
  const com = await b.q(`select c.id, e.codigo from comandas c join estaciones e on e.id = c.estacion_id where c.pedido_id = $1 order by 2`, [e.pedido_id]);
  assert.deepEqual(com.map((x) => x.codigo), ['armado', 'horno'], 'la personal va a Armado, la porción al horno');
  const aArmado = await destinos('🍕 Pizza personal solicitada%');
  assert.equal(aArmado.length, 1);
  assert.match(aArmado[0].endpoint, /armado/);
  assert.match(aArmado[0].cuerpo, /2 Personal Hawaiana[\s\S]*Solicitado por Mesero/);
  assert.match(aArmado[0].titulo, /MAX PIZZA · .*Mesa 03/);

  // Solo el armador mueve su comanda; al marcar lista avisa SOLO al mesero que la pidió
  const cArm = com.find((x) => x.codigo === 'armado').id;
  await b.como(u.caja);
  await assert.rejects(b.rpc('comanda_estado', { p_comanda: cArm, p_estado: 'en_preparacion' }));
  await b.como(u.armado);
  await b.rpc('comanda_estado', { p_comanda: cArm, p_estado: 'en_preparacion' });
  await b.rpc('comanda_estado', { p_comanda: cArm, p_estado: 'lista' });
  const lista = await destinos('🍕 Pizza personal lista%');
  assert.deepEqual(lista.map((x) => x.endpoint), [`https://push.test/mesero-${u.mesero}`], 'no le llega al otro mesero');
  assert.equal(lista[0].url, '/?abrir=comanda:' + cArm);

  // Administración: un reporte NO va al celular; el stock bajo SÍ
  await b.como(null);
  await b.q(`select notificar($1, 'admin', null, 'reporte', 'Reporte X', null, null)`, [S]);
  assert.equal((await destinos('Reporte X')).length, 0);
  await b.q(`select notificar($1, 'admin', null, 'stock_bajo', 'Stock bajo · Queso', 'Quedan 2', null)`, [S]);
  assert.equal((await destinos('Stock bajo · Queso')).length, 1);

  // Tarea con hora y recordatorio 10 min antes, que se repite cada día
  await b.como(u.admin);
  const t = await b.rpc('tarea_crear', { p_sede: S, p_rol: 'insumos', p_titulo: 'Preparar salsa de ajo', p_prioridad: 'alta', p_asignada: u.insumos, p_detalle: null, p_accion: null });
  await b.rpc('tarea_horario', { p_tarea: t, p_hora: new Date(Date.now() + 5 * 60000).toISOString(), p_recordar_min: 10, p_recordar_en: null, p_repeticion: 'diaria' });
  await b.como(null);
  assert.equal(await b.uno(`select enviar_recordatorios() n`).then((r) => r.n), 1);
  assert.equal(await b.uno(`select enviar_recordatorios() n`).then((r) => r.n), 0, 'no se repite el mismo recordatorio');
  const rec = await b.uno(`select perfil_id, titulo from notificaciones where tipo = 'recordatorio'`);
  assert.deepEqual(rec, { perfil_id: u.insumos, titulo: '⏰ Preparar salsa de ajo' });
  assert.equal((await b.q(`select 1 from tareas where titulo = 'Preparar salsa de ajo'`)).length, 2, 'quedó la de mañana');
});

test('V2 · Stock bajo: aplicar el mínimo a todas las sedes respeta las excepciones y crea una sola tarea por alerta', async () => {
  const b = await nuevaBase();
  const S = b.principal, R = b.sedes['El Refugio'];
  const jefe = await b.usuario('Jefe', [[S, 'ceo']]);
  const adm = await b.usuario('AdminP', [[S, 'admin']]);
  const queso = await b.insumo('queso');
  const aplicar = (sedes, minimo, excepcion = false) => b.rpc('regla_aplicar', { p_sedes: `{${sedes.join(',')}}`, p_ubicacion: 'bodega',
    p_insumo: queso, p_minimo: minimo, p_rol: 'insumos', p_prioridad: 'alta', p_texto: 'Reponer queso', p_accion: null, p_excepcion: excepcion });
  const minimos = async () => (await b.q(`select s.nombre, r.minimo::float m from reglas_stock r join sedes s on s.id = r.sede_id
    join ubicaciones_stock u on u.id = r.ubicacion_id where r.insumo_id = $1 and u.codigo = 'bodega' and r.rol_destino = 'insumos' order by 1`, [queso]));

  await b.como(jefe);
  await aplicar([S, R], 5000);
  assert.deepEqual(await minimos(), [{ nombre: 'El Refugio', m: 5000 }, { nombre: 'Sede Principal', m: 5000 }]);
  await aplicar([R], 2000, true);                       // El Refugio con mínimo propio
  const r = await aplicar([S, R], 8000);                 // "todas": no pisa la excepción
  assert.deepEqual(r.saltadas, ['El Refugio']);
  assert.deepEqual(await minimos(), [{ nombre: 'El Refugio', m: 2000 }, { nombre: 'Sede Principal', m: 8000 }]);
  // Una sola alerta y una sola tarea aunque se reevalúe varias veces (saldo de queso en bodega = 0 < mínimo)
  await aplicar([S], 9000);
  const al = await b.q(`select a.id from alertas_stock a join reglas_stock r on r.id = a.regla_id where r.sede_id = $1 and r.insumo_id = $2 and a.estado = 'activa'`, [S, queso]);
  assert.equal(al.length, 1);
  assert.equal((await b.q(`select 1 from tareas t join reglas_stock r on r.id = t.regla_id where r.sede_id = $1 and r.insumo_id = $2 and t.estado = 'pendiente'`, [S, queso])).length, 1);
  // Un admin de la Principal no toca El Refugio
  await b.como(adm);
  await assert.rejects(aplicar([S, R], 1), /tus sedes/);
});

test('V2 · Compras: necesidades por sede consolidadas con proveedor; borrar proveedor/producto conserva la historia', async () => {
  const b = await nuevaBase();
  const S = b.principal, R = b.sedes['El Refugio'];
  const jefe = await b.usuario('Jefe', [[S, 'ceo']]);
  const queso = await b.insumo('queso');
  await b.como(jefe);
  await b.rpc('regla_aplicar', { p_sedes: `{${S},${R}}`, p_ubicacion: 'bodega', p_insumo: queso, p_minimo: 5000, p_rol: 'admin',
    p_prioridad: 'alta', p_texto: 'Comprar queso', p_accion: null, p_excepcion: false });
  const pv = (await b.uno(`insert into proveedores (nombre, whatsapp) values ('Lácteos Don Pepe', '573001112233') returning id`)).id;
  await b.q(`insert into proveedor_insumos (proveedor_id, insumo_id, precio, unidad_compra, contenido) values ($1, $2, 20, 'bloque', 2500)`, [pv, queso]);
  const n = await b.q(`select sede, sugerido::float, proveedor, unidad_compra, contenido::float from necesidades_compra($1) where insumo_id = $2 order by sede`, [`{${S},${R}}`, queso]);
  assert.equal(n.length, 2, 'una fila por sede');
  assert.ok(n.every((x) => x.proveedor === 'Lácteos Don Pepe' && x.unidad_compra === 'bloque' && x.sugerido > 0));

  // Proveedor sin compras → se borra; con compras → se desactiva y la orden conserva su proveedor
  assert.equal(await b.rpc('proveedor_eliminar', { p_id: pv }), 'eliminado');
  const pv2 = (await b.uno(`insert into proveedores (nombre) values ('Cartones SAS') returning id`)).id;
  const orden = await b.rpc('crear_orden_compra', { p_sede: S, p_proveedor: pv2, p_lineas: JSON.stringify([{ insumo_id: queso, ubicacion: 'bodega', cantidad: 1000 }]) });
  assert.equal(await b.rpc('proveedor_eliminar', { p_id: pv2 }), 'desactivado');
  assert.equal((await b.uno(`select proveedor_id from ordenes_compra where id = $1`, [orden])).proveedor_id, pv2);

  // Producto vendido → se desactiva; producto nuevo sin ventas → se borra
  const caja = await b.usuario('Caja', [[S, 'caja']]);
  const haw = await b.producto('Porción Hawaiana');
  await b.como(caja);
  await b.rpc('cobrar_mostrador', { p_op: op(), p_sede: S, p_tipo: 'mostrador', p_lineas: JSON.stringify([{ producto_id: haw, cantidad: 1 }]), p_medio: 'efectivo' });
  await b.como(jefe);
  assert.equal(await b.rpc('producto_eliminar', { p_id: haw }), 'desactivado');
  assert.equal((await b.uno(`select activo from productos where id = $1`, [haw])).activo, false);
  const cat = (await b.uno(`select categoria_id from productos where id = $1`, [haw])).categoria_id;
  const nuevo = (await b.uno(`insert into productos (categoria_id, nombre, formato, estacion) values ($1, 'Prueba X', 'unidad', 'ninguna') returning id`, [cat])).id;
  assert.equal(await b.rpc('producto_eliminar', { p_id: nuevo }), 'eliminado');
});

test('V2 · Análisis: consumo real por período y sede; un admin no ve otras sedes; historial de tortas', async () => {
  const { b, S, u } = await preparar();
  const R = b.sedes['El Refugio'];
  const haw = await b.producto('Porción Hawaiana');
  await b.como(u.caja);
  await b.rpc('cobrar_mostrador', { p_op: op(), p_sede: S, p_tipo: 'mostrador', p_lineas: JSON.stringify([linea(haw, 3)]), p_medio: 'efectivo' });
  await b.como(u.tortas);
  await b.rpc('registrar_tortas', { p_op: op(), p_sede: S, p_monjes_recibidos: 4, p_monjes_usados: 2, p_grandes: 2, p_pequenas: 1 });
  await b.como(u.admin);
  const desde = new Date(Date.now() - 86400000).toISOString(), hasta = new Date(Date.now() + 86400000).toISOString();
  const filas = await b.q(`select * from analisis_periodo(null, $1, $2, 'dia')`, [desde, hasta]);
  assert.ok(filas.length > 0);
  assert.ok(filas.every((f) => f.sede_id === S), 'solo su sede');
  assert.ok(filas.some((f) => Number(f.comprado) > 0), 'monjes recibidos cuentan como comprado');
  assert.ok(filas.some((f) => Number(f.producido) > 0));
  const t = await b.q(`select tipo, sum(cantidad)::float c from produccion_tortas_historial(null, $1, $2, 'dia') group by tipo`, [desde, hasta]);
  assert.ok(t.length > 0);
  await b.como(await b.usuario('AdminR', [[R, 'admin']]));
  assert.ok((await b.q(`select sede_id from analisis_periodo(null, $1, $2, 'dia')`, [desde, hasta])).every((f) => f.sede_id === R), 'el admin de El Refugio no ve la Principal');
});

test('V2 · Pendientes: editar usuario, actividad por sede, probar aviso y quién tomó la comanda', async () => {
  const { b, S, u } = await preparar();
  const R = b.sedes['El Refugio'];
  await b.como(u.admin);
  await b.rpc('admin_editar_usuario', { p_perfil: u.mesero, p_nombre: 'Mesero Nuevo', p_correo: 'mesero.nuevo@maxpizza.test' });
  assert.deepEqual(await b.uno(`select p.nombre, u.email from perfiles p join auth.users u on u.id = p.id where p.id = $1`, [u.mesero]),
    { nombre: 'Mesero Nuevo', email: 'mesero.nuevo@maxpizza.test' });
  const otro = await b.usuario('MeseroR', [[R, 'mesero']]);
  await assert.rejects(b.rpc('admin_editar_usuario', { p_perfil: otro, p_nombre: 'X Y', p_correo: 'x@y.co' }), /No puedes/);

  // Comanda personal: queda quién la tomó; la actividad la muestra solo para la sede del admin
  const pers = await b.producto('Personal Hawaiana');
  await b.como(u.mesero);
  const e = await b.rpc('enviar_pedido_mesa', { p_op: op(), p_sede: S, p_mesa: 2, p_lineas: JSON.stringify([{ producto_id: pers, cantidad: 1 }]) });
  const c = await b.uno(`select id from comandas where pedido_id = $1`, [e.pedido_id]);
  await b.como(u.armado);
  await b.rpc('comanda_estado', { p_comanda: c.id, p_estado: 'en_preparacion' });
  assert.equal((await b.uno(`select tomada_por from comandas where id = $1`, [c.id])).tomada_por, u.armado);
  await b.como(u.admin);
  const act = await b.q(`select tipo, sede from actividad_reciente(null, 50)`);
  assert.ok(act.some((a) => a.tipo === 'pedido'));
  assert.ok(act.every((a) => a.sede === null || a.sede === 'Sede Principal'));

  // Probar aviso: sin celular suscrito no manda nada; con celular, le llega solo a uno mismo
  assert.equal(await b.rpc('push_probar', {}), 0);
  await b.rpc('push_guardar', { p_sede: S, p_rol: 'admin', p_endpoint: 'https://push.test/yo', p_p256dh: 'k', p_auth: 'a' });
  assert.equal(await b.rpc('push_probar', {}), 1);
  const n = await b.uno(`select id from notificaciones where tipo = 'prueba'`);
  assert.deepEqual((await b.q(`select endpoint from push_destinos($1)`, [n.id])).map((x) => x.endpoint), ['https://push.test/yo']);
});

test('V2 · Catálogo: duplicar, precios masivos, copiar entre sedes, ordenar e importar sin duplicar', async () => {
  const { b, S, u } = await preparar();
  const R = b.sedes['El Refugio'];
  const haw = await b.producto('Porción Hawaiana');
  await b.como(u.mesero);
  await assert.rejects(b.rpc('producto_duplicar', { p_id: haw }), /Administración/);
  await b.como(await b.usuario('CEO', [[S, 'ceo']]));

  // Duplicar: copia precios y receta, con otro nombre
  const copia = await b.rpc('producto_duplicar', { p_id: haw });
  const c = await b.uno(`select nombre, activo from productos where id = $1`, [copia]);
  assert.equal(c.nombre, 'Porción Hawaiana (copia)');
  assert.equal((await b.uno(`select count(*)::int n from productos_sede where producto_id = $1`, [copia])).n,
               (await b.uno(`select count(*)::int n from productos_sede where producto_id = $1`, [haw])).n);
  assert.ok((await b.uno(`select count(*)::int n from recetas r join receta_detalles d on d.receta_id = r.id where r.producto_id = $1 and r.vigente`, [copia])).n > 0);
  assert.equal((await b.uno(`select nombre from productos where id = $1`, [await b.rpc('producto_duplicar', { p_id: haw })])).nombre, 'Porción Hawaiana (copia 2)');

  // Precios masivos (+10 % redondeado a $100) y el historial queda
  const antes = Number((await b.uno(`select precio from productos_sede where producto_id = $1 and sede_id = $2`, [haw, S])).precio);
  assert.equal(await b.rpc('precios_masivo', { p_productos: [haw], p_sedes: [S], p_modo: 'porcentaje', p_valor: 10 }), 1);
  const despues = Number((await b.uno(`select precio from productos_sede where producto_id = $1 and sede_id = $2`, [haw, S])).precio);
  assert.equal(despues, Math.round(antes * 1.1 / 100) * 100);
  assert.ok((await b.uno(`select count(*)::int n from precios_historial where producto_id = $1 and precio_nuevo = $2`, [haw, despues])).n > 0);

  // Copiar precios de la Principal a El Refugio
  await b.rpc('precios_copiar', { p_origen: S, p_destinos: [R], p_productos: [haw] });
  assert.equal(Number((await b.uno(`select precio from productos_sede where producto_id = $1 and sede_id = $2`, [haw, R])).precio), despues);

  // Ordenar: la tienda respeta el orden dentro de la categoría
  await b.rpc('productos_ordenar', { p_ids: [copia, haw] });
  const menu = (await b.q(`select id from tienda_catalogo($1)`, [S])).map((x) => x.id);
  assert.ok(menu.indexOf(copia) < menu.indexOf(haw));

  // Importar: primero muestra, luego aplica; la segunda vez actualiza, no duplica
  const cat = (await b.uno(`select c.nombre from productos p join categorias c on c.id = p.categoria_id where p.id = $1`, [haw])).nombre;
  const filas = JSON.stringify([
    { nombre: 'Pizza Nueva', categoria: cat, formato: 'porción', estacion: 'horno', precios: { 'Sede Principal': '9000' } },
    { nombre: 'porción hawaiana', categoria: cat, formato: 'porcion', estacion: 'horno', precios: { 'Sede Principal': '8000' } },
    { nombre: 'Sin categoría', categoria: 'No existe' },
  ]);
  const vista = await b.q(`select accion from productos_importar($1, false)`, [filas]);
  assert.deepEqual(vista.map((x) => x.accion), ['crear', 'actualizar', 'error']);
  assert.equal((await b.uno(`select count(*)::int n from productos where nombre = 'Pizza Nueva'`)).n, 0, 'la vista previa no guarda');
  await b.q(`select * from productos_importar($1, true)`, [filas]);
  await b.q(`select * from productos_importar($1, true)`, [filas]);
  assert.equal((await b.uno(`select count(*)::int n from productos where nombre = 'Pizza Nueva'`)).n, 1);
  assert.equal(Number((await b.uno(`select precio from productos_sede where producto_id = $1 and sede_id = $2`, [haw, S])).precio), 8000);
});

test('Tareas operativas: cargadas por cargo, sin inventario duplicado, cierre a las 10 p. m. y la cadena no se corta', async () => {
  const { b, S, u } = await preparar();
  const R = b.sedes['El Refugio'];
  const prog = await b.q(`select sede_id, rol, titulo, prioridad, repeticion, to_char(hora_programada at time zone 'America/Bogota', 'HH24:MI') h,
                                 extract(dow from hora_programada at time zone 'America/Bogota')::int dia, detalle
                          from tareas where repeticion is not null`);
  const de = (rol, t) => prog.filter((x) => x.rol === rol && x.titulo.startsWith(t));
  // Cada cargo en cada sede; CEO solo una vez
  assert.equal(de('caja', 'Preparar caja').length, 2);
  assert.ok(de('caja', 'Preparar caja').some((x) => x.sede_id === R));
  assert.equal(de('ceo', 'Revisar novedades del día anterior').length, 1);
  // Cierres a las 10 p. m.; aperturas antes de las 3:30
  assert.ok(prog.filter((x) => /Cierre/.test(x.detalle ?? '')).every((x) => x.h === '22:00'));
  assert.ok(prog.filter((x) => /Apertura|Antes de/.test(x.detalle ?? '')).every((x) => x.h < '15:30'));
  // Armado lava sus utensilios y los de Comidas rápidas; Comidas rápidas no lava utensilios ni hace limpieza profunda diaria
  assert.equal(de('armado', 'Lavar los utensilios utilizados por Comidas rápidas').length, 2);
  assert.ok(!prog.some((x) => x.rol === 'rapidas' && /lavar|utensilio/i.test(x.titulo)));
  assert.ok(prog.filter((x) => x.rol === 'rapidas' && /^Limpieza profunda/.test(x.titulo)).every((x) => x.repeticion === 'quincenal' && x.dia === 2));
  // Baños: mesero martes y sábado, armado jueves y domingo
  assert.deepEqual([...new Set(de('mesero', 'Limpieza de baños').map((x) => x.dia))].sort(), [2, 6]);
  assert.deepEqual([...new Set(de('armado', 'Limpieza de baños').map((x) => x.dia))].sort(), [0, 4]);
  // Sin tareas de inventario, ni para Administración o Domiciliario
  assert.ok(!prog.some((x) => /inventario de|faltante|stock/i.test(x.titulo) && x.rol !== 'armado'));
  assert.ok(!prog.some((x) => ['admin', 'domiciliario'].includes(x.rol)));
  // Ejemplos viejos pausados; tortas en la lista del turno
  assert.equal((await b.uno(`select count(*)::int n from plantillas_checklist where titulo = 'Limpiar plancha y freidora' and activa`)).n, 0);
  assert.ok((await b.uno(`select count(*)::int n from plantillas_checklist where rol = 'tortas' and activa`)).n >= 5);

  // Si la terminan antes de la hora, igual se crea la del día siguiente
  const t = de('caja', 'Preparar caja').find((x) => x.sede_id === S);
  const id = (await b.uno(`select id from tareas where sede_id = $1 and titulo = $2 and repeticion is not null`, [S, t.titulo])).id;
  await b.q(`update tareas set estado = 'lista', recordatorio_en = now() - interval '1 minute' where id = $1`, [id]);
  await b.q(`select enviar_recordatorios()`);
  const sig = await b.uno(`select (hora_programada - (select hora_programada from tareas where id = $1)) dif, estado from tareas
                           where sede_id = $2 and titulo = $3 and repeticion = 'diaria'`, [id, S, t.titulo]);
  assert.equal(sig.estado, 'pendiente');
  assert.equal((await b.uno(`select count(*)::int n from notificaciones where ref_id = $1`, [id])).n, 0, 'no avisa una tarea ya terminada');
  // Cada 15 días
  const p = (await b.uno(`select id from tareas where sede_id = $1 and titulo = 'Limpieza profunda de plancha' and repeticion is not null`, [S])).id;
  await b.q(`update tareas set recordatorio_en = now() - interval '1 minute' where id = $1`, [p]);
  await b.q(`select enviar_recordatorios()`);
  assert.equal((await b.uno(`select extract(day from n.hora_programada - v.hora_programada)::int d from tareas v, tareas n
    where v.id = $1 and n.sede_id = $2 and n.titulo = 'Limpieza profunda de plancha' and n.repeticion = 'quincenal'`, [p, S])).d, 14);
  void u;
});

test('Avisos APK: un celular con Firebase se guarda como fcm:<token> y recibe sus avisos', async () => {
  const { b, S, u } = await preparar();
  await b.como(u.mesero);
  await b.rpc('push_guardar', { p_sede: S, p_rol: 'mesero', p_endpoint: 'fcm:token-de-prueba-1234567890', p_p256dh: 'fcm', p_auth: 'fcm' });
  await assert.rejects(b.rpc('push_guardar', { p_sede: S, p_rol: 'mesero', p_endpoint: 'fcm:', p_p256dh: 'fcm', p_auth: 'fcm' }), /inválida/);
  await assert.rejects(b.rpc('push_guardar', { p_sede: S, p_rol: 'mesero', p_endpoint: 'javascript:alert(1)', p_p256dh: 'x', p_auth: 'x' }), /inválida/);
  assert.equal(await b.rpc('push_probar', {}), 1);
  const n = await b.uno(`select id from notificaciones where tipo = 'prueba' order by creada_en desc limit 1`);
  assert.deepEqual((await b.q(`select endpoint from push_destinos($1)`, [n.id])).map((x) => x.endpoint), ['fcm:token-de-prueba-1234567890']);
});

test('Tortas · Armado coge 10 tortas grandes: bajan en Producción, suben en Armado, queda el movimiento y no se descuentan dos veces', async () => {
  const { b, S, u } = await preparar();
  const antes = (await b.saldo(S, 'tortas', 'torta_grande')).fisico;
  await b.como(u.armado);
  // Sin tortas en Armado no puede registrar una rueda
  await assert.rejects(b.rpc('registrar_armado', { p_op: op(), p_sede: S, p_tipo: 'rueda', p_resultado: await b.insumo('porc_hawaiana'), p_cantidad: 8, p_tortas: 1 }), /alcanza/);
  // No puede coger más de las que hay
  await assert.rejects(cogerTortas(b, S, 'torta_grande', antes + 1), /alcanza/);
  await cogerTortas(b, S, 'torta_grande', 10);
  assert.equal((await b.saldo(S, 'tortas', 'torta_grande')).fisico, antes - 10);
  assert.equal((await b.saldo(S, 'armado', 'torta_grande')).fisico, 10);
  const mov = await b.uno(`select count(*)::int n from movimientos_stock m join ubicaciones_stock u on u.id = m.ubicacion_id
    join insumos i on i.id = m.insumo_id where u.sede_id = $1 and u.codigo = 'tortas' and i.codigo = 'torta_grande' and m.tipo = 'traslado_salida'`, [S]);
  assert.equal(mov.n, 1);
  // La rueda gasta de Armado; Producción no se toca otra vez
  await b.rpc('registrar_armado', { p_op: op(), p_sede: S, p_tipo: 'rueda', p_resultado: await b.insumo('porc_hawaiana'), p_cantidad: 8, p_tortas: 1 });
  assert.equal((await b.saldo(S, 'armado', 'torta_grande')).fisico, 9);
  assert.equal((await b.saldo(S, 'tortas', 'torta_grande')).fisico, antes - 10);
  // Otra área no puede coger tortas para Armado
  await b.como(u.mesero);
  await assert.rejects(cogerTortas(b, S, 'torta_grande', 1));
});

test('Papel · comanda de mesa ya pagada: venta e inventario sin pasar por cocina, sin avisos, y no se registra dos veces', async () => {
  const { b, S, u } = await preparar();
  const haw = await b.producto('Porción Hawaiana');
  const gas = await b.producto('Gaseosa');
  const antes = (await b.saldo(S, 'armado', 'porc_hawaiana')).fisico;
  const notifAntes = (await b.uno(`select count(*)::int n from notificaciones`)).n;
  await b.como(u.caja);
  await b.rpc('abrir_caja', { p_op: op(), p_sede: S, p_base: 50000 }).catch(() => b.rpc('registrar_base', { p_op: op(), p_sede: S, p_base: 50000 }));
  const hora = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
  const lineas = JSON.stringify([{ producto_id: haw, cantidad: 2 }, { producto_id: gas, cantidad: 1 }]);
  const r = await b.rpc('registrar_comanda_papel', { p_op: op(), p_sede: S, p_tipo: 'mesa', p_mesa: 3, p_lineas: lineas, p_talonario: 'c-015', p_hora: hora, p_medio: 'efectivo' });
  // Inventario descontado de verdad (físico), sin reservas pendientes
  assert.equal((await b.saldo(S, 'armado', 'porc_hawaiana')).fisico, antes - 2);
  assert.equal((await b.saldo(S, 'armado', 'porc_hawaiana')).reservado, 0);
  // No aparece en cocina ni en "Por cobrar"; quedó con la hora y el número del talonario
  assert.equal((await b.uno(`select count(*)::int n from comandas where pedido_id = $1 and estado <> 'entregada'`, [r.pedido_id])).n, 0);
  assert.deepEqual(await b.q(`select mesa from v_por_cobrar where sede_id = $1`, [S]), []);
  const pe = await b.uno(`select origen, talonario, enviado_en from pedidos where id = $1`, [r.pedido_id]);
  assert.equal(pe.origen, 'papel'); assert.equal(pe.talonario, 'C-015');
  assert.equal(new Date(pe.enviado_en).toISOString(), hora);
  // Cobro registrado y mesa libre
  assert.equal(Number(r.cobrado), 2 * 7000 + Number((await b.uno(`select precio from productos_sede where producto_id = $1 and sede_id = $2`, [gas, S])).precio));
  assert.equal((await b.uno(`select count(*)::int n from cuentas c join mesas m on m.id = c.mesa_id where m.numero = 3 and c.sede_id = $1 and c.estado in ('abierta','pagada')`, [S])).n, 0);
  // Ningún aviso de cocina
  assert.equal((await b.uno(`select count(*)::int n from notificaciones where tipo in ('comanda','listo')`)).n, 0);
  void notifAntes;
  // La misma comanda de papel del mismo día no se puede registrar otra vez (ni en minúscula)
  await assert.rejects(b.rpc('registrar_comanda_papel', { p_op: op(), p_sede: S, p_tipo: 'mesa', p_mesa: 4, p_lineas: lineas, p_talonario: 'C-015', p_hora: hora, p_medio: 'efectivo' }), /ya está registrada/);
  // Reintento de la misma operación (doble toque / sin señal): devuelve lo mismo, no duplica
  const op1 = op();
  const a1 = await b.rpc('registrar_comanda_papel', { p_op: op1, p_sede: S, p_tipo: 'llevar', p_mesa: null, p_lineas: JSON.stringify([{ producto_id: gas, cantidad: 1 }]), p_talonario: 'C-016', p_hora: hora, p_medio: 'nequi' });
  const a2 = await b.rpc('registrar_comanda_papel', { p_op: op1, p_sede: S, p_tipo: 'llevar', p_mesa: null, p_lineas: JSON.stringify([{ producto_id: gas, cantidad: 1 }]), p_talonario: 'C-016', p_hora: hora, p_medio: 'nequi' });
  assert.equal(a1.pedido_id, a2.pedido_id);
  assert.equal((await b.uno(`select count(*)::int n from pagos where operacion_id = $1`, [op1])).n, 1);
  // La lista de comandas de papel las muestra
  assert.equal((await b.q(`select * from comandas_papel($1, current_date - 1)`, [S])).length, 2);
});

test('Papel · se registra aunque el sistema dijera que no alcanzaba o estaba agotado; mesa sin pagar queda en Por cobrar; solo Caja', async () => {
  const { b, S, u } = await preparar();
  const haw = await b.producto('Porción Hawaiana');
  await b.como(u.admin);
  await b.rpc('ajustar_stock', { p_op: op(), p_sede: S, p_ubicacion: 'armado', p_insumo: await b.insumo('porc_hawaiana'), p_nuevo: 1, p_motivo: 'Prueba' });
  await b.q(`update productos_sede set disponible = false where producto_id = $1 and sede_id = $2`, [haw, S]);
  const lineas = JSON.stringify([{ producto_id: haw, cantidad: 3 }]);
  const hora = new Date().toISOString();
  await b.como(u.mesero);
  await assert.rejects(b.rpc('registrar_comanda_papel', { p_op: op(), p_sede: S, p_tipo: 'mesa', p_mesa: 5, p_lineas: lineas, p_talonario: '201', p_hora: hora, p_medio: null }), /permiso/);
  await b.como(u.caja);
  // Un pedido normal no deja (no alcanza / agotado), uno de papel sí (ya se vendió)
  await assert.rejects(b.rpc('enviar_pedido_mesa', { p_op: op(), p_sede: S, p_mesa: 6, p_lineas: lineas }));
  await b.rpc('registrar_comanda_papel', { p_op: op(), p_sede: S, p_tipo: 'mesa', p_mesa: 5, p_lineas: lineas, p_talonario: '201', p_hora: hora, p_medio: null });
  assert.equal((await b.saldo(S, 'armado', 'porc_hawaiana')).fisico, -2, 'el saldo queda negativo: se ve que hay que contar');
  assert.deepEqual((await b.q(`select mesa, saldo::float from v_por_cobrar where sede_id = $1`, [S])).map((x) => [x.mesa, x.saldo]), [[5, 21000]]);
  // Después de eso, un pedido normal sigue bloqueado si no alcanza (el modo papel no se queda prendido)
  await b.q(`update productos_sede set disponible = true where producto_id = $1 and sede_id = $2`, [haw, S]);
  await assert.rejects(b.rpc('enviar_pedido_mesa', { p_op: op(), p_sede: S, p_mesa: 6, p_lineas: JSON.stringify([{ producto_id: haw, cantidad: 1 }]) }), /alcanza/);
  // Mostrador sin medio de pago: no deja; hora vieja (más de 7 días): no deja
  await assert.rejects(b.rpc('registrar_comanda_papel', { p_op: op(), p_sede: S, p_tipo: 'mostrador', p_mesa: null, p_lineas: lineas, p_talonario: '202', p_hora: hora, p_medio: null }), /escoge cómo pagó/);
  await assert.rejects(b.rpc('registrar_comanda_papel', { p_op: op(), p_sede: S, p_tipo: 'mesa', p_mesa: 7, p_lineas: lineas, p_talonario: '203',
    p_hora: new Date(Date.now() - 9 * 86400000).toISOString(), p_medio: null }), /7 días/);
});

test('Rendimiento del catálogo: ventas reales por producto y canal; canceladas no cuentan; costo solo con precios registrados', async () => {
  const { b, S, u } = await preparar();
  const R = b.sedes['El Refugio'];
  const haw = await b.producto('Porción Hawaiana');
  const gas = await b.producto('Gaseosa');
  await b.como(u.mesero);
  const e = await b.rpc('enviar_pedido_mesa', { p_op: op(), p_sede: S, p_mesa: 1, p_lineas: JSON.stringify([{ producto_id: haw, cantidad: 3 }, { producto_id: gas, cantidad: 1 }]) });
  await b.como(u.caja);
  await b.rpc('cobrar_mostrador', { p_op: op(), p_sede: S, p_tipo: 'llevar', p_lineas: JSON.stringify([{ producto_id: haw, cantidad: 1 }]), p_medio: 'efectivo' });
  // Una cancelada no cuenta
  const lg = await b.uno(`select id from lineas_pedido where pedido_id = $1 and producto_id = $2`, [e.pedido_id, gas]);
  await b.rpc('cancelar_linea', { p_linea: lg.id, p_motivo: 'Prueba' });

  await b.como(u.admin);
  const desde = new Date(Date.now() - 86400000).toISOString(), hasta = new Date(Date.now() + 86400000).toISOString();
  const v = await b.q(`select canal, producto, sum(unidades)::float u, sum(ingresos)::float i from rendimiento_catalogo(null, $1, $2, 'dia') group by 1, 2 order by 1`, [desde, hasta]);
  assert.deepEqual(v, [
    { canal: 'llevar', producto: 'Porción Hawaiana', u: 1, i: 7000 },
    { canal: 'mesa', producto: 'Porción Hawaiana', u: 3, i: 21000 },
  ]);
  // Un admin de otra sede no ve estas ventas
  await b.como(await b.usuario('AdminR', [[R, 'admin']]));
  assert.equal((await b.q(`select * from rendimiento_catalogo(null, $1, $2, 'dia')`, [desde, hasta])).length, 0);

  // Costo: sin precios de proveedor dice qué falta; con precio de todo, calcula
  await b.como(u.admin);
  const c1 = await b.uno(`select costo, faltan from costo_productos($1) where producto_id = $2`, [[S], haw]);
  assert.ok(c1.faltan.length > 0, 'dice qué ingredientes no tienen precio');
  const det = await b.q(`select d.insumo_id from recetas r join receta_detalles d on d.receta_id = r.id where r.producto_id = $1 and r.vigente`, [haw]);
  const prov = (await b.uno(`insert into proveedores (nombre) values ('Prov prueba') returning id`)).id;
  for (const d of det) await b.q(`insert into proveedor_insumos (proveedor_id, insumo_id, precio, contenido) values ($1, $2, 1000, 1)
    on conflict (proveedor_id, insumo_id) do update set precio = 1000`, [prov, d.insumo_id]);
  const c2 = await b.uno(`select costo::float, faltan from costo_productos($1) where producto_id = $2`, [[S], haw]);
  assert.deepEqual(c2.faltan, []);
  const cant = (await b.uno(`select sum(d.cantidad)::float s from recetas r join receta_detalles d on d.receta_id = r.id where r.producto_id = $1 and r.vigente`, [haw])).s;
  assert.equal(c2.costo, cant * 1000);
});

test('Centros de producción · lugar propio con su inventario; la sede del mismo edificio coge directo; despacho a El Refugio; permisos', async () => {
  const { b, S, u } = await preparar({ centro: true });
  const R = b.sedes['El Refugio'];
  const C = (await b.uno(`select id from sedes where tipo = 'centro'`)).id;
  const cede = (await b.uno(`select id from cedes where sede_id = $1`, [C])).id;
  const ceo = await b.usuario('Ceo', [[S, 'ceo']]);
  const resp = await b.usuario('Responsable', [[S, 'admin']]);
  const adminR = await b.usuario('AdminRefugio', [[R, 'admin']]);
  const tortero = await b.usuario('TortasCentro', [[C, 'tortas']]);
  const torta = await b.insumo('torta_grande');
  const fis = async (sede, ubic) => Number((await b.saldo(sede, ubic, 'torta_grande'))?.fisico ?? 0);

  // Es un lugar aparte: no se vende, abastece Principal y El Refugio, y lo de Principal pasó al centro sin perder nada
  assert.ok(!(await b.q(`select nombre from tienda_sedes()`)).some((x) => /Centro/.test(x.nombre)));
  assert.deepEqual((await b.q(`select sede_id from cede_sedes where cede_id = $1`, [cede])).map((x) => x.sede_id).sort(), [S, R].sort());
  assert.equal(await fis(S, 'tortas'), 0, 'Principal ya no guarda tortas: están en el centro');
  assert.equal(Number((await b.uno(`select coalesce(sum(cantidad), 0) s from movimientos_stock where ref_tipo = 'apertura_centro'`)).s), 0, 'apertura: sale y entra lo mismo');

  // El equipo de Tortas registra en el centro
  await b.como(tortero);
  const antes = await fis(C, 'tortas');
  await b.rpc('registrar_tortas', { p_op: op(), p_sede: C, p_monjes_recibidos: 0, p_monjes_usados: 0, p_grandes: 30, p_pequenas: 0 });
  assert.equal(await fis(C, 'tortas'), antes + 30);

  // Armado de la Sede Principal (mismo edificio) ve y coge las tortas del centro: una sola vez, queda como despacho recibido
  await b.como(u.armado);
  assert.equal(Number((await b.q(`select * from saldos_area($1, '{tortas}')`, [S])).find((x) => x.insumo_id === torta).fisico), antes + 30);
  const armadoAntes = await fis(S, 'armado');
  await cogerTortas(b, S, 'torta_grande', 5);
  assert.equal(await fis(C, 'tortas'), antes + 25);
  assert.equal(await fis(S, 'armado'), armadoAntes + 5);
  assert.ok((await b.q(`select motivo from envios_cede where sede_destino = $1`, [S])).some((x) => /Armado/.test(x.motivo)));

  // CEO nombra responsable: queda administrando el centro (y nada más nuevo)
  await b.como(ceo);
  await b.rpc('cede_guardar', { p_id: cede, p_nombre: 'Centro de Producción Nariño', p_ubicacion: null, p_sede_fisica: S,
    p_responsable: resp, p_sedes: [S, R], p_activo: true });
  assert.equal((await b.uno(`select count(*)::int n from accesos_sede where perfil_id = $1 and rol = 'admin'`, [resp])).n, 2, 'Principal (ya tenía) + el centro');

  // Despacho a El Refugio: baja en el centro, sube en El Refugio; a la sede del mismo edificio no se despacha
  await b.como(resp);
  const antesR = await fis(R, 'tortas');
  const envio = await b.rpc('cede_enviar', { p_op: op(), p_cede: cede, p_sede: R, p_origen: 'tortas', p_destino: 'tortas',
    p_items: JSON.stringify([{ insumo_id: torta, cantidad: 10 }]) });
  assert.equal(await fis(C, 'tortas'), antes + 15);
  assert.equal(await fis(R, 'tortas'), antesR, 'en camino: todavía no entra a El Refugio');
  // Anular otro despacho que no llegó: vuelve al centro
  const otro = await b.rpc('cede_enviar', { p_op: op(), p_cede: cede, p_sede: R, p_origen: 'tortas', p_destino: 'tortas',
    p_items: JSON.stringify([{ insumo_id: torta, cantidad: 3 }]) });
  assert.equal(await fis(C, 'tortas'), antes + 12);
  await b.rpc('cede_anular', { p_op: op(), p_envio: otro.envio_id, p_motivo: 'No salió el domicilio' });
  assert.equal(await fis(C, 'tortas'), antes + 15);
  // El Refugio recibe: llegaron 8 de 10 (debe decir qué pasó); entra solo lo recibido, una sola vez
  await b.como(adminR);
  assert.equal((await b.q(`select * from despachos_por_recibir($1)`, [R])).length, 1);
  await assert.rejects(b.rpc('cede_recibir', { p_op: op(), p_envio: envio.envio_id, p_items: JSON.stringify([{ insumo_id: torta, cantidad: 8 }]) }), /escribe qué pasó/);
  const opR = op();
  await b.rpc('cede_recibir', { p_op: opR, p_envio: envio.envio_id, p_items: JSON.stringify([{ insumo_id: torta, cantidad: 8 }]), p_nota: 'Dos se partieron' });
  await b.rpc('cede_recibir', { p_op: opR, p_envio: envio.envio_id, p_items: JSON.stringify([{ insumo_id: torta, cantidad: 8 }]), p_nota: 'Dos se partieron' });
  await assert.rejects(b.rpc('cede_recibir', { p_op: op(), p_envio: envio.envio_id }), /ya se recibió/);
  await assert.rejects(b.rpc('cede_anular', { p_op: op(), p_envio: envio.envio_id, p_motivo: 'Intento' }), /Solo el responsable/);
  assert.equal(await fis(R, 'tortas'), antesR + 8);
  assert.equal(await fis(C, 'tortas'), antes + 15, 'recibir no vuelve a tocar el centro');
  assert.equal((await b.q(`select * from despachos_por_recibir($1)`, [R])).length, 0);
  await b.como(resp);
  await assert.rejects(b.rpc('cede_enviar', { p_op: op(), p_cede: cede, p_sede: S, p_origen: 'tortas', p_destino: 'tortas',
    p_items: JSON.stringify([{ insumo_id: torta, cantidad: 1 }]) }), /comparte edificio/);

  // Admin de El Refugio: ve el centro que la abastece, no lo mueve ni lo edita
  await b.como(adminR);
  const mias = await b.q(`select * from mis_cedes()`);
  assert.equal(mias.length, 1);
  assert.equal(mias[0].puede_mover, false);
  assert.ok((await b.q(`select * from cede_inventario($1)`, [cede])).some((x) => x.insumo_id === torta && Number(x.fisico) === antes + 15));
  await assert.rejects(b.rpc('cede_enviar', { p_op: op(), p_cede: cede, p_sede: R, p_origen: 'tortas', p_destino: 'tortas',
    p_items: JSON.stringify([{ insumo_id: torta, cantidad: 1 }]) }), /Solo el responsable del centro/);
  await assert.rejects(b.rpc('cede_guardar', { p_id: null, p_nombre: 'Otro', p_ubicacion: null, p_sede_fisica: null,
    p_responsable: null, p_sedes: [], p_activo: true }), /Solo el CEO/);

  // Devolución: vuelve al centro, sin duplicar
  await b.como(resp);
  const opD = op();
  await b.rpc('cede_devolver', { p_op: opD, p_envio: envio.envio_id, p_motivo: 'Se envió de más' });
  await b.rpc('cede_devolver', { p_op: opD, p_envio: envio.envio_id, p_motivo: 'Se envió de más' });
  assert.equal(await fis(C, 'tortas'), antes + 23, 'vuelven las 8 que entraron');
  assert.equal(await fis(R, 'tortas'), antesR);

  // CEO: crea otro centro (lugar propio, inventario vacío) y cambia a quién abastece
  await b.como(ceo);
  const c2 = await b.rpc('cede_guardar', { p_id: null, p_nombre: 'Centro Norte', p_ubicacion: 'Bodega del norte', p_sede_fisica: null,
    p_responsable: null, p_sedes: [R], p_activo: true });
  const C2 = (await b.uno(`select sede_id from cedes where id = $1`, [c2])).sede_id;
  assert.equal((await b.uno(`select tipo from sedes where id = $1`, [C2])).tipo, 'centro');
  assert.equal((await b.uno(`select count(*)::int n from ubicaciones_stock where sede_id = $1`, [C2])).n, 3);
  assert.equal((await b.uno(`select count(*)::int n from saldos_stock where sede_id = $1 and fisico <> 0`, [C2])).n, 0);
  await b.rpc('cede_guardar', { p_id: cede, p_nombre: 'Centro de Producción Nariño', p_ubicacion: null, p_sede_fisica: S,
    p_responsable: resp, p_sedes: [S], p_activo: true });
  await b.como(adminR);
  assert.deepEqual((await b.q(`select nombre from mis_cedes()`)).map((x) => x.nombre), ['Centro Norte'], 'El Refugio ahora recibe del Centro Norte');

  // Plantillas: el responsable guarda "Refugio – viernes"; cargarla no mueve nada; El Refugio no la edita
  await b.como(ceo);
  await b.rpc('cede_guardar', { p_id: cede, p_nombre: 'Centro de Producción Nariño', p_ubicacion: null, p_sede_fisica: S,
    p_responsable: resp, p_sedes: [S, R], p_activo: true });
  await b.como(resp);
  const antesPl = await fis(C, 'tortas');
  const pl = await b.rpc('plantilla_guardar', { p_id: null, p_cede: cede, p_sede: R, p_nombre: 'Refugio – viernes', p_origen: 'tortas',
    p_destino: 'tortas', p_items: JSON.stringify([{ insumo_id: torta, cantidad: 6 }, { insumo_id: torta, cantidad: 0 }]) });
  assert.deepEqual((await b.uno(`select items from plantillas_abasto where id = $1`, [pl])).items.map((x) => Number(x.cantidad)), [6]);
  assert.equal(await fis(C, 'tortas'), antesPl, 'guardar plantilla no mueve inventario');
  await b.rpc('plantilla_guardar', { p_id: pl, p_cede: cede, p_sede: R, p_nombre: 'Refugio – viernes', p_origen: 'tortas',
    p_destino: 'tortas', p_items: JSON.stringify([{ insumo_id: torta, cantidad: 8 }]) });
  await b.como(adminR);
  assert.equal((await b.q(`select * from plantillas_abasto`)).length, 1, 'El Refugio ve la plantilla de su centro');
  await assert.rejects(b.rpc('plantilla_guardar', { p_id: pl, p_cede: cede, p_sede: R, p_nombre: 'x', p_origen: 'tortas',
    p_destino: 'tortas', p_items: '[]' }), /Solo el responsable/);

  // Historia y nadie escribe directo
  await b.como(ceo);
  const hist = (await b.q(`select accion from cede_historial($1)`, [cede])).map((x) => x.accion);
  for (const a of ['cede_envio', 'cede_devolucion', 'cede_editar']) assert.ok(hist.includes(a), a);
  await b.q(`set role authenticated`);
  await assert.rejects(b.q(`delete from cede_sedes`), /permission denied/);
  await b.q(`reset role`);
});

test('Sede nueva · inventario vacío, del centro o copiado de otra sede (sin cantidades) y apertura con responsable y fecha', async () => {
  const { b, S, u } = await preparar({ centro: true });
  const ceo = await b.usuario('Ceo', [[S, 'ceo']]);
  const cede = (await b.uno(`select id from cedes limit 1`)).id;
  const filas = async (sede) => (await b.uno(`select count(*)::int n, coalesce(sum(fisico), 0)::numeric f from saldos_stock where sede_id = $1`, [sede]));
  await b.como(u.admin);
  await assert.rejects(b.rpc('crear_sede', { p_nombre: 'Sede X', p_mesas: 2 }), /CEO/);
  await b.como(ceo);
  const vacia = await b.rpc('crear_sede', { p_nombre: 'Sede Vacía', p_mesas: 2 });
  assert.equal((await filas(vacia)).n, 0);
  const delCentro = await b.rpc('crear_sede', { p_nombre: 'Sede Centro', p_mesas: 2, p_inventario: 'centro', p_inv_desde: cede });
  const copia = await b.rpc('crear_sede', { p_nombre: 'Sede Copia', p_mesas: 2, p_inventario: 'sede', p_inv_desde: S });
  assert.ok((await filas(delCentro)).n > 0 && (await filas(copia)).n > 0);
  assert.equal(Number((await filas(delCentro)).f), 0, 'no se copian cantidades');
  assert.equal(Number((await filas(copia)).f), 0, 'no se copian cantidades');
  assert.equal((await b.uno(`select tipo from sedes where id = $1`, [copia])).tipo, 'local');
  assert.equal((await b.uno(`select count(*)::int n from estaciones where sede_id = $1`, [copia])).n, 3);
  // Apertura: deja lo contado, con responsable y fecha; reintento no duplica
  const queso = await b.insumo('queso');
  const opA = op();
  const items = JSON.stringify([{ ubicacion: 'bodega', insumo_id: queso, cantidad: 5000 }]);
  await assert.rejects(b.rpc('inventario_apertura', { p_op: op(), p_sede: copia, p_items: items, p_responsable: '', p_fecha: '2026-12-10' }), /quién/);
  await b.rpc('inventario_apertura', { p_op: opA, p_sede: copia, p_items: items, p_responsable: 'Doña Marta', p_fecha: '2026-12-10' });
  await b.rpc('inventario_apertura', { p_op: opA, p_sede: copia, p_items: items, p_responsable: 'Doña Marta', p_fecha: '2026-12-10' });
  assert.equal(Number((await b.saldo(copia, 'bodega', 'queso')).fisico), 5000);
  assert.match((await b.uno(`select motivo from movimientos_stock where sede_id = $1 and ref_tipo = 'apertura'`, [copia])).motivo, /Doña Marta · 10\/12\/2026/);
  // El admin de otra sede no hace la apertura de esta
  await b.como(u.admin);
  await assert.rejects(b.rpc('inventario_apertura', { p_op: op(), p_sede: copia, p_items: items, p_responsable: 'Yo', p_fecha: '2026-12-10' }), /Solo el administrador/);
});

test('Recetario: vienen las 11 recetas; Producción solo lee; Administración crea y edita con historial', async () => {
  const { b, S, u } = await preparar();
  assert.equal((await b.uno(`select count(*)::int n from recetas_prep`)).n, 11);
  const ajo = await b.uno(`select r.id, r.base_cantidad::float base, (select cantidad::float from recetas_prep_items where receta_id = r.id and ingrediente = 'Aceite') aceite from recetas_prep r where nombre = 'Salsa de ajo'`);
  assert.deepEqual([ajo.base, ajo.aceite], [1, 750]);
  await b.como(u.insumos);
  await assert.rejects(b.rpc('receta_prep_guardar', { p_id: ajo.id, p_datos: JSON.stringify({ nombre: 'X', base_cantidad: 1, base_unidad: 'jarra' }), p_items: JSON.stringify([{ ingrediente: 'Ajo', cantidad: 1, unidad: 'g' }]) }), /Solo Administración/);
  await b.como(u.admin);
  const id = await b.rpc('receta_prep_guardar', { p_id: null, p_datos: JSON.stringify({ nombre: 'Salsa de piña', grupo: 'Salsas', base_cantidad: 2, base_unidad: 'jarra', pasos: ['Licuar', ''] }),
    p_items: JSON.stringify([{ ingrediente: 'Piña', cantidad: 500, unidad: 'g' }, { ingrediente: 'Azúcar', cantidad: '', unidad: '' }]) });
  await b.rpc('receta_prep_guardar', { p_id: id, p_datos: JSON.stringify({ nombre: 'Salsa de piña', grupo: 'Salsas', base_cantidad: 2, base_unidad: 'jarra', pasos: ['Licuar todo'] }),
    p_items: JSON.stringify([{ ingrediente: 'Piña', cantidad: 600, unidad: 'g' }]) });
  const r = await b.uno(`select pasos, (select count(*)::int from recetas_prep_items where receta_id = $1) n from recetas_prep where id = $1`, [id]);
  assert.deepEqual([r.pasos, r.n], [['Licuar todo'], 1]);
  assert.equal((await b.uno(`select count(*)::int n from historial_auditoria where tabla = 'recetas_prep' and registro_id = $1`, [id])).n, 2);
});

test('Carta real: categorías y precios de la carta, ejemplos apagados, opciones de sabor, y se puede vender', async () => {
  const b = await nuevaBase({ carta: true });
  const S = b.principal;
  const R = b.sedes['El Refugio'];
  const precio = async (n, s) => Number((await b.uno(`select ps.precio from productos p join productos_sede ps on ps.producto_id = p.id where p.nombre = $1 and ps.sede_id = $2`, [n, s])).precio);
  assert.equal(await precio('Clásica', S), 14000);
  const enRefugio = async (n) => (await b.uno(`select count(*)::int n from productos p join productos_sede ps on ps.producto_id = p.id where p.nombre = $1 and ps.sede_id = $2`, [n, R])).n;
  assert.equal(await enRefugio('Clásica'), 0, 'El Refugio solo vende pizza');
  assert.equal(await enRefugio('Porción Hawaiana'), 1);
  assert.equal(await precio('Crispy Max', S), 25000);
  assert.equal(await precio('Dorilocos mini', S), 10000);
  assert.equal(await precio('Lomo de res 300 g', S), 25000);
  assert.equal(await precio('Jugo familiar en leche', S), 12000);
  const apagados = (await b.q(`select nombre from productos where not activo order by nombre`)).map((x) => x.nombre);
  for (const n of ['Hamburguesa', 'Gaseosa', 'Porción Pepperoni', 'Lulada', 'Porción Ranchera']) assert.ok(apagados.includes(n), n);
  assert.ok(!apagados.includes('Porción Hawaiana'));
  assert.equal((await b.uno(`select count(*)::int n from producto_opciones o join productos p on p.id = o.producto_id where p.nombre = 'Jugo vaso en agua'`)).n, 7);
  assert.equal((await b.uno(`select count(*)::int n from productos where activo and categoria_id = (select id from categorias where nombre = 'Max Empaquetados')`)).n, 8);
  // Se corre dos veces sin duplicar
  await b.db.exec((await import('node:fs')).readFileSync(new URL('../supabase/migrations/20261209000035_carta_real.sql', import.meta.url), 'utf8'));
  assert.equal((await b.uno(`select count(*)::int n from productos where nombre = 'Clásica'`)).n, 1);
  // El mesero vende una Clásica y un jugo con el sabor anotado
  const mesero = await b.usuario('MeseroCarta', [[S, 'mesero']]);
  await b.como(mesero);
  const e = await b.rpc('enviar_pedido_mesa', { p_op: op(), p_sede: S, p_mesa: 3,
    p_lineas: JSON.stringify([linea(await b.producto('Clásica'), 1), linea(await b.producto('Jugo vaso en agua'), 2, 'Mango')]) });
  assert.equal(Number((await b.uno(`select total from cuentas where id = $1`, [e.cuenta_id])).total), 22000);
});

test('Armado · los sabores salen del Catálogo (solo Pizzas activas) y un sabor nuevo aparece solo', async () => {
  const { b, S, u } = await preparar();
  const pizzas = (await b.uno(`select id from categorias where nombre = 'Pizzas'`)).id;
  const rapidas = (await b.uno(`select id from categorias where nombre = 'Comidas rápidas'`)).id;
  await b.q(`insert into productos (categoria_id, nombre, formato, estacion, activo) values
    ($1, 'Porción Ranchera', 'porcion', 'armado', true), ($1, 'Porción Apagada', 'porcion', 'armado', false),
    ($1, 'Personal Ranchera', 'personal', 'armado', true), ($2, 'Porción Hamburguesa rara', 'porcion', 'rapidas', true)`, [pizzas, rapidas]);
  await b.como(u.armado);
  const ruedas = await b.q(`select * from sabores_armado($1, 'rueda')`, [S]);
  const nombres = ruedas.map((r) => r.sabor);
  assert.ok(nombres.includes('Hawaiana') && nombres.includes('Ranchera'), 'están los de siempre y el nuevo');
  assert.ok(!nombres.includes('Apagada'), 'no salen los apagados');
  assert.ok(!nombres.some((n) => /Hamburguesa/.test(n)), 'no salen otras categorías');
  const ranchera = ruedas.find((r) => r.sabor === 'Ranchera');
  assert.equal(ranchera.insumo_codigo, 'porc_ranchera');
  assert.equal(Number(ranchera.disponible), 0);
  // la Hawaiana sigue usando las porciones que ya tenía en su receta
  assert.equal(ruedas.find((r) => r.sabor === 'Hawaiana').insumo_codigo, 'porc_hawaiana');
  // repetir no crea nada dos veces
  await b.q(`select * from sabores_armado($1, 'rueda')`, [S]);
  assert.equal((await b.uno(`select count(*)::int n from insumos where codigo = 'porc_ranchera'`)).n, 1);
  const pers = await b.q(`select * from sabores_armado($1, 'personales')`, [S]);
  assert.ok(pers.some((r) => r.sabor === 'Ranchera' && r.insumo_codigo === 'pers_ranchera'));
  // y se puede armar una rueda del sabor nuevo
  await b.rpc('registrar_armado', { p_op: op(), p_sede: S, p_tipo: 'rueda', p_resultado: ranchera.insumo_id, p_cantidad: 8, p_tortas: 0 });
  assert.equal(Number((await b.saldo(S, 'armado', 'porc_ranchera')).fisico), 8);
});

test('Eliminar integrantes y sedes · solo CEO; sin historial se borra, con historial se archiva y se conserva', async () => {
  const { b, S, u } = await preparar();
  const ceo = await b.usuario('Ceo', [[S, 'ceo']]);
  const nuevo = await b.usuario('Nuevo sin nada', [[S, 'mesero']]);
  // el mesero de prueba tiene historial: toma un pedido
  await b.como(u.mesero);
  await b.rpc('enviar_pedido_mesa', { p_op: op(), p_sede: S, p_mesa: 3, p_lineas: JSON.stringify([{ producto_id: await b.producto('Porción Hawaiana'), cantidad: 1 }]) });
  // un admin normal no puede
  await b.como(u.admin);
  await assert.rejects(b.rpc('equipo_eliminar', { p_perfil: nuevo }), /CEO/);
  await assert.rejects(b.rpc('sede_eliminar', { p_sede: S }), /CEO/);
  await b.como(ceo);
  await assert.rejects(b.rpc('equipo_eliminar', { p_perfil: ceo }), /ti mismo/);
  assert.equal((await b.rpc('equipo_revisar_eliminar', { p_perfil: nuevo })).puede_borrar, true);
  assert.equal((await b.rpc('equipo_eliminar', { p_perfil: nuevo })).resultado, 'eliminado');
  assert.equal((await b.uno(`select count(*)::int n from perfiles where id = $1`, [nuevo])).n, 0);
  const rev = await b.rpc('equipo_revisar_eliminar', { p_perfil: u.mesero });
  assert.equal(rev.puede_borrar, false);
  assert.match(rev.texto, /pedidos/);
  const r = await b.rpc('equipo_eliminar', { p_perfil: u.mesero });
  assert.equal(r.resultado, 'archivado');
  assert.equal((await b.uno(`select activo from perfiles where id = $1`, [u.mesero])).activo, false);
  assert.equal((await b.uno(`select count(*)::int n from accesos_sede where perfil_id = $1`, [u.mesero])).n, 0);
  assert.ok((await b.uno(`select count(*)::int n from pedidos where enviado_por = $1`, [u.mesero])).n > 0, 'su historial sigue');
  // Sedes: una nueva sin uso se borra del todo; la que tiene ventas solo se archiva
  const vacia = await b.rpc('crear_sede', { p_nombre: 'Sede de prueba', p_mesas: 3, p_copiar_de: S });
  assert.equal((await b.rpc('sede_revisar_eliminar', { p_sede: vacia })).puede_borrar, true);
  assert.equal((await b.rpc('sede_eliminar', { p_sede: vacia })).resultado, 'eliminado');
  assert.equal((await b.uno(`select count(*)::int n from sedes where id = $1`, [vacia])).n, 0);
  assert.equal((await b.uno(`select count(*)::int n from mesas where sede_id = $1`, [vacia])).n, 0);
  const conVentas = await b.rpc('sede_eliminar', { p_sede: S });
  assert.equal(conVentas.resultado, 'archivado');
  assert.equal((await b.uno(`select activa from sedes where id = $1`, [S])).activa, false);
  assert.ok((await b.uno(`select count(*)::int n from cuentas where sede_id = $1`, [S])).n > 0, 'las ventas siguen');
});

test('Borrar ventas y caja de prueba · solo CEO, todo junto, con respaldo y sin dejar nada suelto', async () => {
  const { b, S, u } = await preparar();
  const ceo = await b.usuario('Ceo', [[S, 'ceo']]);
  const haw = await b.producto('Porción Hawaiana');
  await b.como(u.caja);
  await b.rpc('registrar_base', { p_op: op(), p_sede: S, p_base: 100000 });
  await b.rpc('cobrar_mostrador', { p_op: op(), p_sede: S, p_tipo: 'mostrador', p_lineas: JSON.stringify([linea(haw, 2)]), p_medio: 'efectivo' });
  await b.rpc('cobrar_mostrador', { p_op: op(), p_sede: S, p_tipo: 'llevar', p_lineas: JSON.stringify([linea(haw, 1)]), p_medio: 'efectivo' });
  await b.como(u.mesero);
  await b.rpc('enviar_pedido_mesa', { p_op: op(), p_sede: S, p_mesa: 4, p_lineas: JSON.stringify([linea(haw, 3)]) });
  const reservadoAntes = (await b.saldo(S, 'armado', 'porc_hawaiana')).reservado;
  await b.como(u.admin);
  await assert.rejects(b.rpc('ventas_listar', { p_sede: S, p_desde: null, p_hasta: null }), /CEO/);
  await assert.rejects(b.rpc('borrar_prueba', { p_op: op(), p_cuentas: '{}', p_turnos: '{}' }), /CEO/);
  await b.como(ceo);
  const ventas = await b.rpc('ventas_listar', { p_sede: S, p_desde: null, p_hasta: null });
  assert.equal(ventas.length, 3);
  const mesa = ventas.find((v) => v.tipo === 'mesa');
  // 1) Borrar solo la venta de la mesa (tenía inventario apartado): se suelta y no queda nada suelto
  const res = await b.rpc('borrar_prueba_resumen', { p_cuentas: `{${mesa.id}}`, p_turnos: '{}' });
  assert.equal(res.ventas, 1); assert.equal(Number(res.productos), 3);
  const o = op();
  const r = await b.rpc('borrar_prueba', { p_op: o, p_cuentas: `{${mesa.id}}`, p_turnos: '{}' });
  assert.equal(r.ventas, 1);
  await b.rpc('borrar_prueba', { p_op: o, p_cuentas: `{${mesa.id}}`, p_turnos: '{}' });   // reintento: no pasa nada más
  assert.equal((await b.uno(`select count(*)::int n from cuentas`)).n, 2);
  assert.ok((await b.saldo(S, 'armado', 'porc_hawaiana')).reservado < reservadoAntes, 'se soltó lo apartado');
  assert.ok((await b.uno(`select count(*)::int n from respaldo_borrados where tabla = 'cuentas'`)).n === 1, 'quedó copia');
  // 2) Borrar el turno de caja: se van sus ventas cobradas, pagos, comandas y el turno
  const turnos = await b.rpc('caja_listar', { p_sede: S, p_desde: null, p_hasta: null });
  assert.equal(turnos.length, 1);
  assert.equal(Number(turnos[0].ventas), 2);
  const r2 = await b.rpc('borrar_prueba', { p_op: op(), p_cuentas: '{}', p_turnos: `{${turnos[0].id}}` });
  assert.equal(r2.ventas, 2); assert.equal(r2.turnos, 1);
  for (const t of ['cuentas', 'pedidos', 'lineas_pedido', 'comandas', 'lineas_comanda', 'pagos', 'turnos_caja', 'movimientos_caja', 'gastos_caja'])
    assert.equal((await b.uno(`select count(*)::int n from ${t}`)).n, 0, t + ' quedó vacío');
  // el catálogo y el inventario siguen
  assert.ok((await b.uno(`select count(*)::int n from productos`)).n > 0);
  assert.ok((await b.saldo(S, 'armado', 'porc_hawaiana')).fisico > 0);
});

test('Limpieza de datos de prueba · solo CEO, pide BORRAR, limpia lo escogido y no toca catálogo, inventario ni configuración', async () => {
  const { b, S, u } = await preparar();
  const ceo = await b.usuario('Ceo', [[S, 'ceo']]);
  const haw = await b.producto('Porción Hawaiana');
  await b.como(u.caja);
  await b.rpc('registrar_base', { p_op: op(), p_sede: S, p_base: 50000 });
  await b.rpc('cobrar_mostrador', { p_op: op(), p_sede: S, p_tipo: 'llevar', p_lineas: JSON.stringify([linea(haw, 2)]), p_medio: 'efectivo' });
  await b.como(u.mesero);
  await b.rpc('enviar_pedido_mesa', { p_op: op(), p_sede: S, p_mesa: 2, p_lineas: JSON.stringify([linea(haw, 1)]) });
  const antes = {
    productos: (await b.uno(`select count(*)::int n from productos`)).n, insumos: (await b.uno(`select count(*)::int n from insumos`)).n,
    recetas: (await b.uno(`select count(*)::int n from recetas`)).n, perfiles: (await b.uno(`select count(*)::int n from perfiles`)).n,
    sedes: (await b.uno(`select count(*)::int n from sedes`)).n, fisico: (await b.saldo(S, 'armado', 'porc_hawaiana')).fisico,
  };
  await b.como(u.admin);
  await assert.rejects(b.rpc('limpieza_prueba', { p_op: op(), p_modulos: '{ventas}', p_confirmacion: 'BORRAR' }), /CEO/);
  await b.como(ceo);
  const r0 = await b.rpc('limpieza_prueba_resumen', {});
  assert.equal(Number(r0.ventas.ventas), 2);
  await assert.rejects(b.rpc('limpieza_prueba', { p_op: op(), p_modulos: '{ventas,caja}', p_confirmacion: 'si' }), /BORRAR/);
  const o = op();
  const r = await b.rpc('limpieza_prueba', { p_op: o, p_modulos: '{ventas,caja,turnos,avisos}', p_confirmacion: 'borrar' });
  assert.equal(r.ventas, 2); assert.equal(r.cajas, 1);
  await b.rpc('limpieza_prueba', { p_op: o, p_modulos: '{ventas,caja,turnos,avisos}', p_confirmacion: 'borrar' });  // reintento
  for (const t of ['cuentas', 'pedidos', 'lineas_pedido', 'comandas', 'pagos', 'turnos_caja', 'gastos_caja', 'movimientos_caja', 'turnos'])
    assert.equal((await b.uno(`select count(*)::int n from ${t}`)).n, 0, t);
  assert.equal((await b.uno(`select count(*)::int n from productos`)).n, antes.productos);
  assert.equal((await b.uno(`select count(*)::int n from insumos`)).n, antes.insumos);
  assert.equal((await b.uno(`select count(*)::int n from recetas`)).n, antes.recetas);
  assert.equal((await b.uno(`select count(*)::int n from perfiles`)).n, antes.perfiles);
  assert.equal((await b.uno(`select count(*)::int n from sedes`)).n, antes.sedes);
  assert.equal((await b.saldo(S, 'armado', 'porc_hawaiana')).fisico, antes.fisico, 'el inventario no se toca');
  assert.equal((await b.saldo(S, 'armado', 'porc_hawaiana')).reservado, 0, 'lo apartado por la mesa se soltó');
  assert.ok((await b.uno(`select count(*)::int n from respaldo_borrados where lote = $1`, [r.lote])).n > 0, 'quedó copia');
  // se puede seguir vendiendo después
  await b.como(u.caja);
  await b.rpc('cobrar_mostrador', { p_op: op(), p_sede: S, p_tipo: 'mostrador', p_lineas: JSON.stringify([linea(haw, 1)]), p_medio: 'efectivo' });
  assert.equal((await b.uno(`select count(*)::int n from cuentas`)).n, 1);
});

test('Pollo champiñones: armar 8 → Caja ve 8 → vender 1 → quedan 7 (y se corrige la receta que gastaba 10)', async () => {
  const { b, S, u } = await preparar({ carta: true });
  const pollo = await b.producto('Porción Pollo champiñones');
  const correccion = readFileSync(new URL('../supabase/migrations/20261222000046_receta_pollo_champinones.sql', import.meta.url), 'utf8');
  // lo que calcula Caja: existencias / lo que pide la receta vigente
  const enCaja = async () => Number((await b.uno(`select floor(min(coalesce(s.disponible, 0) / d.cantidad)) n
    from recetas r join receta_detalles d on d.receta_id = r.id
    left join v_saldos s on s.sede_id = $2 and s.ubicacion = d.ubicacion and s.insumo_id = d.insumo_id
    where r.producto_id = $1 and r.vigente`, [pollo, S])).n);
  const vender = (n) => b.rpc('cobrar_mostrador', { p_op: op(), p_sede: S, p_tipo: 'mostrador', p_lineas: JSON.stringify([linea(pollo, n)]), p_medio: 'efectivo' });
  const armar = async (n) => {
    await b.como(u.armado);
    const s = (await b.q(`select * from sabores_armado($1, 'rueda')`, [S])).find((x) => x.producto_id === pollo);
    await b.rpc('registrar_armado', { p_op: op(), p_sede: S, p_tipo: 'rueda', p_resultado: s.insumo_id, p_cantidad: n, p_tortas: 0 });
  };
  const v = await b.insumo('porc_pollo');
  await b.q(`update saldos_stock set fisico = 0, reservado = 0 where insumo_id = $1`, [v]);

  // el error: con la receta en 10, las 8 porciones armadas no se ven
  await b.como(u.admin);
  await b.rpc('guardar_receta', { p_producto: pollo, p_detalles: JSON.stringify([{ insumo_id: v, cantidad: 10, ubicacion: 'armado' }]) });
  await armar(8);
  assert.equal(await enCaja(), 0);
  // y un pedido abierto aparta 10 por cada porción
  await armar(8);
  await b.como(u.caja);
  await vender(1);
  assert.equal(Number((await b.saldo(S, 'armado', 'porc_pollo')).reservado), 10);

  const movs = (await b.uno(`select count(*)::int n from movimientos_stock`)).n;
  await b.db.exec(correccion);
  await b.db.exec(correccion);   // dos veces: no cambia nada más
  assert.equal((await b.uno(`select count(*)::int n from movimientos_stock`)).n, movs, 'no toca el historial');
  assert.equal((await b.uno(`select count(*)::int n from recetas where producto_id = $1`, [pollo])).n, 3, 'conserva las versiones anteriores');
  assert.equal(Number((await b.saldo(S, 'armado', 'porc_pollo')).reservado), 1);
  assert.equal(await enCaja(), 15);

  // la prueba del dueño, desde cero
  await b.q(`update reservas_stock set estado = 'liberada' where insumo_id = $1`, [v]);
  await b.q(`update saldos_stock set fisico = 0, reservado = 0 where insumo_id = $1`, [v]);
  await armar(8);
  assert.equal(await enCaja(), 8);
  await b.como(u.caja);
  await vender(1);
  assert.equal(await enCaja(), 7);
  // al entregar sale 1 de verdad y siguen quedando 7
  const linea1 = (await b.uno(`select linea_pedido_id id from reservas_stock where insumo_id = $1 and estado = 'activa'`, [v])).id;
  await b.q(`select consumir_linea($1)`, [linea1]);
  assert.equal(Number((await b.saldo(S, 'armado', 'porc_pollo')).fisico), 7);
  assert.equal(await enCaja(), 7);
});

test('Personales Hawaiana/Mexicana y Porción Pepperoni: la receta que gastaba 50 o 10 queda en 1; armar 8 → vender 1 → 7', async () => {
  const { b, S, u } = await preparar();
  const correccion = readFileSync(new URL('../supabase/migrations/20261222000047_recetas_pizzas_en_uno.sql', import.meta.url), 'utf8');
  const casos = [['Personal Hawaiana', 'pers_hawaiana', 50], ['Personal Mexicana', 'pers_mexicana', 50], ['Porción Pepperoni', 'porc_pepperoni', 10]];
  const enCaja = async (p) => Number((await b.uno(`select floor(min(coalesce(s.disponible, 0) / d.cantidad)) n
    from recetas r join receta_detalles d on d.receta_id = r.id
    left join v_saldos s on s.sede_id = $2 and s.ubicacion = d.ubicacion and s.insumo_id = d.insumo_id
    where r.producto_id = $1 and r.vigente`, [p, S])).n);
  await b.como(u.admin);
  for (const [nombre, cod, malo] of casos) {
    const ins = await b.insumo(cod);
    await b.q(`update saldos_stock set fisico = 8, reservado = 0 where insumo_id = $1`, [ins]);
    await b.rpc('guardar_receta', { p_producto: await b.producto(nombre), p_detalles: JSON.stringify([{ insumo_id: ins, cantidad: malo, ubicacion: 'armado' }]) });
    assert.equal(await enCaja(await b.producto(nombre)), 0, nombre);
  }
  const otras = `select count(*)::int n from recetas r join productos p on p.id = r.producto_id where p.nombre not in ('Personal Hawaiana','Personal Mexicana','Porción Pepperoni')`;
  const antes = (await b.uno(otras)).n;
  await b.db.exec(correccion);
  await b.db.exec(correccion);
  assert.equal((await b.uno(otras)).n, antes, 'no toca las demás');
  await b.como(u.caja);
  for (const [nombre] of casos) {
    const p = await b.producto(nombre);
    assert.equal((await b.uno(`select count(*)::int n from recetas where producto_id = $1`, [p])).n, 3, nombre);
    assert.equal(await enCaja(p), 8, nombre);
    await b.rpc('cobrar_mostrador', { p_op: op(), p_sede: S, p_tipo: 'mostrador', p_lineas: JSON.stringify([linea(p, 1)]), p_medio: 'efectivo' });
    assert.equal(await enCaja(p), 7, nombre);
  }
});

test('Adicionales con precio: se cobran en mesa y mostrador con el precio del servidor, descuentan su insumo y no se duplican', async () => {
  const { b, S, u } = await preparar({ carta: true });
  await b.db.exec(readFileSync(new URL('../supabase/migrations/20261222000048_adicionales_en_mesa.sql', import.meta.url), 'utf8'));   // otra vez: no pasa nada
  const per = await b.producto('Personal Hawaiana');
  const queso = (await b.uno(`select id, precio_extra::float p, cantidad::float c, ubicacion u from producto_opciones where producto_id = $1 and nombre = 'Extra queso'`, [per]));
  const precio = Number((await b.uno(`select precio from productos_sede where producto_id = $1 and sede_id = $2`, [per, S])).precio);
  const q0 = Number((await b.saldo(S, queso.u, 'queso')).fisico);
  assert.ok(queso.p > 0);

  // mesa: 2 con adicional + 1 sin adicional; el precio que mande la pantalla no cuenta
  await b.como(u.mesero);
  const o = op();
  const pedido = JSON.stringify([{ producto_id: per, cantidad: 2, observacion: '+ Extra queso', opciones: [queso.id], precio_extra: 1, extra: 1 }, linea(per, 1)]);
  const r = await b.rpc('enviar_pedido_mesa', { p_op: o, p_sede: S, p_mesa: 6, p_lineas: pedido });
  await b.rpc('enviar_pedido_mesa', { p_op: o, p_sede: S, p_mesa: 6, p_lineas: pedido });   // reintento
  const total = async () => Number((await b.uno(`select total from cuentas where id = $1`, [r.cuenta_id])).total);
  assert.equal(await total(), precio * 3 + queso.p * 2);
  assert.equal(Number((await b.saldo(S, queso.u, 'queso')).fisico), q0 - queso.c * 2);

  // si se cancela, sale de la cuenta con su adicional
  const l = await b.uno(`select id from lineas_pedido where pedido_id = $1 and cantidad = 2`, [r.pedido_id]);
  await b.rpc('cancelar_linea', { p_linea: l.id, p_motivo: 'prueba' });
  assert.equal(await total(), precio);

  // mostrador: el pago incluye el adicional
  await b.como(u.caja);
  const m = await b.rpc('cobrar_mostrador', { p_op: op(), p_sede: S, p_tipo: 'llevar', p_medio: 'efectivo',
    p_lineas: JSON.stringify([{ producto_id: per, cantidad: 1, opciones: [queso.id] }]) });
  assert.equal(Number(m.total), precio + queso.p);
  assert.equal(Number((await b.uno(`select monto from pagos where cuenta_id = $1`, [m.cuenta_id])).monto), precio + queso.p);

  // un adicional de otro producto o apagado no pasa, y no queda nada a medias
  const haw = await b.producto('Porción Hawaiana');
  const mal = (prod) => b.rpc('cobrar_mostrador', { p_op: op(), p_sede: S, p_tipo: 'llevar', p_medio: 'efectivo', p_lineas: JSON.stringify([{ producto_id: prod, cantidad: 1, opciones: [queso.id] }]) });
  const n0 = (await b.uno(`select count(*)::int n from pedidos`)).n;
  await assert.rejects(mal(haw), /adicional/);
  await b.q(`update producto_opciones set activo = false where id = $1`, [queso.id]);
  await assert.rejects(mal(per), /adicional/);
  assert.equal((await b.uno(`select count(*)::int n from pedidos`)).n, n0);
});

test('Personal mitad y mitad: arma o vende dos sabores, cobra según la regla y gasta media receta de cada uno', async () => {
  const { b, S, u } = await preparar({ carta: true });
  await b.db.exec(readFileSync(new URL('../supabase/migrations/20261223000049_personales_mitad_y_mitad.sql', import.meta.url), 'utf8'));   // se puede correr dos veces
  const haw = await b.producto('Personal Hawaiana'), pol = await b.producto('Personal Pollo champiñones'), mex = await b.producto('Personal Mexicana');
  const mix = (await b.uno(`select id from productos where es_mitades`)).id;
  // recetas y precios distintos por sabor, para ver que de verdad toma la mitad de cada una
  const [queso, salsa, piHaw, piPol] = [await b.insumo('queso'), await b.insumo('salsa_ajo'), await b.insumo('pers_hawaiana'), await b.insumo('pers_pollo')];
  await b.q(`update receta_armado set cantidad = 100 where resultado_id = $1 and insumo_id = $2`, [piHaw, queso]);
  await b.q(`update receta_armado set cantidad = 60 where resultado_id = $1 and insumo_id = $2`, [piPol, queso]);
  await b.q(`delete from receta_armado where resultado_id = $1 and insumo_id = $2`, [piPol, salsa]);
  await b.q(`update productos_sede set precio = 15000 where producto_id = $1`, [haw]);
  await b.q(`update productos_sede set precio = 18000 where producto_id = $1`, [pol]);
  const s = async (c) => { const x = await b.saldo(S, 'armado', c); return [Number(x?.fisico ?? 0), Number(x?.reservado ?? 0)]; };
  await b.como(u.tortas); await b.q(`update saldos_stock set fisico = 10 where insumo_id = $1 and ubicacion_id = ubicacion_id($2, 'armado')`, [await b.insumo('torta_pequena'), S]);
  await b.q(`select stock_fila(ubicacion_id($2, 'armado'), $1)`, [await b.insumo('torta_pequena'), S]);
  await b.q(`update saldos_stock set fisico = 10 where insumo_id = $1 and ubicacion_id = ubicacion_id($2, 'armado')`, [await b.insumo('torta_pequena'), S]);
  const q0 = (await s('queso'))[0], a0 = (await s('salsa_ajo'))[0], h0 = await s('pers_hawaiana'), p0 = await s('pers_pollo');
  const L = (cantidad, a, c, mas = {}) => ({ producto_id: mix, cantidad, mitad_a: a, mitad_b: c, ...mas });
  const mesa = (n, ...ls) => b.rpc('enviar_pedido_mesa', { p_op: op(), p_sede: S, p_mesa: n, p_lineas: JSON.stringify(ls) });

  // 1) Pedido sin ninguna armada: se hace al momento
  await b.como(u.caja);
  const r = await mesa(7, L(2, haw, pol, { observacion: 'sin orégano', extra: -9000 }));
  let l = await b.uno(`select * from lineas_pedido where pedido_id = $1`, [r.pedido_id]);
  assert.equal(Number(l.precio_unit), 18000, 'cobra el mayor, no la suma ni lo que diga la pantalla');
  assert.equal(l.observacion, 'Mitad Hawaiana / Mitad Pollo champiñones · sin orégano');
  assert.deepEqual([l.mitad_a, l.mitad_b, l.producto_id], [haw, pol, mix]);
  assert.deepEqual(await s('torta_pequena'), [10, 2]);
  assert.deepEqual(await s('queso'), [q0, 2 * (50 + 30)]);
  assert.deepEqual(await s('salsa_ajo'), [a0, 2 * 15]);
  assert.deepEqual([await s('pers_hawaiana'), await s('pers_pollo')], [h0, p0], 'no toca las personales de un solo sabor');
  // la prepara el armador: descuenta una sola vez
  const com = await b.uno(`select c.id, e.codigo from comandas c join estaciones e on e.id = c.estacion_id where c.pedido_id = $1`, [r.pedido_id]);
  assert.equal(com.codigo, 'armado');
  await b.como(u.armado);
  await b.rpc('comanda_estado', { p_comanda: com.id, p_estado: 'en_preparacion' });
  await b.rpc('comanda_estado', { p_comanda: com.id, p_estado: 'lista' });
  assert.deepEqual(await s('torta_pequena'), [8, 0]);
  assert.deepEqual(await s('queso'), [q0 - 160, 0]);
  assert.deepEqual(await s('salsa_ajo'), [a0 - 30, 0]);

  // 2) Armado deja una lista (en el otro orden): la siguiente venta usa esa y no vuelve a gastar ingredientes
  const o = op(), arg = { p_op: o, p_sede: S, p_a: pol, p_b: haw, p_cantidad: 1, p_tortas: 1 };
  await b.rpc('registrar_armado_mitades', arg); await b.rpc('registrar_armado_mitades', arg);   // doble toque
  assert.deepEqual([await s('torta_pequena'), await s('queso')], [[7, 0], [q0 - 240, 0]]);
  let info = await b.rpc('mitades_info', { p_sede: S });
  assert.equal(Number(info.listas[0].disponible), 1); assert.equal(Number(info.tortas), 7);
  assert.ok(!(await b.q(`select * from sabores_armado($1, 'personales')`, [S])).some((x) => x.producto_id === mix), 'la modalidad no sale como sabor');
  await b.como(u.caja);
  await b.como(u.mesero); assert.equal((await b.rpc('mitades_info', { p_sede: S })).activa, true);   // el Mesero tambien la pide
  const r2 = await mesa(8, L(2, haw, pol));   // 1 lista + 1 al momento
  await b.como(u.caja);
  assert.deepEqual([await s('torta_pequena'), await s('queso')], [[7, 1], [q0 - 240, 80]]);
  assert.equal(Number((await b.rpc('mitades_info', { p_sede: S })).listas[0].disponible), 0);
  // cancelar suelta todo
  l = await b.uno(`select id from lineas_pedido where pedido_id = $1`, [r2.pedido_id]);
  await b.rpc('cancelar_linea', { p_linea: l.id, p_motivo: 'prueba' });
  assert.deepEqual([await s('torta_pequena'), await s('queso')], [[7, 0], [q0 - 240, 0]]);

  // 3) Reglas de cobro
  const guardar = (regla, tarifa, precios = [], activa = true, sabores = [haw, pol, mex]) => b.rpc('mitades_guardar', { p_sede: S, p_activa: activa, p_regla: regla, p_tarifa: tarifa, p_precios: JSON.stringify(precios), p_sabores: `{${sabores}}` });
  await assert.rejects(guardar('tarifa', 17000), /Solo Administración/);
  const cobra = async (a, c, mas) => { await b.como(u.caja); return Number((await b.rpc('cobrar_mostrador', { p_op: op(), p_sede: S, p_tipo: 'llevar', p_medio: 'efectivo', p_lineas: JSON.stringify([L(1, a, c, mas)]) })).total); };
  await b.como(u.admin); await guardar('tarifa', 17000);
  assert.equal(await cobra(haw, pol), 17000);
  await b.como(u.admin); await guardar('combinacion', null, [{ a: pol, b: haw, precio: 19500 }]);
  assert.equal(await cobra(haw, pol), 19500);
  assert.equal(await cobra(haw, mex), 16000, 'combinación sin precio: el mayor');
  const extra = (await b.uno(`select id from producto_opciones where producto_id = $1 and nombre = 'Extra queso'`, [mix])).id;
  assert.equal(await cobra(haw, pol, { opciones: [extra] }), 22500);

  // 4) Lo que no debe pasar
  await assert.rejects(cobra(haw, haw), /diferentes/);
  await assert.rejects(cobra(haw, null), /dos sabores/);
  await assert.rejects(cobra(haw, await b.producto('Porción Mexicana')), /mitad y mitad/);
  await b.como(u.admin); await guardar('mayor', null, [], true, [haw, pol]);
  await assert.rejects(cobra(haw, mex), /mitad y mitad/);
  await b.como(u.admin); await guardar('mayor', null, [], false);
  await assert.rejects(cobra(haw, pol), /no está disponible/);
  await b.como(u.admin); await guardar('mayor', null);
  await b.q(`update saldos_stock set fisico = 0 where insumo_id = $1`, [await b.insumo('torta_pequena')]);
  await b.q(`update saldos_stock set fisico = 0 where insumo_id in (select insumo_id from mitades_insumos)`);
  await assert.rejects(cobra(haw, pol), /No alcanza/);
});

test('Insumos: el CEO organiza varios en una categoría sin tocar cantidades, movimientos ni compras', async () => {
  const { b, S, u } = await preparar({ carta: true });
  await b.db.exec(readFileSync(new URL('../supabase/migrations/20261224000050_organizar_insumos.sql', import.meta.url), 'utf8'));   // se puede correr dos veces
  const jefe = await b.usuario('Jefe', [[S, 'ceo']]);
  const cat = async (n) => (await b.uno(`select id from categorias_insumo where nombre = $1`, [n])).id;
  const [prod, helad] = [await cat('Producción'), await cat('Heladería')];
  const ids = [await b.insumo('queso'), await b.insumo('salsa_ajo'), await b.insumo('torta_pequena')];
  assert.equal((await b.uno(`select count(*)::int n from insumos where categoria_insumo_id is null`)).n, 0, 'todos arrancan con la que ya tenían');
  const foto = () => b.uno(`select (select md5(string_agg(s::text, '|' order by ubicacion_id, insumo_id)) from saldos_stock s) saldos,
    (select count(*)::int from movimientos_stock) movs, (select md5(string_agg(id || codigo || nombre || unidad || categoria, '|' order by id)) from insumos) insumos`);
  const antes = await foto();
  const org = (c, xs = ids) => b.rpc('insumos_organizar', { p_insumos: `{${xs}}`, p_categoria: c });
  for (const quien of [u.admin, u.caja, u.insumos]) { await b.como(quien); await assert.rejects(org(helad), /CEO/); }
  await b.como(jefe);
  assert.equal(Number(await org(helad)), 3);
  assert.equal(Number(await org(helad)), 0, 'repetir no cambia nada');
  assert.equal(Number(await org(prod, ids.slice(0, 1))), 1);
  assert.equal((await b.uno(`select categoria_insumo_id c from insumos where id = $1`, [ids[0]])).c, prod);
  assert.equal((await b.uno(`select categoria_insumo_id c from insumos where id = $1`, [ids[1]])).c, helad);
  assert.deepEqual(await foto(), antes);
  await assert.rejects(org(prod, []), /al menos un insumo/);
  await assert.rejects(org(ids[0]), /categoría/);
  await b.q(`insert into insumos (codigo, nombre, unidad, categoria) values ('vaso_x', 'Vaso X', 'und', 'empaques')`);
  assert.equal((await b.uno(`select categoria_insumo_id c from insumos where codigo = 'vaso_x'`)).c, await cat('Empaques'));
});
