-- Pizzas personales de uno o dos sabores (mitad y mitad).
-- · Los sabores son las pizzas personales del Catálogo (no hay otro catálogo). Cada una se puede habilitar o no para mitades.
-- · "Personal mitad y mitad" es UN solo producto que representa la modalidad: así una combinación nunca queda como de un solo sabor.
--   La línea del pedido guarda los dos sabores (mitad_a, mitad_b).
-- · Precio: lo pone el servidor con la regla de la sede: mayor de los dos · tarifa fija · precio por combinación (sin precio = el mayor).
-- · Inventario: si hay una combinación ya armada se aparta esa; si no, 1 torta pequeña + la MITAD de lo que lleva cada sabor.
-- No cambia ruedas, porciones ni personales de un solo sabor.

alter table productos add column if not exists permite_mitades boolean not null default true;   -- solo cuenta en formato 'personal'
alter table productos add column if not exists es_mitades boolean not null default false;
create unique index if not exists productos_es_mitades_idx on productos (es_mitades) where es_mitades;
alter table lineas_pedido add column if not exists mitad_a uuid references productos(id);
alter table lineas_pedido add column if not exists mitad_b uuid references productos(id);

create table if not exists mitades_ajustes (
  sede_id uuid primary key references sedes(id) on delete cascade,
  regla   text not null default 'mayor' check (regla in ('mayor','tarifa','combinacion')));
create table if not exists mitades_precios (   -- a < b: el orden de las mitades no importa
  sede_id uuid not null references sedes(id) on delete cascade,
  a uuid not null references productos(id) on delete cascade, b uuid not null references productos(id) on delete cascade,
  precio numeric(14,2) not null check (precio > 0), primary key (sede_id, a, b), check (a < b));
create table if not exists mitades_insumos (   -- las que Armado deja listas: su existencia es un insumo "Personales Mitad X / Mitad Y"
  a uuid not null references productos(id) on delete cascade, b uuid not null references productos(id) on delete cascade,
  insumo_id uuid not null unique references insumos(id), primary key (a, b), check (a < b));
alter table mitades_ajustes enable row level security;
alter table mitades_precios enable row level security;
alter table mitades_insumos enable row level security;

-- La tienda online no tiene la ventana de dos sabores: la modalidad nunca se publica allá (ni al crear una sede o copiar precios)
create or replace function mitades_no_online() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.online and exists (select 1 from productos where id = new.producto_id and es_mitades) then new.online := false; end if;
  return new;
end $$;
drop trigger if exists mitades_no_online on productos_sede;
create trigger mitades_no_online before insert or update on productos_sede for each row execute function mitades_no_online();
revoke all on function mitades_no_online() from public, anon, authenticated;

-- El producto de la modalidad, en cada sede que ya vende personales, con los adicionales que tienen las personales
do $$
declare v uuid; v_cat uuid;
begin
  select id into v_cat from categorias where nombre = 'Pizzas';
  if v_cat is null or exists (select 1 from productos where es_mitades) then return; end if;
  insert into productos (categoria_id, nombre, formato, estacion, descripcion, activo, orden, es_mitades, permite_mitades)
    values (v_cat, 'Personal mitad y mitad', 'personal', 'armado', 'Pizza personal de dos sabores.', true, 99, true, false) returning id into v;
  insert into productos_sede (producto_id, sede_id, precio, disponible, online)
    select v, ps.sede_id, max(ps.precio), true, false from productos_sede ps join productos p on p.id = ps.producto_id
    where p.formato = 'personal' and p.activo and not p.es_mitades and ps.precio > 0 group by ps.sede_id;
  insert into producto_opciones (producto_id, nombre, precio_extra, insumo_id, cantidad, ubicacion, orden)
    select distinct on (o.nombre) v, o.nombre, o.precio_extra, o.insumo_id, o.cantidad, o.ubicacion, o.orden
    from producto_opciones o join productos p on p.id = o.producto_id
    where p.formato = 'personal' and p.activo and not p.es_mitades and o.activo order by o.nombre, o.precio_extra desc;
