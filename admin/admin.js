import { supabaseClient, requireRole, signOut } from "../services/supabaseClient.js";
import { parseTenderWorkbook, buildLeadPayload } from "../uploads/excelImport.js";
import { suggestOwner } from "../services/leadScoring.js";
import { CRM_LEAD_FIELDS } from "../js/crmLeadSchema.js";
import { initDataInsights } from "../js/dataInsights.js?v=2";

let profile = null;
let parsedUpload = null;
let lastUploadId = null;
let dataInsights = null;
let users = [];
let leads = [];
let selectedLeadIds = new Set();
let leadPage = 1;
let leadPageSize = 50;
let leadTotalCount = 0;
let leadSearchTimer = null;
const EXISTING_TENDER_ID_PAGE_SIZE = 1000;
const LEAD_INSERT_CHUNK_SIZE = 50;
const LEAD_INSERT_MAX_ATTEMPTS = 2;
const DISABLED_LEAD_ON_CONFLICT = "tender_id,bid_number,bidder_name";
const DISABLED_USER_ON_CONFLICT = "email";

document.addEventListener("DOMContentLoaded", bootAdmin);

async function bootAdmin() {
  profile = await requireRole(["admin"]);
  if (!profile) return;

  document.getElementById("profile-name").textContent = profile.full_name || profile.email;
  document.getElementById("profile-role").textContent = profile.role.replace(/_/g, " ");
  document.getElementById("logout-btn").addEventListener("click", signOut);
  document.addEventListener("click", handleCopyClick);
  document.querySelectorAll(".nav button").forEach((button) => {
    button.addEventListener("click", () => switchView(button.dataset.view));
  });

  bindUploadUi();
  bindUserUi();
  bindLeadAllocationUi();
  document.getElementById("refresh-leads-btn").addEventListener("click", () => loadLeads({ page: leadPage }));
  document.getElementById("auto-assign-btn").addEventListener("click", autoAssignUnassigned);
  document.getElementById("unassign-selected-btn")?.addEventListener("click", unassignSelectedLeads);
  document.getElementById("unassign-all-btn")?.addEventListener("click", unassignAllLeads);
  document.getElementById("export-contacts-btn")?.addEventListener("click", exportContactList);

  await Promise.all([loadUsers(), loadLeads(false), loadUploadHistory()]);
  dataInsights = initDataInsights({
    rootId: "data-insights-root",
    supabaseClient,
    profile,
    getUsers: () => users,
    canAssign: true
  });
}

function switchView(view) {
  document.querySelectorAll(".nav button").forEach((button) => button.classList.toggle("active", button.dataset.view === view));
  document.querySelectorAll(".view").forEach((section) => section.classList.add("hidden"));
  document.getElementById(`view-${view}`).classList.remove("hidden");
  if (view === "insights" && dataInsights && !dataInsights.isLoaded()) dataInsights.refresh();
}

function bindUploadUi() {
  const input = document.getElementById("file-input");
  const dropzone = document.getElementById("dropzone");
  document.getElementById("preview-btn").addEventListener("click", previewSelectedFile);
  document.getElementById("import-btn").addEventListener("click", importReadyLeads);
  document.getElementById("rollback-btn").addEventListener("click", rollbackLastUpload);

  ["dragenter", "dragover"].forEach((eventName) => {
    dropzone.addEventListener(eventName, (event) => {
      event.preventDefault();
      dropzone.classList.add("dragging");
    });
  });

  ["dragleave", "drop"].forEach((eventName) => {
    dropzone.addEventListener(eventName, (event) => {
      event.preventDefault();
      dropzone.classList.remove("dragging");
    });
  });

  dropzone.addEventListener("drop", (event) => {
    if (event.dataTransfer.files.length) input.files = event.dataTransfer.files;
    previewSelectedFile();
  });
}

async function previewSelectedFile() {
  const file = document.getElementById("file-input").files[0];
  if (!file) {
    setStatus("Select an Excel or CSV file first.");
    return;
  }

  setStatus("Parsing workbook and validating columns...");
  parsedUpload = await parseTenderWorkbook(file);
  renderPreview(parsedUpload.rows.slice(0, 100));
  document.getElementById("import-btn").disabled = parsedUpload.validRows === 0;
  setStatus(`${parsedUpload.totalRows} rows parsed. ${parsedUpload.validRows} ready, ${parsedUpload.invalidRows} need review.`);
}

function renderPreview(rows) {
  document.getElementById("preview-wrap").classList.remove("hidden");
  document.getElementById("preview-body").innerHTML = rows.map((row) => `
    <tr>
      <td>${escapeHtml(row.import_status)}</td>
      <td>${escapeHtml(row.tender_id)}<br><span class="muted">${escapeHtml(row.tender_title)}</span></td>
      <td>${escapeHtml(row.bidder_name)}</td>
      <td>${formatMoney(row.awarded_value)}</td>
      <td>${escapeHtml(row[CRM_LEAD_FIELDS.category])}<br><span class="muted">${escapeHtml(row[CRM_LEAD_FIELDS.mesZone])}</span></td>
      <td><span class="badge ${row[CRM_LEAD_FIELDS.priority].toLowerCase()}">${row[CRM_LEAD_FIELDS.priority]} ${row[CRM_LEAD_FIELDS.leadScore]}</span></td>
      <td>${escapeHtml(row.errors.concat(row.duplicate_key ? ["Duplicate in file"] : []).join(", "))}</td>
    </tr>
  `).join("");
}

