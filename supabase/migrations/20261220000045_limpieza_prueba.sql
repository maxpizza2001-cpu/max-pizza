-- LIMPIEZA DE DATOS DE PRUEBA (solo Administrador CEO), antes del inicio oficial.
-- Se escogen los módulos; primero se muestra cuánto hay en cada uno; se exige escribir BORRAR;
-- todo se copia a respaldo_borrados y se borra en una sola transacción; al final se muestra el resumen.
-- NUNCA toca: catálogo, ingredientes, recetas, categorías, configuración, usuarios, permisos, sedes,
-- centros de producción, plantillas de abastecimiento ni el inventario (cantidades).

create or replace function limpieza_prueba_resumen() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform exigir(es_ceo(), 'Solo el Administrador CEO puede limpiar los datos de prueba');
  return jsonb_build_object(
    'ventas', jsonb_build_object('ventas', (select count(*) from cuentas), 'pedidos', (select count(*) from pedidos),
      'comandas', (select count(*) from comandas), 'pagos', (select count(*) from pagos), 'plata', (select coalesce(sum(total), 0) from cuentas),
      'pedidos_online', (select count(*) from pedidos_online)),
    'caja', jsonb_build_object('turnos', (select count(*) from turnos_caja), 'gastos', (select count(*) from gastos_caja),
      'movimientos', (select count(*) from movimientos_caja)),
    'turnos', jsonb_build_object('turnos', (select count(*) from turnos)),
    'avisos', jsonb_build_object('avisos', (select count(*) from notificaciones)));
end $$;

create or replace function limpieza_prueba(p_op uuid, p_modulos text[], p_confirmacion text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_prev jsonb; v_lote uuid := gen_random_uuid(); res jsonb := '{}'::jsonb; n int; v_cuentas uuid[];
begin
  perform exigir(es_ceo(), 'Solo el Administrador CEO puede limpiar los datos de prueba');
  perform exigir(upper(btrim(coalesce(p_confirmacion, ''))) = 'BORRAR', 'Para confirmar escribe BORRAR');
  perform exigir(coalesce(cardinality(p_modulos), 0) > 0 and p_modulos <@ array['ventas','caja','turnos','avisos'], 'Escoge qué limpiar');
  v_prev := op_iniciar(p_op, 'limpieza_prueba');
  if v_prev is not null then return v_prev; end if;

  -- Ventas (y con ellas pedidos, cocina, pagos y pedidos online). Si se limpia caja, sus ventas cobradas también.
  if 'ventas' = any(p_modulos) or 'caja' = any(p_modulos) then
    if 'ventas' = any(p_modulos) then select coalesce(array_agg(id), '{}') into v_cuentas from cuentas;
    else select coalesce(array_agg(distinct cuenta_id), '{}') into v_cuentas from pagos where turno_caja_id is not null; end if;
    res := res || _borrar_ventas(v_cuentas, v_lote);
    if 'ventas' = any(p_modulos) then
      insert into respaldo_borrados (lote, tabla, fila, perfil_id) select v_lote, 'pedidos_online', to_jsonb(x), auth.uid() from pedidos_online x;
      delete from pedidos_online; get diagnostics n = row_count;
      res := res || jsonb_build_object('pedidos_online', coalesce((res->>'pedidos_online')::int, 0) + n);
    end if;
  end if;

  if 'caja' = any(p_modulos) then
    insert into respaldo_borrados (lote, tabla, fila, perfil_id) select v_lote, 'gastos_caja', to_jsonb(x), auth.uid() from gastos_caja x;
    insert into respaldo_borrados (lote, tabla, fila, perfil_id) select v_lote, 'movimientos_caja', to_jsonb(x), auth.uid() from movimientos_caja x;
    insert into respaldo_borrados (lote, tabla, fila, perfil_id) select v_lote, 'turnos_caja', to_jsonb(x), auth.uid() from turnos_caja x;
    update pagos set turno_caja_id = null where turno_caja_id is not null;
    delete from gastos_caja;      get diagnostics n = row_count; res := res || jsonb_build_object('gastos', n);
    delete from movimientos_caja; get diagnostics n = row_count; res := res || jsonb_build_object('movimientos', n);
    delete from turnos_caja;      get diagnostics n = row_count; res := res || jsonb_build_object('cajas', n);
  end if;

  if 'turnos' = any(p_modulos) then
    insert into respaldo_borrados (lote, tabla, fila, perfil_id) select v_lote, 'turnos', to_jsonb(x), auth.uid() from turnos x;
    delete from turnos; get diagnostics n = row_count; res := res || jsonb_build_object('turnos', n);
  end if;

  if 'avisos' = any(p_modulos) then
    delete from notificaciones; get diagnostics n = row_count; res := res || jsonb_build_object('avisos', n);
  end if;

  res := res || jsonb_build_object('lote', v_lote, 'modulos', to_jsonb(p_modulos));
  perform auditar(null, 'limpieza_prueba', 'varias', v_lote::text, null, res);
  return op_terminar(p_op, res);
end $$;

revoke all on function limpieza_prueba_resumen(), limpieza_prueba(uuid, text[], text) from public;
grant execute on function limpieza_prueba_resumen(), limpieza_prueba(uuid, text[], text) to authenticated;
