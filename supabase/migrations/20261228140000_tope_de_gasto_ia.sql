-- Tope de gasto de la ayuda con Claude: un acumulado en dólares, sin persona ni texto.
-- Crea una tabla de una sola fila y dos funciones; no toca datos existentes.
-- Rollback: drop function public.saldo_ia(); drop function public.sumar_gasto_ia(numeric); drop table public.gasto_ia;

create table public.gasto_ia (
  id smallint primary key default 1 check (id = 1),
  usd numeric(12, 6) not null default 0,
  tope numeric(12, 2) not null default 50
);
insert into public.gasto_ia default values;
alter table public.gasto_ia enable row level security;
revoke all on public.gasto_ia from anon, authenticated;
grant select on public.gasto_ia to service_role;

create function public.saldo_ia()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(public.es_cuenta_institucional(), false) then
    raise exception 'No autorizado';
  end if;
  return (select jsonb_build_object('tope', tope, 'quedan', greatest(tope - usd, 0)) from public.gasto_ia);
end $$;

-- Solo la función del servidor anota gasto.
create function public.sumar_gasto_ia(p_usd numeric)
returns void language sql security definer set search_path = '' as $$
  update public.gasto_ia set usd = usd + greatest(p_usd, 0) where id = 1;
$$;

revoke all on function public.saldo_ia() from public, anon;
revoke all on function public.sumar_gasto_ia(numeric) from public, anon, authenticated;
grant execute on function public.saldo_ia() to authenticated;
grant execute on function public.sumar_gasto_ia(numeric) to service_role;
