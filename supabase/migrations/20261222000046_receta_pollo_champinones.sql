-- Corrección: "Porción Pollo champiñones" salía agotada en Caja aunque Armado sí guardaba las porciones.
-- Causa: su receta vigente decía que UNA porción vendida gasta 10 porciones de Armado (debe ser 1).
-- Se guarda una versión nueva de la receta (las anteriores quedan en el historial) y se ajusta lo que los pedidos
-- ABIERTOS tenían apartado de más. No toca otras pizzas, ni movimientos, ni ventas. Se puede correr varias veces.
do $$
declare v_prod uuid; v_ins uuid; v_mala uuid; v_nueva uuid; r record;
begin
  select id into v_ins from insumos where codigo = 'porc_pollo';
  select p.id into v_prod from productos p join categorias c on c.id = p.categoria_id
    where c.nombre = 'Pizzas' and p.nombre = 'Porción Pollo champiñones';
  select re.id into v_mala from recetas re join receta_detalles d on d.receta_id = re.id
    where re.producto_id = v_prod and re.vigente and d.insumo_id = v_ins and d.cantidad <> 1 for update of re;
  if v_mala is null then return; end if;   -- ya está bien

  update recetas set vigente = false where id = v_mala;
  insert into recetas (producto_id, version, vigente)
    values (v_prod, (select max(version) + 1 from recetas where producto_id = v_prod), true) returning id into v_nueva;
  insert into receta_detalles (receta_id, insumo_id, cantidad, ubicacion)
    select v_nueva, insumo_id, case when insumo_id = v_ins then 1 else cantidad end, ubicacion
    from receta_detalles where receta_id = v_mala;
  perform auditar(null, 'corregir_receta', 'recetas', v_nueva::text,
    (select jsonb_agg(to_jsonb(d)) from receta_detalles d where d.receta_id = v_mala),
    (select jsonb_agg(to_jsonb(d)) from receta_detalles d where d.receta_id = v_nueva));

  for r in
    select rs.id, rs.ubicacion_id, rs.cantidad, l.cantidad as debe, pe.sede_id
    from reservas_stock rs join lineas_pedido l on l.id = rs.linea_pedido_id join pedidos pe on pe.id = l.pedido_id
    where rs.estado = 'activa' and rs.insumo_id = v_ins and l.producto_id = v_prod and l.receta_id = v_mala
      and rs.cantidad <> l.cantidad
    for update of rs
  loop
    update saldos_stock set reservado = reservado - r.cantidad + r.debe, actualizado = now()
      where ubicacion_id = r.ubicacion_id and insumo_id = v_ins;
    update reservas_stock set cantidad = r.debe where id = r.id;
    perform auditar(r.sede_id, 'corregir_reserva', 'reservas_stock', r.id::text,
      jsonb_build_object('cantidad', r.cantidad), jsonb_build_object('cantidad', r.debe));
  end loop;
end $$;
