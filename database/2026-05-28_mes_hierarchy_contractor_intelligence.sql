-- Supabase migration: MES hierarchy extraction, contractor intelligence fields, and analytics indexes.
-- Run after 2026-05-27_data_insights_indexes.sql.

create extension if not exists pg_trgm;

alter table crm_leads add column if not exists ce_command text;
alter table crm_leads add column if not exists cwe_command text;
alter table crm_leads add column if not exists ge_office text;
alter table crm_leads add column if not exists contractor_type text;
alter table crm_leads add column if not exists contractor_score integer not null default 0;
alter table crm_leads add column if not exists repeat_contractor boolean not null default false;
alter table crm_leads add column if not exists assigned_by uuid;
alter table crm_leads add column if not exists assignment_timestamp timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'crm_leads_assigned_by_fkey') then
    alter table crm_leads
      add constraint crm_leads_assigned_by_fkey foreign key (assigned_by) references crm_users(id);
  end if;
end $$;

create or replace function normalize_mes_chain_part(part text)
returns text language sql immutable as $$
  select nullif(
    regexp_replace(
      regexp_replace(coalesce(part, ''), '\s*-\s*MES\s*$', '', 'i'),
      '\s+', ' ', 'g'
    ),
    ''
  );
$$;

create or replace function mes_chain_ce(chain text)
returns text language sql immutable as $$
  select normalize_mes_chain_part(part)
  from unnest(string_to_array(coalesce(chain, ''), '||')) part
  where part ~* '\mCE\M' and part !~* '^\s*CWE'
  limit 1;
$$;

create or replace function mes_chain_cwe(chain text)
returns text language sql immutable as $$
  select normalize_mes_chain_part(part)
  from unnest(string_to_array(coalesce(chain, ''), '||')) part
  where part ~* '^\s*CWE(\s|\(|$)'
  limit 1;
$$;

create or replace function mes_chain_ge(chain text)
returns text language sql immutable as $$
  select normalize_mes_chain_part(part)
  from unnest(string_to_array(coalesce(chain, ''), '||')) part
  where part ~* '^\s*GE\s*(\(|\s|$)'
  limit 1;
$$;

update crm_leads
set
  ce_command = coalesce(nullif(ce_command, ''), mes_chain_ce(organisation_chain)),
  cwe_command = coalesce(nullif(cwe_command, ''), nullif(cwe_office, ''), mes_chain_cwe(organisation_chain)),
  ge_office = coalesce(nullif(ge_office, ''), mes_chain_ge(organisation_chain)),
  contractor_score = greatest(coalesce(contractor_score, 0), coalesce(lead_score, 0)),
  contractor_type = coalesce(nullif(contractor_type, ''), case when category ilike '%electrical%' then 'Electrical Specialist' else 'General Contractor' end);

with contractor_frequency as (
  select bidder_name, count(*) as tender_count
  from crm_leads
  group by bidder_name
)
update crm_leads l
set repeat_contractor = contractor_frequency.tender_count > 1
from contractor_frequency
where contractor_frequency.bidder_name = l.bidder_name;

create index if not exists crm_leads_ce_command_idx on crm_leads (ce_command);
create index if not exists crm_leads_cwe_command_idx on crm_leads (cwe_command);
create index if not exists crm_leads_ge_office_idx on crm_leads (ge_office);
create index if not exists crm_leads_contractor_score_idx on crm_leads (contractor_score desc);
create index if not exists crm_leads_repeat_contractor_idx on crm_leads (repeat_contractor);
create index if not exists crm_leads_assignment_unassigned_idx on crm_leads (assignment_mode, assigned_to);
create index if not exists crm_leads_ce_trgm_idx on crm_leads using gin (ce_command gin_trgm_ops);
create index if not exists crm_leads_cwe_trgm_idx on crm_leads using gin (cwe_command gin_trgm_ops);
create index if not exists crm_leads_ge_trgm_idx on crm_leads using gin (ge_office gin_trgm_ops);

notify pgrst, 'reload schema';
