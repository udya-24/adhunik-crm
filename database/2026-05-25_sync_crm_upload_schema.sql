-- Supabase migration: synchronize CRM frontend payloads with database schema.
-- Run in Supabase SQL Editor, then refresh the admin page before importing.

create extension if not exists pgcrypto;

create table if not exists crm_roles (
  key text primary key,
  name text not null,
  description text,
  created_at timestamptz not null default now()
);

create table if not exists crm_users (
  id uuid primary key default gen_random_uuid()
);

create table if not exists upload_history (
  id uuid primary key default gen_random_uuid()
);

create table if not exists crm_leads (
  id uuid primary key default gen_random_uuid()
);

create table if not exists lead_assignments (
  id uuid primary key default gen_random_uuid()
);

create table if not exists lead_activities (
  id uuid primary key default gen_random_uuid()
);

create table if not exists followups (
  id uuid primary key default gen_random_uuid()
);

create table if not exists quotations (
  id uuid primary key default gen_random_uuid()
);

insert into crm_roles (key, name, description) values
  ('super_admin', 'Super Admin', 'Full platform control'),
  ('sales_manager', 'Sales Manager', 'Team, assignment, analytics and approvals'),
  ('sales_executive', 'Sales Executive', 'Assigned leads and field updates'),
  ('technical_team', 'Technical Team', 'BOQ, quotation and technical documents'),
  ('viewer', 'Viewer', 'Readonly access')
on conflict (key) do update set name = excluded.name, description = excluded.description;

alter table crm_users add column if not exists auth_user_id uuid;
alter table crm_users add column if not exists email text;
alter table crm_users add column if not exists name text;
alter table crm_users add column if not exists full_name text;
alter table crm_users add column if not exists role text;
alter table crm_users add column if not exists password text;
alter table crm_users add column if not exists department text;
alter table crm_users add column if not exists phone text;
alter table crm_users add column if not exists territory text;
alter table crm_users add column if not exists product_specialization text;
alter table crm_users add column if not exists active boolean not null default true;
alter table crm_users add column if not exists target_monthly numeric(14,2) default 0;
alter table crm_users add column if not exists is_active boolean not null default true;
alter table crm_users add column if not exists created_by uuid;
alter table crm_users add column if not exists created_at timestamptz not null default now();
alter table crm_users add column if not exists updated_at timestamptz not null default now();

update crm_users set role = 'super_admin' where role = 'admin';
update crm_users set role = 'sales_manager' where role = 'manager';
update crm_users set role = 'sales_executive' where role = 'user';
update crm_users set role = 'technical_team' where role = 'technical';

alter table upload_history add column if not exists file_name text;
alter table upload_history add column if not exists file_path text;
alter table upload_history add column if not exists uploaded_by uuid;
alter table upload_history add column if not exists total_rows integer default 0;
alter table upload_history add column if not exists valid_rows integer default 0;
alter table upload_history add column if not exists invalid_rows integer default 0;
alter table upload_history add column if not exists duplicate_rows integer default 0;
alter table upload_history add column if not exists status text not null default 'uploaded';
alter table upload_history add column if not exists error_summary text;
alter table upload_history add column if not exists completed_at timestamptz;
alter table upload_history add column if not exists created_at timestamptz not null default now();

alter table crm_leads add column if not exists upload_id uuid;
alter table crm_leads add column if not exists contractor_id uuid;
alter table crm_leads add column if not exists tender_id text;
alter table crm_leads add column if not exists organisation_chain text;
alter table crm_leads add column if not exists tender_ref_no text;
alter table crm_leads add column if not exists tender_title text;
alter table crm_leads add column if not exists contract_date date;
alter table crm_leads add column if not exists bid_number text;
alter table crm_leads add column if not exists bidder_name text;
alter table crm_leads add column if not exists currency text default 'INR';
alter table crm_leads add column if not exists awarded_value numeric(16,2) default 0;
alter table crm_leads add column if not exists contact_number_1 text;
alter table crm_leads add column if not exists contact_number_2 text;
alter table crm_leads add column if not exists contact_number_3 text;
alter table crm_leads add column if not exists address text;
alter table crm_leads add column if not exists email text;
alter table crm_leads add column if not exists mes_zone text;
alter table crm_leads add column if not exists ge_office text;
alter table crm_leads add column if not exists cwe_office text;
alter table crm_leads add column if not exists category text;
alter table crm_leads add column if not exists product_interest text[] default '{}';
alter table crm_leads add column if not exists lead_score integer not null default 0;
alter table crm_leads add column if not exists priority text not null default 'Cold';
alter table crm_leads add column if not exists stage text not null default 'New Lead';
alter table crm_leads add column if not exists assigned_to uuid;
alter table crm_leads add column if not exists assigned_by uuid;
alter table crm_leads add column if not exists assignment_timestamp timestamptz;
alter table crm_leads add column if not exists assignment_mode text default 'unassigned';
alter table crm_leads add column if not exists next_followup_at timestamptz;
alter table crm_leads add column if not exists status text not null default 'active';
alter table crm_leads add column if not exists created_at timestamptz not null default now();
alter table crm_leads add column if not exists updated_at timestamptz not null default now();

