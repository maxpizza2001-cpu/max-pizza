-- Mismo error de la 046 en otras tres pizzas: Personal Hawaiana y Personal Mexicana gastaban 50 por venta y
-- Porción Pepperoni gastaba 10. Cada una debe gastar 1 de lo que arma Armado.
-- Versión nueva de cada receta (las anteriores se conservan) y ajuste de lo apartado de más por pedidos abiertos.
-- No toca movimientos ni ventas. Se puede correr varias veces.
do $$
declare m record; r record; v_nueva uuid;
begin
  for m in
    select re.id as mala, p.id as prod, i.id as ins
    from (values ('Personal Hawaiana', 'pers_hawaiana'), ('Personal Mexicana', 'pers_mexicana'),
                 ('Porción Pepperoni', 'porc_pepperoni')) t(nombre, cod)
    join productos p on p.nombre = t.nombre
    join categorias c on c.id = p.categoria_id and c.nombre = 'Pizzas'
    join insumos i on i.codigo = t.cod
    join recetas re on re.producto_id = p.id and re.vigente
    join receta_detalles d on d.receta_id = re.id and d.insumo_id = i.id and d.cantidad <> 1
  loop
    update recetas set vigente = false where id = m.mala;
    insert into recetas (producto_id, version, vigente)
      values (m.prod, (select max(version) + 1 from recetas where producto_id = m.prod), true) returning id into v_nueva;
    insert into receta_detalles (receta_id, insumo_id, cantidad, ubicacion)
      select v_nueva, insumo_id, case when insumo_id = m.ins then 1 else cantidad end, ubicacion
      from receta_detalles where receta_id = m.mala;
    perform auditar(null, 'corregir_receta', 'recetas', v_nueva::text,
      (select jsonb_agg(to_jsonb(d)) from receta_detalles d where d.receta_id = m.mala),
      (select jsonb_agg(to_jsonb(d)) from receta_detalles d where d.receta_id = v_nueva));

    for r in
      select rs.id, rs.ubicacion_id, rs.cantidad, l.cantidad as debe, pe.sede_id
      from reservas_stock rs join lineas_pedido l on l.id = rs.linea_pedido_id join pedidos pe on pe.id = l.pedido_id
      where rs.estado = 'activa' and rs.insumo_id = m.ins and l.producto_id = m.prod
        and l.receta_id in (select id from recetas where producto_id = m.prod) and rs.cantidad <> l.cantidad
      for update of rs
    loop
      update saldos_stock set reservado = reservado - r.cantidad + r.debe, actualizado = now()
        where ubicacion_id = r.ubicacion_id and insumo_id = m.ins;
      update reservas_stock set cantidad = r.debe where id = r.id;
      perform auditar(r.sede_id, 'corregir_reserva', 'reservas_stock', r.id::text,
        jsonb_build_object('cantidad', r.cantidad), jsonb_build_object('cantidad', r.debe));
    end loop;
  end loop;
end $$;
