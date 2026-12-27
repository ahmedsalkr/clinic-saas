-- Run a backup before applying.
-- The category constraint is replaced only when it does not yet allow radiology.
-- Existing ultrasound records are updated only when the same clinic has no
-- matching radiology record, preserving clinic_id and avoiding unique conflicts.
begin;

alter table public.clinic_services
  add column if not exists master_id text;

do $migration$
declare
  current_check text;
begin
  select pg_get_constraintdef(oid)
  into current_check
  from pg_constraint
  where conrelid = 'public.clinic_services'::regclass
    and conname = 'clinic_services_type_check';

  if current_check is null or current_check not ilike '%radiology%' then
    if current_check is not null then
      execute 'alter table public.clinic_services drop constraint clinic_services_type_check';
    end if;

    execute $constraint$
      alter table public.clinic_services
      add constraint clinic_services_type_check
      check (type in ('service', 'lab', 'radiology', 'supply'))
    $constraint$;
  end if;
end;
$migration$;

update public.clinic_services as legacy
set type = 'radiology'
where legacy.type = 'service'
  and legacy.master_id = 'ultrasound'
  and not exists (
    select 1
    from public.clinic_services as existing
    where existing.clinic_id = legacy.clinic_id
      and existing.type = 'radiology'
      and existing.name = legacy.name
  );

commit;
