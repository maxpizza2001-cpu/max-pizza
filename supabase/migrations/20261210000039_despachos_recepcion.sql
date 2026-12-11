-- Max Pizza · 039 · Despachos con recepción
-- Enviado: sale del centro (queda "en camino"). Recibido: la sede confirma lo que llegó y SOLO eso entra a su inventario.
-- Anulado: nunca llegó, vuelve al centro. Cada paso mueve el inventario una sola vez (operacion_id + estado bloqueado).
-- Los despachos de antes y los del mismo edificio quedan como recibidos.

alter table envios_cede add column if not exists estado text not null default 'recibido';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'envios_cede_estado_check') then
    alter table envios_cede add constraint envios_cede_estado_check check (estado in ('enviado','recibido','anulado'));
  end if;
end $$;
alter table envios_cede add column if not exists recibido_items jsonb;
alter table envios_cede add column if not exists recibido_por uuid references perfiles(id);
alter table envios_cede add column if not exists recibido_en timestamptz;
alter table envios_cede add column if not exists nota_recepcion text;
create index if not exists envios_cede_por_recibir on envios_cede (sede_destino) where estado = 'enviado';

-- Despachar: solo sale del centro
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
    v_lista := v_lista || jsonb_build_object('insumo_id', v_ins, 'cantidad', v_cant,
      'nombre', (select nombre from insumos where id = v_ins), 'unidad', (select unidad from insumos where id = v_ins));
  end loop;
  perform exigir(jsonb_array_length(v_lista) > 0, 'Escribe al menos una cantidad');
  insert into envios_cede (cede_id, sede_origen, sede_destino, ubic_origen, ubic_destino, tipo, estado, items, motivo, operacion_id, perfil_id)
  values (p_cede, c.sede_id, p_sede, p_origen, p_destino, 'envio', 'enviado', v_lista, nullif(trim(p_motivo), ''), p_op, auth.uid()) returning id into v_id;
  perform auditar(c.sede_id, 'cede_envio', 'envios_cede', v_id::text, null, jsonb_build_object('sede', p_sede, 'items', v_lista));
  return op_terminar(p_op, jsonb_build_object('envio_id', v_id, 'items', v_lista));
end $$;