async function importReadyLeads() {
  if (!parsedUpload) return;
  const readyRows = parsedUpload.rows.filter((row) => row.import_status === "ready");
  if (!readyRows.length) return;

  setStatus("Creating upload log...");
  const { data: upload, error: uploadError } = await supabaseClient
    .from("upload_history")
    .insert({
      file_name: parsedUpload.fileName,
      uploaded_by: profile.id,
      total_rows: parsedUpload.totalRows,
      valid_rows: parsedUpload.validRows,
      invalid_rows: parsedUpload.invalidRows,
      status: "processing"
    })
    .select()
    .single();

  if (uploadError) {
    setStatus(uploadError.message);
    return;
  }

  lastUploadId = upload.id;
  const payload = [];
  readyRows.forEach((row) => {
    payload.push(buildLeadPayload(row, upload.id, null));
  });

  console.log("[Import Ready Leads] insert payload", {
    totalRows: payload.length,
    sampleRows: payload.slice(0, LEAD_INSERT_CHUNK_SIZE)
  });
  console.log("[Import Ready Leads] disabled onConflict column", DISABLED_LEAD_ON_CONFLICT);

  setStatus("Checking existing Tender IDs before insert...");
  const { existingTenderIds, error: duplicateCheckError } = await fetchExistingTenderIds();

  if (duplicateCheckError) {
    console.error("[Import Ready Leads] duplicate check failed", {
      failedRows: payload,
      insertPayload: payload,
      supabaseError: duplicateCheckError
    });
    await supabaseClient
      .from("upload_history")
      .update({ status: "failed", completed_at: new Date().toISOString() })
      .eq("id", upload.id);
    setStatus(duplicateCheckError.message);
    return;
  }

  const duplicateRows = payload.filter((lead) => existingTenderIds.has(lead[CRM_LEAD_FIELDS.tenderId]));
  const insertPayload = payload.filter((lead) => !existingTenderIds.has(lead[CRM_LEAD_FIELDS.tenderId]));

  if (duplicateRows.length) {
    console.warn("[Import Ready Leads] skipped duplicate tender_id rows", duplicateRows);
  }
  console.log("[Import Ready Leads] final insert payload", {
    totalRows: insertPayload.length,
    duplicateRows: duplicateRows.length,
    chunkSize: LEAD_INSERT_CHUNK_SIZE,
    sampleRows: insertPayload.slice(0, LEAD_INSERT_CHUNK_SIZE)
  });

  let error = null;
  let insertedCount = 0;
  if (insertPayload.length) {
    const result = await insertLeadChunks(insertPayload, existingTenderIds, (progress) => {
      setStatus(`Importing leads ${progress.inserted}/${progress.total} in ${progress.totalChunks} chunks...`);
    });
    error = result.error;
    insertedCount = result.insertedCount;
  } else {
    setStatus("No new leads to insert after duplicate Tender ID check.");
  }

  if (error) {
    console.error("[Import Ready Leads] insert failed", {
      failedRows: error.failedRows || insertPayload,
      insertPayload,
      supabaseError: error.supabaseError || error
    });
  }

  await supabaseClient
    .from("upload_history")
    .update({
      status: error ? "failed" : "completed",
      completed_at: new Date().toISOString()
    })
    .eq("id", upload.id);

  if (error) {
    setStatus(error.message);
    return;
  }

  document.getElementById("rollback-btn").disabled = false;
  setStatus(`Import complete. ${insertedCount} leads inserted. ${duplicateRows.length} duplicate Tender IDs skipped.`);
  await Promise.all([loadLeads(), loadUploadHistory()]);
}

async function fetchExistingTenderIds() {
  const existingTenderIds = new Set();
  let from = 0;

  while (true) {
    const to = from + EXISTING_TENDER_ID_PAGE_SIZE - 1;
    const { data, error } = await supabaseClient
      .from("crm_leads")
      .select(CRM_LEAD_FIELDS.tenderId)
      .order(CRM_LEAD_FIELDS.id, { ascending: true })
      .range(from, to);

    if (error) {
      return { existingTenderIds, error };
    }

    (data || []).forEach((lead) => {
      if (lead[CRM_LEAD_FIELDS.tenderId]) existingTenderIds.add(lead[CRM_LEAD_FIELDS.tenderId]);
    });

    if (!data || data.length < EXISTING_TENDER_ID_PAGE_SIZE) {
      return { existingTenderIds, error: null };
    }

    from += EXISTING_TENDER_ID_PAGE_SIZE;
  }
}

async function insertLeadChunks(insertPayload, existingTenderIds, onProgress) {
  const chunks = chunkRows(insertPayload, LEAD_INSERT_CHUNK_SIZE);
  let insertedCount = 0;

  for (let index = 0; index < chunks.length; index += 1) {
    let chunk = chunks[index].filter((lead) => !existingTenderIds.has(lead[CRM_LEAD_FIELDS.tenderId]));
    if (!chunk.length) continue;

    for (let attempt = 1; attempt <= LEAD_INSERT_MAX_ATTEMPTS; attempt += 1) {
      const { error } = await supabaseClient.from("crm_leads").insert(chunk);

      if (!error) {
        chunk.forEach((lead) => existingTenderIds.add(lead[CRM_LEAD_FIELDS.tenderId]));
        insertedCount += chunk.length;
        onProgress?.({
          inserted: insertedCount,
          total: insertPayload.length,
          chunkIndex: index + 1,
          totalChunks: chunks.length
        });
        break;
      }

      console.error("[Import Ready Leads] chunk insert failed", {
        failedRows: chunk,
        insertPayload,
        supabaseError: error,
        chunkIndex: index + 1,
        totalChunks: chunks.length,
        attempt
      });

      if (attempt >= LEAD_INSERT_MAX_ATTEMPTS) {
        return {
          insertedCount,
          error: {
            message: error.message,
            failedRows: chunk,
            supabaseError: error
          }
        };
      }

      const refreshed = await fetchExistingTenderIds();
      if (refreshed.error) {
        return {
          insertedCount,
          error: {
            message: refreshed.error.message,
            failedRows: chunk,
            supabaseError: refreshed.error
          }
        };
      }

      refreshed.existingTenderIds.forEach((tenderId) => existingTenderIds.add(tenderId));
      chunk = chunk.filter((lead) => !existingTenderIds.has(lead[CRM_LEAD_FIELDS.tenderId]));

      if (!chunk.length) {
        break;
      }
    }
  }

  return { insertedCount, error: null };
}

