-- Armado de ruedas / personales: los sabores salen del CATÁLOGO (categoría Pizzas), no de una lista aparte.
-- Cada pizza activa del catálogo (Porción X → rueda, Personal X → personales) aparece como sabor.
-- Si su receta ya usa unas porciones/personales de Armado, se usan esas. Si el sabor es nuevo y todavía no
-- tiene, se crean sus "Porciones X"/"Personales X" y se le pone receta (1 de Armado) SOLO si el producto no
-- tiene ninguna receta: lo que alguien guardó a mano nunca se pisa.

create or replace function sabores_armado(p_sede uuid, p_tipo text)
returns table (producto_id uuid, sabor text, insumo_id uuid, insumo_codigo text, insumo text, disponible numeric)
language plpgsql security definer set search_path = public as $$
declare
  p record; v_ins uuid; v_cod text; v_sabor text; v_armado uuid; v_receta uuid;
  v_formato text := case when p_tipo = 'rueda' then 'porcion' else 'personal' end;
  v_pref text := case when p_tipo = 'rueda' then 'porc_' else 'pers_' end;
begin
  perform exigir(puede_ver_sede(p_sede), 'No tienes acceso a esta sede');
  perform exigir(p_tipo in ('rueda','personales'), 'Tipo de armado inválido');
  v_armado := ubicacion_id(p_sede, 'armado');

  for p in
    select pr.id, pr.nombre from productos pr join categorias c on c.id = pr.categoria_id
    where c.nombre = 'Pizzas' and pr.activo and pr.formato = v_formato
    order by pr.orden, pr.nombre
  loop
    v_sabor := btrim(regexp_replace(p.nombre, '^(Porci[oó]n|Personal|Porciones|Personales)\s+', '', 'i'));
    -- 1) lo que ya usa su receta vigente
    select rd.insumo_id into v_ins from recetas r join receta_detalles rd on rd.receta_id = r.id
      join insumos i on i.id = rd.insumo_id
      where r.producto_id = p.id and r.vigente and i.codigo like v_pref || '%' limit 1;
    if v_ins is null then
      -- 2) existe un insumo con ese nombre/código, o se crea
      v_cod := v_pref || btrim(regexp_replace(lower(translate(v_sabor, 'áéíóúñÁÉÍÓÚÑ', 'aeiounAEIOUN')), '[^a-z0-9]+', '_', 'g'), '_');
      select id into v_ins from insumos where codigo = v_cod
        or lower(nombre) = lower(case when p_tipo = 'rueda' then 'Porciones ' else 'Personales ' end || v_sabor) limit 1;
      if v_ins is null then
        insert into insumos (codigo, nombre, unidad, categoria)
        values (v_cod, case when p_tipo = 'rueda' then 'Porciones ' else 'Personales ' end || v_sabor, 'porcion', 'porciones')
        returning id into v_ins;
      end if;
      if not exists (select 1 from recetas where recetas.producto_id = p.id) then
        insert into recetas (producto_id, version, vigente) values (p.id, 1, true) returning id into v_receta;
        insert into receta_detalles (receta_id, insumo_id, cantidad, ubicacion) values (v_receta, v_ins, 1, 'armado');
      end if;
    end if;
    perform stock_fila(v_armado, v_ins);   -- que tenga su fila en Armado (en 0 si es nuevo)
    return query select p.id, v_sabor, i.id, i.codigo, i.nombre,
      coalesce((select s.disponible from v_saldos s where s.sede_id = p_sede and s.ubicacion = 'armado' and s.insumo_id = i.id), 0)
      from insumos i where i.id = v_ins;
    v_ins := null;
  end loop;
end $$;

revoke all on function sabores_armado(uuid, text) from public;
grant execute on function sabores_armado(uuid, text) to authenticated;
