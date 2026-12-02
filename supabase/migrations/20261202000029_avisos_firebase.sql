-- Max Pizza · 029 · Avisos en la app instalada (APK) con Firebase
-- Un celular con la APK se guarda como endpoint "fcm:<token de Firebase>". La función "avisar" los manda por Firebase;
-- los de Chrome siguen igual (Web Push).
do $m$
declare d text;
begin
  d := pg_get_functiondef('push_guardar(uuid,text,text,text,text)'::regprocedure);
  if position('fcm:' in d) = 0 then
    d := replace(d, $q$perform exigir(p_endpoint like 'https://%', 'Suscripción inválida');$q$,
                    $q$perform exigir(p_endpoint like 'https://%' or (p_endpoint like 'fcm:%' and length(p_endpoint) > 20), 'Suscripción inválida');$q$);
    perform exigir(position('fcm:' in d) > 0, 'No se pudo ajustar push_guardar');
    execute d;
  end if;
end $m$;

select 'listo' resultado, position('fcm:' in pg_get_functiondef('push_guardar(uuid,text,text,text,text)'::regprocedure)) > 0 acepta_firebase;
