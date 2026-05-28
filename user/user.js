import { supabaseClient, requireRole, signOut, config } from "../services/supabaseClient.js";
import { CRM_LEAD_FIELDS, STANDARD_LEAD_STAGES } from "../js/crmLeadSchema.js";
import { initDataInsights } from "../js/dataInsights.js?v=2";

let profile = null;
let leads = [];
let users = [];
let leadPage = 0;
let dataInsights = null;
const LEAD_PAGE_SIZE = 200;

document.addEventListener("DOMContentLoaded", bootUserPortal);

async function bootUserPortal() {
  profile = await requireRole(allowedRolesForPortal());
  if (!profile) return;

  document.getElementById("profile-name").textContent = profile.full_name || profile.email;
  document.getElementById("profile-role").textContent = profile.role.replace(/_/g, " ");
  document.getElementById("logout-btn").addEventListener("click", signOut);
  document.getElementById("refresh-btn").addEventListener("click", () => loadAssignedLeads(false));
  document.getElementById("load-more-btn")?.addEventListener("click", () => loadAssignedLeads(true));

  document.querySelectorAll(".nav button").forEach((button) => {
    button.addEventListener("click", () => switchView(button.dataset.view));
  });

  const stageFilter = document.getElementById("stage-filter");
  const leadStages = config.leadStages || STANDARD_LEAD_STAGES;
  stageFilter.innerHTML = '<option value="">All Stages</option>' + leadStages.map((stage) => `<option>${stage}</option>`).join("");
  stageFilter.addEventListener("change", renderLeads);
  document.getElementById("lead-search")?.addEventListener("input", renderLeads);
  document.getElementById("contact-filter")?.addEventListener("change", renderLeads);
  document.addEventListener("click", handleCopyClick);
  document.querySelectorAll("#user-contact-chips [data-contact-filter]").forEach((button) => {
    button.addEventListener("click", () => {
      const filter = button.dataset.contactFilter || "";
      const select = document.getElementById("contact-filter");
      if (select) select.value = filter;
      updateContactChips(filter);
      renderLeads();
    });
  });

  await loadAssignedLeads(false);
  if (profile.role === "sales_manager" || profile.role === "manager") {
    await loadUsers();
    dataInsights = initDataInsights({
      rootId: "data-insights-root",
      supabaseClient,
      profile,
      getUsers: () => users,
      canAssign: true
    });
  }
}

function allowedRolesForPortal() {
  const path = window.location.pathname;
  if (path.includes("/manager/")) return ["manager"];
  if (path.includes("/technical/")) return ["technical"];
  if (path.includes("/viewer/")) return ["viewer"];
  return ["user"];
}

function switchView(view) {
  document.querySelectorAll(".nav button").forEach((button) => button.classList.toggle("active", button.dataset.view === view));
  document.querySelectorAll(".view").forEach((section) => section.classList.add("hidden"));
  document.getElementById(`view-${view}`).classList.remove("hidden");
  if (view === "insights" && dataInsights && !dataInsights.isLoaded()) dataInsights.refresh();
}

async function loadAssignedLeads(append) {
  if (!append) leadPage = 0;
  const from = leadPage * LEAD_PAGE_SIZE;
  const to = from + LEAD_PAGE_SIZE - 1;
  const query = supabaseClient
    .from("crm_leads")
    .select("*")
    .order("updated_at", { ascending: false })
    .range(from, to);

  if (["user", "sales_executive"].includes(String(profile.role || "").toLowerCase())) {
    query.eq(CRM_LEAD_FIELDS.assignedTo, profile.id);
  }

  const { data, error } = await query;
  if (error) {
    document.getElementById("lead-body").innerHTML = `<tr><td colspan="11">${escapeHtml(error.message)}</td></tr>`;
    return;
  }

  leads = append ? leads.concat(data || []) : (data || []);
  leadPage += 1;
  const loadMore = document.getElementById("load-more-btn");
  if (loadMore) loadMore.disabled = (data || []).length < LEAD_PAGE_SIZE;
  renderLeads();
}

async function loadUsers() {
  const { data, error } = await supabaseClient
    .from("crm_users")
    .select("*")
    .order("created_at", { ascending: false });
  if (!error) users = data || [];
}

