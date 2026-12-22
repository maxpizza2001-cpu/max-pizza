-- Organizar insumos por categoría (varios a la vez, solo CEO).
-- insumos.categoria NO se toca: es un dato interno (Compras no pide lo que es 'produccion', 'porciones' o 'masa').
-- La categoría con la que el dueño organiza va aparte, en insumos.categoria_insumo_id. No mueve cantidades ni movimientos.
create table if not exists categorias_insumo (
  id uuid primary key default gen_random_uuid(), nombre text not null unique, interna text[] not null default '{}', orden int not null default 0);
alter table categorias_insumo enable row level security;
drop policy if exists leer on categorias_insumo;
create policy leer on categorias_insumo for select to authenticated using (true);
revoke all on categorias_insumo from anon, authenticated;
grant select on categorias_insumo to authenticated;

-- "interna" = de qué categoría que ya existía viene
insert into categorias_insumo (nombre, interna, orden) values
  ('Producción', '{produccion,masa}', 1), ('Comidas rápidas', '{}', 2), ('Pizzería', '{}', 3), ('Bebidas', '{bebidas}', 4),
  ('Empaques', '{empaques}', 5), ('Aseo', '{aseo}', 6), ('Heladería', '{}', 7), ('Ingredientes', '{ingredientes}', 8), ('Porciones', '{porciones}', 9)
on conflict (nombre) do nothing;

alter table insumos add column if not exists categoria_insumo_id uuid references categorias_insumo(id);
update insumos i set categoria_insumo_id = c.id from categorias_insumo c where i.categoria_insumo_id is null and i.categoria = any(c.interna);

-- Un insumo nuevo entra en la categoría que le corresponde; después solo el CEO la cambia
create or replace function insumo_categoria() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.categoria_insumo_id is null then select id into new.categoria_insumo_id from categorias_insumo where new.categoria = any(interna); end if;
  elsif auth.uid() is not null then
    perform exigir(es_ceo(), 'Solo el Administrador CEO organiza los insumos');
  end if;
  return new;
end $$;
drop trigger if exists insumo_categoria_nueva on insumos;
create trigger insumo_categoria_nueva before insert on insumos for each row execute function insumo_categoria();
drop trigger if exists insumo_categoria_cambio on insumos;
create trigger insumo_categoria_cambio before update of categoria_insumo_id on insumos for each row
  when (old.categoria_insumo_id is distinct from new.categoria_insumo_id) execute function insumo_categoria();

create or replace function insumos_organizar(p_insumos uuid[], p_categoria uuid) returns int
language plpgsql security definer set search_path = public as $$
declare v_nombre text; v_antes jsonb; n int;
begin
  perform exigir(es_ceo(), 'Solo el Administrador CEO organiza los insumos');
  select nombre into v_nombre from categorias_insumo where id = p_categoria;
  perform exigir(v_nombre is not null, 'Elige una categoría');
  perform exigir(coalesce(cardinality(p_insumos), 0) > 0, 'Selecciona al menos un insumo');
  select jsonb_agg(jsonb_build_object('insumo', i.nombre, 'categoria', c.nombre) order by i.nombre) into v_antes
    from insumos i left join categorias_insumo c on c.id = i.categoria_insumo_id
    where i.id = any(p_insumos) and i.categoria_insumo_id is distinct from p_categoria;
  update insumos set categoria_insumo_id = p_categoria where id = any(p_insumos) and categoria_insumo_id is distinct from p_categoria;
  get diagnostics n = row_count;
  if n > 0 then perform auditar(null, 'organizar_insumos', 'insumos', p_categoria::text, v_antes, jsonb_build_object('categoria', v_nombre, 'insumos', n)); end if;
  return n;
end $$;
revoke all on function insumo_categoria(), insumos_organizar(uuid[], uuid) from public, anon, authenticated;
grant execute on function insumos_organizar(uuid[], uuid) to authenticated;
