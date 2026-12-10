-- Max Pizza · 035 · Carta real (diciembre 2026)
-- Carga la carta de Max Pizza con el mismo precio en todas las sedes.
-- Los productos de ejemplo que no están en la carta se APAGAN (no se borran: sus ventas pasadas se conservan).
-- Pizzas: siguen Hawaiana, Mexicana y Pollo y champiñones (porción y personal) con su precio actual;
--         Ranchera y Carne se crean apagadas y sin precio hasta que se definan; Pepperoni se apaga.
-- Jugos: 4 productos (vaso/familiar, agua/leche); el sabor se escoge como opción (tienda) o se anota (mesero).
-- Salchi Carnes: la carne se escoge igual. Lulada y Maracuyada quedan apagadas hasta tener precio.
-- Se puede correr dos veces: no duplica nada.

do $m$
declare
  v_cat uuid; v_prod uuid; s record; r jsonb; o text; i int;
  carta jsonb := $j$[
    {"cat":"Hamburguesas","tipo":"rapida","orden":2,"est":"rapidas","items":[
      ["Clásica",14000,"Carne de hamburguesa, jamón, queso, tomate, cebolla caramelizada, ripio de papa y salsas de la casa."],
      ["Especial",19000,"Hamburguesa de la casa con jugosa pechuga de pollo y huevo."],
      ["Max Costilla",19000,"Hamburguesa clásica con chorizo y jugosa costilla."],
      ["Doble Burguer",21000,"Hamburguesa clásica con doble carne y chicharrón."],
      ["Burguer Max",24000,"Pollo crocante, queso Philadelphia, tocineta caramelizada, lechuga fresca y tomate."],
      ["Crispy Burguer",24000,"Pollo crocante, carne desmechada, queso cheddar, lechuga, tomate, cebolla y tocineta caramelizada, salsa especial MAX y miel mostaza."]]},
    {"cat":"Perros calientes","tipo":"rapida","orden":3,"est":"rapidas","items":[
      ["Perro Max",12000,"Salchicha, maicitos, queso, ripio de papa y salsas de la casa."],
      ["Clasicperri",15000,"Salchicha, cebolla y tocineta caramelizada, maicitos, queso, ripio de papa y salsas de la casa."]]},
    {"cat":"Salchi Max","tipo":"rapida","orden":4,"est":"rapidas","items":[
      ["Salchi Sencilla",8000,"Papa criolla, salchicha, maicitos, ripio y salsas de la casa."],
      ["Salchi Queso",9000,"Papa criolla, salchicha, maicitos, ripio, salsas de la casa y queso."],
      ["Salchi Carnes",10000,"Papa criolla, salchicha, maicitos, ripio, salsas de la casa y queso. Elige una carne: Llanera, Costilla, Chicharrón o Cerdo.",["Llanera","Costilla","Chicharrón","Cerdo"]]]},
    {"cat":"Picadas","tipo":"rapida","orden":5,"est":"rapidas","items":[
      ["Picada Junior",18000,"Costilla, carne de res, cerdo, papa amarilla, queso y ripio de papa."],
      ["Picada Max",22000,"Costilla, carne de res, cerdo, pollo, chicharrón, chorizo, papa amarilla, queso y ripio de papa."],
      ["Picada Campesina",24000,"Costilla, carne de res, cerdo, pollo, chorizo, papa amarilla, queso y ripio de papa."],
      ["Porking",25000,"Chicharrón, carne desmechada, salchicha tradicional y ranchera, plátano maduro, papa amarilla, queso y ripio de papa."],
      ["Crispy Max",25000,"Pollo apanado en julianas, salchicha, chorizo, plátano maduro, papa, queso y salsa especial MAX."]]},
    {"cat":"Arepas","tipo":"rapida","orden":6,"est":"rapidas","items":[
      ["Arepa BBQ",15000,"Chorizo, costilla, maduritos, carne de cerdo, ripio, jamón y queso."],
      ["Arepa Mixta",15000,"Pollo, carne desmechada, chicharrón, jamón, queso y salsas de la casa."]]},
    {"cat":"Max Empaquetados","tipo":"rapida","orden":7,"est":"rapidas","items":[
      ["Dorilocos grande",17000,"Doritos, carne desmechada, cebolla caramelizada, maicitos, salchicha, salsas de la casa y queso doble crema."],
      ["Dorilocos mini",10000,"Doritos, carne desmechada, cebolla caramelizada, maicitos, salchicha, salsas de la casa y queso doble crema."],
      ["La Picosa grande",17000,"Hoclitos picantes, carne molida sazonada en BBQ, cebolla caramelizada, salsas de la casa, salchicha, queso y maicitos."],
      ["La Picosa mini",10000,"Hoclitos picantes, carne molida sazonada en BBQ, cebolla caramelizada, salsas de la casa, salchicha, queso y maicitos."],
      ["Detodito grande",17000,"Maicitos, queso, maduritos, pollo, cebolla caramelizada, salchicha, salsas de la casa y queso doble crema."],
      ["Detodito mini",10000,"Maicitos, queso, maduritos, pollo, cebolla caramelizada, salchicha, salsas de la casa y queso doble crema."],
      ["Max Tomatino grande",17000,"Margarita tomate, queso doble crema, cebolla caramelizada, salchicha, maicitos, salsas de la casa y costilla."],
      ["Max Tomatino mini",10000,"Margarita tomate, queso doble crema, cebolla caramelizada, salchicha, maicitos, salsas de la casa y costilla."]]},
    {"cat":"Asados","tipo":"rapida","orden":8,"est":"rapidas","items":[
      ["Chuletón de cerdo 300 g",25000,"Con papas a la francesa, chimichurri, piña asada y ensalada de la casa."],
      ["Filete de cerdo 300 g",25000,"Con papas a la francesa, chimichurri, piña asada y ensalada de la casa."],
      ["Lomo de res 300 g",25000,"Con papas a la francesa, chimichurri, piña asada y ensalada de la casa."],
      ["Costilla criolla 300 g",25000,"Con papas a la francesa, chimichurri, piña asada y ensalada de la casa."],
      ["Max Chorizo Casero",7000,"Chorizo artesanal preparado en MAX PIZZA, con arepa y salsa verde de la casa."]]},
    {"cat":"Jugos","tipo":"bebida","orden":9,"est":"ninguna","items":[
      ["Jugo vaso en agua",4000,"Escoge el sabor: mango, fresa, piña, maracuyá, lulo, mora o limón.",["Mango","Fresa","Piña","Maracuyá","Lulo","Mora","Limón"]],
      ["Jugo vaso en leche",5000,"Escoge el sabor: mango, fresa, piña, maracuyá, lulo, mora o limón.",["Mango","Fresa","Piña","Maracuyá","Lulo","Mora","Limón"]],
      ["Jugo familiar en agua",10000,"Jarra. Escoge el sabor: mango, fresa, piña, maracuyá, lulo, mora o limón.",["Mango","Fresa","Piña","Maracuyá","Lulo","Mora","Limón"]],
      ["Jugo familiar en leche",12000,"Jarra. Escoge el sabor: mango, fresa, piña, maracuyá, lulo, mora o limón.",["Mango","Fresa","Piña","Maracuyá","Lulo","Mora","Limón"]],
      ["Lulada",null,"Especial de la casa."],
      ["Maracuyada",null,"Especial de la casa."]]},
    {"cat":"Heladería","tipo":"bebida","orden":10,"est":"ninguna","items":[
      ["Ensalada Sencilla",8000,"Mango, piña calada, banano, fresas y papaya con queso, crema de leche, leche condensada, galleta, bastoncitos de cookie y 1 bola de helado."],
      ["Ensalada Especial",12000,"Porción más grande de la ensalada sencilla con doble helado."],
      ["Ensalada Light",8000,"Frutas frescas con yogur griego, granola, trocitos de chocolate, bastoncitos de cookie y 1 bola de helado."],
      ["Ensalada Light Grande",12000,"Frutas con yogur griego, granola, trocitos de chocolate y bastoncitos de cookie con 2 bolas de helado."]]}
  ]$j$;
