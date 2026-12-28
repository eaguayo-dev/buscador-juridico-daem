-- Corpus de búsqueda: equivalencias editables y registro de búsquedas sin persona.
-- Crea dos tablas y dos funciones y cambia de dónde lee las equivalencias el buscador.
-- Escribe solo las equivalencias iniciales.
-- Rollback: volver a aplicar el bloque de equivalencias de 20261226142817 sobre
--   buscar_con_filtros y luego drop function public.registrar_busqueda(text, integer);
--   drop function public.lo_buscado(integer); drop table public.busquedas; drop table public.equivalencias;

-- palabra: lo que escribe la persona. expresion: lo que se busca (sintaxis de to_tsquery).
create table public.equivalencias (
  palabra text primary key,
  expresion text not null,
  check (numnode(to_tsquery('spanish', palabra)) > 0 and numnode(to_tsquery('spanish', expresion)) > 0)
);
alter table public.equivalencias enable row level security;
revoke all on public.equivalencias from anon, authenticated;

-- Cada par se midió contra los dictámenes antes de entrar (ver supabase/CORPUS.md).
insert into public.equivalencias (palabra, expresion) values
  ('profesor', 'profesor | docente'), ('docente', 'profesor | docente'),
  ('colegio', 'colegio | escuela | establecimiento'), ('escuela', 'colegio | escuela | establecimiento'),
  ('sueldo', 'sueldo | remuneración'), ('remuneración', 'sueldo | remuneración'),
  ('vacaciones', 'vacaciones | feriado'), ('feriado', 'vacaciones | feriado'),
  ('despido', 'despido | desvinculación'), ('desvinculación', 'despido | desvinculación'),
  ('jardín', 'jardín | parvulario'), ('auxiliar', 'auxiliar | asistente'),
  ('reemplazo', 'reemplazo | suplencia'), ('suplencia', 'reemplazo | suplencia'),
  ('capacitación', 'capacitación | perfeccionamiento'), ('perfeccionamiento', 'capacitación | perfeccionamiento'),
  ('postnatal', 'postnatal | posnatal'), ('posnatal', 'postnatal | posnatal'),
  ('acoso', 'acoso | hostigamiento'), ('hostigamiento', 'acoso | hostigamiento'),
  ('párvulo', 'párvulo | parvulario'), ('parvulario', 'párvulo | parvulario'),
  ('alumno', 'alumno | estudiante'), ('estudiante', 'alumno | estudiante'),
  ('extra', 'extra | extraordinario'),
  ('enfermedad', 'enfermedad | (licencia <-> médica)'),
  ('sanción', 'sanción | (medida <-> disciplinaria)'),
  ('paradocente', 'paradocente | (asistente <3> educación)'),
  ('daem', 'daem | (departamento <2> administración <2> educación)'),
  ('slep', 'slep | (servicio <-> local <2> educación)'),
  ('sep', 'sep | (subvención <-> escolar <-> preferencial)'),
  ('utp', 'utp | (unidad <2> técnico <-> pedagógica)');

do $mig$
declare
  def text := pg_get_functiondef('public.buscar_con_filtros(text,integer[],integer[],text[],text[],uuid[],text,integer,integer)'::regprocedure);
  ini int := position('tq := ts_rewrite(tq, $eq$' in def);
  fin int := position('e(a, b)$eq$);' in def);
begin
  if ini = 0 or fin = 0 then raise exception 'no se encontraron las equivalencias'; end if;
  def := left(def, ini - 1)
    || $n$tq := ts_rewrite(tq, $eq$select to_tsquery('spanish', palabra), to_tsquery('spanish', expresion) from public.equivalencias order by palabra$eq$);$n$
    || substr(def, fin + length('e(a, b)$eq$);'));
  execute def;
end
$mig$;

-- Qué se busca, sumado por día. No guarda quién.
create table public.busquedas (
  dia date not null default (now() at time zone 'America/Santiago')::date,
  texto text not null,
  resultados integer,
  veces integer not null default 1,
  unique (dia, texto)
);
alter table public.busquedas enable row level security;
revoke all on public.busquedas from anon, authenticated;

create function public.registrar_busqueda(p_texto text, p_resultados integer default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  t text := lower(btrim(regexp_replace(coalesce(p_texto, ''), '\s+', ' ', 'g')));
begin
  if not coalesce(public.es_cuenta_institucional(), false) then
    raise exception 'No autorizado';
  end if;
  -- Fuera textos muy largos (relatos), correos y RUT.
  if length(t) < 3 or length(t) > 80 or t ~ '@' or t ~ '\d{1,2}\.?\d{3}\.?\d{3}' then
    return;
  end if;
  delete from public.busquedas where dia < (now() at time zone 'America/Santiago')::date - 365;
  insert into public.busquedas (texto, resultados) values (t, p_resultados)
  on conflict (dia, texto) do update
    set veces = public.busquedas.veces + 1, resultados = coalesce(excluded.resultados, public.busquedas.resultados);
end $$;

create function public.lo_buscado(p_dias integer default 90)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  desde date := (now() at time zone 'America/Santiago')::date - greatest(p_dias, 1) + 1;
begin
  if not coalesce(public.es_revisor(), false) then
    raise exception 'No autorizado';
  end if;
  return (
    with t as (
      select texto, sum(veces) as veces, (array_agg(resultados order by dia desc) filter (where resultados is not null))[1] as resultados
      from public.busquedas where dia >= desde group by texto
    )
    select jsonb_build_object(
      'mas', coalesce((select jsonb_agg(x) from (select * from t order by veces desc, texto limit 20) x), '[]'::jsonb),
      'sin_resultados', coalesce((select jsonb_agg(x) from (select * from t where resultados = 0 order by veces desc, texto limit 20) x), '[]'::jsonb))
  );
end $$;

revoke all on function public.registrar_busqueda(text, integer) from public, anon;
revoke all on function public.lo_buscado(integer) from public, anon;
grant execute on function public.registrar_busqueda(text, integer) to authenticated;
grant execute on function public.lo_buscado(integer) to authenticated;