function renderLeads() {
  const stage = document.getElementById("stage-filter").value;
  const search = document.getElementById("lead-search")?.value.trim().toLowerCase() || "";
  const contactFilter = document.getElementById("contact-filter")?.value || "";
  const visible = (stage ? leads.filter((lead) => lead.stage === stage) : leads).filter((lead) => {
    if (!matchesContactFilter(lead, contactFilter)) return false;
    if (!search) return true;
    const cleanSearch = cleanPhone(search);
    const searchable = [
      lead[CRM_LEAD_FIELDS.bidderName],
      lead[CRM_LEAD_FIELDS.tenderTitle],
      lead[CRM_LEAD_FIELDS.contactNumber1],
      lead[CRM_LEAD_FIELDS.contactNumber2],
      lead[CRM_LEAD_FIELDS.contactNumber3],
      lead[CRM_LEAD_FIELDS.email],
      lead[CRM_LEAD_FIELDS.address],
      cleanSearch ? cleanPhone(lead[CRM_LEAD_FIELDS.contactNumber1]) : "",
      cleanSearch ? cleanPhone(lead[CRM_LEAD_FIELDS.contactNumber2]) : "",
      cleanSearch ? cleanPhone(lead[CRM_LEAD_FIELDS.contactNumber3]) : ""
    ].join(" ").toLowerCase();
    return searchable.includes(search) || (cleanSearch && searchable.includes(cleanSearch));
  });
  updateContactChips(contactFilter);
  const overdue = visible.filter((lead) => lead.next_followup_at && new Date(lead.next_followup_at) < new Date());
  const canEdit = profile.role !== "viewer";

  document.getElementById("metric-assigned").textContent = visible.length;
  document.getElementById("metric-hot").textContent = visible.filter((lead) => lead.priority === "Hot").length;
  document.getElementById("metric-overdue").textContent = overdue.length;

  document.getElementById("lead-body").innerHTML = visible.map((lead) => `
    <tr>
      <td><span class="badge ${String(lead.priority || "Cold").toLowerCase()}">${escapeHtml(lead.priority || "Cold")}</span></td>
      <td>${escapeHtml(lead[CRM_LEAD_FIELDS.bidderName])}<br><span class="muted">${escapeHtml(lead[CRM_LEAD_FIELDS.category] || "")}</span></td>
      <td>${escapeHtml(lead[CRM_LEAD_FIELDS.tenderTitle])}</td>
      <td>${formatMoney(lead[CRM_LEAD_FIELDS.awardedValue])}</td>
      <td>${renderContactNumber(lead[CRM_LEAD_FIELDS.contactNumber1])}</td>
      <td>${renderSecondaryContacts(lead)}</td>
      <td>${renderEmail(lead[CRM_LEAD_FIELDS.email])}</td>
      <td><span class="contact-address">${escapeHtml(lead[CRM_LEAD_FIELDS.address] || "-")}</span></td>
      <td>${stageSelect(lead, canEdit)}</td>
      <td><input class="input" type="datetime-local" data-followup="${lead.id}" ${canEdit ? "" : "disabled"}></td>
      <td>
        ${canEdit ? `<button class="btn secondary" data-save="${lead.id}">Save</button>` : ""}
        ${lead[CRM_LEAD_FIELDS.contactNumber1] ? `<a class="btn" href="https://wa.me/${toWhatsAppNumber(lead[CRM_LEAD_FIELDS.contactNumber1])}?text=${encodeURIComponent(defaultWhatsappMessage())}" target="_blank" rel="noopener">WhatsApp</a>` : ""}
      </td>
    </tr>
  `).join("");

  document.querySelectorAll("[data-save]").forEach((button) => {
    button.addEventListener("click", () => saveLeadUpdate(button.dataset.save));
  });
}

function stageSelect(lead, canEdit) {
  const leadStages = config.leadStages || STANDARD_LEAD_STAGES;
  return `<select data-stage="${lead.id}" ${canEdit ? "" : "disabled"}>${leadStages.map((stage) => `<option ${stage === lead.stage ? "selected" : ""}>${stage}</option>`).join("")}</select>`;
}

