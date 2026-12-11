-- Max Pizza · 037 · Centros de producción separados de las sedes
-- Un centro de producción es su propio "lugar" (fila en sedes con tipo = 'centro') con SU inventario (Producción, Tortas, Bodega).
-- No aparece en Mesero, Caja ni tienda. La tabla cedes guarda lo administrativo (nombre, ubicación, responsable, sedes que abastece).
-- Si el centro está en el mismo edificio que una sede (sede_fisica), esa sede coge de Producción y Tortas del centro directamente:
-- ubicacion_id() lleva "produccion" y "tortas" de esa sede al centro, y cada traslado queda como despacho recibido.
-- No se borra nada: lo que había en Producción y Tortas de la sede pasa al centro con movimientos "Apertura del centro".

alter table sedes add column if not exists tipo text not null default 'local';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'sedes_tipo_check') then
    alter table sedes add constraint sedes_tipo_check check (tipo in ('local','centro'));
  end if;
end $$;
alter table cedes add column if not exists ubicacion text;
alter table cedes add column if not exists sede_fisica uuid references sedes(id);
alter table cedes add column if not exists responsable_id uuid references perfiles(id);

-- Qué sedes abastece cada centro (un centro → varias sedes; una sede ← varios centros)
create table if not exists cede_sedes (
  cede_id  uuid not null references cedes(id) on delete cascade,
  sede_id  uuid not null references sedes(id),
  primary key (cede_id, sede_id)
);
insert into cede_sedes (cede_id, sede_id)
select s.cede_id, s.id from sedes s join cedes c on c.id = s.cede_id where s.id <> c.sede_id
on conflict do nothing;

-- ───────── Ubicación real (centro en el mismo edificio) ─────────
create or replace function ubic_real(p_sede uuid, p_codigo text) returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select u.id from cedes c join ubicaciones_stock u on u.sede_id = c.sede_id and u.codigo = p_codigo
      where p_codigo in ('produccion','tortas') and c.sede_fisica = p_sede and c.sede_id <> p_sede and c.activo
      order by c.creado_en limit 1),
    (select id from ubicaciones_stock where sede_id = p_sede and codigo = p_codigo))
$$;

create or replace function ubicacion_id(p_sede uuid, p_codigo text) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v uuid;
begin
  v := ubic_real(p_sede, p_codigo);
  perform exigir(v is not null, format('La sede no tiene la ubicación "%s"', p_codigo));
  return v;
end $$;

-- Saldos de un área para las pantallas del equipo (incluye los del centro cuando comparten edificio)
create or replace function saldos_area(p_sede uuid, p_ubicaciones text[]) returns table (ubicacion text, insumo_id uuid,
  insumo_codigo text, insumo text, unidad text, categoria text, fisico numeric, reservado numeric, disponible numeric, minimo numeric)
language sql stable security definer set search_path = public as $$
  select x.codigo, i.id, i.codigo, i.nombre, i.unidad, i.categoria, s.fisico, s.reservado, s.fisico - s.reservado,
    (select max(g.minimo) from reglas_stock g where g.ubicacion_id = s.ubicacion_id and g.insumo_id = s.insumo_id and g.activa)
  from unnest(p_ubicaciones) x(codigo)
  join saldos_stock s on s.ubicacion_id = ubic_real(p_sede, x.codigo)
  join insumos i on i.id = s.insumo_id
  where puede_ver_sede(p_sede)
  order by i.nombre
$$;

