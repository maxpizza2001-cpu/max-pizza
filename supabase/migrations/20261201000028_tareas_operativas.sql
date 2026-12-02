-- Max Pizza · 028 · Tareas operativas por cargo (documento "Instrucción para cargar las tareas operativas")
--  · Repetición "cada 15 días" (martes alternos).
--  · Arreglo: una tarea que se repite y se termina ANTES de su hora ya no corta la cadena.
--  · Se pausan las 14 tareas de ejemplo del montaje inicial (no se borran).
--  · Tareas con hora y día → tareas programadas que se repiten solas, en cada sede activa (CEO: Sede Principal).
--  · Tareas sin hora fija (días de producción, "después de producir") → lista del turno (salen al tocar "Iniciar turno").
--  · No se crean tareas de inventario: las alertas de stock bajo ya las genera la app.
--  Se puede correr dos veces: no duplica.

-- ───────── Repetición cada 15 días ─────────
alter table tareas drop constraint if exists tareas_repeticion_check;
alter table tareas add constraint tareas_repeticion_check check (repeticion in ('diaria','semanal','quincenal'));

do $m$
declare d text;
begin
  d := pg_get_functiondef('tarea_horario(uuid,timestamptz,int,timestamptz,text)'::regprocedure);
  if position('quincenal' in d) = 0 then
    d := replace(d, $q$p_repeticion in ('diaria','semanal')$q$, $q$p_repeticion in ('diaria','semanal','quincenal')$q$);
    perform exigir(position('quincenal' in d) > 0, 'No se pudo ajustar tarea_horario');
    execute d;
  end if;
end $m$;

-- Cada minuto: avisa las tareas que ya tocan y deja lista la siguiente si se repite.
-- La siguiente se crea aunque la tarea ya esté terminada (antes se cortaba la cadena si la hacían temprano).
create or replace function enviar_recordatorios() returns int
language plpgsql security definer set search_path = public as $$
declare t tareas; n int := 0; v_paso interval;
begin
  for t in select * from tareas where not recordatorio_enviado and recordatorio_en <= now()
           and estado <> 'archivada' for update skip locked loop
    if t.estado in ('pendiente','en_proceso') then
      perform notificar(t.sede_id, t.rol, t.asignada_a, 'recordatorio', '⏰ ' || t.titulo,
        'Programada ' || hora_co(coalesce(t.hora_programada, t.recordatorio_en))
        || ' · Prioridad ' || initcap(t.prioridad) || E'\nTu tarea está programada para este momento.', t.id);
      n := n + 1;
    end if;
    update tareas set recordatorio_enviado = true where id = t.id;
    if t.repeticion is not null then
      v_paso := case t.repeticion when 'diaria' then interval '1 day' when 'quincenal' then interval '14 days' else interval '7 days' end;
      insert into tareas (sede_id, rol, asignada_a, categoria_id, titulo, detalle, prioridad, origen, accion, fecha, creada_por,
                          hora_programada, recordatorio_en, repeticion)
      values (t.sede_id, t.rol, t.asignada_a, t.categoria_id, t.titulo, t.detalle, t.prioridad, 'manual', t.accion,
              ((t.hora_programada + v_paso) at time zone 'America/Bogota')::date, t.creada_por,
              t.hora_programada + v_paso, t.recordatorio_en + v_paso, t.repeticion);
      update tareas set repeticion = null where id = t.id;   -- la cadena sigue en la nueva
    end if;
  end loop;
  return n;
end $$;

