-- Max Pizza · 040 · Plantillas para abastecer sedes
-- Productos y cantidades habituales de un centro a una sede (ej: "Refugio – viernes"). Solo cargan un despacho:
-- nada se mueve hasta que el usuario revisa y confirma el despacho.

create table if not exists plantillas_abasto (
  id              uuid primary key default gen_random_uuid(),
  cede_id         uuid not null references cedes(id),
  sede_id         uuid not null references sedes(id),
  nombre          text not null,
  ubic_origen     text not null default 'tortas',
  ubic_destino    text not null default 'tortas',
  items           jsonb not null default '[]',   -- [{insumo_id, cantidad}] en la unidad guardada (g, ml, und…)
  activa          boolean not null default true,
  actualizado_por uuid references perfiles(id),
  actualizado_en  timestamptz not null default now(),
  unique (cede_id, nombre)
);

alter table plantillas_abasto enable row level security;
drop policy if exists leer on plantillas_abasto;
create policy leer on plantillas_abasto for select to authenticated using (puede_ver_cede(cede_id));
revoke insert, update, delete on plantillas_abasto from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke insert, update, delete on plantillas_abasto from authenticated';
  end if;
end $$;

create or replace function plantilla_guardar(p_id uuid, p_cede uuid, p_sede uuid, p_nombre text, p_origen text, p_destino text,
  p_items jsonb, p_activa boolean default true) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_items jsonb;
begin
  perform exigir(administra_cede(p_cede), 'Solo el responsable del centro o el CEO pueden editar plantillas');
  perform exigir(length(trim(coalesce(p_nombre, ''))) > 1, 'Escribe el nombre de la plantilla');
  perform exigir(exists (select 1 from cede_sedes where cede_id = p_cede and sede_id = p_sede), 'Este centro no abastece esa sede');
  select coalesce(jsonb_agg(jsonb_build_object('insumo_id', x->>'insumo_id', 'cantidad', (x->>'cantidad')::numeric)), '[]')
  into v_items from jsonb_array_elements(coalesce(p_items, '[]')) x where coalesce((x->>'cantidad')::numeric, 0) > 0;
  perform exigir(not p_activa or jsonb_array_length(v_items) > 0, 'Pon al menos un producto con cantidad');
  if p_id is null then
    insert into plantillas_abasto (cede_id, sede_id, nombre, ubic_origen, ubic_destino, items, activa, actualizado_por)
    values (p_cede, p_sede, trim(p_nombre), p_origen, p_destino, v_items, p_activa, auth.uid()) returning id into v_id;
  else
    update plantillas_abasto set sede_id = p_sede, nombre = trim(p_nombre), ubic_origen = p_origen, ubic_destino = p_destino,
      items = v_items, activa = p_activa, actualizado_por = auth.uid(), actualizado_en = now()
    where id = p_id and cede_id = p_cede returning id into v_id;
    perform exigir(v_id is not null, 'Esa plantilla no existe');
  end if;
  perform auditar((select sede_id from cedes where id = p_cede), 'plantilla_abasto', 'plantillas_abasto', v_id::text, null,
    jsonb_build_object('nombre', trim(p_nombre), 'sede', p_sede, 'items', v_items, 'activa', p_activa));
  return v_id;
end $$;

select 'listo' resultado, to_regclass('plantillas_abasto') is not null plantillas;