function chunkRows(rows, size) {
  const chunks = [];
  for (let index = 0; index < rows.length; index += size) {
    chunks.push(rows.slice(index, index + size));
  }
  return chunks;
}

async function rollbackLastUpload() {
  if (!lastUploadId || !confirm("Rollback leads from the last upload?")) return;
  const { error } = await supabaseClient.from("crm_leads").delete().eq("upload_id", lastUploadId);
  if (error) {
    setStatus(error.message);
    return;
  }
  await supabaseClient.from("upload_history").update({ status: "rolled_back" }).eq("id", lastUploadId);
  setStatus("Last upload rolled back.");
  await loadLeads();
}

async function loadUsers() {
  const { data, error } = await supabaseClient
    .from("crm_users")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) return;
  users = data || [];
  renderAssignmentControls();
  document.getElementById("user-body").innerHTML = users.map((user) => `
    <tr><td>${escapeHtml(displayUserName(user))}<br><span class="muted">${escapeHtml(user.email)}</span></td><td>${escapeHtml(user.role)}</td><td>${escapeHtml(user.territory || user.department || "-")}</td><td>${user.active === false || user.is_active === false ? "Inactive" : "Active"}</td></tr>
  `).join("");
}

function bindUserUi() {
  document.getElementById("save-user-btn").addEventListener("click", async () => {
    const authId = document.getElementById("user-auth-id")?.value.trim();
    const name = document.getElementById("user-name").value.trim();
    const payload = {
      email: document.getElementById("user-email").value.trim().toLowerCase(),
      name,
      full_name: name,
      role: document.getElementById("user-role").value,
      territory: document.getElementById("user-territory")?.value.trim() || document.getElementById("user-department")?.value.trim() || "",
      product_specialization: document.getElementById("user-product-specialization")?.value.trim() || "",
      department: document.getElementById("user-department")?.value.trim() || "",
      phone: document.getElementById("user-phone")?.value.trim() || "",
      active: true,
      is_active: true,
      created_by: profile.id
    };
    if (authId) payload.auth_user_id = authId;
    const password = document.getElementById("user-password")?.value;
    if (password) payload.password = password;

    if (!payload.email || !payload.full_name) return alert("Email and full name are required.");

    console.log("[Admin Users] insert payload", payload);
    console.log("[Admin Users] disabled onConflict column", DISABLED_USER_ON_CONFLICT);
    const { error } = await supabaseClient.from("crm_users").insert(payload);
    if (error) {
      console.error("[Admin Users] Supabase error object", error);
      console.error("[Admin Users] failed insert rows", [payload]);
    }
    if (error) return alert(error.message);
    await loadUsers();
  });
}

function bindLeadAllocationUi() {
  document.getElementById("assign-selected-btn")?.addEventListener("click", assignSelectedLeads);
  const canBulkControl = canControlAssignments();
  ["unassign-selected-btn", "unassign-all-btn"].forEach((id) => {
    const button = document.getElementById(id);
    if (button) button.hidden = !canBulkControl;
  });
  ["assignment-filter", "lead-user-filter", "territory-filter", "electrical-filter", "lead-sort", "contact-filter"].forEach((id) => {
    document.getElementById(id)?.addEventListener("change", () => loadLeads({ page: 1 }));
  });
  document.querySelectorAll("#admin-contact-chips [data-contact-filter]").forEach((button) => {
    button.addEventListener("click", () => {
      const filter = button.dataset.contactFilter || "";
      const select = document.getElementById("contact-filter");
      if (select) select.value = filter;
      updateContactChips(filter);
      loadLeads({ page: 1 });
    });
  });
  ["lead-search", "mes-zone-filter"].forEach((id) => {
    document.getElementById(id)?.addEventListener("input", () => {
      clearTimeout(leadSearchTimer);
      leadSearchTimer = setTimeout(() => loadLeads({ page: 1 }), 300);
    });
  });
  document.getElementById("lead-page-size")?.addEventListener("change", (event) => {
    leadPageSize = Number(event.target.value) || 50;
    loadLeads({ page: 1 });
  });
  document.getElementById("lead-first-page")?.addEventListener("click", () => loadLeads({ page: 1 }));
  document.getElementById("lead-prev-page")?.addEventListener("click", () => loadLeads({ page: Math.max(1, leadPage - 1) }));
  document.getElementById("lead-next-page")?.addEventListener("click", () => loadLeads({ page: Math.min(totalLeadPages(), leadPage + 1) }));
  document.getElementById("lead-last-page")?.addEventListener("click", () => loadLeads({ page: totalLeadPages() }));
  document.getElementById("select-all-leads")?.addEventListener("change", (event) => {
    if (event.target.checked) {
      leads.forEach((lead) => selectedLeadIds.add(lead.id));
    } else {
      leads.forEach((lead) => selectedLeadIds.delete(lead.id));
    }
    renderLeads();
  });
}