-- ───────── Tareas de ejemplo del montaje: se pausan (se pueden volver a activar en Tareas → Plantillas) ─────────
update plantillas_checklist set activa = false
where sede_id is null and activa and (rol, titulo) in (
  ('caja','Registrar base'), ('caja','Revisar sencillo para cambio'), ('caja','Cuadrar caja al cierre'),
  ('mesero','Organizar y limpiar mesas'), ('mesero','Revisar servilletas y salseros'), ('mesero','Recoger fichas de mesa'),
  ('rapidas','Revisar nevera'), ('rapidas','Limpiar plancha y freidora'),
  ('armado','Revisar ingredientes de armado'), ('armado','Limpiar mesa de armado'),
  ('tortas','Recibir y contar monjes'), ('tortas','Limpiar área de tortas'),
  ('insumos','Revisar stock de salsas y carnes'), ('insumos','Limpiar cocina de producción'));

-- ───────── Lista del turno (sin hora fija): sale al tocar "Iniciar turno", en todas las sedes ─────────
insert into plantillas_checklist (rol, titulo, prioridad, orden)
select x.rol, x.titulo, x.prio, x.orden
from (values
  ('armado',  'Registrar en el sistema la producción de ruedas completas y medias ruedas (después de producir)', 'alta', 10),
  ('tortas',  'Registrar los mojes recibidos (al recibirlos)', 'alta', 10),
  ('tortas',  'Registrar la cantidad de mojes utilizados y la producción obtenida', 'alta', 11),
  ('tortas',  'Registrar las bases de pizza, tortas, tortas pequeñas y queso rallado producido (al finalizar cada producción)', 'alta', 12),
  ('tortas',  'Verificar el almacenamiento correcto de los productos elaborados (al finalizar la producción)', 'alta', 13),
  ('tortas',  'Limpiar utensilios, superficies y área de trabajo (al terminar la jornada de producción)', 'media', 14),
  ('insumos', 'Registrar cantidades de salsas, carnes y demás insumos elaborados (al finalizar cada preparación)', 'alta', 10),
  ('insumos', 'Verificar almacenamiento y conservación correcta de los insumos (al terminar la producción)', 'alta', 11),
  ('insumos', 'Limpiar utensilios, ollas y superficies utilizadas (al finalizar la jornada)', 'media', 12)
) x(rol, titulo, prio, orden)
where not exists (select 1 from plantillas_checklist p where p.rol = x.rol and p.titulo = x.titulo and p.sede_id is null);

-- ───────── Tareas programadas con hora y día ─────────
-- dia: null = todos los días · 0 domingo, 1 lunes, 2 martes, 3 miércoles, 4 jueves, 5 viernes, 6 sábado
create or replace function _mp_programar(p_rol text, p_titulo text, p_prio text, p_dia int, p_hora time, p_rep text, p_detalle text, p_solo_principal boolean default false)
returns int language plpgsql security definer set search_path = public as $$
declare s record; f date; v_ts timestamptz; n int := 0; i int;
begin
  for s in select id, nombre from sedes where activa and (not p_solo_principal or id = coalesce(
             (select id from sedes where nombre = 'Sede Principal'), (select id from sedes where activa order by nombre limit 1))) loop
    if exists (select 1 from tareas where sede_id = s.id and rol = p_rol and titulo = p_titulo and repeticion is not null
               and estado <> 'archivada') then continue; end if;
    v_ts := null;
    for i in 0..14 loop
      f := hoy_co() + i;
      if (p_dia is null or extract(dow from f) = p_dia) and ((f + p_hora)::timestamp at time zone 'America/Bogota') > now() then
        v_ts := (f + p_hora)::timestamp at time zone 'America/Bogota'; exit;
      end if;
    end loop;
    insert into tareas (sede_id, rol, titulo, detalle, prioridad, origen, fecha, hora_programada, recordatorio_en, repeticion)
    values (s.id, p_rol, p_titulo, p_detalle, p_prio, 'manual', (v_ts at time zone 'America/Bogota')::date, v_ts, v_ts, p_rep);
    n := n + 1;
  end loop;
  return n;
end $$;

