-- Max Pizza · 036 · El Refugio solo vende pizza
-- Se quitan de El Refugio los productos que no son pizza (sin ventas allá). Si algún día se venden, se les pone precio en Catálogo.
delete from productos_sede ps
using productos p, categorias c, sedes s
where p.id = ps.producto_id and c.id = p.categoria_id and s.id = ps.sede_id
  and s.nombre = 'El Refugio' and c.tipo <> 'pizza'
  and not exists (select 1 from lineas_pedido l join cuentas cu on cu.id = l.cuenta_id where l.producto_id = ps.producto_id and cu.sede_id = ps.sede_id);
-- Los que sí tuvieron ventas allá (ejemplos viejos) quedan, pero sin vender
update productos_sede ps set disponible = false
from productos p, categorias c, sedes s
where p.id = ps.producto_id and c.id = p.categoria_id and s.id = ps.sede_id and s.nombre = 'El Refugio' and c.tipo <> 'pizza';

select 'listo' resultado, (select count(*) from productos_sede ps join sedes s on s.id = ps.sede_id where s.nombre = 'El Refugio') productos_refugio;