-- Traslado dentro de una sede. Si sale de Producción o Tortas del centro del mismo edificio, queda como despacho recibido.
create or replace function trasladar(p_op uuid, p_sede uuid, p_origen text, p_destino text, p_items jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_prev jsonb; v_o uuid; v_d uuid; it jsonb; v_ins uuid; v_cant numeric; v_so uuid; v_sd uuid; v_c cedes;
  v_lista jsonb := '[]'; v_ref text := 'operacion'; v_desde text; v_hacia text;
begin
  perform exigir_rol(p_sede, case p_destino
    when 'nevera_rapidas' then array['rapidas'] when 'armado' then array['armado'] else array['insumos'] end);
  v_prev := op_iniciar(p_op, 'trasladar');
  if v_prev is not null then return v_prev; end if;
  v_o := ubicacion_id(p_sede, p_origen); v_d := ubicacion_id(p_sede, p_destino);
  perform exigir(v_o <> v_d, 'Origen y destino son iguales');
  select sede_id into v_so from ubicaciones_stock where id = v_o;
  select sede_id into v_sd from ubicaciones_stock where id = v_d;
  v_desde := 'Desde ' || p_origen; v_hacia := 'A ' || p_destino;
  if v_so <> v_sd then
    select * into v_c from cedes where sede_id = v_so and sede_fisica = v_sd;
    if v_c.id is not null then
      v_ref := 'envio_cede';
      v_desde := 'Desde ' || v_c.nombre; v_hacia := 'A ' || p_destino || ' de ' || (select nombre from sedes where id = v_sd);
    end if;
  end if;
  for it in select * from jsonb_array_elements(p_items) loop
    v_ins := (it->>'insumo_id')::uuid; v_cant := (it->>'cantidad')::numeric;
    continue when coalesce(v_cant, 0) <= 0;
    perform exigir_disponible(v_o, v_ins, v_cant);
    perform stock_mover(v_o, v_ins, -v_cant, 'traslado_salida', v_hacia, v_ref, p_op::text);
    perform stock_mover(v_d, v_ins,  v_cant, 'traslado_entrada', v_desde, v_ref, p_op::text);
    v_lista := v_lista || jsonb_build_object('insumo_id', v_ins, 'cantidad', v_cant,
      'nombre', (select nombre from insumos where id = v_ins), 'unidad', (select unidad from insumos where id = v_ins));
  end loop;
  -- Despacho del centro a la sede del mismo edificio: se recibe solo (queda en Envíos del centro)
  if v_ref = 'envio_cede' and jsonb_array_length(v_lista) > 0 then
    insert into envios_cede (cede_id, sede_origen, sede_destino, ubic_origen, ubic_destino, tipo, items, motivo, operacion_id, perfil_id)
    values (v_c.id, v_so, v_sd, p_origen, p_destino, 'envio', v_lista, 'Lo cogió ' || case p_destino when 'armado' then 'Armado' when 'nevera_rapidas' then 'Rápidas' else p_destino end,
            p_op, auth.uid());
  end if;
  return op_terminar(p_op, jsonb_build_object('ok', true));
end $$;

-- ───────── Permisos ─────────
create or replace function puede_ver_cede(p_cede uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select es_ceo() or exists (
    select 1 from cedes c where c.id = p_cede and (es_admin_de(c.sede_id)
      or exists (select 1 from cede_sedes cs where cs.cede_id = c.id and es_admin_de(cs.sede_id))))
$$;

alter table cede_sedes enable row level security;
drop policy if exists leer on cede_sedes;
create policy leer on cede_sedes for select to authenticated using (puede_ver_cede(cede_id));
revoke insert, update, delete on cede_sedes from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke insert, update, delete on cede_sedes from authenticated';
  end if;
end $$;

-- Ninguna lista de venta muestra centros
create or replace function tienda_sedes()
returns table (id uuid, nombre text)
language sql stable security definer set search_path = public as $$
  select id, nombre from sedes where activa and tipo = 'local' order by creada_en
$$;

-- ───────── Crear / editar un centro (solo CEO) ─────────
drop function if exists cede_guardar(uuid, text, uuid, text, boolean);
create or replace function cede_guardar(p_id uuid, p_nombre text, p_ubicacion text, p_sede_fisica uuid, p_responsable uuid,
  p_sedes uuid[], p_activo boolean) returns uuid
language plpgsql security definer set search_path = public as $$
declare v cedes; v_id uuid; v_sede uuid; u record; v_ant uuid[];
begin
  perform exigir(es_ceo(), 'Solo el CEO puede crear o editar centros de producción');
  perform exigir(length(trim(coalesce(p_nombre, ''))) > 1, 'Escribe el nombre del centro');
  perform exigir(p_sede_fisica is null or exists (select 1 from sedes where id = p_sede_fisica and tipo = 'local'), 'Esa sede no existe');
  perform exigir(p_responsable is null or exists (select 1 from perfiles where id = p_responsable), 'Esa persona no existe');
  perform exigir(not exists (select 1 from unnest(coalesce(p_sedes, '{}')) x(id)
    where not exists (select 1 from sedes s where s.id = x.id and s.tipo = 'local')), 'Solo se pueden abastecer sedes (locales)');
  if p_id is null then
    perform exigir(not exists (select 1 from sedes where lower(nombre) = lower(trim(p_nombre))), 'Ya existe una sede o centro con ese nombre');
    insert into sedes (nombre, tipo) values (trim(p_nombre), 'centro') returning id into v_sede;
    insert into ubicaciones_stock (sede_id, codigo, nombre)
    values (v_sede, 'produccion', 'Producción'), (v_sede, 'tortas', 'Tortas'), (v_sede, 'bodega', 'Bodega');
    insert into cedes (nombre, sede_id, ubicacion, sede_fisica, responsable_id, activo, creado_por)
    values (trim(p_nombre), v_sede, nullif(trim(p_ubicacion), ''), p_sede_fisica, p_responsable, p_activo, auth.uid())
    returning id into v_id;
    perform auditar(v_sede, 'cede_crear', 'cedes', v_id::text, null, jsonb_build_object('nombre', trim(p_nombre)));
  else
    select * into v from cedes where id = p_id for update;
    perform exigir(v.id is not null, 'Ese centro no existe');
    v_sede := v.sede_id; v_id := p_id;
    perform exigir(not exists (select 1 from sedes where lower(nombre) = lower(trim(p_nombre)) and id <> v_sede), 'Ya existe una sede o centro con ese nombre');
    update cedes set nombre = trim(p_nombre), ubicacion = nullif(trim(p_ubicacion), ''), sede_fisica = p_sede_fisica,
      responsable_id = p_responsable, activo = p_activo where id = p_id;
    update sedes set nombre = trim(p_nombre), activa = p_activo where id = v_sede and tipo = 'centro';
    perform auditar(v_sede, 'cede_editar', 'cedes', v_id::text, to_jsonb(v),
      jsonb_build_object('nombre', trim(p_nombre), 'ubicacion', p_ubicacion, 'sede_fisica', p_sede_fisica,
        'responsable_id', p_responsable, 'activo', p_activo));
  end if;
  -- El responsable administra el centro (nunca se le dan otras sedes)
  if p_responsable is not null then
    insert into accesos_sede (perfil_id, sede_id, rol) values (p_responsable, v_sede, 'admin') on conflict do nothing;
  end if;
  -- Sedes que abastece
  select coalesce(array_agg(sede_id), '{}') into v_ant from cede_sedes where cede_id = v_id;
  delete from cede_sedes where cede_id = v_id and not (sede_id = any(coalesce(p_sedes, '{}')));
  insert into cede_sedes (cede_id, sede_id) select v_id, x from unnest(coalesce(p_sedes, '{}')) x on conflict do nothing;
  if v_ant is distinct from (select coalesce(array_agg(sede_id), '{}') from cede_sedes where cede_id = v_id) then
    perform auditar(v_sede, 'cede_vincular', 'cede_sedes', v_id::text, jsonb_build_object('sedes', v_ant), jsonb_build_object('sedes', p_sedes));
  end if;
  return v_id;
end $$;

-- Vincular o desvincular una sede (se conserva para quien la use): p_cede null = quitarla de todos los centros
create or replace function cede_vincular(p_sede uuid, p_cede uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir(es_ceo(), 'Solo el CEO puede vincular o desvincular sedes');
  perform exigir(exists (select 1 from sedes where id = p_sede and tipo = 'local'), 'Esa sede no existe');
  if p_cede is null then delete from cede_sedes where sede_id = p_sede;
  else insert into cede_sedes (cede_id, sede_id) values (p_cede, p_sede) on conflict do nothing;
  end if;
  perform auditar(p_sede, case when p_cede is null then 'cede_desvincular' else 'cede_vincular' end, 'cede_sedes', p_sede::text,
    null, jsonb_build_object('cede_id', p_cede));
end $$;

-- Despacho del centro a una sede que abastece
create or replace function cede_enviar(p_op uuid, p_cede uuid, p_sede uuid, p_origen text, p_destino text, p_items jsonb, p_motivo text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_prev jsonb; c cedes; v_o uuid; v_d uuid; it jsonb; v_ins uuid; v_cant numeric; v_lista jsonb := '[]'; v_id uuid;
begin
  select * into c from cedes where id = p_cede;
  perform exigir(c.id is not null and c.activo, 'Ese centro no existe o está inactivo');
  perform exigir(administra_cede(p_cede), 'Solo el responsable del centro o el CEO pueden despachar');
  perform exigir(exists (select 1 from cede_sedes cs join sedes s on s.id = cs.sede_id where cs.cede_id = p_cede and cs.sede_id = p_sede and s.activa),
    'Este centro no abastece esa sede');
  v_prev := op_iniciar(p_op, 'cede_enviar');
  if v_prev is not null then return v_prev; end if;
  v_o := ubicacion_id(c.sede_id, p_origen); v_d := ubicacion_id(p_sede, p_destino);
  perform exigir(v_o <> v_d, 'Esa sede comparte edificio con el centro: su equipo coge directo de Producción y Tortas');
  for it in select * from jsonb_array_elements(p_items) loop
    v_ins := (it->>'insumo_id')::uuid; v_cant := (it->>'cantidad')::numeric;
    continue when coalesce(v_cant, 0) <= 0;
    perform exigir_disponible(v_o, v_ins, v_cant);
    perform stock_mover(v_o, v_ins, -v_cant, 'traslado_salida', 'Despacho a ' || (select nombre from sedes where id = p_sede), 'envio_cede', p_op::text);
    perform stock_mover(v_d, v_ins,  v_cant, 'traslado_entrada', 'Desde ' || c.nombre, 'envio_cede', p_op::text);
    v_lista := v_lista || jsonb_build_object('insumo_id', v_ins, 'cantidad', v_cant,
      'nombre', (select nombre from insumos where id = v_ins), 'unidad', (select unidad from insumos where id = v_ins));
  end loop;
  perform exigir(jsonb_array_length(v_lista) > 0, 'Escribe al menos una cantidad');
  insert into envios_cede (cede_id, sede_origen, sede_destino, ubic_origen, ubic_destino, tipo, items, motivo, operacion_id, perfil_id)
  values (p_cede, c.sede_id, p_sede, p_origen, p_destino, 'envio', v_lista, nullif(trim(p_motivo), ''), p_op, auth.uid()) returning id into v_id;
  perform auditar(c.sede_id, 'cede_envio', 'envios_cede', v_id::text, null, jsonb_build_object('sede', p_sede, 'items', v_lista));
  return op_terminar(p_op, jsonb_build_object('envio_id', v_id, 'items', v_lista));
end $$;

-- Centros que puede ver el usuario
drop function if exists mis_cedes();
create or replace function mis_cedes() returns table (id uuid, nombre text, sede_id uuid, ubicacion text, sede_fisica uuid,
  responsable_id uuid, responsable text, activo boolean, notas text, puede_mover boolean, sedes jsonb)
language sql stable security definer set search_path = public as $$
  select c.id, c.nombre, c.sede_id, coalesce(c.ubicacion, f.nombre), c.sede_fisica, c.responsable_id, r.nombre, c.activo, c.notas,
    administra_cede(c.id),
    coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'nombre', x.nombre, 'mismo_lugar', x.id = c.sede_fisica,
      'autorizada', es_admin_de(x.id)) order by x.nombre)
      from cede_sedes cs join sedes x on x.id = cs.sede_id where cs.cede_id = c.id), '[]')
  from cedes c left join sedes f on f.id = c.sede_fisica left join perfiles r on r.id = c.responsable_id
  where puede_ver_cede(c.id)
  order by c.nombre
$$;

create or replace function cede_consumos(p_cede uuid, p_desde timestamptz) returns table (sede_id uuid, sede text, insumo text,
  unidad text, recibido numeric, gastado numeric)
language sql stable security definer set search_path = public as $$
  select s.id, s.nombre, i.nombre, i.unidad,
    sum(m.cantidad) filter (where m.tipo = 'traslado_entrada' and m.ref_tipo = 'envio_cede'),
    -sum(m.cantidad) filter (where m.tipo in ('venta','consumo','armado','merma'))
  from cedes c join cede_sedes cs on cs.cede_id = c.id join sedes s on s.id = cs.sede_id
  join movimientos_stock m on m.sede_id = s.id and m.creado_en >= p_desde
  join insumos i on i.id = m.insumo_id
  where c.id = p_cede and puede_ver_cede(c.id) and es_admin_de(s.id)
    and (m.tipo in ('venta','consumo','armado','merma') or (m.tipo = 'traslado_entrada' and m.ref_tipo = 'envio_cede'))
  group by s.id, s.nombre, i.nombre, i.unidad
  order by s.nombre, i.nombre
$$;

select 'listo' resultado, to_regprocedure('saldos_area(uuid,text[])') is not null saldos_area;
