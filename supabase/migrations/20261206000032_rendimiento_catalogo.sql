-- Max Pizza · 032 · Rendimiento del catálogo (Análisis del Administrador)
-- Ventas REALES por producto: unidades e ingresos por período, sede y canal (mesa, mostrador, para llevar, tienda online).
-- No cuenta líneas canceladas ni pedidos online anulados. Las comandas de papel sí cuentan (son ventas reales).
-- Ingresos = precio con que se vendió (antes de descuentos de la cuenta).

create or replace function rendimiento_catalogo(p_sedes uuid[], p_desde timestamptz, p_hasta timestamptz, p_paso text default 'dia')
returns table (periodo date, sede_id uuid, sede text, canal text, producto_id uuid, producto text, categoria text,
               unidades numeric, ingresos numeric)
language sql stable security definer set search_path = public as $$
  select date_trunc(case p_paso when 'mes' then 'month' when 'semana' then 'week' else 'day' end,
                    pe.enviado_en at time zone 'America/Bogota')::date,
    cu.sede_id, s.nombre, cu.tipo, pr.id, pr.nombre, ca.nombre,
    sum(lp.cantidad), sum(lp.cantidad * lp.precio_unit)
  from lineas_pedido lp
  join pedidos pe on pe.id = lp.pedido_id
  join cuentas cu on cu.id = lp.cuenta_id
  join sedes s on s.id = cu.sede_id
  join productos pr on pr.id = lp.producto_id
  join categorias ca on ca.id = pr.categoria_id
  where lp.estado = 'activa' and cu.estado <> 'anulada'
    and pe.enviado_en >= p_desde and pe.enviado_en < p_hasta
    and (p_sedes is null or cu.sede_id = any(p_sedes))
    and es_admin_de(cu.sede_id)
  group by 1, 2, 3, 4, 5, 6, 7
$$;

-- Costo estimado de cada producto según su receta vigente y el precio más bajo de sus proveedores (por sede).
-- Solo usa precios registrados: si a un ingrediente le falta precio, se dice cuál ("faltan"), no se inventa.
create or replace function costo_productos(p_sedes uuid[])
returns table (producto_id uuid, sede_id uuid, costo numeric, faltan text[])
language sql stable security definer set search_path = public as $$
  with sedes_ok as (
    select s.id from sedes s where (p_sedes is null or s.id = any(p_sedes)) and es_admin_de(s.id)
  ), precio as (
    select so.id sede_id, x.insumo_id, min(x.precio / coalesce(x.contenido, 1)) unidad
    from proveedor_insumos x join proveedores p on p.id = x.proveedor_id cross join sedes_ok so
    where x.precio is not null and x.precio > 0 and p.activo and not p.eliminado and (p.sedes is null or so.id = any(p.sedes))
    group by so.id, x.insumo_id
  )
  select r.producto_id, so.id,
    sum(d.cantidad * pr.unidad),
    coalesce(array_agg(i.nombre order by i.nombre) filter (where pr.unidad is null), '{}')
  from recetas r
  join receta_detalles d on d.receta_id = r.id
  join insumos i on i.id = d.insumo_id
  cross join sedes_ok so
  left join precio pr on pr.sede_id = so.id and pr.insumo_id = d.insumo_id
  where r.vigente
  group by r.producto_id, so.id
$$;

grant execute on function rendimiento_catalogo(uuid[], timestamptz, timestamptz, text), costo_productos(uuid[]) to authenticated;

select 'listo' resultado;
