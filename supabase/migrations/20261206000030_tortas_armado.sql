-- Max Pizza · 030 · Armado coge las tortas de Producción de tortas
-- Armado pasa tortas de "Tortas" a "Armado" con el traslado que ya existe (trasladar: queda el movimiento con quién y cuándo).
-- Al registrar una rueda o personales, las tortas se gastan de las que Armado ya cogió (antes se gastaban directo de "Tortas").
-- Así cada torta se descuenta una sola vez.
do $m$
declare d text;
begin
  d := pg_get_functiondef('registrar_armado(uuid,uuid,text,uuid,numeric,numeric)'::regprocedure);
  if position($q$v_tortas := ubicacion_id(p_sede, 'tortas');$q$ in d) > 0 then
    d := replace(d, $q$v_tortas := ubicacion_id(p_sede, 'tortas');$q$,
                    $q$v_tortas := ubicacion_id(p_sede, 'armado');   -- las tortas que Armado ya cogió de Producción de tortas$q$);
    execute d;
  end if;
end $m$;

select 'listo' resultado,
  position($q$ubicacion_id(p_sede, 'armado');   -- las tortas$q$ in pg_get_functiondef('registrar_armado(uuid,uuid,text,uuid,numeric,numeric)'::regprocedure)) > 0 gasta_de_armado;
