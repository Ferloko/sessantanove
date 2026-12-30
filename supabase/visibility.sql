-- Proyectos existentes. La instalación inicial incluye estas reglas en schema.sql.
alter policy "Contenido visible para todos" on public.sn_content using (id = 'main');
create policy "Catálogo completo solo para el Atelier" on public.sn_content
  for select to authenticated using ((select public.sn_is_admin()));

-- Una sola transacción. Un borrador abierto no puede sobrescribir una publicación más reciente.
create or replace function public.sn_publish(full_catalog jsonb, storefront jsonb, expected_at timestamptz)
returns timestamptz language plpgsql security invoker set search_path = '' as $$
declare
  last_change timestamptz;
  published_at timestamptz := clock_timestamp();
begin
  if not public.sn_is_admin() then
    raise insufficient_privilege;
  end if;
  select updated_at into last_change from public.sn_content where id = 'main' for update;
  if last_change is distinct from expected_at then
    raise exception 'El catálogo cambió. Recarga el Atelier antes de publicar.' using errcode = '40001';
  end if;
  insert into public.sn_content (id, data, updated_at, updated_by)
    values ('atelier', full_catalog, published_at, auth.uid()),
           ('main', storefront, published_at, auth.uid())
    on conflict (id) do update set data = excluded.data, updated_at = excluded.updated_at, updated_by = excluded.updated_by;
  return published_at;
end;
$$;
revoke all on function public.sn_publish(jsonb, jsonb, timestamptz) from public, anon;
grant execute on function public.sn_publish(jsonb, jsonb, timestamptz) to authenticated;
