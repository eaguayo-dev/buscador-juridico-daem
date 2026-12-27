-- La búsqueda ignora las tildes: "remuneracion" encuentra "remuneración".
-- No se reindexa nada: se guarda qué palabras con tilde aparecen en los dictámenes
-- y la consulta prueba ambas formas.
-- Rollback: volver a aplicar buscar_con_filtros y sugerir_dictamenes de antes y
--   drop trigger documentos_formas on public.documentos;
--   drop function public.anotar_formas_trigger(), public.anotar_formas(text), public.ampliar_tildes(tsquery, text);
--   drop table public.formas_con_tilde;

create table public.formas_con_tilde (sin text not null, con text not null, primary key (sin, con));
alter table public.formas_con_tilde enable row level security;
revoke all on public.formas_con_tilde from anon, authenticated;

create function public.anotar_formas(t text) returns void
language sql security definer set search_path = '' as $f$
  insert into public.formas_con_tilde (sin, con)
  select distinct translate(m[1], 'áéíóúü', 'aeiouu'), m[1]
  from regexp_matches(lower(coalesce(t, '')), '[a-záéíóúüñ]*[áéíóúü][a-záéíóúüñ]*', 'g') m
  where length(m[1]) between 3 and 30
  on conflict do nothing
$f$;

create function public.anotar_formas_trigger() returns trigger
language plpgsql security definer set search_path = '' as $f$
begin
  perform public.anotar_formas(concat_ws(' ', new.titulo, new.descriptores, new.texto));
  return null;
end $f$;

create trigger documentos_formas after insert or update of titulo, descriptores, texto on public.documentos
for each row execute function public.anotar_formas_trigger();

create function public.ampliar_tildes(tq tsquery, q text) returns tsquery
language plpgsql stable set search_path = '' as $f$
declare
  palabra text; forma text; base tsquery; otra tsquery; todas tsquery;
begin
  for palabra in
    select distinct w from regexp_split_to_table(lower(coalesce(q, '')), '[^a-záéíóúüñ]+') w
    where length(w) > 2 and w !~ '[áéíóúü]'
  loop
    base := to_tsquery('spanish'::regconfig, palabra);
    if numnode(base) = 0 then continue; end if;
    todas := base;
    for forma in select f.con from public.formas_con_tilde f where f.sin = palabra order by f.con limit 6 loop
      otra := to_tsquery('spanish'::regconfig, forma);
      if numnode(otra) > 0 and otra <> base then todas := todas || otra; end if;
    end loop;
    if todas <> base then tq := ts_rewrite(tq, base, todas); end if;
  end loop;
  return tq;
end $f$;

revoke all on function public.anotar_formas(text), public.anotar_formas_trigger(), public.ampliar_tildes(tsquery, text) from public, anon, authenticated;

-- Las dos funciones que buscan: se parcha su cuerpo actual, sin reescribirlo.
do $p$
declare d text; n text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'buscar_con_filtros';
  n := replace(d, E'begin\n  -- Con comillas se respeta lo escrito.', E'begin\n  -- Las palabras escritas sin tilde también buscan con tilde.\n  tq := public.ampliar_tildes(tq, q);\n  -- Con comillas se respeta lo escrito.');
  if n = d then raise exception 'no se encontró dónde parchar buscar_con_filtros'; end if;
  execute n;

  select pg_get_functiondef(p.oid) into d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'sugerir_dictamenes';
  n := replace(d, $a$where d.descriptores ilike patron || '%' or d.descriptores ilike '% ' || patron || '%'$a$,
    $b$where translate(lower(d.descriptores), 'áéíóúü', 'aeiouu') like translate(lower(patron), 'áéíóúü', 'aeiouu') || '%'
       or translate(lower(d.descriptores), 'áéíóúü', 'aeiouu') like '% ' || translate(lower(patron), 'áéíóúü', 'aeiouu') || '%'$b$);
  if n = d then raise exception 'no se encontró dónde parchar sugerir_dictamenes'; end if;
  execute n;
end $p$;

-- La lista se llenó con lo ya cargado, por tramos de años:
-- select public.anotar_formas(concat_ws(' ', titulo, descriptores, texto)) from public.documentos;
