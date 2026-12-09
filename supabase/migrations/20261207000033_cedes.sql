-- Max Pizza · 033 · CeDe (centro de distribución) y gestión administrativa de producción
-- Un CeDe es una sede que produce (tortas, porciones, salsas...) y abastece a otras sedes vinculadas.
-- Producción sigue trabajando igual. Lo nuevo:
--   · CeDe y sedes vinculadas (solo el CEO los crea, edita, vincula y desvincula).
--   · Envíos del CeDe a una sede: resta en el CeDe y suma en la sede, en la misma operación, con historial.
--     Un envío equivocado no se borra: se hace una DEVOLUCIÓN registrada (reversa exacta).
--   · Consultas administrativas por CeDe (inventario, producción, envíos, consumos, movimientos, historial, niveles bajos):
--     el CEO ve todo; el administrador de una sede ve solo el CeDe de su sede y los consumos de sus sedes.
--   · Mover o ajustar el inventario del CeDe: solo el administrador de la sede productora o el CEO.

create table if not exists cedes (
  id          uuid primary key default gen_random_uuid(),
  nombre      text not null unique check (length(trim(nombre)) between 2 and 60),
  sede_id     uuid not null unique references sedes(id),     -- sede productora (donde está el inventario central)
  notas       text,
  activo      boolean not null default true,
  creado_por  uuid references perfiles(id),
  creado_en   timestamptz not null default now()
);

alter table sedes add column if not exists cede_id uuid references cedes(id);

create table if not exists envios_cede (
  id            uuid primary key default gen_random_uuid(),
  cede_id       uuid not null references cedes(id),
  sede_origen   uuid not null references sedes(id),
  sede_destino  uuid not null references sedes(id),
  ubic_origen   text not null,
  ubic_destino  text not null,
  tipo          text not null check (tipo in ('envio','devolucion')),
  revierte      uuid unique references envios_cede(id),       -- la devolución de qué envío (solo una por envío)
  items         jsonb not null,                                -- [{insumo_id, nombre, unidad, cantidad}]
  motivo        text,
  operacion_id  uuid not null unique,
  perfil_id     uuid references perfiles(id),
  creado_en     timestamptz not null default now()
);
create index if not exists envios_cede_idx on envios_cede (cede_id, creado_en desc);