function renderAssignmentControls() {
  const salesUsers = assignableUsers();
  const userOptions = salesUsers.map((user) => `<option value="${user.id}">${escapeHtml(displayUserName(user))}</option>`).join("");
  const assignSelect = document.getElementById("assign-user-select");
  if (assignSelect) assignSelect.innerHTML = `<option value="">Sales Executive</option>${userOptions}`;

  const userFilter = document.getElementById("lead-user-filter");
  if (userFilter) userFilter.innerHTML = `<option value="">All Users</option>${userOptions}`;

  renderTerritoryFilter();
}

function renderTerritoryFilter() {
  const territoryFilter = document.getElementById("territory-filter");
  if (!territoryFilter) return;
  const current = territoryFilter.value;
  const territories = Array.from(new Set([
    ...users.map((user) => user.territory || user.department),
    ...leads.map((lead) => lead[CRM_LEAD_FIELDS.mesZone])
  ].filter(Boolean))).sort();
  territoryFilter.innerHTML = `<option value="">All Territories</option>${territories.map((territory) => `<option ${territory === current ? "selected" : ""}>${escapeHtml(territory)}</option>`).join("")}`;
}

async function loadLeads(options = {}) {
  if (!options || typeof options !== "object") options = {};
  leadPage = Math.max(1, Number(options.page) || 1);
  leadPageSize = Number(document.getElementById("lead-page-size")?.value) || leadPageSize || 50;
  selectedLeadIds.clear();
  renderLeadSkeleton();

  const assignmentFilter = document.getElementById("assignment-filter")?.value || "";
  const userFilter = document.getElementById("lead-user-filter")?.value || "";
  const territoryFilter = document.getElementById("territory-filter")?.value || "";
  const search = document.getElementById("lead-search")?.value.trim() || "";
  const electricalFilter = document.getElementById("electrical-filter")?.value || "";
  const contactFilter = document.getElementById("contact-filter")?.value || "";
  const mesZoneFilter = document.getElementById("mes-zone-filter")?.value.trim() || "";
  const sort = parseLeadSort(document.getElementById("lead-sort")?.value || "created_at_desc");
  const from = (leadPage - 1) * leadPageSize;
  const to = from + leadPageSize - 1;

  let query = supabaseClient
    .from("crm_leads")
    .select("*", { count: "exact" });

  if (assignmentFilter === "assigned") query = query.not(CRM_LEAD_FIELDS.assignedTo, "is", null);
  if (assignmentFilter === "unassigned") query = query.is(CRM_LEAD_FIELDS.assignedTo, null);
  if (userFilter) query = query.eq(CRM_LEAD_FIELDS.assignedTo, userFilter);
  if (territoryFilter) query = query.ilike(CRM_LEAD_FIELDS.mesZone, `%${escapeLike(territoryFilter)}%`);
  if (mesZoneFilter) query = query.ilike(CRM_LEAD_FIELDS.mesZone, `%${escapeLike(mesZoneFilter)}%`);
  if (electricalFilter === "electrical") query = query.ilike(CRM_LEAD_FIELDS.category, "%Electrical%");
  if (electricalFilter === "general") query = query.not(CRM_LEAD_FIELDS.category, "ilike", "%Electrical%");
  query = applyContactFilter(query, contactFilter);
  if (search) {
    const safeSearch = escapeLike(search);
    const phoneSearch = cleanPhone(search);
    query = query.or([
      `${CRM_LEAD_FIELDS.bidderName}.ilike.%${safeSearch}%`,
      `${CRM_LEAD_FIELDS.tenderTitle}.ilike.%${safeSearch}%`,
      `${CRM_LEAD_FIELDS.address}.ilike.%${safeSearch}%`,
      `${CRM_LEAD_FIELDS.organisationChain}.ilike.%${safeSearch}%`,
      `${CRM_LEAD_FIELDS.email}.ilike.%${safeSearch}%`,
      `${CRM_LEAD_FIELDS.contactNumber1}.ilike.%${safeSearch}%`,
      `${CRM_LEAD_FIELDS.contactNumber2}.ilike.%${safeSearch}%`,
      `${CRM_LEAD_FIELDS.contactNumber3}.ilike.%${safeSearch}%`,
      ...(phoneSearch && phoneSearch !== safeSearch ? [
        `${CRM_LEAD_FIELDS.contactNumber1}.ilike.%${escapeLike(phoneSearch)}%`,
        `${CRM_LEAD_FIELDS.contactNumber2}.ilike.%${escapeLike(phoneSearch)}%`,
        `${CRM_LEAD_FIELDS.contactNumber3}.ilike.%${escapeLike(phoneSearch)}%`
      ] : [])
    ].join(","));
  }

  const { data, error, count } = await query
    .order(sort.field, { ascending: sort.ascending, nullsFirst: sort.nullsFirst })
    .range(from, to);

  if (error) {
    console.error("[Lead Allocation] fetch failed", error);
    document.getElementById("lead-body").innerHTML = `<tr><td colspan="13">${escapeHtml(error.message)}</td></tr>`;
    leadTotalCount = 0;
    updateLeadPagination();
    return;
  }

  leadTotalCount = count || 0;
  const maxPage = totalLeadPages();
  if (leadPage > maxPage) {
    await loadLeads({ page: maxPage });
    return;
  }

  leads = data || [];
  updateContactChips(contactFilter);
  document.getElementById("metric-leads").textContent = leadTotalCount;
  document.getElementById("metric-hot").textContent = leads.filter((lead) => lead.priority === "Hot").length;
  renderTerritoryFilter();
  renderLeads();
  updateLeadPagination();
  await loadAssignmentHistory();
}

