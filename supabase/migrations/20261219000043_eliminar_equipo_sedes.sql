-- Eliminar integrantes y sedes (solo Administrador CEO).
-- Regla: si tiene historial (ventas, turnos, caja, movimientos, tareas, despachos...) NO se borra: se archiva
-- (integrante desactivado y sin accesos / sede desactivada) y todo su historial queda intacto.
-- Si no tiene nada, se borra del todo. La revisión se hace en la base de datos, no solo ocultando botones.

-- Cuenta las filas que apuntan a un registro, tabla por tabla (todas las llaves foráneas de una columna).
create or replace function vinculos(p_tabla regclass, p_id uuid, p_omitir text[] default '{}')
returns jsonb language plpgsql security definer set search_path = public as $$
declare f record; n bigint; r jsonb := '{}'::jsonb;
begin
  for f in
    select c.conrelid::regclass::text as tabla, a.attname as col
    from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.confrelid = p_tabla and array_length(c.conkey, 1) = 1
  loop
    continue when f.tabla = any(p_omitir);
    execute format('select count(*) from %s where %I = $1', f.tabla, f.col) into n using p_id;
    if n > 0 then r := r || jsonb_build_object(f.tabla, coalesce((r->>f.tabla)::bigint, 0) + n); end if;
  end loop;
  return r;
end $$;
revoke all on function vinculos(regclass, uuid, text[]) from public, authenticated;

-- Nombres sencillos para explicar en pantalla por qué no se puede borrar
create or replace function vinculos_texto(p jsonb) returns text language sql immutable as $$
  select coalesce(string_agg(
    case k
      when 'cuentas' then 'cuentas/ventas' when 'pedidos' then 'pedidos' when 'pagos' then 'pagos'
      when 'comandas' then 'comandas de cocina' when 'turnos' then 'turnos' when 'turnos_caja' then 'turnos de caja'
      when 'movimientos_caja' then 'movimientos de caja' when 'gastos_caja' then 'gastos de caja'
      when 'movimientos_stock' then 'movimientos de inventario' when 'tareas' then 'tareas'
      when 'envios_cede' then 'despachos' when 'accesos_sede' then 'personas asignadas'
      when 'historial_auditoria' then 'acciones registradas' when 'lotes_produccion' then 'producción'
      when 'ordenes_compra' then 'compras' when 'recepciones' then 'recepciones' when 'reportes_stock' then 'reportes de inventario'
      when 'pedidos_online' then 'pedidos online' when 'saldos_stock' then 'inventario con cantidades'
      else replace(k, '_', ' ') end || ' (' || v || ')', ', ' order by k), '') from jsonb_each_text(p) as e(k, v)
$$;

