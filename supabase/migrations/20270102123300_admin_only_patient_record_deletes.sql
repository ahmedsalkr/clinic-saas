-- Run a Supabase backup before applying.
-- Patient removals use sync tombstones; direct table DELETE remains unavailable.
begin;

create or replace function public.sync_clinic_records(p_records jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_clinic_id uuid := public.current_user_clinic_id();
begin
  if caller_clinic_id is null or not public.current_user_can_use_clinic() then
    raise exception 'An active clinic profile is required.';
  end if;

  if public.current_user_role() is distinct from 'admin' and exists (
    select 1
    from jsonb_to_recordset(p_records) as incoming_delete_check (
      collection text,
      deleted_at timestamptz
    )
    where incoming_delete_check.collection = 'patients'
      and incoming_delete_check.deleted_at is not null
  ) then
    raise exception 'Only clinic admins can delete patient records.';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_records) as incoming_check (
      updated_at timestamptz
    )
    where incoming_check.updated_at > now() + interval '5 minutes'
  ) then
    raise exception 'A record update time cannot be in the future.';
  end if;

  insert into public.clinic_records as current_record (
    clinic_id,
    collection,
    record_id,
    payload,
    updated_at,
    deleted_at,
    updated_by
  )
  select
    caller_clinic_id,
    incoming.collection,
    incoming.record_id,
    incoming.payload,
    incoming.updated_at,
    incoming.deleted_at,
    auth.uid()
  from jsonb_to_recordset(p_records) as incoming (
    collection text,
    record_id text,
    payload jsonb,
    updated_at timestamptz,
    deleted_at timestamptz
  )
  where incoming.collection in ('patients', 'doctors', 'expenses')
    and incoming.record_id is not null
    -- Ignore employee doctor writes without rejecting mixed offline-sync batches.
    and (
      incoming.collection <> 'doctors'
      or public.current_user_role() = 'admin'
    )
  on conflict (clinic_id, collection, record_id) do update
  set
    payload = excluded.payload,
    updated_at = excluded.updated_at,
    deleted_at = excluded.deleted_at,
    updated_by = auth.uid()
  where current_record.updated_at < excluded.updated_at;
end;
$$;

revoke all on function public.sync_clinic_records(jsonb) from public, anon;
grant execute on function public.sync_clinic_records(jsonb) to authenticated;

commit;