function renderLeads() {
  document.getElementById("selected-leads-count").textContent = `${selectedLeadIds.size} selected`;
  const selectAll = document.getElementById("select-all-leads");
  if (selectAll) {
    selectAll.checked = leads.length > 0 && leads.every((lead) => selectedLeadIds.has(lead.id));
    selectAll.indeterminate = selectedLeadIds.size > 0 && !selectAll.checked;
  }

  const leadBody = document.getElementById("lead-body");
  console.log("[Lead Allocation] rendered row count", leads.length);

  if (!leads.length) {
    leadBody.innerHTML = `
      <tr>
        <td colspan="13">
          <div class="empty-state">
            <strong>No leads found</strong>
            <span>Imported leads will appear here. Clear filters or refresh to load assigned and unassigned leads.</span>
          </div>
        </td>
      </tr>
    `;
    return;
  }

  leadBody.innerHTML = leads.map((lead) => {
    const assignedTo = lead[CRM_LEAD_FIELDS.assignedTo] || lead.owner || null;
    const isAssigned = Boolean(assignedTo);
    return `
    <tr>
      <td><input type="checkbox" data-lead-select="${lead.id}" ${selectedLeadIds.has(lead.id) ? "checked" : ""}></td>
      <td><span class="badge ${String(lead.priority || "Cold").toLowerCase()}">${escapeHtml(lead.priority || "Cold")}</span></td>
      <td>${escapeHtml(lead[CRM_LEAD_FIELDS.bidderName])}<br><span class="muted">${escapeHtml(lead[CRM_LEAD_FIELDS.category] || "General")}</span></td>
      <td>${escapeHtml(lead[CRM_LEAD_FIELDS.tenderTitle])}</td>
      <td>${formatMoney(lead[CRM_LEAD_FIELDS.awardedValue])}</td>
      <td>${escapeHtml(lead[CRM_LEAD_FIELDS.mesZone] || "-")}</td>
      <td>${renderContactNumber(lead[CRM_LEAD_FIELDS.contactNumber1])}</td>
      <td>${renderSecondaryContacts(lead)}</td>
      <td>${renderEmail(lead[CRM_LEAD_FIELDS.email])}</td>
      <td><span class="contact-address">${escapeHtml(lead[CRM_LEAD_FIELDS.address] || "-")}</span></td>
      <td>${escapeHtml(isAssigned ? ownerName(assignedTo) : "Unassigned")}</td>
      <td>${escapeHtml(isAssigned ? lead[CRM_LEAD_FIELDS.assignmentMode] || "Assigned" : "Pending")}<br><span class="muted">${formatDateTime(lead[CRM_LEAD_FIELDS.assignmentTimestamp])}</span></td>
      <td>${escapeHtml(lead[CRM_LEAD_FIELDS.stage])}</td>
    </tr>
  `;
  }).join("");

  document.querySelectorAll("[data-lead-select]").forEach((checkbox) => {
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) selectedLeadIds.add(checkbox.dataset.leadSelect);
      else selectedLeadIds.delete(checkbox.dataset.leadSelect);
      renderLeads();
    });
  });
}

function renderLeadSkeleton() {
  const leadBody = document.getElementById("lead-body");
  if (!leadBody) return;
  const rows = Math.min(leadPageSize || 50, 10);
  leadBody.innerHTML = Array.from({ length: rows }, () => `
    <tr class="skeleton-row">
      <td><span class="skel skel-check"></span></td>
      <td><span class="skel skel-pill"></span></td>
      <td><span class="skel skel-wide"></span><br><span class="skel skel-short"></span></td>
      <td><span class="skel skel-wide"></span><br><span class="skel skel-mid"></span></td>
      <td><span class="skel skel-mid"></span></td>
      <td><span class="skel skel-short"></span></td>
      <td><span class="skel skel-mid"></span></td>
      <td><span class="skel skel-mid"></span></td>
      <td><span class="skel skel-mid"></span></td>
      <td><span class="skel skel-wide"></span></td>
      <td><span class="skel skel-mid"></span></td>
      <td><span class="skel skel-mid"></span></td>
      <td><span class="skel skel-short"></span></td>
    </tr>
  `).join("");
}

function updateLeadPagination() {
  const totalPages = totalLeadPages();
  const start = leadTotalCount ? (leadPage - 1) * leadPageSize + 1 : 0;
  const end = leadTotalCount ? Math.min(leadPage * leadPageSize, leadTotalCount) : 0;
  const countLabel = document.getElementById("lead-page-count");
  const pageLabel = document.getElementById("lead-page-label");
  if (countLabel) countLabel.textContent = `Showing ${formatNumber(start)}-${formatNumber(end)} of ${formatNumber(leadTotalCount)} Leads`;
  if (pageLabel) pageLabel.textContent = `Page ${formatNumber(leadPage)} of ${formatNumber(totalPages)}`;

  const atFirst = leadPage <= 1;
  const atLast = leadPage >= totalPages;
  document.getElementById("lead-first-page").disabled = atFirst;
  document.getElementById("lead-prev-page").disabled = atFirst;
  document.getElementById("lead-next-page").disabled = atLast;
  document.getElementById("lead-last-page").disabled = atLast;
}