async function saveLeadUpdate(leadId) {
  const stage = document.querySelector(`[data-stage="${leadId}"]`).value;
  const followupValue = document.querySelector(`[data-followup="${leadId}"]`).value;
  const payload = {
    [CRM_LEAD_FIELDS.stage]: stage,
    [CRM_LEAD_FIELDS.updatedAt]: new Date().toISOString(),
    [CRM_LEAD_FIELDS.nextFollowupAt]: followupValue ? new Date(followupValue).toISOString() : null
  };

  const { error } = await supabaseClient.from("crm_leads").update(payload).eq(CRM_LEAD_FIELDS.id, leadId);
  if (error) return alert(error.message);

  await supabaseClient.from("lead_activities").insert({
    lead_id: leadId,
    actor_id: profile.id,
    activity_type: "stage_update",
    summary: `Stage updated to ${stage}`,
    metadata: payload
  });

  if (followupValue) {
    await supabaseClient.from("followups").insert({
      lead_id: leadId,
      assigned_to: profile.id,
      due_at: payload.next_followup_at,
      status: "open",
      title: `Follow up: ${stage}`
    });
  }

  await loadAssignedLeads();
}

function escapeHtml(value) {
  return String(value || "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
}

function renderContactNumber(value) {
  const cleaned = cleanPhone(value);
  if (!cleaned) return "-";
  return `
    <div class="contact-actions">
      <a href="tel:${cleaned}">${escapeHtml(value)}</a>
      <a class="mini-action" href="https://wa.me/${toWhatsAppNumber(value)}?text=${encodeURIComponent(defaultWhatsappMessage())}" target="_blank" rel="noopener">WA</a>
      <button class="mini-action copy-action" type="button" data-copy-contact="${escapeHtml(value)}">Copy</button>
    </div>
  `;
}

function renderSecondaryContacts(lead) {
  const numbers = [lead[CRM_LEAD_FIELDS.contactNumber2], lead[CRM_LEAD_FIELDS.contactNumber3]].filter((value) => cleanPhone(value));
  return numbers.length ? numbers.map(renderContactNumber).join("") : "-";
}

function renderEmail(value) {
  const email = String(value || "").trim();
  return email ? `<div class="contact-actions"><a href="mailto:${escapeHtml(email)}">${escapeHtml(email)}</a><button class="mini-action copy-action" type="button" data-copy-contact="${escapeHtml(email)}">Copy</button></div>` : "-";
}

function matchesContactFilter(lead, filter) {
  const has1 = Boolean(cleanPhone(lead[CRM_LEAD_FIELDS.contactNumber1]));
  const has2 = Boolean(cleanPhone(lead[CRM_LEAD_FIELDS.contactNumber2]));
  const has3 = Boolean(cleanPhone(lead[CRM_LEAD_FIELDS.contactNumber3]));
  const hasPhone = has1 || has2 || has3;
  const hasEmail = Boolean(String(lead[CRM_LEAD_FIELDS.email] || "").trim());
  if (!filter) return true;
  if (filter === "has_any_phone") return hasPhone;
  if (filter === "has_phone_1") return has1;
  if (filter === "has_phone_2") return has2;
  if (filter === "has_phone_3") return has3;
  if (filter === "no_phone") return !hasPhone;
  if (filter === "has_email") return hasEmail;
  if (filter === "no_email") return !hasEmail;
  if (filter === "phone_email") return hasPhone && hasEmail;
  if (filter === "missing_phone_email") return !hasPhone && !hasEmail;
  return true;
}

function updateContactChips(filter) {
  document.querySelectorAll("#user-contact-chips [data-contact-filter]").forEach((button) => {
    button.classList.toggle("active", (button.dataset.contactFilter || "") === (filter || ""));
  });
}

function cleanPhone(value) {
  return String(value || "").replace(/\D/g, "");
}

function toWhatsAppNumber(value) {
  const digits = cleanPhone(value);
  if (!digits) return "";
  return digits.length === 10 ? `91${digits}` : digits;
}

function defaultWhatsappMessage() {
  return "Hello, this is from Adhunik Switchgears regarding your MES tender.";
}

async function handleCopyClick(event) {
  const button = event.target.closest("[data-copy-contact]");
  if (!button) return;
  await navigator.clipboard?.writeText(button.dataset.copyContact || "");
  showToast("Copied");
}

function showToast(message) {
  let toast = document.getElementById("crm-toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "crm-toast";
    toast.className = "crm-toast";
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 1400);
}

function formatMoney(value) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(Number(value) || 0);
}