begin
  -- 1) Productos de ejemplo que no están en la carta: se apagan
  update productos set activo = false
  where nombre in ('Costillas BBQ','Hamburguesa','Picada de res','Salchipapa','Sándwich de cerdo','Gaseosa','Agua','Jugo natural',
                   'Porción Pepperoni','Personal Pepperoni');

  -- 2) Pizzas: descripción de la carta y sabores nuevos (apagados y sin precio hasta definirlo)
  select id into v_cat from categorias where nombre = 'Pizzas';
  if v_cat is not null then
    update productos set descripcion = 'Jamón y piña. Lleva salsa base.' where categoria_id = v_cat and nombre like '% Hawaiana';
    update productos set descripcion = 'Carne molida, nachos crocantes, jalapeños y salsa de ají.' where categoria_id = v_cat and nombre like '% Mexicana';
    update productos set descripcion = 'Pollo desmechado acompañado de champiñones.' where categoria_id = v_cat and nombre like '% Pollo champiñones';
    insert into productos (categoria_id, nombre, formato, estacion, descripcion, activo, orden) values
      (v_cat, 'Porción Ranchera', 'porcion', 'horno', 'Salchicha ranchera, pollo desmechado y maicitos.', false, 20),
      (v_cat, 'Porción Carne', 'porcion', 'horno', 'Carne desmechada, tomate fresco y salchicha ranchera.', false, 21),
      (v_cat, 'Personal Ranchera', 'personal', 'horno', 'Mini de 4 porciones. Salchicha ranchera, pollo desmechado y maicitos.', false, 22),
      (v_cat, 'Personal Carne', 'personal', 'horno', 'Mini de 4 porciones. Carne desmechada, tomate fresco y salchicha ranchera.', false, 23)
    on conflict (categoria_id, nombre) do nothing;
  end if;

  -- 3) La carta
  for r in select * from jsonb_array_elements(carta) loop
    insert into categorias (nombre, tipo, orden) values (r->>'cat', r->>'tipo', (r->>'orden')::int)
    on conflict (nombre) do update set orden = excluded.orden returning id into v_cat;
    i := 0;
    for o in select value::text from jsonb_array_elements(r->'items') loop
      i := i + 1;
      insert into productos (categoria_id, nombre, formato, estacion, descripcion, activo, orden)
      values (v_cat, (o::jsonb)->>0, 'unidad', r->>'est', (o::jsonb)->>2, ((o::jsonb)->>1) is not null, i)
      on conflict (categoria_id, nombre) do update set descripcion = excluded.descripcion, orden = excluded.orden
      returning id into v_prod;
      if ((o::jsonb)->>1) is not null then
        for s in select id from sedes loop
          insert into productos_sede (producto_id, sede_id, precio) values (v_prod, s.id, ((o::jsonb)->>1)::numeric)
          on conflict (producto_id, sede_id) do update set precio = excluded.precio;
        end loop;
      end if;
      if (o::jsonb)->3 is not null then
        insert into producto_opciones (producto_id, nombre, orden)
        select v_prod, x.value, x.ordinality from jsonb_array_elements_text((o::jsonb)->3) with ordinality x
        on conflict (producto_id, nombre) do nothing;
      end if;
    end loop;
  end loop;
  update categorias set orden = 1 where nombre = 'Pizzas';
  update categorias set orden = 90 where nombre in ('Comidas rápidas','Bebidas');
end $m$;

select 'listo' resultado,
  (select count(*) from productos where activo) activos,
  (select count(*) from productos where not activo) apagados,
  (select count(*) from categorias) categorias;