-- ¿Qué pasaría si se elimina? (para mostrar antes de confirmar)
create or replace function equipo_revisar_eliminar(p_perfil uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  perform exigir(es_ceo(), 'Solo el Administrador CEO puede eliminar integrantes');
  v := vinculos('perfiles', p_perfil, array['accesos_sede', 'push_suscripciones', 'notificaciones']);
  return jsonb_build_object('puede_borrar', v = '{}'::jsonb, 'vinculos', v, 'texto', vinculos_texto(v));
end $$;

create or replace function equipo_eliminar(p_perfil uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb; p perfiles;
begin
  perform exigir(es_ceo(), 'Solo el Administrador CEO puede eliminar integrantes');
  perform exigir(p_perfil <> auth.uid(), 'No te puedes eliminar a ti mismo');
  select * into p from perfiles where id = p_perfil;
  perform exigir(p.id is not null, 'Ese integrante no existe');
  v := vinculos('perfiles', p_perfil, array['accesos_sede', 'push_suscripciones', 'notificaciones']);
  if v <> '{}'::jsonb then
    -- Tiene historial: se archiva. No entra más, sale de todas las sedes, y su historial se conserva.
    update perfiles set activo = false where id = p_perfil;
    delete from accesos_sede where perfil_id = p_perfil;
    delete from push_suscripciones where perfil_id = p_perfil;
    perform auditar(null, 'archivar_integrante', 'perfiles', p_perfil::text, to_jsonb(p), jsonb_build_object('vinculos', v));
    return jsonb_build_object('resultado', 'archivado', 'texto', vinculos_texto(v));
  end if;
  perform auditar(null, 'eliminar_integrante', 'perfiles', p_perfil::text, to_jsonb(p), null);
  delete from notificaciones where perfil_id = p_perfil;
  delete from accesos_sede where perfil_id = p_perfil;
  delete from push_suscripciones where perfil_id = p_perfil;
  delete from perfiles where id = p_perfil;
  delete from auth.users where id = p_perfil;   -- su usuario de entrada (correo y clave)
  return jsonb_build_object('resultado', 'eliminado');
end $$;

-- Sedes: lo que se crea solo con la sede (mesas, estaciones, lugares de inventario en 0, precios, ajustes)
-- se borra con ella. Todo lo demás es historial y obliga a archivar.
create or replace function sede_vinculos(p_sede uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb; n bigint;
begin
  v := vinculos('sedes', p_sede, array['mesas', 'estaciones', 'ubicaciones_stock', 'productos_sede', 'saldos_stock',
    'reglas_stock', 'tienda_ajustes', 'zonas_domicilio', 'plantillas_checklist', 'cede_sedes', 'combos', 'promociones',
    'historial_auditoria', 'precios_historial', 'notificaciones', 'push_suscripciones', 'alertas_stock', 'tareas', 'accesos_sede']);
  -- tareas que se crearon solas y nadie ha tocado no cuentan; las tomadas o hechas sí
  select count(*) into n from tareas where sede_id = p_sede and (estado <> 'pendiente' or tomada_por is not null or terminada_por is not null);
  if n > 0 then v := v || jsonb_build_object('tareas', n); end if;
  -- personas asignadas (el CEO no cuenta: ve todas las sedes)
  select count(*) into n from accesos_sede a where a.sede_id = p_sede
    and not exists (select 1 from accesos_sede x where x.perfil_id = a.perfil_id and x.rol = 'ceo');
  if n > 0 then v := v || jsonb_build_object('accesos_sede', n); end if;
  select count(*) into n from saldos_stock where sede_id = p_sede and (fisico <> 0 or reservado <> 0);
  if n > 0 then v := v || jsonb_build_object('saldos_stock', n); end if;
  select count(*) into n from cuentas c join mesas m on m.id = c.mesa_id where m.sede_id = p_sede;
  if n > 0 and not v ? 'cuentas' then v := v || jsonb_build_object('cuentas', n); end if;
  return v;
end $$;
revoke all on function sede_vinculos(uuid) from public, authenticated;

create or replace function sede_revisar_eliminar(p_sede uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  perform exigir(es_ceo(), 'Solo el Administrador CEO puede eliminar sedes');
  v := sede_vinculos(p_sede);
  return jsonb_build_object('puede_borrar', v = '{}'::jsonb, 'vinculos', v, 'texto', vinculos_texto(v));
end $$;

create or replace function sede_eliminar(p_sede uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb; s sedes;
begin
  perform exigir(es_ceo(), 'Solo el Administrador CEO puede eliminar sedes');
  select * into s from sedes where id = p_sede;
  perform exigir(s.id is not null, 'Esa sede no existe');
  perform exigir(coalesce(s.tipo, 'local') = 'local', 'Los centros de producción se manejan en Sedes → Centros de producción');
  v := sede_vinculos(p_sede);
  if v <> '{}'::jsonb then
    update sedes set activa = false where id = p_sede;
    perform auditar(p_sede, 'archivar_sede', 'sedes', p_sede::text, to_jsonb(s), jsonb_build_object('vinculos', v));
    return jsonb_build_object('resultado', 'archivado', 'texto', vinculos_texto(v));
  end if;
  -- Sin historial: se borra con lo que se creó solo. Las acciones registradas se conservan (sin la sede).
  perform auditar(null, 'eliminar_sede', 'sedes', p_sede::text, to_jsonb(s), null);
  update historial_auditoria set sede_id = null where sede_id = p_sede;
  update notificaciones set sede_id = null where sede_id = p_sede;
  delete from historial_tareas where tarea_id in (select id from tareas where sede_id = p_sede);
  delete from tareas where sede_id = p_sede;
  delete from accesos_sede where sede_id = p_sede;
  delete from alertas_stock where sede_id = p_sede;
  delete from push_suscripciones where sede_id = p_sede;
  delete from precios_historial where sede_id = p_sede;
  delete from saldos_stock where sede_id = p_sede;
  delete from reglas_stock where sede_id = p_sede;
  delete from productos_sede where sede_id = p_sede;
  delete from tienda_ajustes where sede_id = p_sede;
  delete from zonas_domicilio where sede_id = p_sede;
  delete from plantillas_checklist where sede_id = p_sede;
  delete from cede_sedes where sede_id = p_sede;
  delete from combos where sede_id = p_sede;
  delete from promociones where sede_id = p_sede;
  delete from ubicaciones_stock where sede_id = p_sede;
  delete from estaciones where sede_id = p_sede;
  delete from mesas where sede_id = p_sede;
  delete from sedes where id = p_sede;
  return jsonb_build_object('resultado', 'eliminado');
end $$;

revoke all on function equipo_revisar_eliminar(uuid), equipo_eliminar(uuid), sede_revisar_eliminar(uuid), sede_eliminar(uuid) from public;
grant execute on function equipo_revisar_eliminar(uuid), equipo_eliminar(uuid), sede_revisar_eliminar(uuid), sede_eliminar(uuid) to authenticated;