-- ───────── Permisos ─────────
-- Ver un CeDe: CEO, o administrador de alguna sede vinculada a él (o de su sede productora)
create or replace function puede_ver_cede(p_cede uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select es_ceo() or exists (
    select 1 from cedes c where c.id = p_cede and (es_admin_de(c.sede_id)
      or exists (select 1 from sedes s where s.cede_id = c.id and es_admin_de(s.id))))
$$;

-- Mover inventario del CeDe: administrador de la sede productora, o CEO
create or replace function administra_cede(p_cede uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from cedes c where c.id = p_cede and es_admin_de(c.sede_id))
$$;

alter table cedes enable row level security;
alter table envios_cede enable row level security;
drop policy if exists leer on cedes;
create policy leer on cedes for select to authenticated using (puede_ver_cede(id));
drop policy if exists leer on envios_cede;
create policy leer on envios_cede for select to authenticated using (puede_ver_cede(cede_id));
grant select on cedes, envios_cede to authenticated;
-- Nadie escribe directo: todo va por las funciones de abajo (que dejan historial).
revoke insert, update, delete on cedes, envios_cede from authenticated, anon;


-- ───────── CEO: crear / editar CeDe y vincular sedes ─────────
create or replace function cede_guardar(p_id uuid, p_nombre text, p_sede uuid, p_notas text default null, p_activo boolean default true)
returns uuid language plpgsql security definer set search_path = public as $$
declare v cedes; v_id uuid;
begin
  perform exigir(es_ceo(), 'Solo el CEO puede crear o editar Sede Central');
  perform exigir(length(trim(coalesce(p_nombre, ''))) >= 2, 'Escribe el nombre de la Sede Central');
  perform exigir(exists (select 1 from sedes where id = p_sede and activa), 'Escoge la sede que produce');
  perform exigir(not exists (select 1 from cedes where sede_id = p_sede and id is distinct from p_id),
    'Esa sede ya es la productora de otra Sede Central');
  if p_id is null then
    insert into cedes (nombre, sede_id, notas, activo, creado_por)
    values (trim(p_nombre), p_sede, nullif(trim(p_notas), ''), p_activo, auth.uid()) returning id into v_id;
    perform auditar(p_sede, 'cede_crear', 'cedes', v_id::text, null, jsonb_build_object('nombre', trim(p_nombre)));
  else
    select * into v from cedes where id = p_id for update;
    perform exigir(v.id is not null, 'Esa Sede Central no existe');
    -- Si cambia la sede productora y ya hubo envíos, la historia queda con la sede de antes (cada envío guarda su origen)
    update cedes set nombre = trim(p_nombre), sede_id = p_sede, notas = nullif(trim(p_notas), ''), activo = p_activo where id = p_id;
    v_id := p_id;
    perform auditar(p_sede, 'cede_editar', 'cedes', v_id::text, to_jsonb(v),
      jsonb_build_object('nombre', trim(p_nombre), 'sede_id', p_sede, 'activo', p_activo, 'notas', p_notas));
  end if;
  -- La sede productora siempre pertenece a su propia Sede Central
  update sedes set cede_id = v_id where id = p_sede;
  return v_id;
end $$;

-- p_cede null = desvincular. La historia (envíos, movimientos) no se toca.
create or replace function cede_vincular(p_sede uuid, p_cede uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_ant uuid;
begin
  perform exigir(es_ceo(), 'Solo el CEO puede vincular o desvincular sedes');
  select cede_id into v_ant from sedes where id = p_sede;
  perform exigir(found, 'Esa sede no existe');
  perform exigir(p_cede is null or exists (select 1 from cedes where id = p_cede), 'Esa Sede Central no existe');
  perform exigir(not exists (select 1 from cedes where sede_id = p_sede and id is distinct from p_cede),
    'Esa sede es la que produce para su Sede Central: no se puede desvincular');
  update sedes set cede_id = p_cede where id = p_sede;
  perform auditar(p_sede, case when p_cede is null then 'cede_desvincular' else 'cede_vincular' end, 'sedes', p_sede::text,
    jsonb_build_object('cede_id', v_ant), jsonb_build_object('cede_id', p_cede));
end $$;

-- ───────── Envíos del CeDe a una sede (y devoluciones) ─────────
-- p_items: [{insumo_id, cantidad}] · p_origen: ubicación del CeDe (produccion, tortas, bodega…) · p_destino: ubicación en la sede
create or replace function cede_enviar(p_op uuid, p_cede uuid, p_sede uuid, p_origen text, p_destino text, p_items jsonb, p_motivo text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_prev jsonb; c cedes; v_o uuid; v_d uuid; it jsonb; v_ins uuid; v_cant numeric; v_lista jsonb := '[]'; v_id uuid;
begin
  select * into c from cedes where id = p_cede;
  perform exigir(c.id is not null and c.activo, 'Esa Sede Central no existe o está inactiva');
  perform exigir(administra_cede(p_cede), 'Solo el administrador de la sede productora o el CEO pueden enviar desde la Sede Central');
  perform exigir(p_sede <> c.sede_id, 'Escoge la sede que recibe');
  perform exigir(exists (select 1 from sedes where id = p_sede and cede_id = p_cede and activa), 'Esa sede no está vinculada a esta Sede Central');
  v_prev := op_iniciar(p_op, 'cede_enviar');
  if v_prev is not null then return v_prev; end if;
  v_o := ubicacion_id(c.sede_id, p_origen); v_d := ubicacion_id(p_sede, p_destino);
  for it in select * from jsonb_array_elements(p_items) loop
    v_ins := (it->>'insumo_id')::uuid; v_cant := (it->>'cantidad')::numeric;
    continue when coalesce(v_cant, 0) <= 0;
    perform exigir_disponible(v_o, v_ins, v_cant);
    perform stock_mover(v_o, v_ins, -v_cant, 'traslado_salida', 'Envío a ' || (select nombre from sedes where id = p_sede), 'envio_cede', p_op::text);
    perform stock_mover(v_d, v_ins,  v_cant, 'traslado_entrada', 'Desde Sede Central ' || c.nombre, 'envio_cede', p_op::text);
    v_lista := v_lista || jsonb_build_object('insumo_id', v_ins, 'cantidad', v_cant,
      'nombre', (select nombre from insumos where id = v_ins), 'unidad', (select unidad from insumos where id = v_ins));
  end loop;
  perform exigir(jsonb_array_length(v_lista) > 0, 'Escribe al menos una cantidad');
  insert into envios_cede (cede_id, sede_origen, sede_destino, ubic_origen, ubic_destino, tipo, items, motivo, operacion_id, perfil_id)
  values (p_cede, c.sede_id, p_sede, p_origen, p_destino, 'envio', v_lista, nullif(trim(p_motivo), ''), p_op, auth.uid()) returning id into v_id;
  perform auditar(c.sede_id, 'cede_envio', 'envios_cede', v_id::text, null, jsonb_build_object('sede', p_sede, 'items', v_lista));
  return op_terminar(p_op, jsonb_build_object('envio_id', v_id, 'items', v_lista));
end $$;

-- Devolución: reversa exacta de un envío (por error o porque regresó). Queda registrada; el envío original no se toca.
create or replace function cede_devolver(p_op uuid, p_envio uuid, p_motivo text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_prev jsonb; e envios_cede; v_o uuid; v_d uuid; it jsonb; v_id uuid;
begin
  select * into e from envios_cede where id = p_envio;
  perform exigir(e.id is not null and e.tipo = 'envio', 'Ese envío no existe');
  perform exigir(administra_cede(e.cede_id), 'Solo el administrador de la sede productora o el CEO pueden devolver un envío');
  perform exigir(length(trim(coalesce(p_motivo, ''))) >= 3, 'Escribe el motivo de la devolución');
  v_prev := op_iniciar(p_op, 'cede_devolver');
  if v_prev is not null then return v_prev; end if;
  perform exigir(not exists (select 1 from envios_cede where revierte = p_envio), 'Ese envío ya se devolvió');
  v_o := ubicacion_id(e.sede_destino, e.ubic_destino); v_d := ubicacion_id(e.sede_origen, e.ubic_origen);
  for it in select * from jsonb_array_elements(e.items) loop
    -- Se devuelve lo enviado aunque la sede ya haya gastado algo: su saldo puede quedar en negativo y se ve para contar y ajustar
    perform stock_mover(v_o, (it->>'insumo_id')::uuid, -(it->>'cantidad')::numeric, 'traslado_salida', 'Devolución a la Sede Central: ' || trim(p_motivo), 'envio_cede', p_op::text);
    perform stock_mover(v_d, (it->>'insumo_id')::uuid,  (it->>'cantidad')::numeric, 'traslado_entrada', 'Devolución de ' || (select nombre from sedes where id = e.sede_destino), 'envio_cede', p_op::text);
  end loop;
  insert into envios_cede (cede_id, sede_origen, sede_destino, ubic_origen, ubic_destino, tipo, revierte, items, motivo, operacion_id, perfil_id)
  values (e.cede_id, e.sede_origen, e.sede_destino, e.ubic_origen, e.ubic_destino, 'devolucion', e.id, e.items, trim(p_motivo), p_op, auth.uid())
  returning id into v_id;
  perform auditar(e.sede_origen, 'cede_devolucion', 'envios_cede', v_id::text, jsonb_build_object('envio', e.id), jsonb_build_object('motivo', trim(p_motivo)));
  return op_terminar(p_op, jsonb_build_object('devolucion_id', v_id));
end $$;

-- ───────── Consultas administrativas (solo lo autorizado) ─────────
-- CeDe que puede ver el usuario, con sus sedes
create or replace function mis_cedes() returns table (id uuid, nombre text, sede_id uuid, sede text, activo boolean, notas text,
  puede_mover boolean, sedes jsonb)
language sql stable security definer set search_path = public as $$
  select c.id, c.nombre, c.sede_id, s.nombre, c.activo, c.notas, administra_cede(c.id),
    coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'nombre', x.nombre, 'productora', x.id = c.sede_id,
      'autorizada', es_admin_de(x.id)) order by x.id <> c.sede_id, x.nombre) from sedes x where x.cede_id = c.id), '[]')
  from cedes c join sedes s on s.id = c.sede_id
  where puede_ver_cede(c.id)
  order by c.nombre