-- Recibir: el admin de la sede confirma lo que llegó (puede ser menos). p_items: [{insumo_id, cantidad}]; lo no escrito = llegó completo
create or replace function cede_recibir(p_op uuid, p_envio uuid, p_items jsonb default null, p_nota text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_prev jsonb; e envios_cede; v_d uuid; it jsonb; v_rec numeric; v_lista jsonb := '[]'; v_falta boolean := false;
begin
  v_prev := op_iniciar(p_op, 'cede_recibir');
  if v_prev is not null then return v_prev; end if;
  select * into e from envios_cede where id = p_envio for update;
  perform exigir(e.id is not null and e.tipo = 'envio', 'Ese despacho no existe');
  perform exigir(es_admin_de(e.sede_destino), 'Solo el administrador de la sede que recibe o el CEO pueden recibir');
  perform exigir(e.estado = 'enviado', case e.estado when 'recibido' then 'Ese despacho ya se recibió' else 'Ese despacho se anuló' end);
  v_d := ubicacion_id(e.sede_destino, e.ubic_destino);
  for it in select * from jsonb_array_elements(e.items) loop
    v_rec := coalesce((select (x2->>'cantidad')::numeric from jsonb_array_elements(coalesce(p_items, '[]')) x2
      where x2->>'insumo_id' = it->>'insumo_id' limit 1), (it->>'cantidad')::numeric);
    perform exigir(v_rec >= 0 and v_rec <= (it->>'cantidad')::numeric, 'No se puede recibir más de lo que se despachó: ' || (it->>'nombre'));
    if v_rec < (it->>'cantidad')::numeric then v_falta := true; end if;
    if v_rec > 0 then
      perform stock_mover(v_d, (it->>'insumo_id')::uuid, v_rec, 'traslado_entrada',
        'Recibido de ' || (select nombre from cedes where id = e.cede_id), 'envio_cede', e.operacion_id::text);
    end if;
    v_lista := v_lista || (it || jsonb_build_object('cantidad', v_rec, 'enviado', (it->>'cantidad')::numeric));
  end loop;
  perform exigir(not v_falta or length(trim(coalesce(p_nota, ''))) >= 3, 'Llegó menos: escribe qué pasó');
  update envios_cede set estado = 'recibido', recibido_items = v_lista, recibido_por = auth.uid(), recibido_en = now(),
    nota_recepcion = nullif(trim(p_nota), '') where id = e.id;
  perform auditar(e.sede_destino, 'cede_recepcion', 'envios_cede', e.id::text, jsonb_build_object('items', e.items),
    jsonb_build_object('recibido', v_lista, 'nota', p_nota));
  return op_terminar(p_op, jsonb_build_object('envio_id', e.id, 'completo', not v_falta));
end $$;

-- Anular: no llegó; vuelve todo al centro
create or replace function cede_anular(p_op uuid, p_envio uuid, p_motivo text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_prev jsonb; e envios_cede; v_o uuid; it jsonb;
begin
  v_prev := op_iniciar(p_op, 'cede_anular');
  if v_prev is not null then return v_prev; end if;
  select * into e from envios_cede where id = p_envio for update;
  perform exigir(e.id is not null and e.tipo = 'envio', 'Ese despacho no existe');
  perform exigir(administra_cede(e.cede_id), 'Solo el responsable del centro o el CEO pueden anular');
  perform exigir(e.estado = 'enviado', case e.estado when 'recibido' then 'Ya se recibió: usa Devolver' else 'Ese despacho ya se anuló' end);
  perform exigir(length(trim(coalesce(p_motivo, ''))) >= 3, 'Escribe por qué se anula');
  v_o := ubicacion_id(e.sede_origen, e.ubic_origen);
  for it in select * from jsonb_array_elements(e.items) loop
    perform stock_mover(v_o, (it->>'insumo_id')::uuid, (it->>'cantidad')::numeric, 'traslado_entrada',
      'Despacho anulado: ' || trim(p_motivo), 'envio_cede', e.operacion_id::text);
  end loop;
  update envios_cede set estado = 'anulado', nota_recepcion = trim(p_motivo) where id = e.id;
  perform auditar(e.sede_origen, 'cede_anulacion', 'envios_cede', e.id::text, null, jsonb_build_object('motivo', trim(p_motivo)));
  return op_terminar(p_op, jsonb_build_object('envio_id', e.id));
end $$;

-- Devolver solo lo que ya se recibió (y lo que de verdad entró)
do $m$
declare d text;
begin
  d := pg_get_functiondef('cede_devolver(uuid,uuid,text)'::regprocedure);
  if position('coalesce(e.recibido_items, e.items)' in d) = 0 then
    d := replace(d, 'jsonb_array_elements(e.items)', 'jsonb_array_elements(coalesce(e.recibido_items, e.items))');
    d := replace(d, $q$perform exigir(e.id is not null and e.tipo = 'envio', 'Ese envío no existe');$q$,
      $q$perform exigir(e.id is not null and e.tipo = 'envio', 'Ese envío no existe');
  perform exigir(e.estado = 'recibido', 'Ese despacho no se ha recibido: anúlalo en vez de devolverlo');$q$);
    d := replace(d, 'Devolución a la Sede Central', 'Devolución al centro');
    execute d;
  end if;
end $m$;

drop function if exists cede_envios(uuid, timestamptz);
create or replace function cede_envios(p_cede uuid, p_desde timestamptz) returns table (id uuid, creado_en timestamptz, tipo text,
  sede_id uuid, sede text, ubic_origen text, ubic_destino text, items jsonb, motivo text, quien text, devuelto boolean, revierte uuid,
  estado text, recibido_items jsonb, recibido_en timestamptz, recibio text, nota_recepcion text)
language sql stable security definer set search_path = public as $$
  select e.id, e.creado_en, e.tipo, e.sede_destino, s.nombre, e.ubic_origen, e.ubic_destino, e.items, e.motivo, p.nombre,
    exists (select 1 from envios_cede d where d.revierte = e.id), e.revierte,
    e.estado, e.recibido_items, e.recibido_en, r.nombre, e.nota_recepcion
  from envios_cede e join sedes s on s.id = e.sede_destino left join perfiles p on p.id = e.perfil_id
  left join perfiles r on r.id = e.recibido_por
  where e.cede_id = p_cede and e.creado_en >= p_desde and puede_ver_cede(e.cede_id)
    and (administra_cede(e.cede_id) or es_admin_de(e.sede_destino))
  order by e.creado_en desc
$$;

-- Lo que le falta por recibir a una sede
create or replace function despachos_por_recibir(p_sede uuid) returns table (id uuid, creado_en timestamptz, centro text,
  ubic_destino text, items jsonb, motivo text, quien text)
language sql stable security definer set search_path = public as $$
  select e.id, e.creado_en, c.nombre, e.ubic_destino, e.items, e.motivo, p.nombre
  from envios_cede e join cedes c on c.id = e.cede_id left join perfiles p on p.id = e.perfil_id
  where e.sede_destino = p_sede and e.tipo = 'envio' and e.estado = 'enviado' and es_admin_de(p_sede)
  order by e.creado_en
$$;

select 'listo' resultado, to_regprocedure('cede_recibir(uuid,uuid,jsonb,text)') is not null recibir;
