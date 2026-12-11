-- Max Pizza · 041 · Inventario de sedes nuevas, apertura y crear sedes solo el CEO
-- Al crear una sede se escoge su inventario: vacío, con los productos de un centro, o copiando los de otra sede.
-- Se copian solo QUÉ productos maneja (filas en 0), nunca cantidades. Las cantidades entran con "Inventario inicial"
-- (apertura: cantidades, responsable y fecha; queda como movimiento).

-- Prepara las filas de inventario (en 0) de una sede. p_modo: 'vacio' | 'centro' (p_desde = cede_id) | 'sede' (p_desde = sede_id)
create or replace function sede_preparar_inventario(p_sede uuid, p_modo text, p_desde uuid default null) returns int
language plpgsql security definer set search_path = public as $$
declare v_origen uuid; r record; v_u uuid; v_n int := 0;
begin
  perform exigir(es_ceo() or es_admin_de(p_sede), 'Solo el CEO o el administrador de esa sede');
  perform exigir(p_modo in ('vacio','centro','sede'), 'Opción de inventario inválida');
  if p_modo = 'vacio' then return 0; end if;
  if p_modo = 'centro' then
    select sede_id into v_origen from cedes where id = p_desde;
    perform exigir(v_origen is not null, 'Ese centro no existe');
  else
    perform exigir(exists (select 1 from sedes where id = p_desde and tipo = 'local' and id <> p_sede), 'Escoge otra sede');
    v_origen := p_desde;
  end if;
  for r in select distinct u.codigo, s.insumo_id from saldos_stock s join ubicaciones_stock u on u.id = s.ubicacion_id
           where u.sede_id = v_origen loop
    -- Mismo lugar si la sede lo tiene; si no, a Bodega
    select id into v_u from ubicaciones_stock where sede_id = p_sede and codigo = r.codigo;
    if v_u is null then select id into v_u from ubicaciones_stock where sede_id = p_sede and codigo = 'bodega'; end if;
    continue when v_u is null;
    insert into saldos_stock (ubicacion_id, insumo_id, sede_id) values (v_u, r.insumo_id, p_sede) on conflict do nothing;
    if found then v_n := v_n + 1; end if;
  end loop;
  perform auditar(p_sede, 'inventario_preparar', 'saldos_stock', p_sede::text, null,
    jsonb_build_object('modo', p_modo, 'desde', p_desde, 'productos', v_n));
  return v_n;
end $$;

-- Inventario inicial (apertura): deja cada producto en la cantidad contada. p_items: [{ubicacion, insumo_id, cantidad}]
create or replace function inventario_apertura(p_op uuid, p_sede uuid, p_items jsonb, p_responsable text, p_fecha date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_prev jsonb; it jsonb; v_u uuid; s saldos_stock; v_cant numeric; v_motivo text; v_n int := 0;
begin
  perform exigir(es_admin_de(p_sede), 'Solo el administrador de esta sede o el CEO');
  perform exigir(length(trim(coalesce(p_responsable, ''))) > 1, 'Escribe quién hizo el conteo');
  perform exigir(p_fecha is not null and p_fecha <= (now() at time zone 'America/Bogota')::date, 'Fecha inválida');
  v_prev := op_iniciar(p_op, 'inventario_apertura');
  if v_prev is not null then return v_prev; end if;
  v_motivo := format('Inventario inicial · %s · %s', trim(p_responsable), to_char(p_fecha, 'DD/MM/YYYY'));
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]')) loop
    v_cant := (it->>'cantidad')::numeric;
    continue when v_cant is null;
    perform exigir(v_cant >= 0, 'Las cantidades no pueden ser negativas');
    select id into v_u from ubicaciones_stock where sede_id = p_sede and codigo = it->>'ubicacion';
    perform exigir(v_u is not null, 'Esa ubicación no existe en la sede');
    s := stock_fila(v_u, (it->>'insumo_id')::uuid);
    if v_cant <> s.fisico then
      perform stock_mover(v_u, (it->>'insumo_id')::uuid, v_cant - s.fisico, 'ajuste', v_motivo, 'apertura', p_op::text);
    end if;
    v_n := v_n + 1;
  end loop;
  perform exigir(v_n > 0, 'Escribe al menos una cantidad');
  perform auditar(p_sede, 'inventario_apertura', 'saldos_stock', p_op::text, null,
    jsonb_build_object('responsable', trim(p_responsable), 'fecha', p_fecha, 'productos', v_n));
  return op_terminar(p_op, jsonb_build_object('productos', v_n));
end $$;

-- Crear sede: solo el CEO; el modelo (precios, mínimos) es otra sede (nunca un centro) y se escoge su inventario
drop function if exists crear_sede(text, int, uuid);
create or replace function crear_sede(p_nombre text, p_mesas int, p_copiar_de uuid default null,
  p_inventario text default 'vacio', p_inv_desde uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid; i int; v_modelo uuid; r reglas_stock;
begin
  perform exigir(es_ceo(), 'Solo el Administrador CEO puede crear sedes');
  perform exigir(length(trim(coalesce(p_nombre,''))) > 1, 'Escribe el nombre de la sede');
  perform exigir(p_mesas between 0 and 200, 'Número de mesas inválido');
  perform exigir(not exists (select 1 from sedes where lower(nombre) = lower(trim(p_nombre))), 'Ya existe una sede o centro con ese nombre');
  insert into sedes (nombre, tipo) values (trim(p_nombre), 'local') returning id into v;
  for i in 1..p_mesas loop insert into mesas (sede_id, numero) values (v, i); end loop;
  insert into estaciones (sede_id, codigo, nombre) values (v, 'horno', 'Horno (Caja)'), (v, 'rapidas', 'Comidas rápidas'), (v, 'armado', 'Armado (pizzas personales)');
  insert into ubicaciones_stock (sede_id, codigo, nombre) values
    (v, 'produccion', 'Producción'), (v, 'tortas', 'Tortas'), (v, 'armado', 'Armado'),
    (v, 'nevera_rapidas', 'Nevera comidas rápidas'), (v, 'servicio', 'Servicio y aseo'), (v, 'bodega', 'Bodega');
  v_modelo := coalesce((select id from sedes where id = p_copiar_de and tipo = 'local'),
                       (select id from sedes where id <> v and tipo = 'local' order by creada_en limit 1));
  if v_modelo is not null then
    insert into productos_sede (producto_id, sede_id, precio, disponible)
    select producto_id, v, precio, disponible from productos_sede where sede_id = v_modelo;
    for r in select * from reglas_stock where sede_id = v_modelo loop
      insert into reglas_stock (sede_id, ubicacion_id, insumo_id, minimo, rol_destino, prioridad, texto, accion, activa)
      values (v, (select id from ubicaciones_stock where sede_id = v and codigo = (select codigo from ubicaciones_stock where id = r.ubicacion_id)),
              r.insumo_id, r.minimo, r.rol_destino, r.prioridad, r.texto, r.accion, r.activa);
    end loop;
  end if;
  insert into accesos_sede (perfil_id, sede_id, rol) values (auth.uid(), v, 'admin') on conflict do nothing;
  perform auditar(v, 'crear_sede', 'sedes', v::text, null, jsonb_build_object('nombre', p_nombre, 'mesas', p_mesas, 'inventario', p_inventario));
  perform sede_preparar_inventario(v, coalesce(p_inventario, 'vacio'), p_inv_desde);
  return v;
end $$;

select 'listo' resultado, to_regprocedure('inventario_apertura(uuid,uuid,jsonb,text,date)') is not null apertura;
