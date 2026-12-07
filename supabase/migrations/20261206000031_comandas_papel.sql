-- Max Pizza · 031 · Comandas de papel (cuando no hubo luz, ni internet, ni nada)
-- Caja pasa a la app las comandas del talonario: se registra la venta, se descuenta el inventario y, si ya pagaron, el cobro.
-- NO sale a la cocina (ya se preparó en papel) y NO se puede registrar dos veces el mismo número de talonario del mismo día.
-- Lo que se vendió de verdad se registra aunque el sistema diga que no alcanzaba o que el producto estaba agotado.

alter table pedidos add column if not exists origen text not null default 'app';
alter table pedidos drop constraint if exists pedidos_origen_check;
alter table pedidos add constraint pedidos_origen_check check (origen in ('app','papel'));
alter table pedidos add column if not exists talonario text;
alter table pedidos add column if not exists fecha_papel date;
create unique index if not exists pedidos_talonario_unico on pedidos (sede_id, fecha_papel, lower(talonario)) where talonario is not null;

-- ───────── Modo papel: solo dentro de registrar_comanda_papel (dura lo que dura esa operación) ─────────
create or replace function modo_papel() returns boolean
language sql stable set search_path = public as $$
  select coalesce(current_setting('mp.papel', true), '') = '1'
$$;

-- Sin avisos al celular por comandas de papel (ya se prepararon)
create or replace function notificar(p_sede uuid, p_rol text, p_perfil uuid, p_tipo text, p_titulo text, p_cuerpo text, p_ref uuid)
returns void language sql security definer set search_path = public as $$
  insert into notificaciones (sede_id, rol, perfil_id, tipo, titulo, cuerpo, ref_id)
  select p_sede, p_rol, p_perfil, p_tipo, p_titulo, p_cuerpo, p_ref
  where not modo_papel() or p_tipo = 'stock_bajo'
$$;

do $m$
declare d text;
begin
  -- Lo vendido en papel se registra aunque el sistema dijera que no alcanzaba
  d := pg_get_functiondef('exigir_disponible(uuid,uuid,numeric)'::regprocedure);
  if position('modo_papel()' in d) = 0 then
    d := replace(d, 'if v < p_cant then', 'if v < p_cant and not modo_papel() then');
    perform exigir(position('modo_papel()' in d) > 0, 'No se pudo ajustar exigir_disponible');
    execute d;
  end if;
  -- ...y aunque el producto estuviera marcado como agotado en la sede
  d := pg_get_functiondef('crear_envio(uuid,uuid,jsonb)'::regprocedure);
  if position('modo_papel()' in d) = 0 then
    d := replace(d, 'where producto_id = p.id and sede_id = c.sede_id and disponible;',
                    'where producto_id = p.id and sede_id = c.sede_id and (disponible or modo_papel());');
    perform exigir(position('modo_papel()' in d) > 0, 'No se pudo ajustar crear_envio');
    execute d;
  end if;
  -- Pizza personal de papel: no avisa al armador (la comanda ya llega entregada)
  d := pg_get_functiondef('trg_comanda_armado()'::regprocedure);
  if position('ya_entregada' in d) = 0 then
    d := replace(d, $q$if v_est <> 'armado' then return null; end if;$q$,
      $q$if v_est <> 'armado' then return null; end if;
  if (select estado from comandas where id = new.id) <> 'nueva' then return null; end if;   -- ya_entregada (comanda de papel)$q$);
    perform exigir(position('ya_entregada' in d) > 0, 'No se pudo ajustar trg_comanda_armado');
    execute d;
  end if;
end $m$;

