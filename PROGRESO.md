# Progreso · Max Pizza

## Fase 1 · Base de datos y app base — ✅ hecha (23 nov 2026)
- Carpeta propia `Desktop\max-pizza`, separada de Kairos. Especificación guardada en `docs/PROMPT-MAESTRO.md`.
- **Base de datos** (`supabase/migrations/`, 4 archivos):
  - Todas las tablas del documento + `operaciones` (doble toque), `reportes_stock`, `receta_armado`, `precios_historial`.
  - Lógica en el servidor: pedidos de mesa y mostrador, cobros, comandas por estación, reservas/consumo de porciones,
    cancelaciones con merma, traslados, armado de ruedas/personales, tortas, producción, portapizzas, reportes,
    ajustes (solo admin), precios con historial, recetas versionadas, crear sede, compras con recepción parcial,
    turnos, base y gastos de caja.
  - Reglas de stock bajo → una alerta + una tarea automática por regla; se reevalúan al cambiar el mínimo.
  - Permisos (RLS) por sede y rol; funciones internas bloqueadas para la app; tiempo real activado.
  - Datos de ejemplo: Sede Principal (15 mesas) y El Refugio (10), 16 productos, 19 reglas por sede, plantillas por rol.
- **Pruebas**: `npm test` → 15 de 15 pasan (las 10 obligatorias + 5 extra).
- **App** (`app/`): marca Max Pizza (logo corona+porción, marfil/negro/mostaza), entrada con correo y clave,
  selección de sede y rol, **Mi turno** (iniciar/finalizar) y **Mis tareas** con anillo de progreso en vivo.

## Conexión — ✅ hecha (23 nov 2026)
- Supabase "Max pizza" (ref mwrhuevxnzhxhcrfgwpn) con las migraciones 001–005 y 7 cuentas de prueba (supabase/cuentas-prueba.sql).
- 005 da permisos de API (los proyectos nuevos de Supabase no exponen tablas solas).
- Verificado en la app: entrar con insumos@, elegir sede, iniciar turno, tareas de plantilla, Empezar → ✓ Lista, anillo 1 de 2 · 50 %.

## Fase 2 · Caja, Mesero y tablet de comandas — ✅ hecha (23 nov 2026)
- **Caja** (`app/src/pantallas/Caja.tsx`, computador): Por cobrar (solo mesas con pedido y saldo, botón mostaza con el número;
  una sola cuenta abierta a la vez; cobro parcial; medio de pago; "Verificar si quedó cobrado" si se cae la conexión),
  Venta rápida de porciones (toques suman, cantidad editable, mostrador/para llevar, borrador guardado),
  Nuevo pedido (pizzas, rápidas, bebidas; mesa = se prepara y queda abierta; mostrador = se cobra primero),
  Pizzas por hornear con contador y cola (Empezar/Lista), Base con efectivo esperado y cierre, Gastos, Tareas sin perder la venta.
- **Mesero** (`Mesero.tsx`, celular): Mesas (libre / ocupada con saldo / pagada), tomar pedido con notas ("Sin cebolla"),
  agregar a la misma cuenta, borrador guardado en el teléfono y "Pendiente de envío" si falla, estado por línea, cancelar línea,
  🔔 Listos para llevar → Entregado (con sonido), Liberar mesa, Stock de servicio con Queda poco / Se acabó / Reportar conteo,
  Armar portapizzas (también desde la tarea automática).
- **Comidas rápidas** (`Rapidas.tsx`): tablet de comandas solo con lo de su estación, tarjetas grandes, tiempo de espera,
  notas en rojo, aviso sonoro, Empezar/Listo; vista personal con turno y tareas.
- Todo en tiempo real entre dispositivos (Supabase Realtime) y recarga al volver a la app o recuperar internet.
- **Probado en vivo** con 3 cuentas: Mesa 02 pide 2 Hawaianas + hamburguesa "Sin cebolla", luego agrega 1 porción →
  Caja ve solo "02" y 2 comandas de horno; tablet solo la hamburguesa; al marcar Lista el mesero recibe el aviso sin recargar;
  Caja cobra $39.000 y el 02 desaparece; disponibilidad 16→13 sin doble descuento; venta rápida de 4 con doble toque → 13→9;
  base $100.000; mesero libera la mesa.
- Datos de prueba que quedaron en la base real: esa Mesa 02 (pagada y liberada), una venta de mostrador (comanda en horno) y la base abierta.

## Fase 3 · Nevera, Armado, Tortas e Insumos — ✅ hecha (23 nov 2026)
- **Comidas rápidas · Nevera y tareas** (`Rapidas.tsx`): tarjetas "X en mi nevera · Y disponibles en Producción",
  Subir a nevera con varios insumos en un registro (resta y suma a la vez), botón directo desde la tarea "Traer…".
- **Armado de ruedas** (`Armado.tsx`): Ruedas (sabor, ½ = 4 / 1 = 8 porciones, tortas grandes reales con medias),
  Pizzas personales (saldo aparte, tortas pequeñas), Retirar insumo de Producción, Mis tareas ("Armar Hawaiana" →
  Empezar → Registrar rueda).
- **Producción de tortas** (`Produccion.tsx`): monjes, grandes y pequeñas con mínimos, bases de las otras sedes, registro.
- **Producción de insumos** (`Produccion.tsx`): Mis tareas (Empezar → Marcar lista pide la cantidad real), Stock con
  mínimos y "Registrar", retiros de otras áreas (quién, cuánto, a qué hora), insumos usados opcionales.
- Líquidos se escriben en litros y pesos en kilos (se guardan en ml y g).
- Base: migración **006** (la tarea de reposición queda lista cuando el área repone; si se marca lista con stock bajo,
  nace otra) y **007** (tiempo real para reglas). Aplicadas en Supabase. `npm test` → 16/16.
- Arreglo: el tiempo real se escucha por tabla (antes, una tabla sin tiempo real apagaba los avisos de la pantalla)
  y cada pantalla se refresca al instante tras guardar.
- **Probado en vivo**: nevera sube 5 de hamburguesa + 20 de res en un registro → Producción queda en 7 → a Insumos le
  llega sola "Preparar carne de hamburguesa · Quedan 7" (1 de 2 → 1 de 3 · 33 %) → Empezar → Marcar lista → 20 →
  ✓ Lista, 27 en stock, 2 de 3 · 67 %. Armado: ½ rueda Hawaiana (½ torta) y 2 personales (saldos separados),
  retiro de 1 L de salsa de ajo (1,9 → 2,9 L). Tortas: 20 − ½ = 19,5 → +15 = 34,5.

## Fase 4 · Administración — ✅ hecha (23 nov 2026)
Pantalla `app/src/pantallas/admin/` (celular y computador), selector **Todas las sedes / una sede**, 11 apartados:
- **Inicio**: cifras (stock bajo, en turno, mesas y saldo por cobrar), **Requiere tu decisión** primero (tareas de compra,
  alertas de stock con la tarea que se envió y a quién, reportes del equipo con Revisado / Corregir saldo), avance por área, en turno.
- **Equipo**: en turno ahora y terminaron hoy (con duración), integrantes, ＋ Nuevo integrante (correo, clave, roles por sede),
  cambiar roles/sedes, restablecer clave, desactivar/activar, últimos turnos y tareas terminadas por persona.
- **Tareas (Checklists)**: avance por área y sede, detalle de quién recibió/empezó/terminó y a qué hora, ＋ Nueva tarea
  (área o persona), editar, reasignar, archivar; plantillas por turno (agregar, prioridad, orden, pausar).
- **Stock bajo (reglas)**: todas las reglas con saldo actual y estado, crear/editar (sede, ubicación, insumo, mínimo en L/kg,
  área o persona, prioridad, mensaje; la acción de la tarea se pone sola), pausar/reactivar, borrar.
- **Catálogo**: productos por categoría, crear/editar (nombre, foto, formato, estación, activo), precio y "se vende aquí" por
  sede, receta versionada, historial de precios.
- **Inventario**: saldos por ubicación (físico, reservado, disponible), ajustes con motivo obligatorio y "es merma",
  movimientos con saldo antes→después (paginado y filtros), conteos reportados, insumos nuevos.
- **Proveedores**: crear/editar, WhatsApp, días, condiciones, productos con precio e historial.
- **Compras**: Por comprar / En camino / Recibido, faltantes agrupados por proveedor → Armar pedido, mensaje por WhatsApp,
  marcar pedido, registrar lo que llegó (parcial), anular.
- **Análisis**: consumo de hoy / semana / 30 días por categoría: usado, merma, existencia (y por sede).
- **Caja**: por día: ventas registradas, pagos recibidos, saldos pendientes, gastos, por medio de pago, turnos de caja con
  efectivo esperado, cuentas abiertas, cobros y gastos.
- **Sedes**: ＋ Nueva sede (mesas, copia precios y reglas de otra), nombre, mesas, estaciones on/off, ubicaciones, equipo, activar/desactivar.
- Base: migración **008** (crear usuarios por SQL seguro sin clave secreta, historial de precios automático, merma con cantidad,
  `analisis_consumo`, permisos de compras). Aplicada en Supabase. `npm test` → 18/18.
- **Probado en vivo** como admin: con 27 carnes de hamburguesa se subió el mínimo de 7 a 30 → al instante "Stock bajo" y
  en Inicio "Requiere tu decisión · Tarea enviada a Producción de insumos"; se volvió a 7 → OK. Los 11 apartados cargan sin errores;
  Caja del día cuadra ($67.000 ventas = $67.000 pagos).

## Siguiente: Fase 5
APK "Max Pizza" (Capacitor + GitHub Actions), publicar la web (Vercel), instrucciones por dispositivo, limpiar datos de prueba.

## Después
- Fase 5: APK "Max Pizza" (Capacitor + GitHub Actions), publicación web, instrucciones por dispositivo.

