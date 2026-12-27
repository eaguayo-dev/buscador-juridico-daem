-- Años cubiertos, para la pantalla de entrada (sin sesión).
-- Entrega solo el primer y el último año, y cuántos dictámenes hay del primero.
-- Rollback: drop function public.cobertura_publica();
create or replace function public.cobertura_publica() returns jsonb
language sql stable security definer set search_path to '' as $function$
  select jsonb_build_object(
    'desde', min(anio),
    'hasta', max(anio),
    'del_primero', (select count(*) from public.documentos where anio = (select min(anio) from public.documentos))
  )
  from public.documentos
$function$;

revoke all on function public.cobertura_publica() from public;
grant execute on function public.cobertura_publica() to anon, authenticated;
