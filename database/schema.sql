-- Adhunik MES Intelligence CRM Platform
-- Run this in Supabase SQL Editor after reviewing role names for your organization.

create extension if not exists pgcrypto;

create table if not exists crm_roles (
  key text primary key,
  name text not null,
  description text,
  created_at timestamptz not null default now()
);

insert into crm_roles (key, name, description) values
  ('super_admin', 'Super Admin', 'Full platform control'),
  ('sales_manager', 'Sales Manager', 'Team, assignment, analytics and approvals'),
  ('sales_executive', 'Sales Executive', 'Assigned leads and field updates'),
  ('technical_team', 'Technical Team', 'BOQ, quotation and technical documents'),
  ('viewer', 'Viewer', 'Readonly access')
on conflict (key) do update set name = excluded.name, description = excluded.description;

create table if not exists crm_permissions (
  id uuid primary key default gen_random_uuid(),
  role text not null references crm_roles(key) on delete cascade,
  permission_key text not null,
  created_at timestamptz not null default now(),
  unique (role, permission_key)
);

insert into crm_permissions (role, permission_key) values
  ('super_admin','*'),
  ('sales_manager','leads.read.team'),
  ('sales_manager','leads.assign'),
  ('sales_manager','quotations.approve'),
  ('sales_manager','reports.export'),
  ('sales_executive','leads.read.assigned'),
  ('sales_executive','leads.update.assigned'),
  ('sales_executive','followups.manage.assigned'),
  ('technical_team','boq.manage'),
  ('technical_team','quotations.prepare'),
  ('viewer','read.only')
on conflict (role, permission_key) do nothing;