$$;

-- Inventario central del CeDe (todas las ubicaciones de la sede productora) con su mínimo, si tiene
create or replace function cede_inventario(p_cede uuid) returns table (ubicacion text, insumo_id uuid, insumo text, unidad text,
  categoria text, fisico numeric, reservado numeric, disponible numeric, minimo numeric, bajo boolean)
language sql stable security definer set search_path = public as $$
  select u.codigo, i.id, i.nombre, i.unidad, i.categoria, s.fisico, s.reservado, s.fisico - s.reservado, r.minimo,
    r.minimo is not null and s.fisico - s.reservado <= r.minimo
  from cedes c join saldos_stock s on s.sede_id = c.sede_id
  join ubicaciones_stock u on u.id = s.ubicacion_id join insumos i on i.id = s.insumo_id
  left join lateral (select max(minimo) minimo from reglas_stock g where g.ubicacion_id = s.ubicacion_id and g.insumo_id = s.insumo_id and g.activa) r on true
  where c.id = p_cede and puede_ver_cede(c.id)
  order by u.codigo, i.categoria, i.nombre
$$;

-- Producción del CeDe (lotes de la sede productora)
create or replace function cede_produccion(p_cede uuid, p_desde timestamptz) returns table (creado_en timestamptz, tipo text,
  insumo text, unidad text, cantidad numeric, quien text, notas text)
