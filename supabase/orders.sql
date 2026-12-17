-- Ejecutar una vez en el proyecto de la tienda.
create table if not exists public.sn_orders (
  payment_id text primary key,
  details jsonb not null,
  status text not null default 'pending' check (status in ('pending','paid','failed')),
  sandbox boolean not null,
  notice_claimed_at timestamptz,
  notified boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.sn_orders enable row level security;
revoke all on public.sn_orders from public, anon, authenticated;
grant select, insert, update on public.sn_orders to service_role;