end $$;

create or replace function mitades_sabor(p_producto uuid) returns text language sql stable security definer set search_path = public as $$
  select btrim(regexp_replace(nombre, '^(Personales|Personal)\s+', '', 'i')) from productos where id = p_producto
$$;
create or replace function mitades_texto(p_a uuid, p_b uuid) returns text language sql stable security definer set search_path = public as $$
  select 'Mitad ' || mitades_sabor(p_a) || ' / Mitad ' || mitades_sabor(p_b)
$$;

create or replace function mitades_validar(p_a uuid, p_b uuid) returns void language plpgsql stable security definer set search_path = public as $$
begin
  perform exigir(p_a is not null and p_b is not null, 'Escoge los dos sabores de la pizza');
  perform exigir(p_a <> p_b, 'Para mitad y mitad escoge dos sabores diferentes');
  perform exigir((select count(*) from productos where id in (p_a, p_b) and formato = 'personal' and activo and permite_mitades and not es_mitades) = 2,
    'Uno de los sabores ya no se puede pedir en mitad y mitad');
end $$;

create or replace function mitades_precio(p_sede uuid, p_a uuid, p_b uuid) returns numeric language plpgsql stable security definer set search_path = public as $$
declare v_regla text; v_mayor numeric; v numeric; n int;
begin
  select max(precio), count(*) into v_mayor, n from productos_sede
    where sede_id = p_sede and producto_id in (p_a, p_b) and (disponible or modo_papel());
  perform exigir(n = 2, 'Uno de los sabores no está disponible en esta sede');
  select regla into v_regla from mitades_ajustes where sede_id = p_sede;
  if v_regla = 'tarifa' then
    select ps.precio into v from productos_sede ps join productos p on p.id = ps.producto_id where p.es_mitades and ps.sede_id = p_sede;
  elsif v_regla = 'combinacion' then
    select precio into v from mitades_precios where sede_id = p_sede and a = least(p_a, p_b) and b = greatest(p_a, p_b);
  end if;
  return coalesce(v, v_mayor);
end $$;

-- Lo que gasta UNA pizza mitad y mitad: la mitad de cada sabor.
-- 'armado' = ingredientes al armarla (receta de armado de cada personal) · 'venta' = lo demás de su receta de venta (ej. caja)
create or replace function mitades_ingredientes(p_a uuid, p_b uuid, p_parte text)
returns table (insumo_id uuid, ubicacion text, cantidad numeric) language sql stable security definer set search_path = public as $$
  select x.ins, x.ubi, sum(x.cant) from (
    select ra.insumo_id ins, 'armado'::text ubi, ra.cantidad / 2 cant
      from recetas r join receta_detalles d on d.receta_id = r.id join insumos i on i.id = d.insumo_id and i.codigo like 'pers\_%'
      join receta_armado ra on ra.resultado_id = i.id
      where p_parte = 'armado' and r.vigente and r.producto_id in (p_a, p_b)
    union all
    select d.insumo_id, d.ubicacion, d.cantidad / 2
      from recetas r join receta_detalles d on d.receta_id = r.id join insumos i on i.id = d.insumo_id and i.codigo not like 'pers\_%'
      where p_parte = 'venta' and r.vigente and r.producto_id in (p_a, p_b)) x
  group by x.ins, x.ubi
$$;

