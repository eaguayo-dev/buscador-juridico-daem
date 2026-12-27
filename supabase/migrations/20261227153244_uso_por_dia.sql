-- Uso por día del equipo, para el calendario de Estado del sistema. Solo sumas, sin persona.
-- Reemplaza resumen_uso; no toca datos. Rollback: volver a crear la función de 20261227151605.
create or replace function public.resumen_uso(p_dias integer default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  desde date := (now() at time zone 'America/Santiago')::date - greatest(p_dias, 1) + 1;
begin
  if not coalesce(public.es_revisor(), false) then
    raise exception 'No autorizado';
  end if;
  return jsonb_build_object(
    'base_bytes', pg_database_size(current_database()),
    'totales', coalesce((select jsonb_object_agg(tipo, n) from
      (select tipo, sum(veces) as n from public.uso where dia >= desde group by tipo) t), '{}'::jsonb),
    'dias_con_uso', (select count(distinct dia) from public.uso where dia >= desde),
    'por_dia', coalesce((select jsonb_object_agg(dia, n) from
      (select dia, sum(veces) as n from public.uso
        where dia > (now() at time zone 'America/Santiago')::date - 190 group by dia) d), '{}'::jsonb),
    'dictamenes', coalesce((select jsonb_agg(x order by x.abiertos desc, x.numero) from (
      select d.id, d.numero, d.descriptores,
        coalesce(sum(u.veces) filter (where u.tipo = 'abrir'), 0) as abiertos,
        coalesce(sum(u.veces) filter (where u.tipo = 'sirve'), 0) as sirve,
        coalesce(sum(u.veces) filter (where u.tipo = 'no_sirve'), 0) as no_sirve
      from public.uso u join public.documentos d on d.id = u.documento_id
      where u.dia >= desde
      group by d.id, d.numero, d.descriptores
      order by abiertos desc, d.numero
      limit 15) x), '[]'::jsonb)
  );
end $$;
