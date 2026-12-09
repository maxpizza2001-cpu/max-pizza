-- Max Pizza · 034 · Recetario de preparación (salsas, carnes, aliños)
-- Recetas de lo que se PREPARA en casa (no de lo que se vende). Cada receta tiene una base
-- (ej. "por 5 kg de carne" o "por 1 jarra") y la app calcula las cantidades para lo que se vaya a preparar.
-- Lo ve todo el equipo; lo edita Administración. Cada cambio queda en el historial.

create table if not exists recetas_prep (
  id              uuid primary key default gen_random_uuid(),
  nombre          text not null unique check (length(trim(nombre)) between 2 and 60),
  grupo           text not null default 'Otras',
  base_cantidad   numeric(14,3) not null check (base_cantidad > 0),
  base_unidad     text not null,            -- 'kg de carne', 'jarra', 'pechugas', 'tanda'
  rinde           text,                     -- 'Bolsas de 40 g', '4 jarras de 1,25 L'...
  pasos           text[] not null default '{}',
  orden           int not null default 0,
  activa          boolean not null default true,
  actualizado_por uuid references perfiles(id),
  actualizado_en  timestamptz not null default now()
);

create table if not exists recetas_prep_items (
  id           uuid primary key default gen_random_uuid(),
  receta_id    uuid not null references recetas_prep(id) on delete cascade,
  orden        int not null default 0,
  ingrediente  text not null check (length(trim(ingrediente)) >= 1),
  cantidad     numeric(14,3) check (cantidad is null or cantidad > 0),   -- null = "al gusto"
  unidad       text not null default '',
  nota         text
);
create index if not exists recetas_prep_items_idx on recetas_prep_items (receta_id, orden);

alter table recetas_prep enable row level security;
alter table recetas_prep_items enable row level security;
drop policy if exists leer on recetas_prep;
create policy leer on recetas_prep for select to authenticated using (true);
drop policy if exists leer on recetas_prep_items;
create policy leer on recetas_prep_items for select to authenticated using (true);
drop policy if exists admin_escribe on recetas_prep;
create policy admin_escribe on recetas_prep for all to authenticated using (es_admin()) with check (es_admin());
drop policy if exists admin_escribe on recetas_prep_items;
create policy admin_escribe on recetas_prep_items for all to authenticated using (es_admin()) with check (es_admin());
grant select, insert, update, delete on recetas_prep, recetas_prep_items to authenticated;

