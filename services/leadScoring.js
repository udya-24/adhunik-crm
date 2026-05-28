import { CRM_LEAD_FIELDS, parseOrganisationChain } from "../js/crmLeadSchema.js";

const ELECTRICAL_KEYWORDS = [
  "electrical", "electric", "lt panel", "panel", "mccb", "mcb", "cable",
  "wire", "wiring", "substation", "transformer", "switchgear", "light",
  "led", "earthing", "db", "feeder", "amf", "pcc", "mcc"
];

const ZONE_HINTS = [
  { zone: "Delhi NCR", terms: ["delhi", "meerut", "gurgaon", "noida", "palam"] },
  { zone: "North", terms: ["ambala", "chandigarh", "pathankot", "udhampur", "jammu", "leh"] },
  { zone: "West", terms: ["mumbai", "pune", "jaipur", "jodhpur", "ahmedabad"] },
  { zone: "South", terms: ["bangalore", "chennai", "hyderabad", "kochi", "secunderabad"] },
  { zone: "East", terms: ["kolkata", "shillong", "siliguri", "ranchi", "jabalpur"] }
];

export function classifyTender(row) {
  const haystack = [
    row[CRM_LEAD_FIELDS.tenderTitle],
    row[CRM_LEAD_FIELDS.organisationChain],
    row[CRM_LEAD_FIELDS.address],
    row[CRM_LEAD_FIELDS.bidderName]
  ].join(" ").toLowerCase();

  const electricalMatches = ELECTRICAL_KEYWORDS.filter((term) => haystack.includes(term));
  const zone = detectZone(haystack);
  const hierarchy = parseOrganisationChain(row[CRM_LEAD_FIELDS.organisationChain]);
  const awardedValue = Number(row[CRM_LEAD_FIELDS.awardedValue]) || 0;
  const contacts = [row[CRM_LEAD_FIELDS.contactNumber1], row[CRM_LEAD_FIELDS.contactNumber2], row[CRM_LEAD_FIELDS.contactNumber3]]
    .filter(Boolean).length;

  let score = 25;
  if (awardedValue >= 5000000) score += 25;
  else if (awardedValue >= 1000000) score += 15;
  else if (awardedValue >= 250000) score += 8;
  if (electricalMatches.length) score += 25;
  if (contacts) score += Math.min(contacts * 5, 15);
  if (row[CRM_LEAD_FIELDS.email]) score += 5;
  score = Math.min(score, 100);

  return {
    [CRM_LEAD_FIELDS.leadScore]: score,
    [CRM_LEAD_FIELDS.priority]: score >= 70 ? "Hot" : score >= 45 ? "Warm" : "Cold",
    [CRM_LEAD_FIELDS.category]: electricalMatches.length ? "Electrical" : "General MES",
    [CRM_LEAD_FIELDS.productInterest]: electricalMatches.slice(0, 5),
    [CRM_LEAD_FIELDS.mesZone]: zone,
    [CRM_LEAD_FIELDS.ceCommand]: hierarchy.ce_command,
    [CRM_LEAD_FIELDS.cweCommand]: hierarchy.cwe_command,
    [CRM_LEAD_FIELDS.cweOffice]: hierarchy.cwe_command,
    [CRM_LEAD_FIELDS.geOffice]: hierarchy.ge_office,
    [CRM_LEAD_FIELDS.contractorType]: electricalMatches.length ? "Electrical Specialist" : "General Contractor",
    [CRM_LEAD_FIELDS.contractorScore]: score,
    [CRM_LEAD_FIELDS.repeatContractor]: false
  };
}

export function suggestOwner(row, users, context = {}) {
  const activeSales = users.filter((user) =>
    ["user", "manager", "sales_executive", "sales_manager"].includes(String(user.role || "").toLowerCase()) &&
    user.is_active !== false &&
    user.active !== false
  );

  if (!activeSales.length) return null;

  const scored = activeSales.map((user) => ({
    user,
    score: scoreOwnerFit(row, user, context)
  }));

  scored.sort((a, b) => b.score - a.score || ownerWorkload(a.user.id, context) - ownerWorkload(b.user.id, context));
  return scored[0].user;
}

function scoreOwnerFit(row, user, context) {
  const haystack = [
    row[CRM_LEAD_FIELDS.mesZone],
    row[CRM_LEAD_FIELDS.geOffice],
    row[CRM_LEAD_FIELDS.cweOffice],
    row[CRM_LEAD_FIELDS.category],
    ...(row[CRM_LEAD_FIELDS.productInterest] || [])
  ].join(" ").toLowerCase();
  const userTerritory = [user.territory, user.department].join(" ").toLowerCase();
  const specialization = [user.product_specialization, user.specialization].join(" ").toLowerCase();
  const leadScore = Number(row[CRM_LEAD_FIELDS.leadScore]) || 0;

  let score = 0;
  if (userTerritory && haystack.includes(userTerritory)) score += 35;
  if (userTerritory && userTerritory.split(/[,\s/]+/).some((term) => term.length > 2 && haystack.includes(term))) score += 20;
  if (specialization && specialization.split(/[,\s/]+/).some((term) => term.length > 2 && haystack.includes(term))) score += 22;
  if (leadScore >= 70 && ["sales_manager", "manager"].includes(String(user.role || "").toLowerCase())) score += 8;
  score += contractorHistoryScore(row, user.id, context);
  score -= ownerWorkload(user.id, context) * 3;

  return score;
}

function ownerWorkload(userId, context) {
  return (context.leads || []).filter((lead) =>
    lead[CRM_LEAD_FIELDS.assignedTo] === userId &&
    !["Converted", "Lost"].includes(lead[CRM_LEAD_FIELDS.stage])
  ).length;
}

function contractorHistoryScore(row, userId, context) {
  const contractor = String(row[CRM_LEAD_FIELDS.bidderName] || "").trim().toLowerCase();
  if (!contractor) return 0;
  const matches = (context.leads || []).filter((lead) =>
    lead[CRM_LEAD_FIELDS.assignedTo] === userId &&
    String(lead[CRM_LEAD_FIELDS.bidderName] || "").trim().toLowerCase() === contractor
  );
  return Math.min(matches.length * 6, 18);
}

function detectZone(text) {
  const found = ZONE_HINTS.find((zone) => zone.terms.some((term) => text.includes(term)));
  return found ? found.zone : "Unmapped";
}