create table if not exists crm_users (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  email text not null unique,
  name text,
  full_name text not null,
  role text not null references crm_roles(key),
  password text,
  department text,
  phone text,
  territory text,
  product_specialization text,
  active boolean not null default true,
  target_monthly numeric(14,2) default 0,
  is_active boolean not null default true,
  created_by uuid references crm_users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Bootstrap first admin after creating the Auth user in Supabase:
-- insert into crm_users (auth_user_id, email, full_name, role, is_active)
-- select id, email, 'Adhunik Super Admin', 'super_admin', true
-- from auth.users
-- where email = 'YOUR_ADMIN_EMAIL@DOMAIN.COM'
-- on conflict (email) do update set role = 'super_admin', is_active = true;

create table if not exists upload_history (
  id uuid primary key default gen_random_uuid(),
  file_name text not null,
  file_path text,
  uploaded_by uuid references crm_users(id),
  total_rows integer default 0,
  valid_rows integer default 0,
  invalid_rows integer default 0,
  duplicate_rows integer default 0,
  status text not null default 'uploaded' check (status in ('uploaded','processing','completed','failed','rolled_back')),
  error_summary text,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists contractor_master (
  id uuid primary key default gen_random_uuid(),
  bidder_name text not null,
  normalized_name text not null unique,
  primary_email text,
  primary_phone text,
  address text,
  mes_zone text,
  ge_office text,
  cwe_office text,
  total_tenders integer not null default 0,
  total_awarded_value numeric(16,2) not null default 0,
  electrical_tenders integer not null default 0,
  last_tender_date date,
  intelligence_score integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists crm_leads (
  id uuid primary key default gen_random_uuid(),
  upload_id uuid references upload_history(id) on delete set null,
  contractor_id uuid references contractor_master(id) on delete set null,
  tender_id text not null,
  organisation_chain text,
  tender_ref_no text,
  tender_title text,
  contract_date date,
  bid_number text not null,
  bidder_name text not null,
  currency text default 'INR',
  awarded_value numeric(16,2) default 0,
  contact_number_1 text,
  contact_number_2 text,
  contact_number_3 text,
  address text,
  email text,
  mes_zone text,
  ge_office text,
  cwe_office text,
  category text,
  product_interest text[] default '{}',
  lead_score integer not null default 0 check (lead_score between 0 and 100),
  priority text not null default 'Cold' check (priority in ('Hot','Warm','Cold')),
  stage text not null default 'New Lead' check (stage in ('New Lead','Contacted','Follow Up','Quotation Sent','Negotiation','Converted','Lost')),
  assigned_to uuid references crm_users(id),
  assigned_by uuid references crm_users(id),
  assignment_timestamp timestamptz,
  assignment_mode text default 'unassigned' check (assignment_mode in ('unassigned','manual','ai_auto','rule_based')),
  next_followup_at timestamptz,
  status text not null default 'active' check (status in ('active','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tender_id, bid_number, bidder_name)
);

create table if not exists lead_assignments (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references crm_leads(id) on delete cascade,
  assigned_to uuid not null references crm_users(id),
  assigned_by uuid references crm_users(id),
  previous_assigned_to uuid references crm_users(id),
  reassignment boolean not null default false,
  assignment_mode text not null,
  reason text,
  created_at timestamptz not null default now()
);

create table if not exists lead_activities (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references crm_leads(id) on delete cascade,
  actor_id uuid references crm_users(id),
  activity_type text not null,
  summary text not null,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create table if not exists followups (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references crm_leads(id) on delete cascade,
  assigned_to uuid references crm_users(id),
  title text not null,
  notes text,
  due_at timestamptz not null,
  completed_at timestamptz,
  status text not null default 'open' check (status in ('open','completed','missed','cancelled')),
  created_at timestamptz not null default now()
);

create table if not exists products (
  id uuid primary key default gen_random_uuid(),
  sku text unique,
  name text not null,
  category text not null,
  brand text,
  technical_specs jsonb not null default '{}',
  datasheet_path text,
  status text not null default 'active',
  created_at timestamptz not null default now()
);

create table if not exists price_masters (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id) on delete cascade,
  list_price numeric(14,2) not null,
  dealer_price numeric(14,2),
  min_margin_percent numeric(6,2) default 0,
  effective_from date not null default current_date,
  effective_to date,
  created_by uuid references crm_users(id),
  created_at timestamptz not null default now()
);

create table if not exists quotations (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references crm_leads(id) on delete cascade,
  quote_no text unique,
  created_by uuid references crm_users(id),
  approved_by uuid references crm_users(id),
  status text not null default 'draft' check (status in ('draft','sent','approval_pending','approved','rejected','converted','expired')),
  subtotal numeric(14,2) default 0,
  discount_amount numeric(14,2) default 0,
  gst_amount numeric(14,2) default 0,
  freight_amount numeric(14,2) default 0,
  total_amount numeric(14,2) default 0,
  pdf_path text,
  valid_until date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists quotation_items (
  id uuid primary key default gen_random_uuid(),
  quotation_id uuid not null references quotations(id) on delete cascade,
  product_id uuid references products(id),
  description text not null,
  quantity numeric(12,3) not null default 1,
  unit text default 'nos',
  unit_price numeric(14,2) not null default 0,
  discount_percent numeric(6,2) default 0,
  gst_percent numeric(6,2) default 18,
  line_total numeric(14,2) not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists boq_uploads (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid references crm_leads(id) on delete set null,
  uploaded_by uuid references crm_users(id),
  file_name text not null,
  file_path text,
  parsed_items jsonb not null default '[]',
  ai_summary text,
  status text not null default 'uploaded',
  created_at timestamptz not null default now()
);

create table if not exists documents (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid references crm_leads(id) on delete cascade,
  quotation_id uuid references quotations(id) on delete cascade,
  uploaded_by uuid references crm_users(id),
  document_type text not null,
  file_name text not null,
  storage_bucket text not null default 'crm-documents',
  storage_path text not null,
  mime_type text,
  size_bytes bigint,
  created_at timestamptz not null default now()
);

create table if not exists audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references crm_users(id),
  action text not null,
  entity_table text,
  entity_id uuid,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create index if not exists crm_leads_assigned_idx on crm_leads(assigned_to, stage, priority);
create index if not exists crm_leads_assignment_state_idx on crm_leads(assigned_to, assignment_mode, assignment_timestamp desc);
create index if not exists crm_leads_search_idx on crm_leads using gin (to_tsvector('english', bidder_name || ' ' || coalesce(tender_title,'')));
create index if not exists crm_leads_contract_date_idx on crm_leads(contract_date desc);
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

alter table crm_roles enable row level security;
alter table crm_permissions enable row level security;
alter table crm_users enable row level security;
alter table upload_history enable row level security;
alter table contractor_master enable row level security;
alter table crm_leads enable row level security;
alter table lead_assignments enable row level security;
alter table lead_activities enable row level security;
alter table followups enable row level security;
alter table products enable row level security;
alter table price_masters enable row level security;
alter table quotations enable row level security;
alter table quotation_items enable row level security;
alter table boq_uploads enable row level security;
alter table documents enable row level security;
alter table audit_logs enable row level security;

create policy "roles readable by authenticated" on crm_roles for select to authenticated using (true);
create policy "permissions readable by authenticated" on crm_permissions for select to authenticated using (true);

create policy "users see own or manager sees all" on crm_users for select to authenticated using (id = current_crm_user_id() or is_manager());
create policy "admins manage users" on crm_users for all to authenticated using (is_admin()) with check (is_admin());

create policy "admins manage uploads" on upload_history for all to authenticated using (is_admin()) with check (is_admin());
create policy "managers read uploads" on upload_history for select to authenticated using (is_manager());

create policy "contractors readable" on contractor_master for select to authenticated using (true);
create policy "admins manage contractors" on contractor_master for all to authenticated using (is_manager()) with check (is_manager());

create policy "leads role based read" on crm_leads for select to authenticated using (
  is_manager()
  or assigned_to = current_crm_user_id()
  or current_crm_role() in ('technical_team','viewer')
);
create policy "admins insert leads" on crm_leads for insert to authenticated with check (is_admin());
create policy "admins managers update leads" on crm_leads for update to authenticated using (is_manager()) with check (is_manager());
create policy "assigned users update their leads" on crm_leads for update to authenticated using (assigned_to = current_crm_user_id()) with check (assigned_to = current_crm_user_id());
create policy "admins delete leads" on crm_leads for delete to authenticated using (is_admin());

create policy "assignments readable by related users" on lead_assignments for select to authenticated using (is_manager() or assigned_to = current_crm_user_id());
create policy "managers manage assignments" on lead_assignments for all to authenticated using (is_manager()) with check (is_manager());

create policy "activities readable for visible leads" on lead_activities for select to authenticated using (
  exists (select 1 from crm_leads l where l.id = lead_activities.lead_id and (is_manager() or l.assigned_to = current_crm_user_id() or current_crm_role() in ('technical_team','viewer')))
);
create policy "activities insert by authenticated" on lead_activities for insert to authenticated with check (actor_id = current_crm_user_id() or is_manager());

create policy "followups visible to owner or manager" on followups for select to authenticated using (is_manager() or assigned_to = current_crm_user_id());
create policy "followups manage owner or manager" on followups for all to authenticated using (is_manager() or assigned_to = current_crm_user_id()) with check (is_manager() or assigned_to = current_crm_user_id());

create policy "products readable" on products for select to authenticated using (true);
create policy "admins manage products" on products for all to authenticated using (is_admin()) with check (is_admin());

create policy "price masters readable" on price_masters for select to authenticated using (true);
create policy "admins manage prices" on price_masters for all to authenticated using (is_admin()) with check (is_admin());

create policy "quotations visible by lead access" on quotations for select to authenticated using (
  exists (select 1 from crm_leads l where l.id = quotations.lead_id and (is_manager() or l.assigned_to = current_crm_user_id() or current_crm_role() = 'technical_team'))
);
create policy "quotations create by sales tech manager" on quotations for insert to authenticated with check (current_crm_role() in ('super_admin','sales_manager','sales_executive','technical_team'));
create policy "quotations update by creator manager tech" on quotations for update to authenticated
using (is_manager() or created_by = current_crm_user_id() or current_crm_role() = 'technical_team')
with check (
  is_manager()
  or (
    (created_by = current_crm_user_id() or current_crm_role() = 'technical_team')
    and status not in ('approved','rejected','converted')
  )
);

create policy "quotation items via quotation" on quotation_items for all to authenticated using (
  exists (select 1 from quotations q where q.id = quotation_items.quotation_id and (is_manager() or q.created_by = current_crm_user_id() or current_crm_role() = 'technical_team'))
) with check (
  exists (select 1 from quotations q where q.id = quotation_items.quotation_id and (is_manager() or q.created_by = current_crm_user_id() or current_crm_role() = 'technical_team'))
);

create policy "boq visible to tech manager lead owner" on boq_uploads for select to authenticated using (
  is_manager() or uploaded_by = current_crm_user_id() or current_crm_role() = 'technical_team'
);
create policy "boq manage tech manager" on boq_uploads for all to authenticated using (is_manager() or current_crm_role() = 'technical_team') with check (is_manager() or current_crm_role() = 'technical_team');

create policy "documents visible by relationship" on documents for select to authenticated using (
  is_manager()
  or uploaded_by = current_crm_user_id()
  or exists (select 1 from crm_leads l where l.id = documents.lead_id and l.assigned_to = current_crm_user_id())
  or current_crm_role() = 'technical_team'
);
create policy "documents insert authenticated" on documents for insert to authenticated with check (uploaded_by = current_crm_user_id() or is_manager() or current_crm_role() = 'technical_team');

create policy "audit readable by admins" on audit_logs for select to authenticated using (is_admin());
create policy "audit insert authenticated" on audit_logs for insert to authenticated with check (actor_id = current_crm_user_id() or is_admin());

-- Storage setup:
-- Create a private Supabase Storage bucket named crm-documents.
-- Add Storage policies allowing authenticated users to read/write paths only when matching a documents row.
