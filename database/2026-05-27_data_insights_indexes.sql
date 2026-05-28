-- Supabase migration: Data Insights filtering and assignment performance.
-- Run after the CRM upload/lead allocation migrations.

create index if not exists crm_leads_insights_city_source_idx
  on crm_leads (mes_zone, ge_office, cwe_office);

create index if not exists crm_leads_insights_org_idx
  on crm_leads (organisation_chain);

create index if not exists crm_leads_insights_contractor_idx
  on crm_leads (bidder_name);

create index if not exists crm_leads_insights_value_idx
  on crm_leads (awarded_value);

create index if not exists crm_leads_insights_category_idx
  on crm_leads (category);

create index if not exists crm_leads_insights_assignment_idx
  on crm_leads (assigned_to, assigned_by, assignment_timestamp desc);

create index if not exists crm_leads_insights_contact_idx
  on crm_leads (email, contact_number_1, contact_number_2, contact_number_3);

notify pgrst, 'reload schema';