-- Guardar una receta completa (datos + ingredientes) en una sola operación, con historial
create or replace function receta_prep_guardar(p_id uuid, p_datos jsonb, p_items jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_antes jsonb; it jsonb; i int := 0;
begin
  perform exigir(es_admin(), 'Solo Administración puede editar el recetario');
  perform exigir(length(trim(coalesce(p_datos->>'nombre', ''))) >= 2, 'Escribe el nombre de la receta');
  perform exigir(coalesce((p_datos->>'base_cantidad')::numeric, 0) > 0, 'Escribe la cantidad base (ej. 5)');
  perform exigir(length(trim(coalesce(p_datos->>'base_unidad', ''))) >= 1, 'Escribe la unidad base (ej. kg de carne)');
  perform exigir(jsonb_array_length(coalesce(p_items, '[]')) > 0, 'Agrega al menos un ingrediente');
  if p_id is not null then
    select to_jsonb(r) || jsonb_build_object('items', (select jsonb_agg(to_jsonb(x) order by x.orden) from recetas_prep_items x where x.receta_id = r.id))
      into v_antes from recetas_prep r where r.id = p_id;
    perform exigir(v_antes is not null, 'Esa receta no existe');
    update recetas_prep set nombre = trim(p_datos->>'nombre'), grupo = coalesce(nullif(trim(p_datos->>'grupo'), ''), 'Otras'),
      base_cantidad = (p_datos->>'base_cantidad')::numeric, base_unidad = trim(p_datos->>'base_unidad'),
      rinde = nullif(trim(coalesce(p_datos->>'rinde', '')), ''),
      pasos = coalesce((select array_agg(trim(x)) from jsonb_array_elements_text(coalesce(p_datos->'pasos', '[]')) x where trim(x) <> ''), '{}'),
      activa = coalesce((p_datos->>'activa')::boolean, true), actualizado_por = auth.uid(), actualizado_en = now()
    where id = p_id;
    v_id := p_id;
    delete from recetas_prep_items where receta_id = v_id;
  else
    insert into recetas_prep (nombre, grupo, base_cantidad, base_unidad, rinde, pasos, orden, actualizado_por)
    values (trim(p_datos->>'nombre'), coalesce(nullif(trim(p_datos->>'grupo'), ''), 'Otras'), (p_datos->>'base_cantidad')::numeric,
      trim(p_datos->>'base_unidad'), nullif(trim(coalesce(p_datos->>'rinde', '')), ''),
      coalesce((select array_agg(trim(x)) from jsonb_array_elements_text(coalesce(p_datos->'pasos', '[]')) x where trim(x) <> ''), '{}'),
      coalesce((select max(orden) + 1 from recetas_prep), 1), auth.uid())
    returning id into v_id;
  end if;
  for it in select * from jsonb_array_elements(p_items) loop
    continue when length(trim(coalesce(it->>'ingrediente', ''))) = 0;
    i := i + 1;
    insert into recetas_prep_items (receta_id, orden, ingrediente, cantidad, unidad, nota)
    values (v_id, i, trim(it->>'ingrediente'), nullif(it->>'cantidad', '')::numeric, coalesce(trim(it->>'unidad'), ''), nullif(trim(coalesce(it->>'nota', '')), ''));
  end loop;
  perform auditar(null, case when p_id is null then 'receta_prep_crear' else 'receta_prep_editar' end, 'recetas_prep', v_id::text, v_antes, p_datos || jsonb_build_object('items', p_items));
  return v_id;
end $$;
grant execute on function receta_prep_guardar(uuid, jsonb, jsonb) to authenticated;

-- ───────── Recetas de Max Pizza ─────────
do $m$
declare v uuid;
begin
  if exists (select 1 from recetas_prep) then return; end if;

  -- SALSAS (todas en la jarra de 1,25 L)
  insert into recetas_prep (nombre, grupo, base_cantidad, base_unidad, rinde, orden, pasos) values ('Salsa de ajo', 'Salsas', 1, 'jarra', 'Jarras de 1,25 L · preparar 5 L + 1 jarra de reserva', 1, array[
    'En la licuadora agregar huevos, ajos, mostaza y leche en polvo.',
    'Licuar a velocidad media hasta integrar.',
    'Agregar el aceite en hilo fino mientras licúa, hasta obtener una mezcla cremosa y homogénea.',
    'Preparar un total de 5 litros + 1 jarra de reserva para mantener el inventario lleno.']) returning id into v;
  insert into recetas_prep_items (receta_id, orden, ingrediente, cantidad, unidad) values
    (v,1,'Huevos',6,'und'),(v,2,'Ajo',4,'dientes'),(v,3,'Mostaza',72,'g'),(v,4,'Leche en polvo',17,'g'),(v,5,'Aceite',750,'ml');

  insert into recetas_prep (nombre, grupo, base_cantidad, base_unidad, rinde, orden, pasos) values ('Salsa verde', 'Salsas', 1, 'jarra', 'Jarras de 1,25 L · preparar 4 jarras', 2, array[
    'En la licuadora agregar huevos, ajo, cebolla, cilantro, jugo de limón y vinagre.',
    'Licuar a velocidad media hasta obtener una mezcla homogénea.',
    'Agregar el aceite en hilo fino mientras licúa hasta lograr una textura cremosa.',
    'Preparar un total de 4 jarras para llenar el inventario.']) returning id into v;
  insert into recetas_prep_items (receta_id, orden, ingrediente, cantidad, unidad, nota) values
    (v,1,'Huevos',6,'und',null),(v,2,'Ajo',2,'dientes',null),(v,3,'Cebolla cabezona',0.25,'und','una cebolla partida en 4'),
    (v,4,'Cilantro',10,'g','1 pedacito'),(v,5,'Limón',2,'und','el jugo'),(v,6,'Vinagre',15,'g','1 tapita'),
    (v,7,'Aceite',750,'ml','lo suficiente para la textura');

  insert into recetas_prep (nombre, grupo, base_cantidad, base_unidad, rinde, orden, pasos) values ('Salsa rosada', 'Salsas', 1, 'jarra', 'Jarras de 1,25 L · preparar 4 jarras', 3, array[
    'En la licuadora agregar huevos, ajo, mostaza, leche en polvo y salsa BBQ.',
    'Licuar a velocidad media hasta integrar bien los ingredientes.',
    'Agregar el aceite en hilo fino mientras licúa para obtener una textura cremosa.',
    'Preparar la cantidad necesaria para llenar 4 jarras.']) returning id into v;
  insert into recetas_prep_items (receta_id, orden, ingrediente, cantidad, unidad) values
    (v,1,'Huevos',6,'und'),(v,2,'Ajo',4,'dientes'),(v,3,'Mostaza',72,'g'),(v,4,'Leche en polvo',17,'g'),(v,5,'Aceite',750,'ml'),(v,6,'Salsa BBQ',750,'ml');

  insert into recetas_prep (nombre, grupo, base_cantidad, base_unidad, rinde, orden, pasos) values ('Salsa BBQ', 'Salsas', 1, 'tanda', 'Jarras o recipientes herméticos', 4, array[
    'Primera cocción: en una olla grande agregar el agua, la panela y el azúcar. Llevar a ebullición a fuego medio y revolver hasta que se disuelvan por completo.',
    'Una vez disuelto, añadir la bolsa de salsa BBQ, las 3 bolsas de salsa de tomate y la Coca-Cola.',
    'Incorporar la paprika, pimienta, sal, vinagre, salsa de soya y salsa de ají.',
    'Cocinar a fuego bajo durante 40 minutos, revolviendo constantemente hasta obtener una mezcla espesa y brillante.',
    'Dejar enfriar y almacenar en jarras o recipientes herméticos.']) returning id into v;
  insert into recetas_prep_items (receta_id, orden, ingrediente, cantidad, unidad, nota) values
    (v,1,'Agua',500,'ml','2 tazas'),(v,2,'Panela',250,'g','1 unidad pequeña'),(v,3,'Azúcar',1100,'g',null),
    (v,4,'Salsa BBQ (bolsa)',1,'und','4 kg aprox.'),(v,5,'Salsa de tomate (bolsa)',3,'und','4 kg c/u aprox.'),
    (v,6,'Coca-Cola',1500,'ml',null),(v,7,'Paprika',19,'g','1 cucharada'),(v,8,'Pimienta',4,'g','1 cucharada'),
    (v,9,'Sal',28,'g','1 cucharada'),(v,10,'Vinagre',30,'g','2 tapitas'),(v,11,'Salsa de soya',10,'g','1 cucharada'),
    (v,12,'Salsa de ají',15,'g','1 cucharada');

  -- CARNES
  insert into recetas_prep (nombre, grupo, base_cantidad, base_unidad, rinde, orden, pasos) values ('Pollo desmechado', 'Carnes', 14, 'pechugas', 'Bolsas de 1,200 kg', 5, array[
    'Colocar el pollo en una olla grande y cubrir completamente con agua.',
    'Agregar sal, Ajinomoto y Trisazón según la cantidad de la receta.',
    'Cocinar a fuego medio-alto hasta que el pollo esté blando y jugoso.',
    'Retirar el pollo de la olla y dejar enfriar a temperatura ambiente unos minutos.',
    'Desmechar manualmente o con batidora hasta obtener hebras finas.',
    'Colocar en bandeja limpia y aplicar el Aliño de carne y pollo desmechado.',
    'Empacado: pesar porciones de 1,200 kg, empacar en bolsas tipo vacío/zipper y congelar según procedimiento.']) returning id into v;
  insert into recetas_prep_items (receta_id, orden, ingrediente, cantidad, unidad) values
    (v,1,'Pechugas',14,'und'),(v,2,'Sal',84,'g'),(v,3,'Ajinomoto',1.5,'g'),(v,4,'Trisazón',3,'g');

  insert into recetas_prep (nombre, grupo, base_cantidad, base_unidad, rinde, orden, pasos) values ('Carne desmechada', 'Carnes', 6, 'kg de carne', 'Bolsas de 1,200 kg', 6, array[
    'Colocar la carne en la olla a presión.',
    'Agregar sal, ajo y cubito Ricostilla.',
    'Verter agua hasta cubrir la carne.',
    'Cocinar a presión 45 a 50 minutos.',
    'Retirar la carne y dejar enfriar.',
    'Desmechar en hebras finas.',
    'Preparar el sofrito (ver Aliño de carne y pollo desmechado).',
    'Añadir la carne desmechada al sofrito y mezclar bien.',
    'Cocinar a fuego medio 10 a 15 minutos.',
    'Dividir en bolsas de 1,200 kg y guardar en el congelador.']) returning id into v;
  insert into recetas_prep_items (receta_id, orden, ingrediente, cantidad, unidad) values
    (v,1,'Carne',6,'kg'),(v,2,'Sal',60,'g'),(v,3,'Cubito Ricostilla',1,'und'),(v,4,'Ajo',1,'dientes');

  insert into recetas_prep (nombre, grupo, base_cantidad, base_unidad, rinde, orden, pasos) values ('Aliño de carne y pollo desmechado', 'Carnes', 5, 'kg de carne', null, 7, array[
    'En una olla grande calentar el aceite.',
    'Agregar la cebolla, el pimentón y el ajo picados finamente.',
    'Sofreír a fuego medio hasta que los vegetales suelten sus jugos y estén ligeramente dorados (5 a 7 min).',
    'Incorporar la pimienta, azúcar, jengibre, tomillo, Doña Gallina, Ajinomoto y Trisazón. Mezclar bien.',
    'Añadir el pollo desmechado o la carne desmechada y revolver para integrar los sabores.',
    'Cocinar todo junto a fuego bajo durante 10 minutos más.',
    'Retirar del fuego y utilizar o almacenar según sea necesario.']) returning id into v;
  insert into recetas_prep_items (receta_id, orden, ingrediente, cantidad, unidad) values
    (v,1,'Cebolla',7,'und'),(v,2,'Pimentón',1,'und'),(v,3,'Ajo',4,'dientes'),(v,4,'Pimienta',4,'g'),(v,5,'Azúcar',19,'g'),
    (v,6,'Aceite',null,''),(v,7,'Jengibre',null,''),(v,8,'Tomillo',null,''),(v,9,'Doña Gallina',null,''),(v,10,'Ajinomoto',null,''),(v,11,'Trisazón',null,'');

  insert into recetas_prep (nombre, grupo, base_cantidad, base_unidad, rinde, orden, pasos) values ('Carne molida', 'Carnes', 5, 'kg de carne', 'Bolsas de 1,200 kg', 8, array[
    'Colocar la carne molida en una olla grande.',
    'Agregar pimentón picado, ajo triturado, cebolla larga picada, cubito Ricostilla, Ajinomoto y Trisazón.',
    'Cocinar a fuego medio sin añadir agua (la carne soltará sus propios jugos).',
    'Revolver constantemente hasta que la carne cambie de color y el líquido se evapore casi por completo (25 a 30 min).',
    'Probar y ajustar sal si es necesario.',
    'Dejar enfriar y dividir en bolsas de 1,200 kg.',
    'Congelar.']) returning id into v;
  insert into recetas_prep_items (receta_id, orden, ingrediente, cantidad, unidad) values
    (v,1,'Carne molida',5,'kg'),(v,2,'Pimentón',1,'und'),(v,3,'Ajo',4,'dientes'),(v,4,'Cebolla larga',5,'ramas'),
    (v,5,'Cubito Ricostilla',1,'und'),(v,6,'Ajinomoto',1,'und'),(v,7,'Trisazón',null,'');

  insert into recetas_prep (nombre, grupo, base_cantidad, base_unidad, rinde, orden, pasos) values ('Res y cerdo', 'Carnes', 1, 'tanda de aliño', 'Bolsitas de 40 g', 9, array[
    'En la licuadora agregar todos los ingredientes del aliño junto con el aceite y licuar hasta obtener una mezcla homogénea.',
    'Colocar la carne de res o cerdo en un recipiente grande y cubrirla completamente con el aliño.',
    'Dejar reposar la carne marinada durante 30 minutos para que absorba los sabores.',
    'Asar la carne en una parrilla o sartén grande junto con el aliño, a fuego medio, hasta que quede bien cocida y dorada.',
    'Retirar del fuego y dejar enfriar ligeramente.',
    'Pesar y porcionar en bolsitas de 40 g cada una.',
    'Almacenar en refrigeración.']) returning id into v;
  insert into recetas_prep_items (receta_id, orden, ingrediente, cantidad, unidad, nota) values
    (v,1,'Ajo',3,'dientes',null),(v,2,'Cebolla cabezona',0.5,'und','mediana'),(v,3,'Cebolla larga',3,'ramas',null),
    (v,4,'Pimienta',4,'g','1 punta de cuchara'),(v,5,'Comino',1,'g','1 punta de cuchara'),(v,6,'Salsa de soya',10,'g','½ cucharada'),
    (v,7,'Salsa de carne',15,'g','½ cucharada'),(v,8,'Cubito Ricostilla',1,'und',null),(v,9,'Ajinomoto',1,'und',null),
    (v,10,'Sal',72,'g','3 cucharadas'),(v,11,'Aceite',250,'ml',null);

  insert into recetas_prep (nombre, grupo, base_cantidad, base_unidad, rinde, orden, pasos) values ('Chicharrón', 'Carnes', 8, 'kg de carne', 'Bolsas de 40 g', 10, array[
    'Cortar el chicharrón en trozos pequeños.',
    'Colocar en una olla grande y agregar el bicarbonato, la sal y el jugo de los limones.',
    'Mezclar bien, cubrir con agua y cocinar a fuego medio durante 30 minutos.',
    'Escurrir y dejar enfriar.',
    'Freír en aceite caliente durante 1 hora hasta que quede crujiente y dorado.',
    'Retirar, escurrir el exceso de grasa y dejar enfriar.',
    'Porcionar en bolsas de 40 g cada una.',
    'Almacenar en refrigeración.']) returning id into v;
  insert into recetas_prep_items (receta_id, orden, ingrediente, cantidad, unidad, nota) values
    (v,1,'Carne de chicharrón',8,'kg',null),(v,2,'Bicarbonato',25,'g',null),(v,3,'Sal',96,'g',null),(v,4,'Limón',3,'und','el jugo');

  insert into recetas_prep (nombre, grupo, base_cantidad, base_unidad, rinde, orden, pasos) values ('Costilla', 'Carnes', 5, 'tiras de costilla', 'Bolsitas de 40 g (5 kg ≈ 125 bolsitas)', 11, array[
    'Colocar las costillas ya cortadas en una sartén o freidora con aceite caliente.',
    'Freír directamente hasta que queden bien doradas y crujientes.',
    'Retirar y escurrir el exceso de grasa.',
    'Pesar y porcionar en bolsitas de 40 g cada una.',
    'Almacenar en refrigeración (máximo 3 días) o congelación (hasta 3 meses).']) returning id into v;
  insert into recetas_prep_items (receta_id, orden, ingrediente, cantidad, unidad, nota) values
    (v,1,'Costilla',5,'kg','1 tira ≈ 1 kg'),(v,2,'Bolsitas de 40 g (salen)',125,'und','aprox.'),(v,3,'Aceite',null,'','para freír');
end $m$;

select 'listo' resultado, (select count(*) from recetas_prep) recetas, (select count(*) from recetas_prep_items) ingredientes;
