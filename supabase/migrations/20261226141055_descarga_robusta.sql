-- Descarga nocturna: que no se pase de tiempo, que no quede "En curso" y que se reintente sola.
-- Rollback:
--   select cron.unschedule('cgr-reintento');
--   drop function privado.reintentar_descarga(); drop function privado.cerrar_colgadas();
--   drop index public.documentos_sin_texto_idx;
--   volver a crear public.resumen_estado() sin "motivo" y con limit 12.
-- Las filas que cerrar_colgadas() marca como 'fallo' estaban en 'en_curso' con fin nulo.

-- Causa del fallo del 21-dic: buscar los pendientes leía los 34.734 dictámenes (3,8 s en caliente).
create index if not exists documentos_sin_texto_idx on public.documentos (fecha desc)
  where fuente = 'cgr' and texto is null;

create or replace function privado.cerrar_colgadas() returns void
language sql security definer set search_path to '' as $$
  update public.descargas
     set estado = 'fallo', fin = now(),
         detalle = left('Se interrumpió sin terminar. Último registro: ' || coalesce(detalle, 'ninguno'), 500)
   where estado = 'en_curso' and inicio < now() - interval '10 minutes';
$$;

-- Segunda llamada: sólo si la descarga de hoy no quedó al día.
create or replace function privado.reintentar_descarga() returns void
language plpgsql security definer set search_path to '' as $$
begin
  perform privado.cerrar_colgadas();
  if not exists (select 1 from public.descargas
                  where fuente = 'cgr' and estado = 'al_dia' and inicio >= date_trunc('day', now())) then
    perform privado.descarga_diaria();
  end if;
end $$;

revoke all on function privado.cerrar_colgadas() from public;
revoke all on function privado.reintentar_descarga() from public;

select cron.schedule('cgr-reintento', '0 7 * * *', 'select privado.reintentar_descarga()');
select privado.cerrar_colgadas();

create or replace function public.resumen_estado() returns jsonb
language sql stable security definer set search_path to '' as $function$
  with docs as materialized (
    select anio, count(*) n, min(fecha) mi, max(fecha) ma, max(descargado_en) ud
    from public.documentos where (select public.es_cuenta_institucional()) group by anio
  )
  select jsonb_build_object(
    'total', (select coalesce(sum(n), 0) from docs),
    'mas_antiguo', (select min(mi) from docs),
    'mas_reciente', (select max(ma) from docs),
    'ultima_descarga', (select max(ud) from docs),
    'por_anio', (select coalesce(jsonb_agg(jsonb_build_object('anio', anio, 'n', n) order by anio), '[]'::jsonb) from docs),
    'descargas', (select coalesce(jsonb_agg(to_jsonb(d) order by d.id desc), '[]'::jsonb)
                  from (select id, fuente, inicio, fin, esperados, guardados, estado,
                               case when estado in ('revisar', 'fallo') then left(detalle, 200) end as motivo
                        from public.descargas
                        where (select public.es_revisor()) order by id desc limit 50) d),
    'por_revisar', (select count(*) from public.descargas
                    where (select public.es_revisor()) and inicio > now() - interval '7 days'
                      and (estado in ('revisar','fallo') or (estado = 'en_curso' and inicio < now() - interval '10 minutes')))
  )
$function$;
