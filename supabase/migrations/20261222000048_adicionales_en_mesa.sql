-- Los adicionales con precio (ej. Extra queso) también se cobran en mesa, mostrador y para llevar, no solo en la tienda online.
-- La app manda en cada línea los adicionales escogidos ("opciones": [id…]); el PRECIO lo pone el servidor desde el catálogo.
-- También descuenta el ingrediente del adicional. Las cuentas online siguen igual (tienda_crear_pedido ya lo hacía).
-- Se cambian solo dos puntos de crear_envio, sobre la versión que esté instalada. Se puede correr varias veces.
do $m$
declare d text; v_a text; v_b text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'crear_envio';
  if d is null then raise exception 'No existe crear_envio'; end if;
  if position('v_ops' in d) > 0 then return; end if;   -- ya está

  v_a := $a$if c.tipo = 'online' then v_precio := v_precio + coalesce((l->>'precio_extra')::numeric, 0); end if;$a$;
  v_b := $b$v_total := v_total + v_cant * v_precio;$b$;
  if position(v_a in d) = 0 or position(v_b in d) = 0 or position('v_total numeric := 0;' in d) = 0 then
    raise exception 'crear_envio no es la versión esperada: no se cambió nada';
  end if;

  d := replace(d, 'v_total numeric := 0;', 'v_total numeric := 0; v_ops uuid[]; o producto_opciones;');
  d := replace(d, v_a, v_a || $a$
    v_ops := '{}';
    if c.tipo <> 'online' and jsonb_typeof(l->'opciones') = 'array' then
      select coalesce(array_agg(distinct x::uuid), '{}') into v_ops from jsonb_array_elements_text(l->'opciones') x;
      perform exigir((select count(*) from producto_opciones where id = any(v_ops) and producto_id = p.id and activo) = cardinality(v_ops),
        'Un adicional de ' || p.nombre || ' ya no está disponible. Quítalo y vuelve a escogerlo.');
      v_precio := v_precio + coalesce((select sum(precio_extra) from producto_opciones where id = any(v_ops)), 0);
    end if;$a$);
  d := replace(d, v_b, v_b || $b$

    -- Ingrediente de los adicionales (mesa, mostrador y para llevar)
    for o in select * from producto_opciones where id = any(v_ops) and insumo_id is not null and coalesce(cantidad, 0) > 0 and ubicacion is not null loop
      perform stock_mover(ubicacion_id(c.sede_id, o.ubicacion), o.insumo_id, -(o.cantidad * v_cant), 'venta', 'Adicional · ' || o.nombre, 'linea_pedido', v_linea::text);
    end loop;$b$);
  execute d;
end $m$;
