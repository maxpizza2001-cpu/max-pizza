-- Max Pizza · 038 · El centro actual (que funcionaba dentro de la Sede Principal) pasa a ser el Centro de Producción Nariño
-- Copia de seguridad antes de aplicarlo. No borra nada: Producción y Tortas pasan al centro con movimientos de apertura.
do $m$
declare v_c cedes; v_p uuid; v_centro uuid; s record; v_nueva uuid; v_nombre text := 'Centro de Producción Nariño';
begin
  select * into v_c from cedes order by creado_en limit 1;
  if v_c.id is null then return; end if;
  if exists (select 1 from sedes where id = v_c.sede_id and tipo = 'centro') then return; end if;  -- ya se hizo
  v_p := v_c.sede_id;  -- la sede donde funcionaba (Sede Principal)

  insert into sedes (nombre, tipo) values (v_nombre, 'centro') returning id into v_centro;
  insert into ubicaciones_stock (sede_id, codigo, nombre)
  select v_centro, codigo, nombre from ubicaciones_stock where sede_id = v_p and codigo in ('produccion','tortas');
  insert into ubicaciones_stock (sede_id, codigo, nombre) values (v_centro, 'bodega', 'Bodega') on conflict do nothing;

  update cedes set nombre = v_nombre, sede_id = v_centro, sede_fisica = v_p,
    ubicacion = (select nombre from sedes where id = v_p) where id = v_c.id;
  delete from cede_sedes where cede_id = v_c.id and sede_id = v_centro;
  insert into cede_sedes (cede_id, sede_id) values (v_c.id, v_p) on conflict do nothing;
  insert into cede_sedes (cede_id, sede_id) select v_c.id, id from sedes where cede_id = v_c.id and id <> v_p on conflict do nothing;

  -- Lo que hay en Producción y Tortas de la sede pasa al centro (apertura, sin borrar la historia)
  for s in select ss.*, u.codigo from saldos_stock ss join ubicaciones_stock u on u.id = ss.ubicacion_id
           where u.sede_id = v_p and u.codigo in ('produccion','tortas') and ss.fisico <> 0 loop
    select id into v_nueva from ubicaciones_stock where sede_id = v_centro and codigo = s.codigo;
    perform stock_mover(s.ubicacion_id, s.insumo_id, -s.fisico, 'traslado_salida', 'Apertura del ' || v_nombre, 'apertura_centro', v_c.id::text, null, false);
    perform stock_mover(v_nueva, s.insumo_id, s.fisico, 'traslado_entrada', 'Apertura del centro (venía de ' ||
      (select nombre from sedes where id = v_p) || ')', 'apertura_centro', v_c.id::text, null, false);
  end loop;

  -- Mínimos (reglas) de Producción y Tortas pasan al centro
  update reglas_stock r set sede_id = v_centro, ubicacion_id = (select id from ubicaciones_stock where sede_id = v_centro and codigo = u.codigo)
  from ubicaciones_stock u where u.id = r.ubicacion_id and u.sede_id = v_p and u.codigo in ('produccion','tortas');

  -- El equipo de Tortas e Insumos de esa sede trabaja ahora en el centro
  insert into accesos_sede (perfil_id, sede_id, rol)
  select perfil_id, v_centro, rol from accesos_sede where sede_id = v_p and rol in ('tortas','insumos') on conflict do nothing;
  delete from accesos_sede where sede_id = v_p and rol in ('tortas','insumos');
  -- Los administradores de esa sede siguen administrando el centro (como hasta hoy); el CEO puede cambiarlo
  insert into accesos_sede (perfil_id, sede_id, rol)
  select perfil_id, v_centro, 'admin' from accesos_sede where sede_id = v_p and rol = 'admin' on conflict do nothing;
  -- Tareas pendientes de esas áreas van con ellas
  update tareas set sede_id = v_centro where sede_id = v_p and rol in ('tortas','insumos') and estado in ('pendiente','en_proceso');
end $m$;

select 'listo' resultado,
  (select string_agg(nombre || ' (' || tipo || ')', ', ' order by tipo, nombre) from sedes) lugares,
  (select count(*) from cede_sedes) sedes_abastecidas;
