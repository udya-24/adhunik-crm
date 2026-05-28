import { config } from "../services/supabaseClient.js";
import { classifyTender } from "../services/leadScoring.js";
import { CRM_LEAD_FIELDS, LEAD_COLUMN_ALIASES, toLeadInsertPayload } from "../js/crmLeadSchema.js";

export async function parseTenderWorkbook(file) {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: "array", cellDates: true });
  const sheetName = workbook.SheetNames[0];
  const worksheet = workbook.Sheets[sheetName];
  const rawRows = XLSX.utils.sheet_to_json(worksheet, { defval: "" });

  const rows = rawRows.map((row, index) => normalizeRow(row, index + 2));
  const validation = validateRows(rows);
  const duplicateMap = detectDuplicates(rows);

  rows.forEach((row) => {
    const intelligence = classifyTender(row);
    Object.assign(row, intelligence);
    row.duplicate_key = duplicateMap.get(row._identity) > 1 ? row._identity : "";
    row.import_status = row.errors.length || row.duplicate_key ? "needs_review" : "ready";
  });

  return {
    fileName: file.name,
    totalRows: rows.length,
    validRows: rows.filter((row) => row.import_status === "ready").length,
    invalidRows: rows.filter((row) => row.import_status !== "ready").length,
    rows,
    validation
  };
}

export function buildLeadPayload(row, uploadId, ownerId) {
  return toLeadInsertPayload(row, uploadId, ownerId);
}

function normalizeRow(raw, sourceRowNumber) {
  const row = { source_row_number: sourceRowNumber, errors: [] };

  Object.keys(LEAD_COLUMN_ALIASES).forEach((field) => {
    row[field] = readAlias(raw, LEAD_COLUMN_ALIASES[field]);
  });

  row[CRM_LEAD_FIELDS.tenderId] = cleanText(row[CRM_LEAD_FIELDS.tenderId]);
  row[CRM_LEAD_FIELDS.organisationChain] = cleanText(row[CRM_LEAD_FIELDS.organisationChain]);
  row[CRM_LEAD_FIELDS.tenderRefNo] = cleanText(row[CRM_LEAD_FIELDS.tenderRefNo]);
  row[CRM_LEAD_FIELDS.tenderTitle] = cleanText(row[CRM_LEAD_FIELDS.tenderTitle]);
  row[CRM_LEAD_FIELDS.bidNumber] = cleanText(row[CRM_LEAD_FIELDS.bidNumber]);
  row[CRM_LEAD_FIELDS.bidderName] = cleanText(row[CRM_LEAD_FIELDS.bidderName]);
  row[CRM_LEAD_FIELDS.currency] = cleanText(row[CRM_LEAD_FIELDS.currency]) || "INR";
  row[CRM_LEAD_FIELDS.address] = cleanText(row[CRM_LEAD_FIELDS.address]);
  row[CRM_LEAD_FIELDS.email] = normalizeEmail(row[CRM_LEAD_FIELDS.email]);
  row[CRM_LEAD_FIELDS.awardedValue] = normalizeMoney(row[CRM_LEAD_FIELDS.awardedValue]);
  row[CRM_LEAD_FIELDS.contractDate] = normalizeDate(row[CRM_LEAD_FIELDS.contractDate]);
  row[CRM_LEAD_FIELDS.contactNumber1] = normalizePhone(row[CRM_LEAD_FIELDS.contactNumber1]);
  row[CRM_LEAD_FIELDS.contactNumber2] = normalizePhone(row[CRM_LEAD_FIELDS.contactNumber2]);
  row[CRM_LEAD_FIELDS.contactNumber3] = normalizePhone(row[CRM_LEAD_FIELDS.contactNumber3]);
  row._identity = [
    row[CRM_LEAD_FIELDS.tenderId],
    row[CRM_LEAD_FIELDS.bidNumber],
    row[CRM_LEAD_FIELDS.bidderName].toLowerCase()
  ].filter(Boolean).join("|");

  if (!row[CRM_LEAD_FIELDS.tenderId]) row.errors.push("Missing Tender ID");
  if (!row[CRM_LEAD_FIELDS.bidNumber]) row.errors.push("Missing Bid Number");
  if (!row[CRM_LEAD_FIELDS.bidderName]) row.errors.push("Missing Bidder Name");

  return row;
}

function validateRows(rows) {
  return {
    requiredColumns: config.requiredTenderColumns,
    missingRequiredInRows: rows.filter((row) => row.errors.length).length
  };
}

function detectDuplicates(rows) {
  const map = new Map();
  rows.forEach((row) => {
    if (!row._identity) return;
    map.set(row._identity, (map.get(row._identity) || 0) + 1);
  });
  return map;
}

function readAlias(raw, aliases) {
  for (const alias of aliases) {
    if (Object.prototype.hasOwnProperty.call(raw, alias)) return raw[alias];
  }
  const normalized = Object.keys(raw).find((key) =>
    aliases.some((alias) => key.trim().toLowerCase() === alias.trim().toLowerCase())
  );
  return normalized ? raw[normalized] : "";
}

function cleanText(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function normalizeEmail(value) {
  const email = cleanText(value).toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "";
}

function normalizePhone(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (!digits) return "";
  return digits.length > 10 ? digits.slice(-10) : digits;
}

function normalizeMoney(value) {
  if (typeof value === "number") return value;
  const parsed = Number(String(value || "").replace(/[^0-9.-]/g, ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizeDate(value) {
  if (!value) return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().slice(0, 10);
}