## Fase 5 · APK — ✅ (23 nov 2026)
- Repositorio privado **github.com/maxpizza2001-cpu/max-pizza** (cuenta nueva, separada de KairosX). Commits a nombre de maxpizza2001-cpu.
- `.github/workflows/apk.yml` arma la APK "Max Pizza" (Capacitor, ícono oficial) en cada cambio de `app/` y la publica en
  **Releases** (la última = "Latest"). Secretos puestos: VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY.
  Versión 1 salió sin claves (no usar); **versión 2** ya conectada.
- Subir cambios: el dueño corre `git push` (el modo automático no deja a Claude subir código).
- **Web en Vercel** (cuenta maxpizza2001-cpu, carpeta `app`, 2 variables VITE_): https://max-pizza-roan.vercel.app — se actualiza sola con cada `git push`.
- Pendiente: limpiar datos de prueba antes de arrancar con el equipo real; revisar "pedido de prueba no aparece en la comanda".

## Tienda online · Fase 1 (portada y menú) — ✅ (24 nov 2026)
- Plan aprobado: la tienda usa el MISMO catálogo y, desde la Fase 3, el MISMO motor de pedidos (`crear_envio`). Se mantiene Vite + React (no Next.js) para no reconstruir.
- Ruta pública **/pedir** (sin cuenta): escoger sede (se recuerda), **portada giratoria** (pizzas montadas en una rueda que gira sola y al deslizar; cada pizza gira sobre sí), menú por categorías con precios de esa sede. Sin foto → pizza dibujada según el sabor.
- Migración **009** (aplicada en Supabase): `productos.descripcion`, `productos.destacado` (★ portada), `productos_sede.online`, funciones públicas `tienda_sedes` / `tienda_catalogo` (el público no lee tablas), carpeta de fotos `productos` en Storage (solo admin sube).
- Administración → Catálogo: descripción, 📷 Subir foto, ★ portada, "En la tienda online" por sede.
- `vite base '/'` + rewrites en `vercel.json` para que /pedir funcione en Vercel. `npm test` → 19/19. App interna verificada igual.
- Siguiente: Fase 2 (personalización, carrito, checkout).

## Tienda online · Fase 2 (personalización, carrito, checkout) — ✅ (24 nov 2026)
- Tamaños sin tabla nueva: "Porción X" y "Personal X" del catálogo se muestran como **Pizza X** con selector de tamaño.
- Migración **010** (aplicada): `producto_opciones` (adicionales con precio extra y el insumo que gastan, para la Fase 4),
  `tienda_ajustes` por sede (abierta, pedido mínimo, medios de pago, Nequi/cuenta, horario, domicilio/recoger),
  `zonas_domicilio` con tarifa (ejemplos: Cerca $3.000, Media $5.000, Lejos $7.000), función pública `tienda_info`.
- Tienda: ventana del producto (tamaño, adicionales, "¿Algo especial?", cantidad, precio en vivo), barra "Ver mi pedido",
  carrito (cambiar cantidad, Modificar, Quitar) guardado en el teléfono por sede, checkout en 3 pasos: datos, domicilio/recoger,
  zona con tarifa, medio de pago, efectivo con vueltas, comprobante para Nequi/transferencia, validaciones y pedido mínimo.
- El botón final aún NO envía el pedido (dice "muy pronto"): eso es la Fase 3.
- Probado en celular: Hawaiana personal + extra queso × 2 = $38.000, salchipapa $14.000, recargar conserva $52.000,
  zona Media +$5.000 = $57.000, paga con $60.000 → vueltas $3.000. `npm test` → 20/20.

## Tienda online · Fase 3 (el pedido entra al sistema) — ✅ (24 nov 2026)
- Migración **011** (aplicada): cuentas tipo `online`, tabla `pedidos_online` (código de 6 letras, cliente, entrega, zona,
  pago, vueltas, comprobante y su estado, estado del pedido Recibido→Entregado, domiciliario y horas para la Fase 5),
  bucket privado `comprobantes` (el cliente sube, solo el equipo ve).
- `tienda_crear_pedido` (pública): recalcula TODO en el servidor (precio de sede, adicionales, domicilio por zona, pedido
  mínimo, tienda abierta, medios permitidos), idempotente con `operacion_id`, y usa el MISMO `crear_envio`:
  pizzas → comanda de horno con reserva de porciones, comidas rápidas → tablet, bebidas descuentan stock.
  Cada línea llega a la comanda como "ONLINE · + Extra queso · Sin piña". Notifica a Caja "🛵 Pedido online #N".
- Tienda: "Confirmar pedido" sube el comprobante (si hay), envía, vacía el carrito y muestra el código grande.
  Si se cae la conexión y el cliente toca otra vez, NO se duplica.
- Probado en la base real como cliente sin cuenta (dentro de una transacción deshecha): código BAWBHT, $18.000 + $3.000.
  `npm test` → 21/21.
- Pendiente: Fase 4 (Caja ve y cobra los online; adicionales descuentan su insumo), Fase 5 (seguimiento y domicilios), Fase 6.

## Tienda online · Fase 4 (Caja maneja los pedidos online) — ✅ (24 nov 2026)
- Migración **012** (aplicada): `online_estado` (Caja confirma, "Salió" con domiciliario, Entregado, Cancelar con motivo
  → libera reservas y anula la cuenta; solo avanza, nunca devuelve), `online_comprobante` (✓ llegó / ✗ no llegó),
  disparador: cuando el horno o la tablet empiezan → "En preparación"; todas listas → "Listo" (solo hacia adelante),
  `descontar_adicionales`: cada adicional descuenta su insumo al pedir (ej. Doble carne −1 carne). Tiempo real en `pedidos_online`.
- Caja: tarjeta **🛵 Pedidos online** arriba de "Por cobrar", con pito al llegar uno nuevo, estado con texto, "revisar pago".
  Al abrir: cliente (llamar / WhatsApp), dirección, productos con notas en rojo, vueltas, comprobante, y botones
  Confirmar pedido · Salió · Confirmar cobro (usa el mismo `confirmar_cobro`) · Entregado · Cancelar.
- Probado en la base real (transacción deshecha). `npm test` → 22/22.
- Ojo: cancelar un pedido no devuelve al inventario lo de los adicionales (queda como venta). Pendiente Fase 5 y 6.

## Tienda online · Fase 5 (seguimiento y domicilios) — ✅ (24 nov 2026)
- Migración **013** (aplicada): `tienda_seguimiento(código, celular)` pública (sin el celular correcto no muestra nada),
  historial de cada paso (también los automáticos de la cocina), `online_ajustar` (solo Administración: domiciliario,
  notas, tarifa de domicilio mientras no esté pagado; deja auditoría).
- Tienda: botón "📦 Seguir pedido / Mi pedido" arriba; al pedir, "Seguir mi pedido en vivo". Línea de tiempo
  Recibido → Confirmado → En preparación → Listo → En camino (con nombre del domiciliario) → Entregado, con hora de cada paso.
  Se actualiza sola cada 10 s. Link directo: /pedir?codigo=XXXXXX.
- Administración → **🛵 Domicilios**: pedidos online por día y sede, estado, pagado/sin pagar, horas (llegó, salió,
  entregado, minutos), quién lo llevó, tarifa, notas; totales, tiempo promedio y pedidos por domiciliario; "Editar".
- `npm test` → 23/23. Probado: /pedir?codigo=ZZZZZZ consulta la base real y dice que no existe.
- Pendiente: Fase 6 (ajustes de la tienda desde Administración: abierta/cerrada, horarios, zonas, medios, adicionales, promos).

## Tienda online · Fase 6 (Administración de la tienda) — ✅ (24 nov 2026)
- Migración **014** (aplicada): tabla `promociones` (porcentaje o valor, pedido mínimo, código opcional, fecha final, por sede
  o todas), `promo_mejor` (la que más descuenta), `tienda_promo` (vista previa pública), `tienda_info` ahora trae las promos
  automáticas (las de código no se revelan), y `tienda_crear_pedido` aplica el descuento en el servidor
  (`pedidos_online.descuento` y `promocion_id`). Código inválido → "Ese código de promoción no existe o ya venció".
- Administración → **🌐 Tienda online** (por sede): ⏸ pausar / ▶ abrir pedidos, horario, pedido mínimo, domicilio/recoger,
  medios de pago, número Nequi y datos de transferencia; zonas con tarifa (editar, quitar, agregar); promociones (crear,
  pausar); adicionales por producto (precio, quitar, agregar con el insumo que gasta y de dónde sale). Botón "Ver la tienda".
  Fotos, precios, "se vende online" y portada siguen en Catálogo.
- Tienda: cintas verdes "🎁 promo" en la portada, campo "¿Tienes un código?" si hay códigos, y descuento en los totales.
- `npm test` → 24/24. Las zonas y adicionales de ejemplo siguen ahí: cambiarlos por los reales en 🌐 Tienda online.
- **Tienda online completa (Fases 1–6).**

## Domiciliarios — ✅ (25 nov 2026)
- Migración **015** (aplicada): rol **Domiciliario**; `pedidos_online.domiciliario_id` y `tomado_en`;
  `domicilio_tomar` (atómico: el primero que toca gana, al otro le dice "Ya lo tomó X"), `domicilio_soltar`,
  `domicilio_avanzar` (Salí solo con el pedido Listo → En camino → Entregado). Avisos: a los domiciliarios cuando Caja
  confirma un domicilio; a Caja cuando alguien lo toma y cuando lo entrega ("Trae el efectivo: $X").
- Pantalla **Domicilios** (rol domiciliario): "Disponibles" con pito y botón grande **🙋 Yo lo llevo** (solo los confirmados
  por Caja), "Mis domicilios" con dirección, 🗺️ Mapa, 📞 Llamar, 💬 WhatsApp, productos, cuánto cobrar y vueltas,
  🛵 Salí / ✓ Entregado / Soltar; al final, entregados hoy y efectivo para entregar en Caja.
- Caja sigue cobrando con "Confirmar cobro" (el domiciliario le entrega el efectivo).
- Para usarlo: Administración → Equipo → ＋ Nuevo integrante con rol Domiciliario. `npm test` → 25/25.

## Avisos al celular bloqueado (Web Push) — ✅ configurado (25 nov 2026)
- Migración **016** (aplicada): `push_suscripciones`, `push_guardar`, `config_app.url_avisar`, disparador en `notificaciones`
  que llama (pg_net) a la Edge Function **avisar** solo si hay celulares suscritos a ese rol y sede.