create or replace function mitades_apartar(p_linea uuid, p_ubic uuid, p_insumo uuid, p_cant numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(p_cant, 0) <= 0 then return; end if;
  perform stock_fila(p_ubic, p_insumo);
  update saldos_stock set reservado = reservado + p_cant, actualizado = now() where ubicacion_id = p_ubic and insumo_id = p_insumo;
  insert into reservas_stock (linea_pedido_id, ubicacion_id, insumo_id, cantidad) values (p_linea, p_ubic, p_insumo, p_cant);
  perform evaluar_reglas(p_ubic, p_insumo);
end $$;

-- Aparta lo de una línea del pedido. Se descuenta de verdad cuando el armador la empieza (consumir_linea) o se suelta si se cancela.
create or replace function mitades_reservar(p_linea uuid, p_sede uuid, p_a uuid, p_b uuid, p_cant numeric) returns void
language plpgsql security definer set search_path = public as $$
declare v_arm uuid := ubicacion_id(p_sede, 'armado'); v_ins uuid; v_torta uuid; v_listas numeric := 0; v_hacer numeric; d record;
begin
  select insumo_id into v_ins from mitades_insumos where a = least(p_a, p_b) and b = greatest(p_a, p_b);
  if v_ins is not null then
    perform stock_fila(v_arm, v_ins);
    v_listas := least(p_cant, floor(greatest(stock_disponible(v_arm, v_ins), 0)));
    perform mitades_apartar(p_linea, v_arm, v_ins, v_listas);
  end if;
  v_hacer := p_cant - v_listas;
  if v_hacer > 0 then
    select id into v_torta from insumos where codigo = 'torta_pequena';
    perform stock_fila(v_arm, v_torta);
    perform exigir_disponible(v_arm, v_torta, v_hacer);
    perform mitades_apartar(p_linea, v_arm, v_torta, v_hacer);
    for d in select * from mitades_ingredientes(p_a, p_b, 'armado') loop
      perform mitades_apartar(p_linea, ubicacion_id(p_sede, d.ubicacion), d.insumo_id, d.cantidad * v_hacer);
    end loop;
  end if;
  for d in select * from mitades_ingredientes(p_a, p_b, 'venta') loop
    perform mitades_apartar(p_linea, ubicacion_id(p_sede, d.ubicacion), d.insumo_id, d.cantidad * p_cant);
  end loop;
end $$;

-- Armado: dejar listas personales de dos sabores
create or replace function registrar_armado_mitades(p_op uuid, p_sede uuid, p_a uuid, p_b uuid, p_cantidad numeric, p_tortas numeric) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_prev jsonb; v_lote uuid; v_arm uuid; v_torta uuid; v_ins uuid; d record;
begin
  perform exigir_rol(p_sede, array['armado']);
  perform mitades_validar(p_a, p_b);
  perform exigir(p_cantidad > 0 and p_cantidad = trunc(p_cantidad) and p_tortas >= 0, 'Cantidades inválidas');
  v_prev := op_iniciar(p_op, 'registrar_armado_mitades');
  if v_prev is not null then return v_prev; end if;

  select insumo_id into v_ins from mitades_insumos where a = least(p_a, p_b) and b = greatest(p_a, p_b);
  if v_ins is null then
    insert into insumos (codigo, nombre, unidad, categoria)
      values ('pers_mix_' || left(md5(least(p_a, p_b)::text || greatest(p_a, p_b)::text), 12), 'Personales ' || mitades_texto(p_a, p_b), 'und', 'porciones')
      on conflict (codigo) do update set activo = true returning id into v_ins;
    insert into mitades_insumos (a, b, insumo_id) values (least(p_a, p_b), greatest(p_a, p_b), v_ins) on conflict do nothing;
  end if;
  v_arm := ubicacion_id(p_sede, 'armado');
  select id into v_torta from insumos where codigo = 'torta_pequena';

  insert into lotes_produccion (sede_id, tipo, insumo_id, cantidad, notas, operacion_id, perfil_id)
    values (p_sede, 'personales', v_ins, p_cantidad, mitades_texto(p_a, p_b), p_op, auth.uid()) returning id into v_lote;
  if p_tortas > 0 then
    perform exigir_disponible(v_arm, v_torta, p_tortas);
    perform stock_mover(v_arm, v_torta, -p_tortas, 'armado', 'Bases usadas en personales', 'lote', v_lote::text);
    insert into detalle_lote (lote_id, insumo_id, cantidad, papel) values (v_lote, v_torta, p_tortas, 'usado');
  end if;
  for d in select * from mitades_ingredientes(p_a, p_b, 'armado') loop
    perform stock_mover(ubicacion_id(p_sede, d.ubicacion), d.insumo_id, -(d.cantidad * p_cantidad), 'consumo', 'Armado', 'lote', v_lote::text);
    insert into detalle_lote (lote_id, insumo_id, cantidad, papel) values (v_lote, d.insumo_id, d.cantidad * p_cantidad, 'usado');
  end loop;
  perform stock_mover(v_arm, v_ins, p_cantidad, 'produccion', 'Armado personales', 'lote', v_lote::text);
  insert into detalle_lote (lote_id, insumo_id, cantidad, papel) values (v_lote, v_ins, p_cantidad, 'producido');
  return op_terminar(p_op, jsonb_build_object('lote_id', v_lote));
end $$;

-- Todo lo que la pantalla necesita de una sede
create or replace function mitades_info(p_sede uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_arm uuid; m record;
begin
  perform exigir(puede_ver_sede(p_sede), 'No tienes acceso a esta sede');
  v_arm := ubicacion_id(p_sede, 'armado');
  select p.id, p.activo, ps.precio, ps.disponible into m from productos p left join productos_sede ps on ps.producto_id = p.id and ps.sede_id = p_sede where p.es_mitades;
  return jsonb_build_object(
    'producto_id', m.id, 'activa', coalesce(m.activo and m.disponible, false), 'tarifa', m.precio,
    'regla', coalesce((select regla from mitades_ajustes where sede_id = p_sede), 'mayor'),
    'tortas', greatest(coalesce(stock_disponible(v_arm, (select id from insumos where codigo = 'torta_pequena')), 0), 0),
    'sabores', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'sabor', mitades_sabor(p.id), 'permite', p.permite_mitades, 'precio', ps.precio,
        'disponible', coalesce(ps.disponible, false)) order by p.orden, p.nombre)
      from productos p left join productos_sede ps on ps.producto_id = p.id and ps.sede_id = p_sede
      where p.formato = 'personal' and p.activo and not p.es_mitades), '[]'),
    'precios', coalesce((select jsonb_agg(jsonb_build_object('a', a, 'b', b, 'precio', precio)) from mitades_precios where sede_id = p_sede), '[]'),
    'listas', coalesce((select jsonb_agg(jsonb_build_object('a', a, 'b', b, 'disponible', greatest(stock_disponible(v_arm, insumo_id), 0))) from mitades_insumos), '[]'));
