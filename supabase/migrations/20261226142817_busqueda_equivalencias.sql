-- Búsqueda: palabras equivalentes de educación y coincidencia relativa al mejor resultado.
-- No escribe datos. Rollback: volver a crear public.buscar_con_filtros con
--   tq := websearch_to_tsquery(...) a secas y coincidencia = round(rk * 100).
do $mig$
declare
  def text := pg_get_functiondef('public.buscar_con_filtros(text,integer[],integer[],text[],text[],uuid[],text,integer,integer)'::regprocedure);
  cambios text[][] := array[
    array[$a$con_texto boolean := btrim(coalesce(q, '')) <> '';
begin$a$, $b$con_texto boolean := btrim(coalesce(q, '')) <> '';
begin
  -- Con comillas se respeta lo escrito.
  if position('"' in coalesce(q, '')) = 0 then
    tq := ts_rewrite(tq, $eq$
      select to_tsquery('spanish', a), to_tsquery('spanish', b) from (values
        ('profesor', 'profesor | docente'), ('docente', 'profesor | docente'),
        ('colegio', 'colegio | escuela | establecimiento'), ('escuela', 'colegio | escuela | establecimiento'),
        ('sueldo', 'sueldo | remuneración'), ('remuneración', 'sueldo | remuneración'),
        ('vacaciones', 'vacaciones | feriado'), ('feriado', 'vacaciones | feriado'),
        ('despido', 'despido | desvinculación'),
        ('jardín', 'jardín | parvulario'),
        ('auxiliar', 'auxiliar | asistente')
      ) e(a, b)$eq$);
  end if;$b$],
    array[$a$count(*) over () as total
      from public.documentos d
      where public.doc_tsv$a$, $b$count(*) over () as total, max(ts_rank_cd(d.busqueda, tq, 32)) over () as maximo
      from public.documentos d
      where public.doc_tsv$b$],
    array[$a$r.rk, round(r.rk * 100)::int,$a$, $b$r.rk, coalesce(round(100 * r.rk / nullif(r.maximo, 0)), 0)::int,$b$]
  ];
  i int;
begin
  for i in 1 .. array_length(cambios, 1) loop
    if position(cambios[i][1] in def) = 0 then raise exception 'no se encontró el fragmento %', i; end if;
    def := replace(def, cambios[i][1], cambios[i][2]);
  end loop;
  execute def;
end
$mig$;