- Edge Function `supabase/functions/avisar` (subida; "Verify JWT" apagado por el dueño: solo reenvía notificaciones reales
  de menos de 5 min). Llaves VAPID: privada y pública en Supabase → Secrets; pública en Vercel como `VITE_VAPID_PUBLIC`.
  Copia local en `llaves-avisos.txt` (ignorado por git).
- App: `public/sw.js` (aviso con vibración, queda en pantalla), `manifest.webmanifest`, botón **🔔 Activar avisos** en
  la pantalla del domiciliario. Funciona desde Chrome (Android) o la app agregada a inicio (iPhone); no dentro de la APK.
- Verificado: la función responde 200 con las llaves; la página publicada trae la llave pública. Falta la prueba en un
  celular real con un domiciliario. `npm test` → 26/26.

## Tienda: rediseño limpio tipo app de domicilios — ✅ (25 nov 2026)
- Barra blanca: logo en placa negra, "Pides en [sede] ▾", botón 📦 Mi pedido (punto rojo si hay uno activo).
- Fila de estado: ● Abierto/Cerrado, horario, "Domicilio desde $X", "Recoger gratis", mínimo.
- Portada giratoria dentro de una tarjeta oscura redondeada (más compacta); promociones como tarjetas verdes deslizables.
- Buscador + categorías fijos arriba; tocar una categoría baja hasta ella y se marca sola al ir bajando.
- "⭐ Los favoritos" en carrusel; menú en filas (texto a la izquierda, foto a la derecha con ＋ que muestra cuántos llevas);
  2 columnas en tablet y 3 en computador. Pantalla de sede y pie en claro; barra del carrito negra.
- Probado en 375 px y 1280 px: sin desbordes, buscador ("hambur" → Hamburguesa), categorías y agregar al carrito.

## Tienda: diseño tipo app de pizzería (según referencia del dueño) — ✅ (25 nov 2026)
- Se tomó solo la estructura de la referencia (sin marca ajena ni calificaciones inventadas), en blanco · negro · mostaza:
  cabecera con 📍 sede, saludo + logo, 📦 seguimiento y 🛍️ bolsa con contador; buscador con chip Abierto/Cerrado;
  portada negra con "¡MÁS SABOR! MÁS QUESO." y la rueda giratoria (en computador, texto a la izquierda y rueda a la derecha);
  categorías en círculos; "Los más pedidos" en tarjetas deslizables con sello; banner amarillo con la mejor promoción;
  menú en tarjetas (2 columnas celular, 3 tablet, 4 computador) con ＋ mostaza que muestra cuántos llevas;
  franja de confianza (domicilio desde, recién hecha, promociones, pago fácil); barra de abajo Inicio · Menú · 🍕 Pedir
  (muestra el total) · Promos · Mi pedido.
- Probado en 375 px y 1280 px: sin desbordes; Pedir lleva al menú, agregar suma en la bolsa y en el botón, Pedir abre el carrito.

## Tienda: ideas de otras pizzerías (Jeno's, Papa John's, Domino's) — ✅ (25 nov 2026)
- Migración **017** (aplicada): `combos` + `combo_items` (precio especial; el servidor abre el combo en sus productos y pone
  el descuento en el más caro, cada uno va a su cocina e inventario; si un producto no se vende en línea el combo se esconde),
  `zonas_domicilio.minutos_min/max`, `tienda_ajustes` con WhatsApp, Instagram, Facebook, TikTok y banner de temporada;
  `tienda_info` devuelve todo eso.
- Tienda: sección 🎉 Combos ("AHORRAS $X", precio normal tachado), banner de temporada, "Llega en 30–45 min",
  búsquedas sugeridas al tocar el buscador, pie con redes y seguir pedido, botón flotante de WhatsApp.
- Administración → 🌐 Tienda online: combos (armar, ver ahorro, pausar, cambiar precio), tiempo por zona, redes y banner.
- Catálogo: la descripción sugiere escribir los ingredientes.
- Probado: `npm test` 27/27 (incluye combos) y en la base real con transacción deshecha (combo $10.000 vs $11.000).
- Hallazgo: la tienda muestra productos aunque no haya stock (ej. Personales Hawaiana = 0) y el error sale recién al
  confirmar ("No alcanza"). Pendiente: marcar "Agotado" en la tienda.

## Tienda: "Agotado" según el inventario — ✅ (25 nov 2026)
- Migración **018** (aplicada): `tienda_catalogo` devuelve `disponibles` (cuántas se pueden pedir según porciones libres
  de la receta; solo pizzas del horno, que son las que reservan al pedir; null = sin límite).
- Tienda: sello gris AGOTADO y "Vuelve pronto", no se puede abrir ni agregar; en la pizza, el tamaño agotado sale
  deshabilitado y se escoge solo el que hay; la cantidad no pasa de lo disponible; la portada solo muestra lo que hay;
  combos con un producto agotado salen agotados; si algo del carrito se agota, se quita con aviso.
- Real hoy (Sede Principal): Hawaiana y Mexicana agotadas (porción y personal), Pepperoni personal agotada.
  Era la causa de "la tienda no toma pedidos". `npm test` → 28/28.

## Tienda: "La pizza que se arma" (idea tomada de una tienda tipo videojuego) — ✅ (25 nov 2026)
- `app/src/tienda/Caja.tsx`: caja de Max Pizza (tapa negra con logo) que se llena con lo que hay en el carrito: las pizzas
  caen adentro (1 grande, 2 lado a lado, hasta 4 y "+N"), bebidas y comidas rápidas se apilan al lado.
- Niveles según el valor: 🍕 Antojado · 🔥 Hambre seria ($40.000) · 👑 Rey de la pizza ($60.000, sale corona) ·
  🎉 Fiesta Max ($90.000). Barra de avance, "Te faltan $X para…", salto + confeti al subir de nivel.
- Aviso al agregar con personalidad ("¡Esa Hawaiana va a quedar brutal! 🍍 Te faltan $8.000 para 👑 Rey de la pizza").
- Va debajo de la portada (tocarla abre el pedido) y en pequeño dentro del carrito. Respeta "reducir movimiento".
- Probado en 375 px: 0 → Antojado → Hambre seria → Rey → Fiesta Max, sin desbordes.
- Ideas pendientes: premio real por nivel (domicilio gratis / gaseosa de regalo, calculado en el servidor) y música opcional.

## Max Pizza Experience 2.0 · Etapa 1 (tarjetas premium y velocidad) — ✅ (25 nov 2026)
- Auditoría entregada antes de programar: 0/16 productos con foto o descripción en ambas sedes, 5 pizzas agotadas en
  Sede Principal, sin portada/combos/promos/WhatsApp configurados; la tienda bajaba toda la app del equipo (≈495 KB).
- `main.tsx` carga por separado la tienda (/pedir) y la app del equipo: el cliente baja ≈296 KB (≈40 % menos).
  `App.tsx` ahora es solo la app interna.
- `tienda/Tarjeta.tsx` (memo): foto protagonista en fondo negro con línea dorada, etiquetas SOLO reales
  (★ Favorita de la casa = marcada en portada · ¡Quedan N! = inventario ≤ 3 · También en combo · Agotado),
  tamaños y "con adicionales", botón "＋ Agregar", número de unidades en el pedido; se abre con Enter/espacio.
- Catálogo: las fotos se achican antes de subir (máx. 900 px, WebP, caché 1 año). Imágenes con lazy + decoding async.
- Corregido: las tarjetas se re-creaban en cada render (componente definido dentro de otro).
- Probado: 375 px (2 columnas, 168×290) y 1280 px (4 columnas), teclado, agregar al carrito, app del equipo abre. 28/28.

## Max Pizza Experience 2.0 · Etapa 2 (MAX, el pizzero) — ✅ (25 nov 2026)
- `app/src/tienda/Max.tsx`: personaje original dibujado en código (SVG + CSS), sin imágenes: uniforme negro con botones y
  pañoleta dorada, gorro de chef con banda "MAX PIZZA", bigote. Parpadea y respira solo.
- Estados conectados al carrito real (`estadoMax`): bienvenida (1.ª vez de la visita) · vacío · 1 producto (pulgar arriba) ·
  2 (pala con pizza) · 3–4 (pala + cabeceo) · 5 o más (gafas de sol, baila, brazos arriba) · confirmado (ojos felices,
  caja humeante, salta). Al agregar salta; al quitar pone cara triste. Mensaje en burbuja que se esconde a los 5 s.
- Flotante abajo a la izquierda, sobre la barra del carrito; NO tapa botones (verificado con elementFromPoint);
  se esconde con "–" o doble toque, y se oculta mientras el cliente arma un producto o ve su pedido.
  Al confirmar, MAX grande celebrando en la pantalla de "¡Recibimos tu pedido!".
- Rive no se usó: requiere diseñar el personaje en su editor; la lógica de estados queda lista para cambiar el dibujo.
- Accesible: botón con nombre, burbuja aria-live, sin animación con "reducir movimiento". 28/28.

## Max Pizza Experience 2.0 · Etapa 3 (carrito gamificado) — ✅ (25 nov 2026)
- `app/src/tienda/efectos.ts`: el producto VUELA desde su foto (clon de la imagen) en arco hasta el botón 🍕 Pedir
  (o la bolsa); al llegar, el botón y el contador saltan. Confeti en pantalla completa para combos y pedido confirmado.
  Todo con pointer-events: none y apagado con "reducir movimiento".
- Carrito: al quitar, la línea se desliza y desvanece; al cambiar cantidad, el número salta.
- "¡Armaste el combo X!": si los productos sueltos (sin adicionales ni notas) completan un combo real más barato,
  aparece la tarjeta con el ahorro real y "Cambiar al combo" (cambia las líneas por el combo + confeti).
- MAX sigue reaccionando (etapa 2). Probado en 375 px: vuelo 350→728 px y se limpia, quitar animado, combo armado
  (1 porción no, 2 sí, con nota no) con datos de prueba en el navegador. 28/28.