end $$;

-- Administración: si se vende en la sede, la regla de cobro y qué sabores se pueden combinar
create or replace function mitades_guardar(p_sede uuid, p_activa boolean, p_regla text, p_tarifa numeric, p_precios jsonb, p_sabores uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare v uuid; v_antes jsonb;
begin
  perform exigir(es_admin() and puede_ver_sede(p_sede), 'Solo Administración cambia la regla de mitad y mitad');
  perform exigir(p_regla in ('mayor','tarifa','combinacion'), 'Regla inválida');
  perform exigir(p_regla <> 'tarifa' or coalesce(p_tarifa, 0) > 0, 'Escribe el precio fijo de la mitad y mitad');
  select id into v from productos where es_mitades;
  perform exigir(v is not null, 'Falta la categoría Pizzas');
  v_antes := mitades_info(p_sede);
  insert into mitades_ajustes (sede_id, regla) values (p_sede, p_regla) on conflict (sede_id) do update set regla = excluded.regla;
  insert into productos_sede (producto_id, sede_id, precio, disponible, online)
    values (v, p_sede, coalesce(nullif(p_tarifa, 0), (v_antes->>'tarifa')::numeric, (select max((x->>'precio')::numeric) from jsonb_array_elements(v_antes->'sabores') x), 0), p_activa, false)
    on conflict (producto_id, sede_id) do update set disponible = excluded.disponible, precio = excluded.precio;
  delete from mitades_precios where sede_id = p_sede;
  insert into mitades_precios (sede_id, a, b, precio)
    select distinct on (least(x.a, x.b), greatest(x.a, x.b)) p_sede, least(x.a, x.b), greatest(x.a, x.b), x.precio
    from jsonb_to_recordset(coalesce(p_precios, '[]')) x(a uuid, b uuid, precio numeric) where x.precio > 0 and x.a <> x.b;
  update productos set permite_mitades = (id = any(coalesce(p_sabores, '{}')))
    where formato = 'personal' and activo and not es_mitades and permite_mitades is distinct from (id = any(coalesce(p_sabores, '{}')));
  perform auditar(p_sede, 'mitades_guardar', 'mitades_ajustes', p_sede::text, v_antes, mitades_info(p_sede));
end $$;

-- crear_envio y sabores_armado: se cambian solo los puntos necesarios, sobre la versión instalada
do $m$
declare d text; x text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'crear_envio';
  if position('mitades_reservar' in d) = 0 then
    foreach x in array array['v_ops uuid[];', $$v_precio := v_precio + coalesce((l->>'precio_extra')::numeric, 0); end if;$$,
      $$nullif(trim(l->>'observacion'), '')$$, 'v_total := v_total + v_cant * v_precio;'] loop
      if position(x in d) = 0 then raise exception 'crear_envio no es la versión esperada (falta la 048): no se cambió nada'; end if;
    end loop;
    d := replace(d, 'v_ops uuid[];', 'v_ops uuid[]; v_ma uuid; v_mb uuid; v_obs text;');
    x := $$v_precio := v_precio + coalesce((l->>'precio_extra')::numeric, 0); end if;$$;
    d := replace(d, x, x || $a$
    v_obs := nullif(trim(l->>'observacion'), ''); v_ma := null; v_mb := null;
    if p.es_mitades then   -- personal de dos sabores: el servidor valida, pone el precio y escribe la combinación
      v_ma := nullif(l->>'mitad_a', '')::uuid; v_mb := nullif(l->>'mitad_b', '')::uuid;
      perform mitades_validar(v_ma, v_mb);
      v_precio := mitades_precio(c.sede_id, v_ma, v_mb);
      if coalesce(position(mitades_texto(v_ma, v_mb) in v_obs), 0) <> 1 then v_obs := concat_ws(' · ', mitades_texto(v_ma, v_mb), v_obs); end if;
    end if;$a$);
    d := replace(d, $$v_precio, nullif(trim(l->>'observacion'), ''))$$, 'v_precio, v_obs)');
    d := replace(d, 'v_total := v_total + v_cant * v_precio;', $b$v_total := v_total + v_cant * v_precio;
    if v_ma is not null then
      update lineas_pedido set mitad_a = v_ma, mitad_b = v_mb where id = v_linea;
      perform mitades_reservar(v_linea, c.sede_id, v_ma, v_mb, v_cant);
    end if;$b$);
    if position('v_precio, v_obs)' in d) = 0 then raise exception 'crear_envio: no se pudo cambiar la observación'; end if;
    execute d;
  end if;
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'sabores_armado';
  if position('es_mitades' in d) = 0 then
    if position('pr.formato = v_formato' in d) = 0 then raise exception 'sabores_armado no es la versión esperada'; end if;
    execute replace(d, 'pr.formato = v_formato', 'pr.formato = v_formato and not pr.es_mitades');
  end if;
end $m$;

revoke all on function mitades_sabor(uuid), mitades_texto(uuid, uuid), mitades_validar(uuid, uuid), mitades_precio(uuid, uuid, uuid), mitades_ingredientes(uuid, uuid, text),
  mitades_apartar(uuid, uuid, uuid, numeric), mitades_reservar(uuid, uuid, uuid, uuid, numeric), registrar_armado_mitades(uuid, uuid, uuid, uuid, numeric, numeric),
  mitades_info(uuid), mitades_guardar(uuid, boolean, text, numeric, jsonb, uuid[]) from public, anon, authenticated;
grant execute on function registrar_armado_mitades(uuid, uuid, uuid, uuid, numeric, numeric), mitades_info(uuid), mitades_guardar(uuid, boolean, text, numeric, jsonb, uuid[]) to authenticated;