function totalLeadPages() {
  return Math.max(1, Math.ceil(leadTotalCount / leadPageSize));
}

function parseLeadSort(value) {
  const sortMap = {
    created_at_desc: [CRM_LEAD_FIELDS.createdAt, false],
    created_at_asc: [CRM_LEAD_FIELDS.createdAt, true],
    awarded_value_desc: [CRM_LEAD_FIELDS.awardedValue, false],
    awarded_value_asc: [CRM_LEAD_FIELDS.awardedValue, true],
    bidder_name_asc: [CRM_LEAD_FIELDS.bidderName, true],
    bidder_name_desc: [CRM_LEAD_FIELDS.bidderName, false],
    contract_date_desc: [CRM_LEAD_FIELDS.contractDate, false],
    contract_date_asc: [CRM_LEAD_FIELDS.contractDate, true],
    lead_score_desc: [CRM_LEAD_FIELDS.leadScore, false],
    lead_score_asc: [CRM_LEAD_FIELDS.leadScore, true],
    mes_zone_asc: [CRM_LEAD_FIELDS.mesZone, true],
    assigned_to_asc: [CRM_LEAD_FIELDS.assignedTo, true]
  };
  const [field, ascending] = sortMap[value] || sortMap.created_at_desc;
  return { field, ascending, nullsFirst: value === "assigned_to_asc" };
}

function applyContactFilter(query, filter) {
  if (!filter) return query;
  const hasAnyPhone = `${CRM_LEAD_FIELDS.contactNumber1}.neq.,${CRM_LEAD_FIELDS.contactNumber2}.neq.,${CRM_LEAD_FIELDS.contactNumber3}.neq.`;
  const noPhone = (q) => q
    .or(`${CRM_LEAD_FIELDS.contactNumber1}.is.null,${CRM_LEAD_FIELDS.contactNumber1}.eq.`)
    .or(`${CRM_LEAD_FIELDS.contactNumber2}.is.null,${CRM_LEAD_FIELDS.contactNumber2}.eq.`)
    .or(`${CRM_LEAD_FIELDS.contactNumber3}.is.null,${CRM_LEAD_FIELDS.contactNumber3}.eq.`);

  if (filter === "has_any_phone") return query.or(hasAnyPhone);
  if (filter === "has_phone_1") return query.not(CRM_LEAD_FIELDS.contactNumber1, "is", null).not(CRM_LEAD_FIELDS.contactNumber1, "eq", "");
  if (filter === "has_phone_2") return query.not(CRM_LEAD_FIELDS.contactNumber2, "is", null).not(CRM_LEAD_FIELDS.contactNumber2, "eq", "");
  if (filter === "has_phone_3") return query.not(CRM_LEAD_FIELDS.contactNumber3, "is", null).not(CRM_LEAD_FIELDS.contactNumber3, "eq", "");
  if (filter === "no_phone") return noPhone(query);
  if (filter === "has_email") return query.not(CRM_LEAD_FIELDS.email, "is", null).not(CRM_LEAD_FIELDS.email, "eq", "");
  if (filter === "no_email") return query.or(`${CRM_LEAD_FIELDS.email}.is.null,${CRM_LEAD_FIELDS.email}.eq.`);
  if (filter === "phone_email") return query.or(hasAnyPhone).not(CRM_LEAD_FIELDS.email, "is", null).not(CRM_LEAD_FIELDS.email, "eq", "");
  if (filter === "missing_phone_email" || filter === "missing_contact") return noPhone(query).or(`${CRM_LEAD_FIELDS.email}.is.null,${CRM_LEAD_FIELDS.email}.eq.`);
  if (filter === "unassigned_phone") return query.is(CRM_LEAD_FIELDS.assignedTo, null).or(hasAnyPhone);
  if (filter === "unassigned_email") return query.is(CRM_LEAD_FIELDS.assignedTo, null).not(CRM_LEAD_FIELDS.email, "is", null).not(CRM_LEAD_FIELDS.email, "eq", "");
  if (filter === "hot_phone") return query.eq(CRM_LEAD_FIELDS.priority, "Hot").or(hasAnyPhone);
  if (filter === "electrical_phone") return query.ilike(CRM_LEAD_FIELDS.category, "%Electrical%").or(hasAnyPhone);
  return query;
}

function updateContactChips(filter) {
  document.querySelectorAll("#admin-contact-chips [data-contact-filter]").forEach((button) => {
    button.classList.toggle("active", (button.dataset.contactFilter || "") === (filter || ""));
  });
}

async function autoAssignUnassigned() {
  const unassigned = leads.filter((lead) => !lead[CRM_LEAD_FIELDS.assignedTo]);
  const assignments = [];
  for (const lead of unassigned) {
    const owner = suggestOwner(lead, users, { leads });
    if (!owner) continue;
    assignments.push({ lead, owner });
  }
  await applyAssignments(assignments, "ai_auto", "AI fit: territory, MES zone, product category, workload, contractor history, and lead score.");
  await loadLeads();
}

async function assignSelectedLeads() {
  const userId = document.getElementById("assign-user-select")?.value;
  if (!userId) return alert("Select a sales executive first.");
  const owner = users.find((user) => user.id === userId);
  const selected = leads.filter((lead) => selectedLeadIds.has(lead.id));
  if (!owner || !selected.length) return alert("Select at least one lead.");

  await applyAssignments(selected.map((lead) => ({ lead, owner })), "manual", "Manual bulk assignment from Lead Allocation.");
  selectedLeadIds.clear();
  await loadLeads(false);
}