## Max Pizza Experience 2.0 · Etapa 4 (recomendaciones) — ✅ (25 nov 2026)
- `app/src/tienda/Recomendaciones.tsx`: reglas claras SOLO con productos/combos reales y sus precios del sistema
  (sin descuentos inventados): hay comida y no bebida → 2 bebidas más baratas · hay pizza y no acompañante → papas/
  salchipapa · combo con ahorro real (normal > precio) que no esté en el carrito. Nunca sugiere agotados ni lo que ya lleva.
- Al agregar comida sale "¡Tu pizza ya está lista para acompañarse!" (o "¡Completa tu pedido!") con hasta 3 sugerencias;
  se cierra sola a los 10 s, con ✕, o al agregar una bebida; MAX se esconde mientras está.
- Un toque agrega directo si el producto tiene un solo tamaño y no tiene adicionales (si no, abre su ventana); también vuela.
- Carrito: "Completa tu pedido" ("Agrega una gaseosa y completa tu pedido 🥤" cuando falta bebida).
- Probado: Pepperoni → sugiere Agua $3.000, Gaseosa $4.000, Salchipapa $14.000; Agua con un toque → total $10.000; el
  carrito sugiere Salchipapa. 28/28.

## Max Pizza Experience 2.0 · Etapa 5 (música y sonidos) — ✅ (25 nov 2026)
- `app/src/tienda/sonido.ts`: música instrumental ORIGINAL generada en el navegador (Web Audio, sin archivos ni canciones
  de terceros): progresión Do maj7 · La m7 · Re m7 · Sol 7 a 84 bpm, colchón suave + bajo + punteo tipo mandolina, eco suave.
  Efectos: agregar (dos notas hacia arriba), quitar (hacia abajo), subir de nivel (arpegio), confirmar (fanfarria).
- Nunca suena sin interacción: la música arranca APAGADA; si el cliente la deja activada, vuelve a sonar solo después de su
  primer toque en la siguiente visita. Se pausa al cambiar de pestaña. Preferencias en el teléfono.
- `ControlSonido.tsx`: botón 🔈/🎵 (con ondas animadas) en la barra de arriba → panel con Música, Sonidos y Volumen.
- Conectado: vuelo al carrito = "agregar", quitar línea = "quitar", subir de nivel en la caja = "nivel", pedido confirmado =
  "confirmar". Probado en 375 px (estado, panel dentro de la pantalla, volumen guardado). Falta oírlo en un celular real. 28/28.

## Música propia del dueño + ícono de pizza con audífonos — ✅ (25 nov 2026)
- Migración **019** (aplicada): `tienda_ajustes.musica_url` y `musica_nombre`; `tienda_info` los devuelve.
- Administración → 🌐 Tienda online → **🍕🎧 Música de la tienda**: subir canción (audio, máx. 15 MB, bucket público
  `productos/musica/`, solo admin), escucharla ahí mismo, cambiarla o "Volver a la música original". Aviso sobre derechos
  de autor (solo música propia, con licencia comercial o libre de derechos).
- Tienda: si la sede tiene canción, la música suena con esa (en bucle, mismo volumen y botón); si no, la original generada.
  Sigue sin sonar sola. El panel dice "Sonando: [nombre]".
- Ícono nuevo: porción de pizza con carita y audífonos (SVG propio); al sonar, los audífonos se ponen dorados, laten y
  salen notas ♪. Probado con un audio de prueba en el navegador. 28/28.

## Música prendida de entrada — ✅ (25 nov 2026, pedido del dueño)
- `sonido.ts`: la música viene PRENDIDA por defecto. Se intenta sonar apenas carga /pedir (algunos navegadores lo
  permiten); si el navegador lo bloquea (celulares, Safari), arranca sola en el PRIMER toque en cualquier parte
  (pointerup/touchend/click/keydown). Quien no la quiera la apaga con la pizza con audífonos y queda guardado.
- Probado: en el navegador de pruebas sonó al cargar; quitar → se apaga y se guarda `musica:false`. 28/28.

## Música que suena al entrar: pantalla de bienvenida — ✅ (25 nov 2026)
- El dueño reportó que al entrar no sonaba: los navegadores (sobre todo celulares) bloquean el sonido hasta un toque.
- `tienda/Bienvenida.tsx`: pantalla negra con luces doradas, logo, MAX saludando y "¡Bienvenido a Max Pizza!" con
  **Entrar con música** (ese toque deja sonar la música) o "Entrar sin música". Sale una vez por visita, solo si la música
  está prendida y no pudo sonar sola; `/pedir?bienvenida` la muestra siempre para revisarla.
- iPhone: `navigator.audioSession.type = 'playback'` para que suene aunque el celular esté en silencio (Safari 16.4+).
- El primer toque dentro de la bienvenida no arranca la música (decide el botón). Probado: con música → suena y se
  guarda; sin música → silencio y se guarda. 28/28.
- (25 nov 2026) Bienvenida sin pregunta, por pedido del dueño: un solo botón "¡Entrar!" y tocar en cualquier parte también
  entra; siempre prende la música. Quien no la quiera la apaga con la pizza con audífonos.

## APK que se actualiza sola — ✅ (26 nov 2026)
- `app/capacitor.config.json`: `server.url = https://max-pizza-roan.vercel.app` → la APK abre la versión publicada;
  cada `git push` llega a todos los celulares sin reinstalar. `errorPath: sin-internet.html` (pantalla negra con logo,
  "Intentar de nuevo" y reintento automático al volver la conexión).
- `android/app/build.gradle`: versionCode = número de armado de GitHub (la nueva APK se instala como actualización).
- Hay que instalar esta APK UNA última vez; desde ahí no más reinstalaciones (salvo cambios nativos: permisos, ícono,
  plugins). Si algún día cambia la dirección de Vercel, hay que cambiarla aquí y sacar otra APK.
- Verificado: `npx cap sync android` genera la configuración con la URL y copia sin-internet.html. El armado real lo hace GitHub.

## "Atrás" que no saca de la app + botón de atrás en forma de pizza — ✅ (26 nov 2026)
- `app/src/lib/atras.ts`: cada cosa abierta deja una "capa" en el historial (`useCapa`). El botón atrás del celular /
  navegador cierra la de arriba: ventanas (`Ventana`), secciones de Administración (vuelve a Inicio), área de trabajo
  (vuelve a "¿Dónde trabajas hoy?" si la persona tiene varias) y en la tienda: producto, carrito, seguimiento, cambiar sede.
  Cerrar con la X limpia su paso del historial (no deja atrás "sucios").
- La APK (Capacitor) ya va hacia atrás en el historial de la página cuando hay a dónde, así que NO hay que reinstalarla.
- `componentes/BotonAtras.tsx`: porción de pizza con flecha + "Atrás", en la barra de arriba al lado del logo (no tapa
  botones), solo cuando hay a dónde volver. Sirve también en iPhone.
- Probado en la tienda: atrás cierra el producto sin salir de /pedir, la X deja el historial limpio, el botón de pizza
  aparece con algo abierto, lo cierra y se esconde. La app del equipo no se probó con sesión (requiere cuenta). 28/28.

## Tienda "estilo Giancarlo": el chef que se viste según lo que pides — ✅ (26 nov 2026)
- No llegaron `docs/max-pizza-prototipo.html` ni las imágenes `app/public/max/*.webp`; por decisión del dueño se usó la foto
  del chat: se recortaron los dos chefs, se quitó el fondo negro (relleno desde los bordes; umbral más bajo para el traje
  negro) y la espátula. Resultado: `app/public/max/chef-amarillo.webp` y `chef-negro.webp`, 550×1134, ~75 KB, misma pose.
  Mano levantada medida en x 85,9 %, y 32,5 % (no 88,9/29,8 como decía el pedido, porque las imágenes son otras).
  Queda un trocito del mango de madera bajo el puño (parece el mango de la pala). El hueco entre brazo y cuerpo conserva
  algo de sombra oscura (no se puede separar del fondo en el traje negro).
- `tienda/Chef.tsx`: dos imágenes superpuestas con cruce de opacidad 0,45 s y destello al cambiar de traje; pala de madera
  SVG anclada en la mano (rotada 14° para no tapar la cara, verificado), con el ÚLTIMO producto (foto o dibujo) y círculo
  rojo con las unidades; corona SVG (left 21 %, top −7 %, 32 %); resplandor y piso del color del nivel; llamas y baile en
  Fiesta; burbuja con frase por producto (3 s); brinca al agregar, se hunde y dice algo triste al quitar.
- Niveles por CANTIDAD: 0–1 Antojado (amarillo) · 2–3 Chef de gala (negro) · 4–5 Rey de la pizza (+ corona) ·
  6+ Fiesta Max (+ baile y llamas). Al subir: aviso "¡Subiste al nivel X: nombre!" + confeti.
