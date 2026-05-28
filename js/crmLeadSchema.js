export const CRM_LEAD_FIELDS = Object.freeze({
  id: "id",
  uploadId: "upload_id",
  contractorId: "contractor_id",
  tenderId: "tender_id",
  organisationChain: "organisation_chain",
  tenderRefNo: "tender_ref_no",
  tenderTitle: "tender_title",
  contractDate: "contract_date",
  bidNumber: "bid_number",
  bidderName: "bidder_name",
  currency: "currency",
  awardedValue: "awarded_value",
  contactNumber1: "contact_number_1",
  contactNumber2: "contact_number_2",
  contactNumber3: "contact_number_3",
  address: "address",
  email: "email",
  ceCommand: "ce_command",
  cweCommand: "cwe_command",
  mesZone: "mes_zone",
  geOffice: "ge_office",
  cweOffice: "cwe_office",
  contractorType: "contractor_type",
  contractorScore: "contractor_score",
  repeatContractor: "repeat_contractor",
  category: "category",
  productInterest: "product_interest",
  leadScore: "lead_score",
  priority: "priority",
  stage: "stage",
  assignedTo: "assigned_to",
  assignedBy: "assigned_by",
  assignmentTimestamp: "assignment_timestamp",
  assignmentMode: "assignment_mode",
  nextFollowupAt: "next_followup_at",
  status: "status",
  createdAt: "created_at",
  updatedAt: "updated_at"
});

export const CRM_LEAD_FIELD_LIST = Object.freeze(Object.values(CRM_LEAD_FIELDS));

export const EXCEL_HEADER_TO_LEAD_FIELD = Object.freeze({
  "Tender ID": CRM_LEAD_FIELDS.tenderId,
  "Organisation Chain": CRM_LEAD_FIELDS.organisationChain,
  "Tender Ref No": CRM_LEAD_FIELDS.tenderRefNo,
  "Tender Title": CRM_LEAD_FIELDS.tenderTitle,
  "Contract Date": CRM_LEAD_FIELDS.contractDate,
  "Bid Number": CRM_LEAD_FIELDS.bidNumber,
  "Bidder Name": CRM_LEAD_FIELDS.bidderName,
  Currency: CRM_LEAD_FIELDS.currency,
  "Awarded Value": CRM_LEAD_FIELDS.awardedValue,
  "Contact Number 1": CRM_LEAD_FIELDS.contactNumber1,
  "Contact Number 2": CRM_LEAD_FIELDS.contactNumber2,
  "Contact Number 3": CRM_LEAD_FIELDS.contactNumber3,
  Address: CRM_LEAD_FIELDS.address,
  Email: CRM_LEAD_FIELDS.email
});

export const LEAD_COLUMN_ALIASES = Object.freeze({
  [CRM_LEAD_FIELDS.tenderId]: ["Tender ID", "TenderId", "Tender Id"],
  [CRM_LEAD_FIELDS.organisationChain]: ["Organisation Chain", "Organization Chain", "Organisation"],
  [CRM_LEAD_FIELDS.tenderRefNo]: ["Tender Ref No", "Tender Ref", "Reference No"],
  [CRM_LEAD_FIELDS.tenderTitle]: ["Tender Title", "Title", "Work Description"],
  [CRM_LEAD_FIELDS.contractDate]: ["Contract Date", "Award Date", "Date"],
  [CRM_LEAD_FIELDS.bidNumber]: ["Bid Number", "Bid No", "Bid"],
  [CRM_LEAD_FIELDS.bidderName]: ["Bidder Name", "Contractor", "Contractor Name", "Firm Name"],
  [CRM_LEAD_FIELDS.currency]: ["Currency"],
  [CRM_LEAD_FIELDS.awardedValue]: ["Awarded Value", "Value", "Amount", "Contract Value"],
  [CRM_LEAD_FIELDS.contactNumber1]: ["Contact Number 1", "Mobile 1", "Phone 1"],
  [CRM_LEAD_FIELDS.contactNumber2]: ["Contact Number 2", "Mobile 2", "Phone 2"],
  [CRM_LEAD_FIELDS.contactNumber3]: ["Contact Number 3", "Mobile 3", "Phone 3"],
  [CRM_LEAD_FIELDS.address]: ["Address", "Location"],
  [CRM_LEAD_FIELDS.email]: ["Email", "Email ID", "Mail"]
});

export const STANDARD_LEAD_STAGE = Object.freeze({
  newLead: "New Lead",
  contacted: "Contacted",
  followUp: "Follow Up",
  quotationSent: "Quotation Sent",
  negotiation: "Negotiation",
  converted: "Converted",
  lost: "Lost"
});

export const STANDARD_LEAD_STAGES = Object.freeze(Object.values(STANDARD_LEAD_STAGE));
export const STANDARD_LEAD_PRIORITIES = Object.freeze(["Hot", "Warm", "Cold"]);