select _mp_programar(x.rol, x.titulo, x.prio, x.dia, x.hora::time, x.rep, x.detalle, x.rol = 'ceo')
from (values
  -- Administrador CEO · diarias
  ('ceo', 'Revisar novedades del día anterior', 'alta', null, '15:00', 'diaria', 'Inicio de jornada'),
  ('ceo', 'Revisar tareas pendientes o vencidas de los diferentes cargos', 'alta', null, '15:00', 'diaria', 'Inicio de jornada'),
  ('ceo', 'Definir las tres prioridades principales del día', 'alta', null, '15:00', 'diaria', 'Inicio de jornada'),
  ('ceo', 'Verificar que las áreas estén listas para abrir', 'alta', null, '15:20', 'diaria', 'Antes de abrir'),
  ('ceo', 'Revisar novedades operativas importantes', 'media', null, '18:00', 'diaria', 'Durante la operación'),
  ('ceo', 'Revisar reportes de cierre y novedades', 'media', null, '22:00', 'diaria', 'Cierre'),
  -- Administrador CEO · martes
  ('ceo', 'Revisar cumplimiento de tareas por área', 'alta', 2, '15:00', 'semanal', 'Semanal · martes'),
  ('ceo', 'Revisar resultados de ventas y producción', 'media', 2, '15:00', 'semanal', 'Semanal · martes'),
  ('ceo', 'Organizar prioridades de la siguiente semana', 'media', 2, '15:00', 'semanal', 'Semanal · martes'),
  ('ceo', 'Revisar necesidades de mantenimiento y mejoras', 'media', 2, '15:00', 'semanal', 'Semanal · martes'),
  -- Caja
  ('caja', 'Preparar caja y verificar que el sistema de ventas esté funcionando', 'alta', null, '15:00', 'diaria', 'Apertura'),
  ('caja', 'Verificar disponibilidad de cajas para pizza, empaques y portapizzas', 'media', null, '15:10', 'diaria', 'Apertura'),
  ('caja', 'Verificar que el horno esté limpio, listo y funcionando', 'alta', null, '15:15', 'diaria', 'Apertura'),
  ('caja', 'Verificar que no queden pedidos pendientes', 'alta', null, '22:00', 'diaria', 'Cierre'),
  ('caja', 'Organizar y limpiar el área de caja y horno', 'media', null, '22:00', 'diaria', 'Cierre'),
  ('caja', 'Registrar el cierre de caja y dejar el reporte correspondiente', 'alta', null, '22:00', 'diaria', 'Cierre'),
  ('caja', 'Aseo profundo de la estación de caja y horno', 'alta', 2, '15:00', 'semanal', 'Martes · jornada de aseo (no reemplaza el aseo de cierre)'),
  -- Mesero
  ('mesero', 'Realizar aseo inicial del salón y organizar mesas y sillas', 'alta', null, '15:00', 'diaria', 'Apertura'),
  ('mesero', 'Verificar disponibilidad de servilletas, salsas de mesa, portapizzas y bolsas para salsas', 'media', null, '15:15', 'diaria', 'Apertura'),
  ('mesero', 'Verificar que el salón esté listo para recibir clientes', 'alta', null, '15:25', 'diaria', 'Apertura'),
  ('mesero', 'Realizar aseo final del salón y organizar mesas y sillas', 'media', null, '22:00', 'diaria', 'Cierre'),
  ('mesero', 'Limpieza de baños · martes', 'alta', 2, '22:00', 'semanal', 'Martes · antes de terminar el turno'),
  ('mesero', 'Limpieza de baños · sábado', 'alta', 6, '22:00', 'semanal', 'Sábado · antes de terminar el turno'),
  ('mesero', 'Aseo profundo del salón', 'alta', 2, '15:00', 'semanal', 'Martes · jornada de aseo (no reemplaza el aseo de cierre)'),
  -- Comidas rápidas (incluye asados)
  ('rapidas', 'Organizar ingredientes y estación de trabajo', 'alta', null, '15:00', 'diaria', 'Apertura'),
  ('rapidas', 'Preparar plancha y freidora para iniciar la operación (uso diario, no limpieza profunda)', 'alta', null, '15:10', 'diaria', 'Apertura'),
  ('rapidas', 'Realizar producción inicial de ingredientes para iniciar la jornada', 'alta', null, '15:20', 'diaria', 'Antes de abrir'),
  ('rapidas', 'Organizar y preparar la estación de asados', 'media', null, '15:20', 'diaria', 'Antes de abrir'),
  ('rapidas', 'Limpiar y organizar la estación de comidas rápidas y asados', 'media', null, '22:00', 'diaria', 'Cierre'),
  ('rapidas', 'Aseo profundo de la estación de comidas rápidas y asados', 'alta', 2, '15:00', 'semanal', 'Martes · jornada de aseo (no reemplaza el aseo de cierre)'),
  ('rapidas', 'Limpieza profunda de plancha', 'alta', 2, '15:00', 'quincenal', 'Martes alternos · jornada de aseo'),
  ('rapidas', 'Limpieza profunda de freidora', 'alta', 2, '15:00', 'quincenal', 'Martes alternos · jornada de aseo'),
  -- Armado de ruedas
  ('armado', 'Organizar el puesto de armado de pizzas', 'alta', null, '15:00', 'diaria', 'Apertura'),
  ('armado', 'Verificar que el puesto esté preparado para iniciar producción', 'alta', null, '15:15', 'diaria', 'Apertura'),
  ('armado', 'Preparar el inventario inicial de ruedas de las variedades disponibles para la venta', 'alta', null, '15:20', 'diaria', 'Antes de las 3:30 p. m.'),
  ('armado', 'Lavar los utensilios propios del área de armado', 'alta', null, '22:00', 'diaria', 'Cierre'),
  ('armado', 'Lavar los utensilios utilizados por Comidas rápidas', 'alta', null, '22:00', 'diaria', 'Cierre'),
  ('armado', 'Limpiar y organizar el puesto de armado', 'media', null, '22:00', 'diaria', 'Cierre'),
  ('armado', 'Limpieza de baños · jueves', 'alta', 4, '22:00', 'semanal', 'Jueves · antes de terminar el turno'),
  ('armado', 'Limpieza de baños · domingo', 'alta', 0, '22:00', 'semanal', 'Domingo · antes de terminar el turno'),
  ('armado', 'Aseo profundo del puesto de armado', 'alta', 2, '15:00', 'semanal', 'Martes · jornada de aseo (no reemplaza el aseo de cierre)'),
  -- Producción de insumos (jornada de la mañana)
  ('insumos', 'Limpieza de congeladores', 'alta', 2, '09:00', 'semanal', 'Martes · jornada de aseo'),
  ('insumos', 'Aseo profundo del área de producción de insumos', 'alta', 2, '09:00', 'semanal', 'Martes · jornada de aseo (no reemplaza el aseo de cierre)'),
  -- Producción de tortas (jornada de la mañana)
  ('tortas', 'Aseo profundo del área de producción de tortas', 'alta', 2, '09:00', 'semanal', 'Martes · jornada de aseo (no reemplaza el aseo de cierre)')
) x(rol, titulo, prio, dia, hora, rep, detalle);

-- Al registrar la base en Caja, "Preparar caja" queda lista sola (como la tarea de ejemplo "Registrar base")
update tareas set accion = 'registrar_base'
where rol = 'caja' and titulo = 'Preparar caja y verificar que el sistema de ventas esté funcionando' and repeticion is not null and accion is null;

drop function _mp_programar(text, text, text, int, time, text, text, boolean);

select 'listo' resultado,
  (select count(*) from tareas where repeticion is not null) programadas,
  (select count(*) from plantillas_checklist where activa) en_lista_de_turno,
  (select count(*) from plantillas_checklist where not activa) pausadas;