alter table lead_assignments add column if not exists lead_id uuid;
alter table lead_assignments add column if not exists assigned_to uuid;
alter table lead_assignments add column if not exists assigned_by uuid;
alter table lead_assignments add column if not exists previous_assigned_to uuid;
alter table lead_assignments add column if not exists reassignment boolean not null default false;
alter table lead_assignments add column if not exists assignment_mode text not null default 'manual';
alter table lead_assignments add column if not exists reason text;
alter table lead_assignments add column if not exists created_at timestamptz not null default now();

alter table lead_activities add column if not exists lead_id uuid;
alter table lead_activities add column if not exists actor_id uuid;
alter table lead_activities add column if not exists activity_type text;
alter table lead_activities add column if not exists summary text;
alter table lead_activities add column if not exists metadata jsonb not null default '{}';
alter table lead_activities add column if not exists created_at timestamptz not null default now();

alter table followups add column if not exists lead_id uuid;
alter table followups add column if not exists assigned_to uuid;
alter table followups add column if not exists title text;
alter table followups add column if not exists notes text;
alter table followups add column if not exists due_at timestamptz;
alter table followups add column if not exists completed_at timestamptz;
alter table followups add column if not exists status text not null default 'open';
alter table followups add column if not exists created_at timestamptz not null default now();

alter table quotations add column if not exists lead_id uuid;
alter table quotations add column if not exists quote_no text;
alter table quotations add column if not exists created_by uuid;
alter table quotations add column if not exists approved_by uuid;
alter table quotations add column if not exists status text not null default 'draft';
alter table quotations add column if not exists subtotal numeric(14,2) default 0;
alter table quotations add column if not exists discount_amount numeric(14,2) default 0;
alter table quotations add column if not exists gst_amount numeric(14,2) default 0;
alter table quotations add column if not exists freight_amount numeric(14,2) default 0;
alter table quotations add column if not exists total_amount numeric(14,2) default 0;
alter table quotations add column if not exists pdf_path text;
alter table quotations add column if not exists valid_until date;
alter table quotations add column if not exists created_at timestamptz not null default now();
alter table quotations add column if not exists updated_at timestamptz not null default now();

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'crm_users_email_unique') then
    alter table crm_users add constraint crm_users_email_unique unique (email);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'crm_leads_score_range') then
    alter table crm_leads add constraint crm_leads_score_range check (lead_score between 0 and 100);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'crm_leads_priority_valid') then
    alter table crm_leads add constraint crm_leads_priority_valid check (priority in ('Hot','Warm','Cold'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'crm_leads_stage_valid') then
    alter table crm_leads add constraint crm_leads_stage_valid check (stage in ('New Lead','Contacted','Follow Up','Quotation Sent','Negotiation','Converted','Lost'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'crm_leads_assignment_mode_valid') then
    alter table crm_leads add constraint crm_leads_assignment_mode_valid check (assignment_mode in ('unassigned','manual','ai_auto','rule_based'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'crm_leads_status_valid') then
    alter table crm_leads add constraint crm_leads_status_valid check (status in ('active','archived'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'crm_leads_unique_import_identity') then
    alter table crm_leads add constraint crm_leads_unique_import_identity unique (tender_id, bid_number, bidder_name);
  end if;
end $$;

create index if not exists crm_leads_assigned_idx on crm_leads(assigned_to, stage, priority);
create index if not exists crm_leads_assignment_state_idx on crm_leads(assigned_to, assignment_mode, assignment_timestamp desc);
create index if not exists crm_leads_contract_date_idx on crm_leads(contract_date desc);
create index if not exists upload_history_created_idx on upload_history(created_at desc);
create index if not exists followups_due_idx on followups(assigned_to, due_at, status);
create index if not exists activities_lead_idx on lead_activities(lead_id, created_at desc);
create index if not exists quotations_lead_idx on quotations(lead_id, status);

create or replace function current_crm_user_id()
returns uuid language sql stable security definer set search_path = public as $$
  select id from crm_users where auth_user_id = auth.uid() and is_active = true and active = true limit 1;
$$;

create or replace function current_crm_role()
returns text language sql stable security definer set search_path = public as $$
  select role from crm_users where auth_user_id = auth.uid() and is_active = true and active = true limit 1;
$$;

create or replace function is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select current_crm_role() = 'super_admin';
$$;

create or replace function is_manager()
returns boolean language sql stable security definer set search_path = public as $$
  select current_crm_role() in ('super_admin','sales_manager');
$$;

alter table crm_users enable row level security;
alter table upload_history enable row level security;
alter table crm_leads enable row level security;
alter table lead_assignments enable row level security;
alter table lead_activities enable row level security;
alter table followups enable row level security;
alter table quotations enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'crm_leads' and policyname = 'leads role based read') then
    create policy "leads role based read" on crm_leads for select to authenticated using (
      is_manager() or assigned_to = current_crm_user_id() or current_crm_role() in ('technical_team','viewer')
    );
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'crm_leads' and policyname = 'admins insert leads') then
    create policy "admins insert leads" on crm_leads for insert to authenticated with check (is_admin());
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'crm_leads' and policyname = 'admins managers update leads') then
    create policy "admins managers update leads" on crm_leads for update to authenticated using (is_manager()) with check (is_manager());
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'crm_leads' and policyname = 'assigned users update their leads') then
    create policy "assigned users update their leads" on crm_leads for update to authenticated using (assigned_to = current_crm_user_id()) with check (assigned_to = current_crm_user_id());
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'upload_history' and policyname = 'admins manage uploads') then
    create policy "admins manage uploads" on upload_history for all to authenticated using (is_admin()) with check (is_admin());
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'crm_users' and policyname = 'users see own or manager sees all') then
    create policy "users see own or manager sees all" on crm_users for select to authenticated using (id = current_crm_user_id() or is_manager());
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'crm_users' and policyname = 'admins manage users') then
    create policy "admins manage users" on crm_users for all to authenticated using (is_admin()) with check (is_admin());
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'lead_assignments' and policyname = 'managers manage assignments') then
    create policy "managers manage assignments" on lead_assignments for all to authenticated using (is_manager()) with check (is_manager());
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'followups' and policyname = 'followups manage owner or manager') then
    create policy "followups manage owner or manager" on followups for all to authenticated using (is_manager() or assigned_to = current_crm_user_id()) with check (is_manager() or assigned_to = current_crm_user_id());
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'quotations' and policyname = 'quotations create by sales tech manager') then
    create policy "quotations create by sales tech manager" on quotations for insert to authenticated with check (current_crm_role() in ('super_admin','sales_manager','sales_executive','technical_team'));
  end if;
