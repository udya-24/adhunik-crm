-- Supabase migration: Lead Allocation server-side pagination, search, filter, and sort indexes.
-- Run after the CRM upload/lead allocation migrations.

create extension if not exists pg_trgm;

create index if not exists crm_leads_allocation_created_idx
  on crm_leads (created_at desc);

create index if not exists crm_leads_allocation_value_idx
  on crm_leads (awarded_value desc);

create index if not exists crm_leads_allocation_contractor_idx
  on crm_leads (bidder_name);

create index if not exists crm_leads_allocation_contract_date_idx
  on crm_leads (contract_date desc);

create index if not exists crm_leads_allocation_score_idx
  on crm_leads (lead_score desc);

create index if not exists crm_leads_allocation_zone_idx
  on crm_leads (mes_zone);

create index if not exists crm_leads_allocation_category_idx
  on crm_leads (category);

create index if not exists crm_leads_allocation_assignment_idx
  on crm_leads (assigned_to, assignment_timestamp desc);

create index if not exists crm_leads_allocation_search_idx
  on crm_leads using gin (
    to_tsvector(
      'simple',
      coalesce(bidder_name, '') || ' ' ||
      coalesce(tender_title, '') || ' ' ||
      coalesce(address, '') || ' ' ||
      coalesce(organisation_chain, '') || ' ' ||
      coalesce(email, '') || ' ' ||
      coalesce(contact_number_1, '') || ' ' ||
      coalesce(contact_number_2, '') || ' ' ||
      coalesce(contact_number_3, '')
    )
  );

create index if not exists crm_leads_allocation_bidder_trgm_idx
  on crm_leads using gin (bidder_name gin_trgm_ops);

create index if not exists crm_leads_allocation_tender_trgm_idx
  on crm_leads using gin (tender_title gin_trgm_ops);

create index if not exists crm_leads_allocation_address_trgm_idx
  on crm_leads using gin (address gin_trgm_ops);

create index if not exists crm_leads_allocation_org_trgm_idx
  on crm_leads using gin (organisation_chain gin_trgm_ops);

create index if not exists crm_leads_allocation_email_trgm_idx
  on crm_leads using gin (email gin_trgm_ops);

create index if not exists crm_leads_allocation_phone1_trgm_idx
  on crm_leads using gin (contact_number_1 gin_trgm_ops);

notify pgrst, 'reload schema';