async function unassignSelectedLeads() {
  if (!canControlAssignments()) return;
  const selected = leads.filter((lead) => selectedLeadIds.has(lead.id));
  if (!selected.length) return alert("Select at least one lead.");
  const confirmed = await confirmModal("Unassign selected leads?", `This will remove assignment from ${selected.length} selected lead(s).`);
  if (!confirmed) return;
  const { error } = await supabaseClient
    .from("crm_leads")
    .update(unassignPayload())
    .in(CRM_LEAD_FIELDS.id, selected.map((lead) => lead.id));
  if (error) return alert(error.message);
  selectedLeadIds.clear();
  await loadLeads({ page: leadPage });
}

async function unassignAllLeads() {
  if (!canControlAssignments()) return;
  const confirmed = await confirmModal("Are you sure you want to unassign all leads?", "Every crm_leads record will be moved back to unassigned.");
  if (!confirmed) return;
  const { error } = await supabaseClient
    .from("crm_leads")
    .update(unassignPayload())
    .not(CRM_LEAD_FIELDS.id, "is", null);
  if (error) return alert(error.message);
  selectedLeadIds.clear();
  await loadLeads({ page: 1 });
}

async function exportContactList() {
  const rows = [];
  const pageSize = 1000;
  let from = 0;

  while (true) {
    let query = supabaseClient.from("crm_leads").select("*");
    query = applyCurrentLeadFilters(query);
    const sort = parseLeadSort(document.getElementById("lead-sort")?.value || "created_at_desc");
    const { data, error } = await query
      .order(sort.field, { ascending: sort.ascending, nullsFirst: sort.nullsFirst })
      .range(from, from + pageSize - 1);

    if (error) return alert(error.message);
    rows.push(...(data || []));
    if (!data || data.length < pageSize) break;
    from += pageSize;
  }

  if (!rows.length) return alert("No leads match the current filters.");
  const headers = ["Bidder Name", "Contact Number 1", "Contact Number 2", "Contact Number 3", "Email", "Address", "Tender ID", "Tender Title", "Awarded Value", "Assigned To"];
  const csvRows = rows.map((lead) => [
    lead[CRM_LEAD_FIELDS.bidderName],
    lead[CRM_LEAD_FIELDS.contactNumber1],
    lead[CRM_LEAD_FIELDS.contactNumber2],
    lead[CRM_LEAD_FIELDS.contactNumber3],
    lead[CRM_LEAD_FIELDS.email],
    lead[CRM_LEAD_FIELDS.address],
    lead[CRM_LEAD_FIELDS.tenderId],
    lead[CRM_LEAD_FIELDS.tenderTitle],
    lead[CRM_LEAD_FIELDS.awardedValue],
    ownerName(lead[CRM_LEAD_FIELDS.assignedTo])
  ].map(csvCell).join(","));
  const blob = new Blob([[headers.join(","), ...csvRows].join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `adhunik_contact_list_${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function applyCurrentLeadFilters(query) {
  const assignmentFilter = document.getElementById("assignment-filter")?.value || "";
  const userFilter = document.getElementById("lead-user-filter")?.value || "";
  const territoryFilter = document.getElementById("territory-filter")?.value || "";
  const search = document.getElementById("lead-search")?.value.trim() || "";
  const electricalFilter = document.getElementById("electrical-filter")?.value || "";
  const contactFilter = document.getElementById("contact-filter")?.value || "";
  const mesZoneFilter = document.getElementById("mes-zone-filter")?.value.trim() || "";

  if (assignmentFilter === "assigned") query = query.not(CRM_LEAD_FIELDS.assignedTo, "is", null);
  if (assignmentFilter === "unassigned") query = query.is(CRM_LEAD_FIELDS.assignedTo, null);
  if (userFilter) query = query.eq(CRM_LEAD_FIELDS.assignedTo, userFilter);
  if (territoryFilter) query = query.ilike(CRM_LEAD_FIELDS.mesZone, `%${escapeLike(territoryFilter)}%`);
  if (mesZoneFilter) query = query.ilike(CRM_LEAD_FIELDS.mesZone, `%${escapeLike(mesZoneFilter)}%`);
  if (electricalFilter === "electrical") query = query.ilike(CRM_LEAD_FIELDS.category, "%Electrical%");
  if (electricalFilter === "general") query = query.not(CRM_LEAD_FIELDS.category, "ilike", "%Electrical%");
  query = applyContactFilter(query, contactFilter);
  if (search) {
    const safeSearch = escapeLike(search);
    const phoneSearch = cleanPhone(search);
    query = query.or([
      `${CRM_LEAD_FIELDS.bidderName}.ilike.%${safeSearch}%`,
      `${CRM_LEAD_FIELDS.tenderTitle}.ilike.%${safeSearch}%`,
      `${CRM_LEAD_FIELDS.address}.ilike.%${safeSearch}%`,
      `${CRM_LEAD_FIELDS.email}.ilike.%${safeSearch}%`,
      `${CRM_LEAD_FIELDS.contactNumber1}.ilike.%${safeSearch}%`,
      `${CRM_LEAD_FIELDS.contactNumber2}.ilike.%${safeSearch}%`,
      `${CRM_LEAD_FIELDS.contactNumber3}.ilike.%${safeSearch}%`,
      ...(phoneSearch && phoneSearch !== safeSearch ? [
        `${CRM_LEAD_FIELDS.contactNumber1}.ilike.%${escapeLike(phoneSearch)}%`,
        `${CRM_LEAD_FIELDS.contactNumber2}.ilike.%${escapeLike(phoneSearch)}%`,
        `${CRM_LEAD_FIELDS.contactNumber3}.ilike.%${escapeLike(phoneSearch)}%`
      ] : [])
    ].join(","));
  }
  return query;
}

function csvCell(value) {
  return `"${String(value ?? "").replace(/"/g, '""')}"`;
}