export function toLeadInsertPayload(row, uploadId, ownerId) {
  const hierarchy = parseOrganisationChain(row[CRM_LEAD_FIELDS.organisationChain]);
  return {
    [CRM_LEAD_FIELDS.uploadId]: uploadId,
    [CRM_LEAD_FIELDS.tenderId]: row[CRM_LEAD_FIELDS.tenderId],
    [CRM_LEAD_FIELDS.organisationChain]: row[CRM_LEAD_FIELDS.organisationChain],
    [CRM_LEAD_FIELDS.tenderRefNo]: row[CRM_LEAD_FIELDS.tenderRefNo],
    [CRM_LEAD_FIELDS.tenderTitle]: row[CRM_LEAD_FIELDS.tenderTitle],
    [CRM_LEAD_FIELDS.contractDate]: row[CRM_LEAD_FIELDS.contractDate] || null,
    [CRM_LEAD_FIELDS.bidNumber]: row[CRM_LEAD_FIELDS.bidNumber],
    [CRM_LEAD_FIELDS.bidderName]: row[CRM_LEAD_FIELDS.bidderName],
    [CRM_LEAD_FIELDS.currency]: row[CRM_LEAD_FIELDS.currency] || "INR",
    [CRM_LEAD_FIELDS.awardedValue]: row[CRM_LEAD_FIELDS.awardedValue] || 0,
    [CRM_LEAD_FIELDS.contactNumber1]: row[CRM_LEAD_FIELDS.contactNumber1],
    [CRM_LEAD_FIELDS.contactNumber2]: row[CRM_LEAD_FIELDS.contactNumber2],
    [CRM_LEAD_FIELDS.contactNumber3]: row[CRM_LEAD_FIELDS.contactNumber3],
    [CRM_LEAD_FIELDS.address]: row[CRM_LEAD_FIELDS.address],
    [CRM_LEAD_FIELDS.email]: row[CRM_LEAD_FIELDS.email],
    [CRM_LEAD_FIELDS.ceCommand]: row[CRM_LEAD_FIELDS.ceCommand] || hierarchy.ce_command,
    [CRM_LEAD_FIELDS.cweCommand]: row[CRM_LEAD_FIELDS.cweCommand] || hierarchy.cwe_command,
    [CRM_LEAD_FIELDS.geOffice]: row[CRM_LEAD_FIELDS.geOffice] || hierarchy.ge_office,
    [CRM_LEAD_FIELDS.cweOffice]: row[CRM_LEAD_FIELDS.cweOffice] || hierarchy.cwe_command,
    [CRM_LEAD_FIELDS.mesZone]: row[CRM_LEAD_FIELDS.mesZone],
    [CRM_LEAD_FIELDS.category]: row[CRM_LEAD_FIELDS.category],
    [CRM_LEAD_FIELDS.productInterest]: row[CRM_LEAD_FIELDS.productInterest] || [],
    [CRM_LEAD_FIELDS.leadScore]: row[CRM_LEAD_FIELDS.leadScore] ?? 0,
    [CRM_LEAD_FIELDS.contractorType]: row[CRM_LEAD_FIELDS.contractorType] || "",
    [CRM_LEAD_FIELDS.contractorScore]: row[CRM_LEAD_FIELDS.contractorScore] ?? row[CRM_LEAD_FIELDS.leadScore] ?? 0,
    [CRM_LEAD_FIELDS.repeatContractor]: Boolean(row[CRM_LEAD_FIELDS.repeatContractor]),
    [CRM_LEAD_FIELDS.priority]: row[CRM_LEAD_FIELDS.priority] || "Cold",
    [CRM_LEAD_FIELDS.stage]: STANDARD_LEAD_STAGE.newLead,
    [CRM_LEAD_FIELDS.assignedTo]: ownerId || null,
    [CRM_LEAD_FIELDS.assignmentMode]: ownerId ? "ai_auto" : "unassigned",
    [CRM_LEAD_FIELDS.status]: "active"
  };
}

export function parseOrganisationChain(value) {
  const parts = String(value || "")
    .split("||")
    .map((part) => normalizeOrgPart(part))
    .filter(Boolean);

  const result = {
    ce_command: "",
    cwe_command: "",
    ge_office: ""
  };

  for (const part of parts) {
    if (!result.cwe_command && /^\s*CWE(?:\s|\(|$)/i.test(part)) {
      result.cwe_command = stripMesSuffix(part);
      continue;
    }
    if (!result.ge_office && /^\s*GE\s*(?:\(|\s|$)/i.test(part)) {
      result.ge_office = stripMesSuffix(part);
      continue;
    }
    if (!result.ce_command && /\bCE\b/i.test(part) && !/^\s*CWE/i.test(part)) {
      result.ce_command = stripMesSuffix(part);
    }
  }

  return result;
}

function normalizeOrgPart(value) {
  return String(value || "")
    .replace(/\s*-\s*MES\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function stripMesSuffix(value) {
  return normalizeOrgPart(value).replace(/\s*-\s*MILITARY ENGINEER SERVICES\s*$/i, "");
}