- `tienda/Escenario.tsx`: escenario negro arriba (chef fijo a la izquierda ≈47 %, categorías a la derecha con unidades en el
  carrito; tocar una abre la hoja con sus productos), `BarraNivel` fija abajo ("Entre más pidas, mejor se viste · Te faltan
  N productos…", progreso con 3 puntos, "Pedir · $total") que reemplaza la barra del carrito y la navegación de abajo,
  `PestanaPromos` lateral con combos y promociones reales (solo aparece si hay alguno). En computador: chef ≤ 420 px y
  categorías en 2–4 columnas. Estilos en `tienda/chef.css`.
- `efectos.ts`: el producto vuela a la pala si se ve en pantalla (si no, al botón Pedir de la barra). `Pedido.tsx`: al
  confirmar, "¡Llegó tu plato!" con plato humeante y los productos encima (se guardan antes de vaciar el carrito), confeti y
  el código de seguimiento de siempre; se quitó la caja vieja (sus niveles eran por plata). `Bienvenida.tsx` usa el chef.
- Sin cambios de carrito, precios, base de datos ni envío. `Max.tsx` y `Caja.tsx` quedaron sin uso (no entran al build).
- Probado: 375 px y 1280 px sin desbordes; agregar 1→7 (amarillo → negro → corona → fiesta) y quitar 7→0 de vuelta a
  Antojado; vuelo a la pala; pala dentro del escenario y lejos de la cara; panel de combos con datos de prueba. 28/28.
- No probado: la pantalla "¡Llegó tu plato!" con un pedido real (crearía un pedido de verdad).
- (26 nov 2026) Por pedido del dueño: se QUITÓ la corona (el nivel Rey de la pizza se distingue por el brillo dorado) y el
  chef se llama **Don Iván** (`NOMBRE_CHEF` en Chef.tsx): sale en el letrero del escenario (arriba a la izquierda, sin
  chocar con la pala en 375 y 1280 px) y en la bienvenida ("Don Iván ya prendió el horno 🔥").

## Tienda: barra de arriba según el diseño del dueño — ✅ (26 nov 2026)
- `tienda/Encabezado.tsx` + `encabezado.css`: fondo negro, "Max Pizza" en blanco (Montserrat 900 itálica), rayitas doradas
  y tres botones con íconos amarillos propios en SVG: 🏠 casa → **[nombre de la sede]** (cambiar sede), 🛵 mapa con pin y
  domiciliario en moto → **Seguir mi Domicilio** (punto rojo si hay un pedido reciente), 🛒 carrito → **Mi Carrito** con
  el número de productos. En computador: marca 34 px e íconos 46 px.
- El botón de música (pizza con audífonos) pasó a la esquina superior derecha del escenario de Don Iván (el título le deja
  espacio). El chef fijo se ajustó a la nueva altura de la barra.
- Probado: 375 px y 1280 px sin desbordes; Sede abre el cambio de sede y atrás lo cierra. 28/28.
- (26 nov 2026) Barra de arriba según la segunda imagen del dueño, conservando los íconos amarillos: el buscador pasó
  DENTRO de la barra negra (oscuro, letras blancas, borde dorado al escribir) con el chip "● Abierto" verde al lado;
  en computador todo en una fila (gorro de chef + "Max **Pizza**" en amarillo · íconos · buscador · Abierto) y en celular el
  buscador va en un segundo renglón de la misma barra. Tarjetas de categorías con flechita amarilla ›. Probado 375/1280 px. 28/28.

## Ventanas que no se cortan en iPhone + botón "‹ Atrás" — ✅ (26 nov 2026)
- El dueño mostró en iPhone (Safari) la ventana "Sigue tu pedido" cortada arriba (título y ✕ tapados): las ventanas usaban
  `100vh`/`92vh`, que en Safari incluye lo que tapa su barra. `tienda/ventanas.css` usa `dvh` (alto visible real) con
  respaldo en `vh`, y respeta la zona segura de arriba.
- `tienda/BarraHoja.tsx`: barra fija arriba de cada ventana (producto, categoría, combos y promos, pedido, seguimiento)
  con la rayita de "agarre" y un botón **‹ Atrás** en píldora (versión oscura sobre la foto del producto). Reemplaza la ✕.
  En el pedido, Atrás desde "Tus datos" vuelve al carrito; desde el carrito cierra.
- Probado en 390×660 (iPhone con barra de Safari): todas las ventanas caben de 12 a 660 px y el Atrás queda visible. 28/28.

## Rapidez de la tienda — ✅ (26 nov 2026)
- Medido antes en la tienda publicada: todo iba en fila (HTML → archivo principal 145 KB → recién ahí el código de la
  tienda → recién ahí el menú y la foto del chef): el menú se pedía a los ~8,5 s en esa conexión.
- `app/pedir.html` + `src/pedir.tsx`: la tienda tiene su propia página de entrada (Vite con dos entradas en
  `vite.config.ts`; Vercel reescribe /pedir → /pedir.html). El HTML trae `modulepreload` de todo su código y CSS,
  `preconnect` a Supabase y a Google Fonts, `preload` de chef-amarillo.webp y una pantalla negra "Calentando el horno…"
  mientras carga (sin parpadeo blanco). El traje negro se pide aparte (prefetch).
- Letras: el `@import` de Google Fonts salió del CSS (iba en cadena) y pasó a `<link>` en el `<head>` de las dos páginas.
- Logo: `public/logo.png` 564 KB → `public/logo.webp` 9 KB (277×240) en `Logo.tsx` y en `sin-internet.html` (también
  acelera la app del equipo).
- `vercel.json`: caché de 1 año (immutable) para /assets/* y de 30 días para /max/*, logo e íconos.
- Probado con la versión armada (`vite preview`, nuevo "max-pizza-armada" en .claude/launch.json): todos los recursos
  arrancan a la vez (~13 ms) y la app del equipo abre normal. Falta medir en la página publicada después del push. 28/28.
- Medido en la página publicada (26 nov 2026): el menú se pide a los 0,35 s (antes ~8,5 s) y la primera pintura sale a
  los 0,2–0,3 s. Segunda visita: código y foto del chef salen de la caché del celular (0 KB) y el menú llega en 0,4 s.
  La PRIMERA consulta tras un rato sin uso tardó ~7 s en responder Supabase (se "despierta"); las siguientes, 0,2 s.

## Botón "APP" para instalar la tienda — ✅ (26 nov 2026, idea tomada de la tienda de Giancarlo)
- `tienda/InstalarApp.tsx`: botón dorado brillante "📲 APP" al lado del buscador (no sale si ya está abierta como app o en
  la APK) → ventana "LA APP DE MAX PIZZA" con el ícono: iPhone = 3 pasos (Compartir → Agregar a inicio → Agregar);
  Android = botón "Instalar la app" directo si Chrome lo ofrece (`beforeinstallprompt`), si no los pasos del menú ⋮;
  computador = ícono Instalar de Chrome/Edge. Atrás la cierra. Estilos al final de `encabezado.css`.
- `public/tienda.webmanifest` (id /pedir, abre en /pedir?origen=app, fondo negro, íconos 192/512 + maskable) enlazado en
  `pedir.html` con las metas de iPhone (título "Max Pizza", barra negra). `src/pedir.tsx` registra `/sw.js` (Chrome lo
  pide para ofrecer "Instalar").
- Probado: 375 px sin desbordes (buscador cede espacio), ventana Android e iPhone (simulado), cabe en pantalla. 28/28.
- (26 nov 2026) El dueño instaló en iPhone y se abría la app del EQUIPO. Arreglos: `tienda.webmanifest` con `scope: /pedir`
  (app separada de la del equipo; `manifest.webmanifest` del equipo con id "/" y nombre "Max Pizza · Equipo");
  salvavidas en `src/main.tsx`: si se abre la app instalada en "/" sin sesión de trabajador y ya se usó la tienda → va a
  /pedir (los trabajadores entran con su sesión o con "/?equipo=1", que es el enlace del pie de la tienda); detección de
  iPhone también por `navigator.platform`. Hay que BORRAR el ícono viejo del iPhone y volver a agregarlo desde /pedir.
- (26 nov 2026) Ícono de la app de la tienda: logo de Max Pizza (fundido con el fondo) + moto de domicilio amarilla con
  domiciliario, caja "MAX" y líneas de velocidad, sobre negro con brillo dorado. Archivos `public/icono-tienda-192.png`,
  `icono-tienda-512.png`, `icono-tienda-maskable-512.png` (con margen para Android) y `apple-touch-icon-tienda.png`
  (180, iPhone); usados en `tienda.webmanifest`, `pedir.html` y la ventana "APP". El ícono de la app del equipo no cambia.
  En el iPhone hay que borrar y volver a agregar el ícono para ver el nuevo.

## 2026-11-26 · Actualización V2 · Fase A (operación)
Plan V2 por fases: A operación · B Administrador CEO · C resumen de caja · D notificaciones · E stock bajo · F compras · G gráficas/tortas.
- **Caja "repetía el pedido anterior" y "no enviaba"**: el borrador se guardaba en el celular DENTRO de React; al cerrarse la ventana justo después de enviar, el borrador vacío nunca se guardaba. Al volver a abrir salía el pedido viejo con su mismo `operacion_id`, y el servidor (idempotente) lo daba por "ya hecho" sin crear nada nuevo. Arreglado en `useGuardado` (guarda al instante). Además, al abrir, si el borrador tiene productos se pregunta `consultar_operacion`: si ya se envió, arranca vacío.
- Doble toque en Enviar/Cobrar bloqueado (también en Venta rápida). Aviso verde "✓ Pedido de la mesa 02 enviado a preparación".
- Login: ojito para mostrar/ocultar la clave.
- Sedes: cada quien ve solo sus sedes asignadas. Con una sola sede entra directo y no se le pregunta. Con varias hay una barra de cambio rápido de sede y, en Insumos, Tortas, Armado y Rápidas, la vista "Todas mis sedes" (cada sede por separado; para registrar se entra a la sede). El servidor ya valida la sede (RLS `puede_ver_sede`/`tiene_rol`).
- Pendiente de probar con usuario real: flujo completo de Caja en el computador (no inicio sesión con cuentas en la base real).

## 2026-11-26 · V2 · Fase B · Administrador CEO
- Migración `20261126000020_admin_ceo.sql`: rol `ceo` (ve y maneja todas las sedes, crea/renombra/activa sedes, único que nombra administradores). `admin` ahora es administrador SOLO de sus sedes (`es_admin_de`). `tiene_rol`/`puede_ver_sede` ya no abren todo al admin. Todos los admins que existían quedaron como CEO (el dueño luego ajusta).
- Servidor: un admin no puede darse acceso a otra sede ni nombrar admins (RLS en `accesos_sede` + `admin_crear_usuario`); solo maneja personal de sus sedes (`puede_manejar`); mesas, compras, tareas, precios, ajustes de stock y mínimos se validan por sede; siempre queda al menos un CEO activo. `ceo_administradores()` lista quién tiene permisos.
- Pantallas: el CEO entra directo a "Administrador CEO" con "Todas las sedes"; un admin ve "Todas mis sedes" y solo sus sedes. Equipo: el admin solo ve/da roles de personal en sus sedes; el CEO ve el cuadro "🔑 Permisos de administración". Sedes: crear/renombrar/desactivar solo el CEO.
- Prueba nueva (29/29): CEO vs admin por sede, con RLS real.

## 2026-11-26 · V2 · Fase C · Resumen financiero de Caja (aplicado en Supabase)
- Migración `20261126000021_caja_resumen.sql`: `caja_resumen(sede)` devuelve efectivo (base, ventas, gastos, entradas, salidas, esperado), Nequi y otros medios con detalle, total vendido, cobrado, pendiente y cancelado. `caja_movimiento` registra entradas/salidas de efectivo (idempotente). `cerrar_caja(sede, contado, observación)` guarda contado y diferencia; si no cuadra, exige observación.
- Efectivo esperado = base + cobros en efectivo − gastos en efectivo + entradas − salidas. Nequi nunca suma al efectivo.
- Caja: "💵 Resumen y cierre" con tarjetas Efectivo / Nequi y otros / Totales, y cierre que muestra en vivo "✓ Cuadra / Faltan $X / Sobran $X".
- Prueba nueva (30/30).

## 2026-11-27 · V2 · Fase D · Notificaciones (aplicado en Supabase + función "avisar" publicada)
- Migración `20261126000022_avisos_v2.sql` (ajusta solo pedacitos de funciones existentes con `pg_get_functiondef`):
  - Pizzas personales → nueva estación **Armado**: el armador recibe "🍕 Pizza personal solicitada · Mesa 03 · 2 Personal Hawaiana · Solicitado por Mesero (nombre)", las toma, En preparación, Lista. Ya no salen en "Pizzas por hornear" de Caja.
  - "Lista" avisa SOLO a quien pidió (el mesero que envió, o Caja si lo pidió Caja/online), nunca a quien la marcó.
  - Al celular de Administración solo llega **stock bajo** (al CEO de todas las sedes). `push_destinos(id)` decide a quién, el texto ("MAX PIZZA · …", sede y hora) y qué abre (`/?abrir=comanda:…`, `tarea:…`, `stock`, `domicilios`).
  - Un celular puede suscribirse a varias sedes/roles (admin de varias sedes).
  - Tareas con hora: `tarea_horario` (hora, recordatorio 0/5/10/15/30 min antes u hora personalizada, repetir diaria/semanal). `enviar_recordatorios()` corre cada minuto con **pg_cron** (activo en Supabase, job `max-recordatorios`).
  - Avisos con TTL 1 h (pedido listo) / 24 h (lo demás): si el celular está apagado, le llega al prenderlo.
- App: "Activar avisos" aparece en todas las áreas hasta que se active; el aviso abre directo el pedido (Armado), la tarea (resaltada) o Inventario/Domicilios (Admin). Armado tiene pestaña "🍕 Pedidos". Administración → Tareas: fecha, hora, recordatorio y repetición.
- Prueba nueva (31/31). Falta probar en celulares reales.

## 2026-11-27 · V2 · Fase E · Stock bajo unificado (aplicado en Supabase)
- Ya existía y sigue igual: una sola alerta y una sola tarea por regla; se actualizan con el saldo y se cierran al reponer; funciona para cualquier insumo/producto en cualquier ubicación (producción, nevera, armado, tortas, servicio, bodega).
- Nuevo: `regla_aplicar(sedes[], …)` aplica el mismo mínimo en una, varias o todas mis sedes. Columna `excepcion` ("mínimo propio"): al aplicar a varias sedes no se pisa. Solo en sedes donde se es admin (o CEO).
- Pantalla Stock bajo: "Aplicar en" con chips de sedes + "Todas mis sedes", casilla "Mínimo propio", etiqueta "mínimo propio" en la lista.
- Prueba nueva (32/32).

## 2026-11-27 · V2 · Fase F · Proveedores, compras por WhatsApp, borrar sin perder historia (aplicado en Supabase)
- Migración `20261127000024_compras_v2.sql`: proveedor con contacto, teléfono, categorías, notas y sedes que atiende; por producto: "se compra por" (bloque, paquete) y cuánto trae. `necesidades_compra(sedes[])` sale de las alertas de stock bajo reales (solo lo que se compra afuera), sugiere llegar al doble del mínimo y asigna el proveedor activo que atiende esa sede. `proveedor_eliminar` (con compras → se desactiva y se oculta; sin compras → se borra). `producto_eliminar` (vendido o en un combo → se desactiva; nunca vendido → se borra).
- Administración → Proveedores: "🛒 Qué hay que comprar" con chips de sedes / Todas mis sedes, tabla producto × sede + total por proveedor y "📲 Enviar pedido por WhatsApp" (mensaje editable; abre WhatsApp, no envía solo). Catálogo: botón "Eliminar producto".
- Prueba nueva (33/33).

## 2026-11-27 · V2 · Fase G · Gráficas de consumo y Tortas del día (aplicado en Supabase)
- Migración `20261127000025_analisis_v2.sql`: `analisis_periodo(sedes, desde, hasta, paso)` con usado / comprado (recepciones) / merma y ajustes / producido, por día o mes, sede, área (ubicación), categoría y producto, solo sedes que administra. `analisis_consumo` ya no muestra sedes ajenas. `produccion_tortas_historial` (día/semana/mes/año, sede, persona).
- Análisis: filtros Semana / Mes / Año con ‹ › a períodos anteriores, categoría, área, producto y "medir en kg / L / und" (no se suman unidades distintas). Cifras con variación vs. período anterior, línea de tendencia usado vs. comprado, barras de mayor y menor consumo, dona por categoría, barras por área, comparación entre sedes, variaciones, tabla completa e historial de tortas. Tocar una barra, punto o pedazo muestra el detalle. Gráficas propias en SVG (`componentes/Graficas.tsx`), paleta validada.
- Tortas: "Mi producción de hoy" (monjes recibidos/usados, tortas grandes/pequeñas, cada registro con hora y quién). Sin historiales largos; Administración ve el historial completo.
- Prueba nueva (34/34).

### Pendientes de la actualización V2
- Probar en celulares reales: avisos (pedido listo, personales, stock bajo, recordatorios) y Caja completa en el computador.
- Ver las gráficas con datos reales de varias semanas (hoy hay pocos movimientos).

## 2026-11-27 · V2 · Lo que faltaba (migración 026 — PENDIENTE aplicar en Supabase antes del push)
- Tareas: al EDITAR también hay fecha, hora, recordatorio, repetición, persona y estado (Pendiente / En proceso / Lista).
- Equipo: editar nombre y correo (`admin_editar_usuario`, respeta permisos por sede).
- Administración → 📰 Actividad: cobros, pedidos, tareas, stock bajo, turnos y cambios de Administración de los últimos 3 días, solo de sus sedes (`actividad_reciente`).
- "Todas mis sedes" (Insumos, Tortas, Armado, Rápidas) muestra el inventario de cada sede por separado.
- Avisos: el de stock bajo abre y resalta esa regla; el de pedido listo resalta el pedido en Mesero; campanita 🔔/🔕 arriba con estado y "Probar aviso" (`push_probar`). Fecha y hora en el aviso.
- Comandas: "Pidió X · La tomó Y" (columna `comandas.tomada_por`).
- Stock bajo: se puede escoger qué abre la tarea.
- Prueba nueva (35/35). OJO: el código lee `comandas.tomada_por`; si se publica sin la migración, las comandas no cargan.

## 2026-11-27 · Mejoras: impresión, reporte por WhatsApp y copia de seguridad
- 🖨 Imprimir: cada comanda (botón 🖨) y la cuenta de la mesa en Caja; ticket 80/58 mm con la impresión del sistema (`lib/imprimir.ts`).
- 📲 Al cerrar caja: "Enviar reporte por WhatsApp" (resumen del turno) e "Imprimir reporte".
- 💾 `.github/workflows/copia-seguridad.yml`: copia diaria 3:00 a. m. guardada 90 días en GitHub. **Pendiente: el dueño debe crear el secreto `SUPABASE_DB_URL`.**

## 2026-11-29 · Catálogo profesional
- Pantalla con tarjetas y foto, buscador, filtros (categoría, estación, sede, estado) y contador.
- Botones por tarjeta: Editar, Duplicar, Agotado / Hay otra vez, Eliminar (desactiva si ya tuvo ventas).
- Formulario por secciones A–F con interruptores, quitar foto y vista previa de la tienda por sede.
- Herramientas: cambiar precios de varios productos (%/$/fijo), copiar precios entre sedes, ordenar la tienda, carga masiva por Excel (CSV) con vista previa.
- Migración `027_catalogo_v2`: `productos.orden`, `producto_duplicar`, `precios_masivo`, `precios_copiar`, `productos_ordenar`, `productos_importar`; `tienda_catalogo` se ajusta en su lugar para respetar el orden.
- **Aplicar 027 en Supabase ANTES del push** (el Catálogo lee `productos.orden`).

## 2026-11-29 · Rediseño app interna · Parte 1 (estructura)
- Botón "← Atrás" normal en la barra (se quitó la porción de pizza).
- Barra de arriba con iniciales, nombre y cargo; "Cambiar área" y Salir ordenados.
- Administración con menú lateral agrupado (Hoy, Operación, Inventario, Ventas, Configuración) y selector de sede; en celular, botón "☰ Menú" que abre el menú.
- Arreglo: desde el menú del celular, el "Atrás" funciona a la primera.
- Siguen: Parte 2 (Inicio y Equipo), Parte 3 (demás secciones), Parte 4 (pantallas del equipo).
- **Parte 2 (Inicio y Equipo):** Equipo con resumen (integrantes, activos, en turno, terminaron), pestañas (Integrantes · Turnos de hoy · Administradores), buscador y filtros por cargo y estado, tarjetas con iniciales; cada persona se abre en una ventana por secciones (datos, áreas y sedes, clave, actividad). Inicio con iconos y contador de pendientes.
- **Parte 3 (secciones de Administración):** encabezado igual en las 14 secciones (título + para qué sirve + botón principal), pestañas con el mismo estilo (Tareas, Proveedores, Compras, Inventario), campos, tablas, cifras y botones unificados. Arreglo: ninguna sección se sale de lado (Tienda online en computador, Inventario en celular).
- **Parte 4 (pantallas del equipo):** "¿Dónde trabajas hoy?" con tarjetas por área (icono, nombre, sede); pestañas con el mismo estilo en Comidas rápidas, Armado, Tortas e Insumos; títulos, campos y botones con el mismo aspecto que Administración. Botones grandes para el dedo se mantienen. **Pendiente: revisarlo entrando con una cuenta de equipo (no CEO).**
- Fondo de la app interna cambiado a blanco marfil `#FFFEFB` (variable `--fondo`); la tienda online no cambia.

## 2026-12-01 · Tareas operativas por cargo (migración 028)
- Cargadas según el documento del dueño: CEO (Sede Principal), Caja, Mesero, Comidas rápidas, Armado, Tortas, Insumos. Administración y Domiciliario sin tareas (pendientes de definir).
- Con hora/día → tareas programadas que se repiten solas en cada sede (aperturas antes de 3:30 p. m., cierres 10:00 p. m., martes aseo profundo, baños martes/sábado mesero y jueves/domingo armado, plancha y freidora cada 15 días).
- Sin hora (días de producción, "después de producir") → lista del turno (Tortas, Insumos, registro de ruedas en Armado).
- Nuevo: repetición "cada 15 días". Arreglo: terminar una tarea programada antes de su hora ya no corta la cadena.
- Las 14 plantillas de ejemplo quedaron pausadas (no borradas). Las tareas del CEO salen en el Inicio con su hora.
- Horas que el documento no traía y se pusieron: CEO "inicio de jornada" 3:00 p. m., "durante la operación" 6:00 p. m., martes del CEO 3:00 p. m.; aseo de martes 3:00 p. m. (tarde) y 9:00 a. m. (Tortas/Insumos); baños 10:00 p. m.; "antes de abrir" 3:20 p. m. Se cambian en Tareas.
- **Aplicar 028 en Supabase antes del push.**

## 2026-12-01 · Sin wifi y dividir la cuenta
- **Pedidos sin señal (Mesero):** si no hay internet, el pedido se guarda en el celular (`lib/cola.ts`) y se manda solo al volver la señal; nunca se duplica (mismo `operacion_id`). Franja arriba con lo que espera señal; si la base lo rechaza, se puede reintentar o descartar.
- El catálogo se guarda en el celular para tomar pedidos sin señal; el service worker guarda la app para que abra sin internet.
- **Dividir la cuenta por productos (Caja):** cada persona escoge lo suyo y paga eso (pago parcial normal); lo pagado por persona se recuerda en ese dispositivo. Imprime la parte de cada uno.
- Sin cambios en la base. **Falta probarlo con una cuenta de Mesero y una de Caja.**
- Pendientes: avisos con celular bloqueado en la APK (Firebase, con la cuenta de Google de Max Pizza) e impresora automática (no hay impresora todavía).

## 2026-12-02 · Avisos en la APK con Firebase
- Proyecto Firebase **max-pizza-f8678** (cuenta Google de Max Pizza), app Android `com.maxpizza.app`; `app/android/app/google-services.json` (config pública, no es secreta).
- APK: `@capacitor/push-notifications`, canal "avisos" con sonido/vibración; el celular se guarda como `fcm:<token>` (`lib/avisosApk.ts`). Tocar el aviso abre lo exacto.
- Función `avisar`: manda por Firebase a los `fcm:` (secreto **FIREBASE_SERVICE_ACCOUNT** = JSON de la cuenta de servicio) y por Web Push a los de Chrome.
- Migración 029: `push_guardar` acepta `fcm:`. Pasos: aplicar 029 → desplegar `avisar` → el dueño guarda el secreto → push → instalar la APK nueva.

## 2026-12-06 · Armado coge las tortas de Producción de tortas (migración 030)
- Armado ve arriba dos tarjetas grandes: tortas grandes y pequeñas disponibles en Producción de tortas, con color (verde normal · amarillo en el mínimo de Stock bajo · rojo agotadas) y "Tú tienes" (las que ya cogió).
- Botón "⬇ Coger tortas de Producción": tipo + cantidad (− / +) → usa `trasladar` Tortas → Armado (queda el movimiento con quién y cuándo).
- `registrar_armado` ahora gasta las tortas de Armado (antes de Tortas): cada torta se descuenta una sola vez.
- **Al publicar, Armado arranca con 0 tortas propias: debe coger tortas antes de registrar ruedas.** Aplicar 030 y hacer push seguidos.

## 2026-12-06 · Sin luz / sin internet: todo revisado + comandas de papel (migración 031)
- Arreglo: sin internet la pantalla de Mesas salía vacía → ahora usa la última lista guardada (con aviso).
- Cola sin señal: renueva la sesión antes de mandar; si un pedido lleva más de 5 min sin llegar, primero revisa si ya había llegado (`consultar_operacion`) y si no, el mesero decide "mandarlo a cocina" o "se hizo en papel". Nunca se duplica.
- Caja → "📝 Comandas de papel": n.º de talonario, día y hora, mesa/mostrador/llevar, productos, pago; revisar → registrar. Registra la venta, descuenta inventario y cobro; no va a cocina ni avisa; no deja repetir el mismo n.º del mismo día; registra aunque el sistema dijera que no alcanzaba o estaba agotado.
- `registrar_comanda_papel`, `comandas_papel`; "modo papel" solo dentro de esa operación (`exigir_disponible`, `crear_envio`, `notificar`, `trg_comanda_armado`).
- `docs/PLAN-CONTINGENCIA.md` para imprimir (niveles 1, 2, 3 y cómo pasar las comandas).
- Aplicar 031 antes del push. Falta revisarlo en pantalla con cuentas de Mesero y Caja.

## 2026-12-06 · Rendimiento del catálogo (migración 032)
- Análisis ahora tiene dos pestañas: **📈 Rendimiento del catálogo** (nueva) y **📦 Consumo de insumos** (la de antes).
- Ventas reales (`rendimiento_catalogo`): unidades e ingresos por período, sede, canal ("mercado" = mesa · mostrador · para llevar · tienda online), categoría y producto. No cuenta cancelados ni online anulados; comandas de papel sí.
- Filtros: día, semana, mes, año, rango; canal, categoría, producto; sede (menú). Cifras, "Lo que dicen los números" (más vende ≠ más ingresa, bajan/suben, categoría líder, baja rotación, diferencias entre sedes), evolución, más/menos vendidos, ingresos y participación, por categoría y canal, comparación de sedes, tabla con ganancia.
- Ganancia (`costo_productos`): receta × precio más bajo de proveedores; si falta un precio dice cuál, no inventa. Menos de 10 unidades: "pocos registros para concluir".
- ✅ 032 aplicada en Supabase y revisada en pantalla (datos reales del año). Publicado con push.

## 2026-12-08 · Sede Central (en el código: CeDe) · migración 033 ✅ aplicada
- **Sede Central** (así se llama en pantalla, no "CeDe"): la Sede Principal produce y abastece a El Refugio. El CEO crea/edita CeDe y vincula o desvincula sedes (desvincular no borra historia).
- **Enviar a sede**: resta del CeDe y suma en la sede en una sola operación (`cede_enviar`, idempotente). Error → **Devolución** registrada (`cede_devolver`, solo una por envío). Nada se borra.
- **Permisos en la base**: admin de sede solo consulta el CeDe de su sede y los consumos de sus sedes; mover/ajustar solo el admin de la sede productora o el CEO; `cedes` y `envios_cede` no se escriben directo.
- Pantalla **Administración → Inventario → Sede Central**: Inventario (niveles bajos, ajustar), Producción, Envíos, Consumos, Movimientos, Historial. Revisada en pantalla con datos reales.
- Pruebas: 43/43 (nueva prueba CeDe cubre los 8 puntos). Producción operativa sin cambios.

## 2026-12-08 · Recetario de preparación · migración 034 ✅ aplicada
- 11 recetas de la casa: Salsas (ajo, verde, rosada, BBQ) y Carnes (pollo desmechado, carne desmechada, aliño, carne molida, res y cerdo, chicharrón, costilla).
- Cada receta tiene una base (ej. 6 kg de carne, 1 jarra) y la app calcula las cantidades para lo que se vaya a preparar.
- Dónde: Producción de insumos → 📖 Recetario (solo ver) · Administración → Inventario → Recetario (crear/editar, queda en historial).
- No descuenta inventario solo: los ingredientes son texto (especias, etc. no están en inventario). Lo usado se sigue registrando en "Registrar producción".
- PENDIENTE catálogo de la carta: faltan precios de pizzas, diferencia de precios entre sedes, precio de cada asado, Lulada y Maracuyada.

## 2026-12-09 · Carta real · migración 035 ✅ aplicada
- 39 productos de la carta (hamburguesas, perros, Salchi Max, picadas, arepas, empaquetados grande/mini, asados, jugos, heladería) con el mismo precio en ambas sedes. Total activos: 45 (con las 6 pizzas).
- Jugos y Salchi Carnes: sabor/carne como opción en la tienda; el mesero lo escribe en la nota.
- Apagados (no borrados): productos de ejemplo y Pepperoni. Apagados sin precio: Lulada, Maracuyada, Porción/Personal Ranchera y Carne.
- Las pruebas usan el catálogo de ejemplo; `nuevaBase({ carta: true })` carga la carta real (prueba propia).
- PENDIENTE: precios de pizzas (y Familiar), Lulada, Maracuyada; recetas de inventario de los productos nuevos (hoy no descuentan insumos).

## 2026-12-09 · El Refugio solo vende pizza · migración 036 ✅ aplicada
- En El Refugio solo quedan las pizzas. Comidas rápidas, jugos y heladería solo en la Sede Principal (que además es la Sede Central que produce).
- Si algún día El Refugio vende comida rápida: ponerle precio en Catálogo para esa sede.

## 2026-12-10 · Centros de producción (Parte 1) · migraciones 037 y 038 ✅ aplicadas
- Centro de Producción Nariño = lugar propio (sedes.tipo = centro) con su inventario (Producción, Tortas, Bodega). No sale en Mesero/Caja/tienda.
- Lo de Producción y Tortas de la Sede Principal pasó al centro ("Apertura del centro"); reglas, equipo de Tortas/Insumos y tareas pendientes también.
- Principal está en el mismo edificio (sede_fisica): Armado/Rápidas cogen directo del centro y queda como despacho recibido.
- Administración: Sedes → pestaña Centros de producción (nombre, ubicación, responsable, sedes que abastece, activo). Varios centros ↔ varias sedes (cede_sedes).
- Copia antes del cambio en el esquema privado `respaldo` (tablas r037_*).
- Pendiente: Parte 2 (despacho con recepción en la sede), Parte 3 (plantillas Abastecer sede), Parte 4 (inventario de sedes nuevas y permisos finos). Hay una sede "sede x" (¿de prueba?).

## 2026-12-10 · Despachos con recepción (Parte 2) · migración 039 ✅ aplicada
- "+ Nuevo despacho": sale del centro y queda 🚚 En camino. El admin de la sede (o CEO) lo recibe en Inicio o Inventario: confirma lo que llegó; si llegó menos, escribe qué pasó y solo entra lo recibido.
- Anular (no llegó): vuelve al centro. Devolver: solo lo ya recibido. Cada paso mueve el inventario una sola vez.
- Pendiente: Parte 3 (plantillas Abastecer sede), Parte 4 (inventario de sedes nuevas y permisos finos).

## 2026-12-10 · Abastecer sede (Parte 3) · migración 040 ✅ aplicada
- Plantillas por sede (plantillas_abasto): el responsable del centro o el CEO las crea/edita; "Abastecer sede" carga una en un despacho, se ajusta y se confirma. Cargar no mueve nada.
- Parte 4 (aplicada, migración 045): Datos de prueba → 🧼 Limpieza general (solo CEO): módulos ventas/caja/turnos/avisos, resumen de cuánto hay, escribir BORRAR, respaldo en respaldo_borrados y resumen final. No toca catálogo, inventario, recetas, sedes, centros, equipo, permisos ni plantillas. Documento de actualización completo. 50 pruebas pasan.

## 2026-12-10 · Sedes nuevas e inventario inicial (Parte 4) · migración 041 ✅ aplicada
- Crear sede (solo CEO): inventario vacío, con los productos de un centro o copiando los de otra sede. Nunca copia cantidades.
- Inventario → "Inventario inicial": cantidades contadas por lugar, con responsable y fecha (movimiento "apertura").
- Equipo: los centros salen con 🏭 y solo con roles Admin, Tortas e Insumos. Un admin normal solo ve las sedes y centros donde lo pongan.
- Reorganización de centros terminada (Partes 1–4). Futuro: sugerir cantidades al abastecer según mínimos.

## Alarma de cocina (11 dic 2026)
- `componentes/AlarmaCocina.tsx` en **Comidas rápidas → Tablet de comandas** y **Armado**: al llegar una comanda nueva
  suena un timbre fuerte cada 3 s + vibración, la pantalla parpadea rojo/mostaza con la mesa en grande y lo pedido, y
  no para hasta tocar **✓ Recibido** (varias comandas se juntan en la misma alarma; si otra persona ya la tomó, deja de avisar).
- Mantiene la pantalla encendida (Wake Lock) mientras esté abierta.
- Si el navegador bloquea el sonido al abrir, sale abajo "🔇 Toca aquí para activar el sonido de pedidos".
- Probado con una página de prueba local (alarma, varias comandas, Recibido). Falta probarlo en la tablet real.

## 2026-12-18 · Actualización de funcionalidades — Parte 1 (aplicada)
- Migración 042 `sabores_armado`: Armado → Elegir sabor saca los sabores del Catálogo (Pizzas activas), con buscador. Sabor nuevo: crea sus porciones/personales y receta solo si el producto no tenía ninguna.
- Caja → Nuevo pedido empieza con PARA LLEVAR / EN MESA (mostrador queda como enlace). Cocina ya mostraba "Para llevar".
- Parte 2 (aplicada, migración 043): Equipo y Sedes con Zona de eliminar (solo CEO). Sin historial se borra (integrante + su usuario; sede + mesas/estaciones/config); con historial se archiva (desactivado, sin accesos) y todo se conserva. Revisión en la base: vinculos(), equipo_/sede_revisar_eliminar, equipo_/sede_eliminar.
- Parte 3 (aplicada, migración 044): Administración → 🧹 Datos de prueba (solo CEO). Ventas y Registros de caja: marcar, revisar qué se borra y borrar todo junto (borrar_prueba). Copia en respaldo_borrados (lote). Inventario no se toca. Al aplicar había 38 ventas y 2 cajas de prueba.
- Pendiente: Parte 4 (Limpieza de datos de prueba con respaldo).

## Corrección · Porción Pollo champiñones salía agotada en Caja — ✅ aplicada en Supabase (22 dic 2026)
- Causa: su receta vigente (v2, guardada el 26 nov) gastaba 10 porciones de Armado por cada porción vendida. Armado y Caja sí usaban el mismo inventario (`porc_pollo`).
- Migración 046: receta v3 con 1 porción (v1 y v2 se conservan) y las reservas de 2 pedidos abiertos pasaron de 30 a 3. Quedó 37 físicas, 3 apartadas, 34 disponibles.
- Prueba nueva: armar 8 → 8 → vender 1 → 7. `npm test`: 51 de 51. En la base real, los dos pedidos abiertos descontaron 2 y 1 (no 20 y 10).
- Migración 047 (aplicada el mismo día, aprobada por el dueño): Personal Hawaiana y Personal Mexicana gastaban 50, y Porción Pepperoni 10; las tres quedaron en 1. No tenían ventas ni reservas con la receta mala. `npm test`: 52 de 52. Todas las recetas vigentes de porciones/personales están en 1.
- Ojo: a las 11:56 a. m. se entregó desde Caja una venta con TODAS las porciones de la Principal (Pollo 34, Hawaiana 37, Mexicana 5, Ranchera 4, Carne 3), que quedaron en 0. Preguntar al dueño si fue prueba.

## Caja · Nuevo pedido por categorías y subcategorías — ✅ hecho en el código (22 dic 2026)
- `componentes/SelectorCaja.tsx` (solo Caja → ＋ Nuevo pedido): categoría → subcategoría → tarjetas, "← volver", buscador sin tildes, sabores y adicionales. Todo sale del catálogo: categoría principal = `categorias.tipo`, subcategoría = `categorias.nombre`. Sin cambios en la base.
- Pedido siempre a la vista (derecha en computador/tableta; botón "Ver pedido" en pantallas angostas), con +/−, ✕ eliminar, notas y total. Se envía con las mismas funciones de antes.
- Probado con la carta y servidor simulado (1280, 1024 y 390 px): mesa y para llevar. Falta verlo con la cuenta real de Caja. Se publica con `git push`.
- Heladería sale dentro de Bebidas porque así está en el catálogo (solo hay 3 grupos: pizza, rapida, bebida).

## Adicionales con precio también en mesa, mostrador y para llevar — ✅ base aplicada (22 dic 2026)
- Migración 048 (aplicada en Supabase): `crear_envio` recibe `opciones: [ids]` por línea, suma el precio desde `producto_opciones` (nunca el que mande la pantalla) y descuenta su ingrediente. Online sigue igual.
- Caja y Mesero usan la misma ventana de sabores/adicionales: el total ya los incluye y la nota no los borra. En Mesero ya no obliga a escoger "Extra queso".
- Pruebas: 53 de 53. Pantallas probadas con servidor simulado; falta una venta real. La app se publica con `git push`: hasta entonces los adicionales de mesa no se cobran.
- Hoy solo tiene precio "Extra queso" ($3.000, 80 g) en las 3 personales. Los que se agreguen en el catálogo salen solos.
- Venta rápida y Comandas de papel no ofrecen adicionales. Si se cancela un producto con adicional, su ingrediente queda como merma (igual que las bebidas).

## Pizzas personales de uno o dos sabores — ✅ base aplicada (22 dic 2026)
- Migración 049 (aplicada en Supabase): producto único "Personal mitad y mitad" (`productos.es_mitades`) + `lineas_pedido.mitad_a/mitad_b`. Los sabores son las personales activas del Catálogo.
- Precio, en el servidor (`mitades_precio`): por sede, el mayor (por defecto) · fijo · por combinación. Se configura en Catálogo → ½ Mitad y mitad, con qué sabores se combinan.
- Inventario: usa primero la combinación ya armada (insumo `pers_mix_…`); si no hay, aparta 1 torta pequeña de Armado + media receta de armado de cada sabor. Se descuenta al empezar la comanda y se suelta al cancelar.
- Caja: al tocar una personal, "¿Cómo desea su pizza?". Armado → Pizzas personales: un sabor o dos. Se lee "Pizza personal – Mitad X / Mitad Y" en pedido, cocina y cuenta.
- El Mesero la pide con la misma ventana (`VentanaPersonal`). No sale en tienda online, combos ni comandas de papel.
- Pruebas 54/54; pantallas revisadas con servidor simulado. Falta: una venta real; hoy Armado tiene 0 tortas pequeñas (sin ellas no deja vender mitades); `receta_armado` de las personales solo tiene queso y salsa de ajo, faltan los ingredientes propios de cada sabor.

## Inventario: organizar varios insumos en una categoría — ✅ base aplicada (22 dic 2026)
- Migración 050 (aplicada en Supabase): tabla `categorias_insumo` (9 categorías) + `insumos.categoria_insumo_id`, y `insumos_organizar(ids, categoria)` solo CEO, con historial.
- `insumos.categoria` NO se cambia: es interna, Compras la usa para no pedir lo que se produce en casa. Análisis y Despachos también siguen agrupando por la interna.
- Pantalla (`OrganizarInsumos.tsx`): Inventario → ＋ Agregar insumo a una ubicación → marcar → Organizar en categoría → Guardar. Con uno solo marcado sale "Poner cantidad" (el ajuste de siempre). El admin de sede sigue viendo solo el ajuste.
- Pruebas 55/55; pantallas revisadas con servidor simulado. Falta: usarla con la cuenta CEO real.