function unassignPayload() {
  return {
    [CRM_LEAD_FIELDS.assignedTo]: null,
    [CRM_LEAD_FIELDS.assignedBy]: null,
    [CRM_LEAD_FIELDS.assignmentTimestamp]: null,
    [CRM_LEAD_FIELDS.assignmentMode]: "unassigned",
    [CRM_LEAD_FIELDS.updatedAt]: new Date().toISOString()
  };
}

function canControlAssignments() {
  return ["super_admin", "sales_manager", "admin", "manager"].includes(String(profile?.role || "").toLowerCase());
}

function confirmModal(title, detail) {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "confirm-overlay open";
    overlay.innerHTML = `
      <div class="confirm-modal" role="dialog" aria-modal="true">
        <h2>${escapeHtml(title)}</h2>
        <p class="muted">${escapeHtml(detail || "")}</p>
        <div class="confirm-actions">
          <button class="btn secondary" data-confirm="no">Cancel</button>
          <button class="btn danger" data-confirm="yes">Confirm</button>
        </div>
      </div>
    `;
    overlay.addEventListener("click", (event) => {
      const answer = event.target?.dataset?.confirm;
      if (!answer && event.target !== overlay) return;
      overlay.remove();
      resolve(answer === "yes");
    });
    document.body.appendChild(overlay);
  });
}

async function applyAssignments(assignments, mode, reason) {
  const assignedAt = new Date().toISOString();
  for (const assignment of assignments) {
    const previousOwner = assignment.lead[CRM_LEAD_FIELDS.assignedTo] || null;
    const payload = {
      [CRM_LEAD_FIELDS.assignedTo]: assignment.owner.id,
      [CRM_LEAD_FIELDS.assignedBy]: profile.id,
      [CRM_LEAD_FIELDS.assignmentTimestamp]: assignedAt,
      [CRM_LEAD_FIELDS.assignmentMode]: mode,
      [CRM_LEAD_FIELDS.updatedAt]: assignedAt
    };
    const { error } = await supabaseClient
      .from("crm_leads")
      .update(payload)
      .eq(CRM_LEAD_FIELDS.id, assignment.lead.id);
    if (error) {
      alert(error.message);
      return;
    }

    await supabaseClient.from("lead_assignments").insert({
      lead_id: assignment.lead.id,
      assigned_to: assignment.owner.id,
      assigned_by: profile.id,
      previous_assigned_to: previousOwner,
      reassignment: Boolean(previousOwner && previousOwner !== assignment.owner.id),
      assignment_mode: mode,
      reason,
      created_at: assignedAt
    });
  }
}

async function loadAssignmentHistory() {
  const target = document.getElementById("assignment-history");
  if (!target) return;
  const { data, error } = await supabaseClient
    .from("lead_assignments")
    .select("id,lead_id,assigned_to,assigned_by,previous_assigned_to,reassignment,assignment_mode,reason,created_at")
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) {
    target.innerHTML = `<div class="muted">${escapeHtml(error.message)}</div>`;
    return;
  }
  target.innerHTML = (data || []).map((item) => `
    <div class="history-row">
      <strong>${escapeHtml(ownerName(item.assigned_to))}</strong>
      <span>${escapeHtml(item.reassignment ? "Reassigned" : "Assigned")} by ${escapeHtml(ownerName(item.assigned_by))}</span>
      <span class="muted">${escapeHtml(item.assignment_mode)} / ${formatDateTime(item.created_at)}</span>
    </div>
  `).join("") || `<div class="muted">No assignment history yet.</div>`;
}

async function loadUploadHistory() {
  const { data } = await supabaseClient.from("upload_history").select("*").order("created_at", { ascending: false }).limit(8);
  document.getElementById("upload-history").innerHTML = (data || []).map((upload) => `<div>${escapeHtml(upload.file_name)} <span class="muted">${escapeHtml(upload.status)} / ${upload.valid_rows || 0}/${upload.total_rows || 0}</span></div>`).join("") || "No upload history yet.";
}

function setStatus(message) {
  document.getElementById("upload-status").textContent = message;
}

function escapeHtml(value) {
  return String(value || "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
}

function escapeLike(value) {
  return String(value || "").replace(/[%_]/g, (char) => `\\${char}`).replace(/,/g, "\\,");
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

function formatNumber(value) {
  return new Intl.NumberFormat("en-IN").format(Number(value) || 0);
}

function formatMoney(value) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(Number(value) || 0);
}

function formatDateTime(value) {
  if (!value) return "-";
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function assignableUsers() {
  return users.filter((user) =>
    ["sales_executive", "sales_manager", "user", "manager"].includes(String(user.role || "").toLowerCase()) &&
    user.active !== false &&
    user.is_active !== false
  );
}

function displayUserName(user) {
  return user?.name || user?.full_name || user?.email || "Unknown User";
}

function ownerName(userId) {
  if (!userId) return "Unassigned";
  const user = users.find((item) => item.id === userId);
  return user ? displayUserName(user) : "Assigned";
}
