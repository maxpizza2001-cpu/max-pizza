-- Borrar ventas y registros de caja de PRUEBA (solo Administrador CEO).
-- · Una venta = su cuenta con todo lo que cuelga: pedidos, productos, comandas de cocina, reservas, pagos y pedido online.
-- · Un registro de caja = un turno de caja con sus gastos y movimientos, y las ventas que se cobraron en él.
-- · Todo se borra junto o nada (una sola transacción). Antes de borrar, cada fila se copia a respaldo_borrados.
-- · El inventario NO se toca: lo que hay en la nevera es lo real (para arrancar de cero: Inventario inicial).

create table if not exists respaldo_borrados (
  id         bigint generated always as identity primary key,
  lote       uuid not null,
  tabla      text not null,
  fila       jsonb not null,
  borrado_en timestamptz not null default now(),
  perfil_id  uuid
);
create index if not exists respaldo_borrados_lote on respaldo_borrados (lote);
alter table respaldo_borrados enable row level security;   -- nadie lo lee desde la app; solo desde Supabase
revoke all on respaldo_borrados from anon, authenticated;

-- Borra unas cuentas con todo lo que cuelga, guardando copia. Devuelve cuántas filas de cada cosa.
create or replace function _borrar_ventas(p_cuentas uuid[], p_lote uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record; n int; res jsonb := '{}'::jsonb;
  v_ped uuid[]; v_lin uuid[]; v_com uuid[];
begin
  select coalesce(array_agg(id), '{}') into v_ped from pedidos where cuenta_id = any(p_cuentas);
  select coalesce(array_agg(id), '{}') into v_lin from lineas_pedido where cuenta_id = any(p_cuentas) or pedido_id = any(v_ped);
  select coalesce(array_agg(id), '{}') into v_com from comandas where pedido_id = any(v_ped);

  -- reservas que seguían apartando inventario: se sueltan antes de borrarlas
  for r in select * from reservas_stock where linea_pedido_id = any(v_lin) and estado = 'activa' loop
    update saldos_stock set reservado = greatest(reservado - r.cantidad, 0) where ubicacion_id = r.ubicacion_id and insumo_id = r.insumo_id;
  end loop;

  insert into respaldo_borrados (lote, tabla, fila, perfil_id) select p_lote, 'reservas_stock', to_jsonb(x), auth.uid() from reservas_stock x where linea_pedido_id = any(v_lin);
  insert into respaldo_borrados (lote, tabla, fila, perfil_id) select p_lote, 'lineas_comanda', to_jsonb(x), auth.uid() from lineas_comanda x where comanda_id = any(v_com) or linea_pedido_id = any(v_lin);
  insert into respaldo_borrados (lote, tabla, fila, perfil_id) select p_lote, 'comandas', to_jsonb(x), auth.uid() from comandas x where id = any(v_com);
  insert into respaldo_borrados (lote, tabla, fila, perfil_id) select p_lote, 'pedidos_online', to_jsonb(x), auth.uid() from pedidos_online x where cuenta_id = any(p_cuentas) or pedido_id = any(v_ped);
  insert into respaldo_borrados (lote, tabla, fila, perfil_id) select p_lote, 'lineas_pedido', to_jsonb(x), auth.uid() from lineas_pedido x where id = any(v_lin);
  insert into respaldo_borrados (lote, tabla, fila, perfil_id) select p_lote, 'pagos', to_jsonb(x), auth.uid() from pagos x where cuenta_id = any(p_cuentas);
  insert into respaldo_borrados (lote, tabla, fila, perfil_id) select p_lote, 'pedidos', to_jsonb(x), auth.uid() from pedidos x where id = any(v_ped);
  insert into respaldo_borrados (lote, tabla, fila, perfil_id) select p_lote, 'cuentas', to_jsonb(x), auth.uid() from cuentas x where id = any(p_cuentas);

  delete from historial_estados where entidad_id = any(v_com) or entidad_id = any(v_ped) or entidad_id = any(p_cuentas);
  delete from reservas_stock where linea_pedido_id = any(v_lin);
  delete from lineas_comanda where comanda_id = any(v_com) or linea_pedido_id = any(v_lin);
  get diagnostics n = row_count;
  delete from comandas where id = any(v_com);              get diagnostics n = row_count; res := res || jsonb_build_object('comandas', n);
  delete from pedidos_online where cuenta_id = any(p_cuentas) or pedido_id = any(v_ped); get diagnostics n = row_count; res := res || jsonb_build_object('pedidos_online', n);
  delete from lineas_pedido where id = any(v_lin);          get diagnostics n = row_count; res := res || jsonb_build_object('productos', n);
  delete from pagos where cuenta_id = any(p_cuentas);       get diagnostics n = row_count; res := res || jsonb_build_object('pagos', n);
  delete from pedidos where id = any(v_ped);                get diagnostics n = row_count; res := res || jsonb_build_object('pedidos', n);
  delete from cuentas where id = any(p_cuentas);            get diagnostics n = row_count; res := res || jsonb_build_object('ventas', n);
  return res;
end $$;
revoke all on function _borrar_ventas(uuid[], uuid) from public, authenticated;

-- Lista de ventas (cuentas) para escoger cuáles borrar
create or replace function ventas_listar(p_sede uuid, p_desde date, p_hasta date) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform exigir(es_ceo(), 'Solo el Administrador CEO puede borrar ventas');
  return coalesce((select jsonb_agg(v order by v->>'abierta_en' desc) from (
    select jsonb_build_object('id', c.id, 'sede', s.nombre, 'tipo', c.tipo, 'mesa', m.numero, 'estado', c.estado,
      'total', c.total, 'pagado', c.pagado, 'abierta_en', c.abierta_en,
      'productos', (select coalesce(sum(l.cantidad), 0) from lineas_pedido l where l.cuenta_id = c.id),
      'online', exists (select 1 from pedidos_online o where o.cuenta_id = c.id)) v
    from cuentas c join sedes s on s.id = c.sede_id left join mesas m on m.id = c.mesa_id
    where (p_sede is null or c.sede_id = p_sede)
      and (c.abierta_en at time zone 'America/Bogota')::date between coalesce(p_desde, '2000-01-01') and coalesce(p_hasta, '2100-01-01')
    limit 1000) x), '[]'::jsonb);
end $$;

-- Lista de turnos de caja para escoger cuáles borrar
create or replace function caja_listar(p_sede uuid, p_desde date, p_hasta date) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform exigir(es_ceo(), 'Solo el Administrador CEO puede borrar registros de caja');
  return coalesce((select jsonb_agg(v order by v->>'abierto_en' desc) from (
    select jsonb_build_object('id', t.id, 'sede', s.nombre, 'cajero', p.nombre, 'abierto_en', t.abierto_en, 'cerrado_en', t.cerrado_en,
      'base', t.base, 'cobrado', (select coalesce(sum(monto), 0) from pagos where turno_caja_id = t.id),
      'gastos', (select coalesce(sum(valor), 0) from gastos_caja where turno_caja_id = t.id),
      'movimientos', (select count(*) from movimientos_caja where turno_caja_id = t.id),
      'ventas', (select count(distinct cuenta_id) from pagos where turno_caja_id = t.id)) v
    from turnos_caja t join sedes s on s.id = t.sede_id left join perfiles p on p.id = t.perfil_id
    where (p_sede is null or t.sede_id = p_sede)
      and (t.abierto_en at time zone 'America/Bogota')::date between coalesce(p_desde, '2000-01-01') and coalesce(p_hasta, '2100-01-01')
    limit 500) x), '[]'::jsonb);
end $$;

-- Lo que se va a borrar (para mostrar antes de confirmar)
create or replace function borrar_prueba_resumen(p_cuentas uuid[], p_turnos uuid[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_cuentas uuid[];
begin
  perform exigir(es_ceo(), 'Solo el Administrador CEO puede borrar ventas y caja');
  select coalesce(array_agg(distinct x), '{}') into v_cuentas from (
    select unnest(coalesce(p_cuentas, '{}')) x union select cuenta_id from pagos where turno_caja_id = any(coalesce(p_turnos, '{}'))) q;
  return jsonb_build_object(
    'ventas', cardinality(v_cuentas),
    'plata', (select coalesce(sum(total), 0) from cuentas where id = any(v_cuentas)),
    'pedidos', (select count(*) from pedidos where cuenta_id = any(v_cuentas)),
    'productos', (select coalesce(sum(cantidad), 0) from lineas_pedido where cuenta_id = any(v_cuentas)),
    'comandas', (select count(*) from comandas c join pedidos p on p.id = c.pedido_id where p.cuenta_id = any(v_cuentas)),
    'pagos', (select count(*) from pagos where cuenta_id = any(v_cuentas)),
    'turnos', (select count(*) from turnos_caja where id = any(coalesce(p_turnos, '{}'))),
    'turnos_abiertos', (select count(*) from turnos_caja where id = any(coalesce(p_turnos, '{}')) and cerrado_en is null),
    'gastos', (select count(*) from gastos_caja where turno_caja_id = any(coalesce(p_turnos, '{}'))),
    'movimientos', (select count(*) from movimientos_caja where turno_caja_id = any(coalesce(p_turnos, '{}'))),
    'pagos_de_otros_turnos', (select count(*) from pagos where cuenta_id = any(v_cuentas) and turno_caja_id is not null
       and turno_caja_id <> all(coalesce(p_turnos, '{}'))));
end $$;

-- Borra ventas y/o turnos de caja escogidos. Reintentar con el mismo p_op no borra dos veces.
create or replace function borrar_prueba(p_op uuid, p_cuentas uuid[], p_turnos uuid[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_prev jsonb; v_cuentas uuid[]; v_lote uuid := gen_random_uuid(); res jsonb; n int;
begin
  perform exigir(es_ceo(), 'Solo el Administrador CEO puede borrar ventas y caja');
  v_prev := op_iniciar(p_op, 'borrar_prueba');
  if v_prev is not null then return v_prev; end if;
  select coalesce(array_agg(distinct x), '{}') into v_cuentas from (
    select unnest(coalesce(p_cuentas, '{}')) x union select cuenta_id from pagos where turno_caja_id = any(coalesce(p_turnos, '{}'))) q;
  perform exigir(cardinality(v_cuentas) > 0 or cardinality(coalesce(p_turnos, '{}')) > 0, 'No escogiste nada para borrar');

  res := _borrar_ventas(v_cuentas, v_lote);

  insert into respaldo_borrados (lote, tabla, fila, perfil_id) select v_lote, 'gastos_caja', to_jsonb(x), auth.uid() from gastos_caja x where turno_caja_id = any(coalesce(p_turnos, '{}'));
  insert into respaldo_borrados (lote, tabla, fila, perfil_id) select v_lote, 'movimientos_caja', to_jsonb(x), auth.uid() from movimientos_caja x where turno_caja_id = any(coalesce(p_turnos, '{}'));
  insert into respaldo_borrados (lote, tabla, fila, perfil_id) select v_lote, 'turnos_caja', to_jsonb(x), auth.uid() from turnos_caja x where id = any(coalesce(p_turnos, '{}'));
  update pagos set turno_caja_id = null where turno_caja_id = any(coalesce(p_turnos, '{}'));   -- (ya no deberían quedar)
  delete from gastos_caja where turno_caja_id = any(coalesce(p_turnos, '{}'));      get diagnostics n = row_count; res := res || jsonb_build_object('gastos', n);
  delete from movimientos_caja where turno_caja_id = any(coalesce(p_turnos, '{}')); get diagnostics n = row_count; res := res || jsonb_build_object('movimientos', n);
  delete from turnos_caja where id = any(coalesce(p_turnos, '{}'));                 get diagnostics n = row_count; res := res || jsonb_build_object('turnos', n);

  res := res || jsonb_build_object('lote', v_lote);
  perform auditar(null, 'borrar_prueba', 'cuentas', v_lote::text, null, res);
  return op_terminar(p_op, res);
end $$;

revoke all on function ventas_listar(uuid, date, date), caja_listar(uuid, date, date),
  borrar_prueba_resumen(uuid[], uuid[]), borrar_prueba(uuid, uuid[], uuid[]) from public;
grant execute on function ventas_listar(uuid, date, date), caja_listar(uuid, date, date),
  borrar_prueba_resumen(uuid[], uuid[]), borrar_prueba(uuid, uuid[], uuid[]) to authenticated;