end $$;

-- Development policies for the current browser-only CRM login.
-- Remove these after switching writes to Supabase Auth users mapped through crm_users.auth_user_id.
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'crm_users' and policyname = 'dev anon active user lookup') then
    create policy "dev anon active user lookup" on crm_users for select to anon using (is_active = true);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'crm_users' and policyname = 'dev anon manage crm users') then
    create policy "dev anon manage crm users" on crm_users for insert to anon with check (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'crm_users' and policyname = 'dev anon update crm users') then
    create policy "dev anon update crm users" on crm_users for update to anon using (true) with check (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'upload_history' and policyname = 'dev anon manage uploads') then
    create policy "dev anon manage uploads" on upload_history for all to anon using (true) with check (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'crm_leads' and policyname = 'dev anon manage leads') then
    create policy "dev anon manage leads" on crm_leads for all to anon using (true) with check (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'lead_assignments' and policyname = 'dev anon manage assignments') then
    create policy "dev anon manage assignments" on lead_assignments for all to anon using (true) with check (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'lead_activities' and policyname = 'dev anon manage activities') then
    create policy "dev anon manage activities" on lead_activities for all to anon using (true) with check (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'followups' and policyname = 'dev anon manage followups') then
    create policy "dev anon manage followups" on followups for all to anon using (true) with check (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'quotations' and policyname = 'dev anon manage quotations') then
    create policy "dev anon manage quotations" on quotations for all to anon using (true) with check (true);
  end if;
end $$;

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on table crm_leads to anon, authenticated;
grant select, insert, update, delete on table upload_history to anon, authenticated;
grant select, insert, update, delete on table crm_users to anon, authenticated;
grant select, insert, update, delete on table lead_assignments to anon, authenticated;
grant select, insert, update, delete on table lead_activities to anon, authenticated;
grant select, insert, update, delete on table followups to anon, authenticated;
grant select, insert, update, delete on table quotations to anon, authenticated;

notify pgrst, 'reload schema';