language sql stable security definer set search_path = public as $$
  select l.creado_en, l.tipo, i.nombre, i.unidad, l.cantidad, p.nombre, l.notas
  from cedes c join lotes_produccion l on l.sede_id = c.sede_id
  left join insumos i on i.id = l.insumo_id left join perfiles p on p.id = l.perfil_id
  where c.id = p_cede and l.creado_en >= p_desde and puede_ver_cede(c.id)
  order by l.creado_en desc
$$;

-- Envíos y devoluciones. El admin de una sede ve los de sus sedes; el admin de la productora y el CEO, todos.
create or replace function cede_envios(p_cede uuid, p_desde timestamptz) returns table (id uuid, creado_en timestamptz, tipo text,
  sede_id uuid, sede text, ubic_origen text, ubic_destino text, items jsonb, motivo text, quien text, devuelto boolean, revierte uuid)
language sql stable security definer set search_path = public as $$
  select e.id, e.creado_en, e.tipo, e.sede_destino, s.nombre, e.ubic_origen, e.ubic_destino, e.items, e.motivo, p.nombre,
    exists (select 1 from envios_cede d where d.revierte = e.id), e.revierte
  from envios_cede e join sedes s on s.id = e.sede_destino left join perfiles p on p.id = e.perfil_id
  where e.cede_id = p_cede and e.creado_en >= p_desde and puede_ver_cede(e.cede_id)
    and (administra_cede(e.cede_id) or es_admin_de(e.sede_destino))
  order by e.creado_en desc
$$;

-- Consumos por sede: lo recibido del CeDe y lo gastado (ventas, armado, consumo, merma), por insumo
create or replace function cede_consumos(p_cede uuid, p_desde timestamptz) returns table (sede_id uuid, sede text, insumo text,
  unidad text, recibido numeric, gastado numeric)
