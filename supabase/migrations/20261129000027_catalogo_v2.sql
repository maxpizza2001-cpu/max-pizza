-- Max Pizza · 027 · Catálogo profesional
--  · Orden de los productos como salen en la tienda.
--  · Duplicar producto (precios, receta y foto).
--  · Cambiar precios de varios productos y copiar precios entre sedes (el historial se guarda solo).
--  · Carga masiva (Excel / CSV): primero muestra qué va a crear y qué va a actualizar; nunca duplica.

alter table productos add column if not exists orden int not null default 0;

-- La tienda respeta el orden que defina Administración
do $m$
declare d text;
begin
  d := pg_get_functiondef('tienda_catalogo(uuid)'::regprocedure);
  if position('p.orden' in d) = 0 then
    d := replace(d, 'order by c.orden, p.destacado desc', 'order by c.orden, p.orden, p.destacado desc');
    perform exigir(position('p.orden' in d) > 0, 'No se pudo ajustar el orden de tienda_catalogo');
    execute d;
  end if;
end $m$;

-- ───────── Ordenar ─────────
create or replace function productos_ordenar(p_ids uuid[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir(es_admin(), 'Solo Administración maneja el catálogo');
  update productos p set orden = x.i from unnest(p_ids) with ordinality as x(id, i) where p.id = x.id;
  perform auditar(null, 'ordenar_productos', 'productos', null, null, to_jsonb(p_ids));
end $$;

-- ───────── Duplicar ─────────
create or replace function producto_duplicar(p_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare o productos; v uuid; v_nombre text; n int := 1; v_det jsonb;
begin
  perform exigir(es_admin(), 'Solo Administración maneja el catálogo');
  select * into o from productos where id = p_id;
  perform exigir(o.id is not null, 'Producto no encontrado');
  v_nombre := o.nombre || ' (copia)';
  while exists (select 1 from productos where categoria_id = o.categoria_id and lower(nombre) = lower(v_nombre)) loop
    n := n + 1; v_nombre := o.nombre || ' (copia ' || n || ')';
  end loop;
  insert into productos (categoria_id, nombre, foto_url, formato, estacion, activo, descripcion, destacado, orden)
  values (o.categoria_id, v_nombre, o.foto_url, o.formato, o.estacion, true, o.descripcion, false, o.orden)
  returning id into v;
  insert into productos_sede (producto_id, sede_id, precio, disponible, online)
    select v, sede_id, precio, disponible, online from productos_sede where producto_id = p_id;
  select jsonb_agg(jsonb_build_object('insumo_id', d.insumo_id, 'cantidad', d.cantidad, 'ubicacion', d.ubicacion)) into v_det
    from recetas r join receta_detalles d on d.receta_id = r.id where r.producto_id = p_id and r.vigente;
  if v_det is not null then perform guardar_receta(v, v_det); end if;
  perform auditar(null, 'duplicar_producto', 'productos', v::text, jsonb_build_object('de', p_id), jsonb_build_object('nombre', v_nombre));
  return v;
end $$;

-- ───────── Precios de varios productos ─────────
-- p_modo: 'fijo' (pone ese precio) · 'porcentaje' (+/- %) · 'valor' (+/- pesos). Redondea a $100.
create or replace function precios_masivo(p_productos uuid[], p_sedes uuid[], p_modo text, p_valor numeric) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform exigir(es_admin(), 'Solo Administración maneja el catálogo');
  perform exigir(p_modo in ('fijo','porcentaje','valor'), 'Modo inválido');
  perform exigir(coalesce(array_length(p_productos, 1), 0) > 0 and coalesce(array_length(p_sedes, 1), 0) > 0, 'Escoge productos y sedes');
  perform exigir((select bool_and(es_admin_de(s)) from unnest(p_sedes) as x(s)), 'No administras alguna de esas sedes');
  perform exigir(p_modo <> 'fijo' or p_valor >= 0, 'El precio no puede ser negativo');
  update productos_sede ps set precio = greatest(0, round(case p_modo
      when 'fijo' then p_valor
      when 'porcentaje' then ps.precio * (1 + p_valor / 100)
      else ps.precio + p_valor end / 100) * 100)
  where ps.producto_id = any(p_productos) and ps.sede_id = any(p_sedes);
  get diagnostics n = row_count;
  return n;
end $$;

-- ───────── Copiar precios de una sede a otras ─────────
-- Crea el precio en la sede destino si no existía (con "se vende" y "tienda online" iguales a la de origen).
create or replace function precios_copiar(p_origen uuid, p_destinos uuid[], p_productos uuid[] default null) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform exigir(es_admin(), 'Solo Administración maneja el catálogo');
  perform exigir((select bool_and(es_admin_de(s)) from unnest(p_destinos) as x(s)), 'No administras alguna de esas sedes');
  insert into productos_sede (producto_id, sede_id, precio, disponible, online)
    select o.producto_id, d, o.precio, o.disponible, o.online
    from productos_sede o cross join unnest(p_destinos) as x(d)
    where o.sede_id = p_origen and d <> p_origen and (p_productos is null or o.producto_id = any(p_productos))
  on conflict (producto_id, sede_id) do update set precio = excluded.precio
    where productos_sede.precio is distinct from excluded.precio;
  get diagnostics n = row_count;
  return n;
end $$;

-- ───────── Carga masiva ─────────
-- p_filas: [{nombre, categoria, formato, estacion, descripcion, precios: {"<nombre sede>": precio}, online: true/false}]
-- Busca por nombre + categoría (sin importar mayúsculas): si existe lo actualiza, si no lo crea. Nunca duplica.
-- Con p_aplicar = false solo devuelve lo que haría.
create or replace function productos_importar(p_filas jsonb, p_aplicar boolean)
returns table (fila int, nombre text, accion text, detalle text)
language plpgsql security definer set search_path = public as $$
declare f jsonb; i int := 0; v_nom text; v_cat uuid; v_prod uuid; v_form text; v_est text; v_err text; k text; v_sede uuid; v_precio numeric;
  vistos text[] := '{}';
begin
  perform exigir(es_admin(), 'Solo Administración maneja el catálogo');
  for f in select * from jsonb_array_elements(p_filas) loop
    i := i + 1; v_err := null;
    v_nom := trim(coalesce(f->>'nombre', '')); nombre := v_nom; fila := i;
    select id into v_cat from categorias where lower(categorias.nombre) = lower(trim(coalesce(f->>'categoria', '')));
    v_form := lower(trim(coalesce(nullif(f->>'formato', ''), 'unidad')));
    v_form := case when v_form like 'porci%' then 'porcion' when v_form like 'personal%' then 'personal' when v_form like 'unidad%' then 'unidad' else v_form end;
    v_est := lower(trim(coalesce(nullif(f->>'estacion', ''), 'ninguna')));
    v_est := case when v_est like 'horno%' then 'horno' when v_est like 'arm%' then 'armado' when v_est like 'r_pida%' then 'rapidas' when v_est like 'ningun%' then 'ninguna' else v_est end;
    if length(v_nom) < 2 then v_err := 'Falta el nombre';
    elsif v_cat is null then v_err := 'No existe la categoría "' || coalesce(f->>'categoria', '') || '"';
    elsif v_form not in ('porcion','personal','unidad') then v_err := 'Formato inválido (porción, personal o unidad)';
    elsif v_est not in ('horno','rapidas','armado','ninguna') then v_err := 'Estación inválida (horno, armado, rápidas o ninguna)';
    elsif (lower(v_nom) || '|' || v_cat) = any(vistos) then v_err := 'Está repetido en el archivo';
    end if;
    if v_err is null then
      for k in select jsonb_object_keys(coalesce(f->'precios', '{}')) loop
        if coalesce(f->'precios'->>k, '') = '' then continue; end if;
        if not exists (select 1 from sedes where lower(sedes.nombre) = lower(trim(k))) then v_err := 'No existe la sede "' || k || '"'; exit; end if;
        if (f->'precios'->>k) !~ '^\d+(\.\d+)?$' then v_err := 'Precio inválido en ' || k; exit; end if;
      end loop;
    end if;
    if v_err is not null then accion := 'error'; detalle := v_err; return next; continue; end if;
    vistos := vistos || (lower(v_nom) || '|' || v_cat);

    select id into v_prod from productos where categoria_id = v_cat and lower(productos.nombre) = lower(v_nom);
    accion := case when v_prod is null then 'crear' else 'actualizar' end;
    detalle := (select string_agg(k2 || ' ' || to_char((f->'precios'->>k2)::numeric, 'FM$999G999G999'), ' · ')
                from jsonb_object_keys(coalesce(f->'precios', '{}')) k2 where coalesce(f->'precios'->>k2, '') <> '');
    if p_aplicar then
      if v_prod is null then
        insert into productos (categoria_id, nombre, formato, estacion, descripcion)
        values (v_cat, v_nom, v_form, v_est, nullif(trim(coalesce(f->>'descripcion', '')), '')) returning id into v_prod;
      else
        update productos set formato = v_form, estacion = v_est,
          descripcion = coalesce(nullif(trim(coalesce(f->>'descripcion', '')), ''), descripcion) where id = v_prod;
      end if;
      for k in select jsonb_object_keys(coalesce(f->'precios', '{}')) loop
        if coalesce(f->'precios'->>k, '') = '' then continue; end if;
        select id into v_sede from sedes where lower(sedes.nombre) = lower(trim(k));
        perform exigir(es_admin_de(v_sede), 'No administras la sede ' || k);
        v_precio := (f->'precios'->>k)::numeric;
        insert into productos_sede (producto_id, sede_id, precio, online)
        values (v_prod, v_sede, v_precio, coalesce((f->>'online')::boolean, true))
        on conflict (producto_id, sede_id) do update set precio = excluded.precio,
          online = coalesce((f->>'online')::boolean, productos_sede.online);
      end loop;
    end if;
    return next;
  end loop;
  if p_aplicar then perform auditar(null, 'importar_productos', 'productos', null, null, jsonb_build_object('filas', i)); end if;
end $$;

grant execute on function productos_ordenar(uuid[]), producto_duplicar(uuid), precios_masivo(uuid[], uuid[], text, numeric),
  precios_copiar(uuid, uuid[], uuid[]), productos_importar(jsonb, boolean) to authenticated;