-- ───────── Registrar una comanda de papel ─────────
-- p_tipo: 'mesa' (con p_mesa) · 'mostrador' · 'llevar'. p_lineas: igual que un pedido normal.
-- p_medio: cómo pagó ('efectivo','nequi',...) o null si todavía no pagó (solo mesa: queda en "Por cobrar").
create or replace function registrar_comanda_papel(p_op uuid, p_sede uuid, p_tipo text, p_mesa int, p_lineas jsonb,
  p_talonario text, p_hora timestamptz, p_medio text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_prev jsonb; v_mesa uuid; v_cuenta uuid; v_res jsonb; v_pedido uuid; v_fecha date; v_tal text;
  co record; v_lp uuid; v_turno uuid; v_pago uuid; v_monto numeric; c cuentas;
begin
  perform exigir_rol(p_sede, array['caja']);
  perform exigir(p_tipo in ('mesa','mostrador','llevar'), 'Tipo inválido');
  v_tal := upper(trim(coalesce(p_talonario, '')));
  perform exigir(length(v_tal) between 1 and 20, 'Escribe el número de la comanda del talonario');
  perform exigir(p_hora is not null and p_hora <= now() + interval '10 minutes' and p_hora >= now() - interval '7 days',
    'La hora debe ser de los últimos 7 días');
  perform exigir(p_tipo <> 'mostrador' and p_tipo <> 'llevar' or p_medio is not null, 'Mostrador y para llevar ya se pagaron: escoge cómo pagó');

  v_prev := op_iniciar(p_op, 'registrar_comanda_papel');
  if v_prev is not null then return v_prev; end if;

  v_fecha := (p_hora at time zone 'America/Bogota')::date;
  perform exigir(not exists (select 1 from pedidos where sede_id = p_sede and fecha_papel = v_fecha and lower(talonario) = lower(v_tal)),
    format('La comanda %s de ese día ya está registrada', v_tal));

  perform set_config('mp.papel', '1', true);

  if p_tipo = 'mesa' then
    select id into v_mesa from mesas where sede_id = p_sede and numero = p_mesa and activa;
    perform exigir(v_mesa is not null, format('La mesa %s no existe en esta sede', p_mesa));
    select id into v_cuenta from cuentas where mesa_id = v_mesa and estado in ('abierta','pagada') for update;
    if v_cuenta is null then
      insert into cuentas (sede_id, mesa_id, tipo, abierta_por, abierta_en) values (p_sede, v_mesa, 'mesa', auth.uid(), p_hora) returning id into v_cuenta;
    end if;
  else
    insert into cuentas (sede_id, tipo, abierta_por, abierta_en) values (p_sede, p_tipo, auth.uid(), p_hora) returning id into v_cuenta;
  end if;

  v_res := crear_envio(p_op, v_cuenta, p_lineas);
  v_pedido := (v_res->>'pedido_id')::uuid;
  update pedidos set origen = 'papel', talonario = v_tal, fecha_papel = v_fecha, enviado_en = p_hora where id = v_pedido;

  -- Ya se preparó y se entregó en papel: se descuenta el inventario y la comanda queda entregada (no aparece en cocina)
  for co in select id, estado from comandas where pedido_id = v_pedido loop
    for v_lp in select linea_pedido_id from lineas_comanda where comanda_id = co.id and not cancelada loop
      perform consumir_linea(v_lp);
    end loop;
    update comandas set estado = 'entregada', creada_en = p_hora, empezada_en = p_hora, lista_en = p_hora where id = co.id;
    insert into historial_estados (entidad, entidad_id, estado_ant, estado_nuevo, perfil_id)
    values ('comanda', co.id, co.estado, 'entregada', auth.uid());
  end loop;
  update lineas_pedido set entregada = true, entregada_en = p_hora where pedido_id = v_pedido;

  -- Cobro (si ya pagó): lo de esta comanda, en el turno de caja abierto
  if p_medio is not null then
    select * into c from cuentas where id = v_cuenta for update;
    v_monto := least((v_res->>'total_envio')::numeric, c.total - c.pagado);
    if v_monto > 0 then
      select id into v_turno from turnos_caja where sede_id = p_sede and cerrado_en is null;
      insert into pagos (sede_id, cuenta_id, turno_caja_id, monto, medio, operacion_id, perfil_id)
      values (p_sede, v_cuenta, v_turno, v_monto, p_medio, p_op, auth.uid()) returning id into v_pago;
      if v_turno is not null then
        insert into movimientos_caja (turno_caja_id, tipo, medio, monto, ref_id) values (v_turno, 'pago', p_medio, v_monto, v_pago);
      end if;
      update cuentas set pagado = pagado + v_monto where id = v_cuenta;
    end if;
    -- Pagó todo: la cuenta se cierra (en mesa, la mesa queda libre: esos clientes ya se fueron)
    update cuentas set estado = 'cerrada', pagada_en = coalesce(pagada_en, now()), liberada_en = coalesce(liberada_en, now())
    where id = v_cuenta and pagado >= total;
  end if;

  perform set_config('mp.papel', '', true);
  perform auditar(p_sede, 'comanda_papel', 'pedidos', v_pedido::text, null,
    jsonb_build_object('talonario', v_tal, 'hora', p_hora, 'tipo', p_tipo, 'mesa', p_mesa, 'medio', p_medio));
  return op_terminar(p_op, v_res || jsonb_build_object('talonario', v_tal, 'pago_id', v_pago, 'cobrado', v_monto));
end $$;

-- Comandas de papel registradas (para revisar en Caja)
create or replace function comandas_papel(p_sede uuid, p_desde date) returns table
  (pedido_id uuid, numero int, talonario text, hora timestamptz, destino text, total numeric, pagado numeric, quien text)
language sql stable security definer set search_path = public as $$
  select pe.id, pe.numero, pe.talonario, pe.enviado_en, destino_pedido(pe.id),
    (select coalesce(sum(lp.cantidad * lp.precio_unit), 0) from lineas_pedido lp where lp.pedido_id = pe.id and lp.estado = 'activa'),
    (select coalesce(sum(pg.monto), 0) from pagos pg where pg.operacion_id = pe.operacion_id),
    pf.nombre
  from pedidos pe left join perfiles pf on pf.id = pe.enviado_por
  where pe.sede_id = p_sede and pe.origen = 'papel' and pe.fecha_papel >= p_desde and tiene_rol(p_sede, array['caja'])
  order by pe.enviado_en desc
$$;

revoke execute on function modo_papel() from public;
grant execute on function registrar_comanda_papel(uuid, uuid, text, int, jsonb, text, timestamptz, text), comandas_papel(uuid, date) to authenticated;

select 'listo' resultado,
  (select count(*) from information_schema.columns where table_name = 'pedidos' and column_name in ('origen','talonario','fecha_papel')) columnas;