language sql stable security definer set search_path = public as $$
  select s.id, s.nombre, i.nombre, i.unidad,
    sum(m.cantidad) filter (where m.tipo = 'traslado_entrada' and m.ref_tipo = 'envio_cede'),
    -sum(m.cantidad) filter (where m.tipo in ('venta','consumo','armado','merma'))
  from cedes c join sedes s on s.cede_id = c.id
  join movimientos_stock m on m.sede_id = s.id and m.creado_en >= p_desde
  join insumos i on i.id = m.insumo_id
  where c.id = p_cede and puede_ver_cede(c.id) and es_admin_de(s.id)
    and (m.tipo in ('venta','consumo','armado','merma') or (m.tipo = 'traslado_entrada' and m.ref_tipo = 'envio_cede'))
  group by s.id, s.nombre, i.nombre, i.unidad
  order by s.nombre, i.nombre
$$;

-- Movimientos del inventario central (no se borran ni se editan: las correcciones son movimientos nuevos)
create or replace function cede_movimientos(p_cede uuid, p_desde timestamptz) returns table (creado_en timestamptz, ubicacion text,
  insumo text, unidad text, cantidad numeric, tipo text, motivo text, saldo_nuevo numeric, quien text)
language sql stable security definer set search_path = public as $$
  select m.creado_en, u.codigo, i.nombre, i.unidad, m.cantidad, m.tipo, m.motivo, m.saldo_nuevo, p.nombre
  from cedes c join movimientos_stock m on m.sede_id = c.sede_id
  join ubicaciones_stock u on u.id = m.ubicacion_id join insumos i on i.id = m.insumo_id left join perfiles p on p.id = m.perfil_id
  where c.id = p_cede and m.creado_en >= p_desde and puede_ver_cede(c.id) and m.tipo not in ('reserva','liberacion')
  order by m.creado_en desc, m.id desc
  limit 500
$$;

-- Historial administrativo del CeDe: creación, cambios, vínculos, envíos, devoluciones y ajustes de su inventario
create or replace function cede_historial(p_cede uuid) returns table (creado_en timestamptz, accion text, quien text, antes jsonb, despues jsonb)
language sql stable security definer set search_path = public as $$
  select h.creado_en, h.accion, p.nombre, h.antes, h.despues
  from cedes c join historial_auditoria h on
    (h.tabla = 'cedes' and h.registro_id = c.id::text)
    or (h.accion in ('cede_vincular','cede_desvincular') and (h.antes->>'cede_id' = c.id::text or h.despues->>'cede_id' = c.id::text))
    or (h.accion in ('cede_envio','cede_devolucion') and h.sede_id = c.sede_id)
    or (h.accion = 'ajuste_stock' and h.sede_id = c.sede_id)
  left join perfiles p on p.id = h.perfil_id
  where c.id = p_cede and puede_ver_cede(c.id)
  order by h.creado_en desc
  limit 300
$$;

revoke execute on function puede_ver_cede(uuid), administra_cede(uuid) from public;
grant execute on function puede_ver_cede(uuid), administra_cede(uuid), cede_guardar(uuid, text, uuid, text, boolean),
  cede_vincular(uuid, uuid), cede_enviar(uuid, uuid, uuid, text, text, jsonb, text), cede_devolver(uuid, uuid, text),
  mis_cedes(), cede_inventario(uuid), cede_produccion(uuid, timestamptz), cede_envios(uuid, timestamptz),
  cede_consumos(uuid, timestamptz), cede_movimientos(uuid, timestamptz), cede_historial(uuid) to authenticated;

-- ───────── Inicio: la Sede Principal es el CeDe y El Refugio se abastece de ella ─────────
do $m$
declare v_p uuid; v_c uuid;
begin
  select id into v_p from sedes where nombre = 'Sede Principal';
  if v_p is not null and not exists (select 1 from cedes) then
    insert into cedes (nombre, sede_id, notas) values ('Sede Central', v_p, 'Produce para todas las sedes') returning id into v_c;
    update sedes set cede_id = v_c where id = v_p or nombre = 'El Refugio';
  end if;
end $m$;

-- El nombre visible es "Sede Central" (antes se llamaba "CeDe Principal")
update cedes set nombre = 'Sede Central' where nombre = 'CeDe Principal';

select 'listo' resultado, (select count(*) from cedes) cedes, (select count(*) from sedes where cede_id is not null) sedes_vinculadas;
