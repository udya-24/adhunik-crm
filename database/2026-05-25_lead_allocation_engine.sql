-- Supabase migration: production lead allocation engine.
-- Run this after 2026-05-25_sync_crm_upload_schema.sql.

alter table crm_users add column if not exists name text;
alter table crm_users add column if not exists product_specialization text;
alter table crm_users add column if not exists active boolean not null default true;

update crm_users
set
  name = coalesce(nullif(name, ''), full_name),
  active = coalesce(active, is_active, true)
where name is null or active is null;

alter table crm_leads add column if not exists assigned_by uuid;
alter table crm_leads add column if not exists assignment_timestamp timestamptz;

alter table lead_assignments add column if not exists previous_assigned_to uuid;
alter table lead_assignments add column if not exists reassignment boolean not null default false;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'crm_leads_assigned_by_fkey') then
    alter table crm_leads
      add constraint crm_leads_assigned_by_fkey foreign key (assigned_by) references crm_users(id);
  end if;

  if not exists (select 1 from pg_constraint where conname = 'lead_assignments_previous_assigned_to_fkey') then
    alter table lead_assignments
      add constraint lead_assignments_previous_assigned_to_fkey foreign key (previous_assigned_to) references crm_users(id);
  end if;
end $$;

create index if not exists crm_users_active_role_idx on crm_users(active, is_active, role);
create index if not exists crm_users_territory_idx on crm_users(territory);
create index if not exists crm_leads_assignment_state_idx on crm_leads(assigned_to, assignment_mode, assignment_timestamp desc);
create index if not exists lead_assignments_lead_created_idx on lead_assignments(lead_id, created_at desc);

create or replace function current_crm_user_id()
returns uuid language sql stable security definer set search_path = public as $$
  select id
  from crm_users
  where auth_user_id = auth.uid()
    and is_active = true
    and active = true
  limit 1;
$$;

create or replace function current_crm_role()
returns text language sql stable security definer set search_path = public as $$
  select role
  from crm_users
  where auth_user_id = auth.uid()
    and is_active = true
    and active = true
  limit 1;
$$;

notify pgrst, 'reload schema';
