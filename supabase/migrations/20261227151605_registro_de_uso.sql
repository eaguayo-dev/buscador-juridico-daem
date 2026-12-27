-- Registro de uso: cuántas veces se busca, se abre un dictamen y si sirvió.
-- Se guardan sumas por día, sin persona y sin lo que se escribió.
-- Crea una tabla y dos funciones; no toca datos existentes.
-- Rollback: drop function public.registrar_uso(text, uuid); drop function public.resumen_uso(integer); drop table public.uso;

create table public.uso (
  dia date not null default (now() at time zone 'America/Santiago')::date,
  tipo text not null check (tipo in ('busqueda', 'abrir', 'sugerencia', 'sirve', 'no_sirve')),
  documento_id uuid references public.documentos (id) on delete cascade,
  veces integer not null default 1,
  unique nulls not distinct (dia, tipo, documento_id)
);
-- Nadie lee ni escribe la tabla directamente: solo las dos funciones de abajo.
alter table public.uso enable row level security;
revoke all on public.uso from anon, authenticated;

create function public.registrar_uso(p_tipo text, p_doc uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(public.es_cuenta_institucional(), false) then
    raise exception 'No autorizado';
  end if;
  insert into public.uso (tipo, documento_id) values (p_tipo, p_doc)
  on conflict (dia, tipo, documento_id) do update set veces = public.uso.veces + 1;
end $$;

create function public.resumen_uso(p_dias integer default 30)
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

revoke all on function public.registrar_uso(text, uuid) from public, anon;
revoke all on function public.resumen_uso(integer) from public, anon;
grant execute on function public.registrar_uso(text, uuid) to authenticated;
grant execute on function public.resumen_uso(integer) to authenticated;
