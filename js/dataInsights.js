import { CRM_LEAD_FIELDS, parseOrganisationChain } from "./crmLeadSchema.js";

const PAGE_SIZE = 50;
const FETCH_PAGE_SIZE = 1000;
const ELECTRICAL_TERMS = [
  "electrical", "cable", "lt", "ht", "mccb", "panel", "apfc", "dg",
  "transformer", "earthing", "switchgear", "lighting"
];
const CITY_HINTS = [
  "Delhi", "Mumbai", "Pune", "Chennai", "Bangalore", "Bengaluru", "Hyderabad",
  "Kolkata", "Jaipur", "Jodhpur", "Ambala", "Chandigarh", "Pathankot",
  "Udhampur", "Jammu", "Leh", "Meerut", "Bareilly", "Lucknow", "Jabalpur",
  "Ranchi", "Shillong", "Siliguri", "Kochi", "Visakhapatnam", "Port Blair",
  "Ahmedabad", "Noida", "Gurgaon", "Secunderabad", "Nagpur", "Agra",
  "Dehradun", "Gwalior", "Kanpur", "Allahabad", "Prayagraj", "Bhopal"
];

export function initDataInsights(options) {
  const root = document.getElementById(options.rootId || "data-insights-root");
  if (!root) return null;

  const state = {
    supabaseClient: options.supabaseClient,
    profile: options.profile,
    getUsers: options.getUsers || (() => []),
    canAssign: Boolean(options.canAssign),
    leads: [],
    filtered: [],
    cityStats: [],
    contractorStats: [],
    ceStats: [],
    cweStats: [],
    geStats: [],
    selectedCity: "",
    selectedIds: new Set(),
    page: 0,
    loaded: false,
    loading: false,
    filters: {
      search: "",
      city: "",
      org: "",
      office: "",
      category: "",
      minValue: "",
      maxValue: "",
      contractor: "",
      zone: "",
      repeat: "",
      ce: "",
      cwe: "",
      ge: ""
    }
  };

  renderShell(root, state);
  bindEvents(root, state);
  renderInitialState(root, state);
  return {
    refresh: () => loadInsights(root, state),
    isLoaded: () => state.loaded
  };
}

function renderShell(root, state) {
  root.innerHTML = `
    <div class="insights-shell">
      <div class="insights-head">
        <div>
          <h2>Data Insights</h2>
          <p class="muted">MES Tender Intelligence and Electrical Opportunity Analytics</p>
        </div>
        <button class="btn secondary" data-insights-refresh>Refresh</button>
      </div>
      <div class="insights-metrics" id="insights-metrics"></div>
      <div class="insights-panel">
        <div class="insights-filterbar">
          <input class="input" id="insight-search" placeholder="Search contractor, tender, city, GE office, phone, email">
          <select id="insight-city"><option value="">All Cities</option></select>
          <div class="search-select" data-search-select="ce"><input class="input" id="insight-ce-search" placeholder="CE Filter"><div class="search-menu" id="insight-ce-menu"></div></div>
          <div class="search-select" data-search-select="cwe"><input class="input" id="insight-cwe-search" placeholder="CWE Filter"><div class="search-menu" id="insight-cwe-menu"></div></div>
          <div class="search-select" data-search-select="ge"><input class="input" id="insight-ge-search" placeholder="GE Filter"><div class="search-menu" id="insight-ge-menu"></div></div>
          <select id="insight-category"><option value="">Electrical + General</option><option>Electrical</option><option>General</option></select>
          <select id="insight-contractor"><option value="">All Contractors</option></select>
          <select id="insight-zone"><option value="">All MES Zones</option></select>
          <select id="insight-repeat"><option value="">Repeat + First Time</option><option value="repeat">Repeat Contractors</option><option value="single">First Time Contractors</option></select>
          <input class="input" id="insight-min-value" type="number" min="0" placeholder="Min value">
          <input class="input" id="insight-max-value" type="number" min="0" placeholder="Max value">
        </div>
      </div>
      <div class="insights-layout">
        <div class="insights-panel">
          <div class="insights-section-title">CE Analytics</div>
          <div class="city-grid" id="insight-ce-grid"></div>
        </div>
        <div class="insights-panel">
          <div class="insights-section-title">Contractor Intelligence</div>
          <div class="contractor-grid" id="insight-contractor-grid"></div>
        </div>
      </div>
      <div class="insights-layout">
        <div class="insights-panel">
          <div class="insights-section-title">CWE Analytics</div>
          <div class="city-grid" id="insight-cwe-grid"></div>
        </div>
        <div class="insights-panel">
          <div class="insights-section-title">GE Office Analytics</div>
          <div class="city-grid" id="insight-ge-grid"></div>
        </div>
      </div>
      <div class="insights-panel">
        <div class="insights-section-title">City Intelligence</div>
        <div class="city-grid" id="insight-city-grid"></div>
      </div>
      <div class="insights-panel">
        <div class="insights-detail-head">
          <div><div class="insights-section-title" id="insight-detail-title">Tender Details</div><div class="muted" id="insight-detail-subtitle">Click a city card to focus contractors and tenders.</div></div>
          ${state.canAssign ? assignmentToolbar() : ""}
        </div>
        <div class="table-wrap"><table><thead><tr>${state.canAssign ? "<th>Select</th>" : ""}<th>Status</th><th>Contractor</th><th>Tender</th><th>Value</th><th>City</th><th>Office</th><th>Primary Contact</th><th>Secondary Contact</th><th>Email</th><th>Address</th><th>Opportunity</th></tr></thead><tbody id="insight-tender-body"></tbody></table></div>
        <div class="insights-pagination">
          <button class="btn secondary" data-insights-prev>Prev</button>
          <span class="muted" id="insight-page-label">Page 1</span>
          <button class="btn secondary" data-insights-next>Next</button>
        </div>
      </div>
    </div>
  `;
}

function assignmentToolbar() {
  return `
    <div class="insights-assign">
      <label class="checkline"><input type="checkbox" id="insight-select-page"> Select page</label>
      <span class="status" id="insight-selected-count">0 selected</span>
      <select id="insight-assign-user"><option value="">Assign to sales user</option></select>
      <button class="btn" data-insights-assign>Assign</button>
      <button class="btn secondary" data-insights-unassign>Unassign Selected</button>
    </div>
  `;
}

function bindEvents(root, state) {
  root.addEventListener("click", handleCopyClick);
  root.querySelector("[data-insights-refresh]")?.addEventListener("click", () => loadInsights(root, state));
  root.querySelector("[data-insights-prev]")?.addEventListener("click", () => {
    state.page = Math.max(0, state.page - 1);
    renderTenderPage(root, state);
  });
  root.querySelector("[data-insights-next]")?.addEventListener("click", () => {
    if ((state.page + 1) * PAGE_SIZE < state.filtered.length) state.page += 1;
    renderTenderPage(root, state);
  });
  root.querySelector("[data-insights-assign]")?.addEventListener("click", () => assignSelected(root, state));
  root.querySelector("[data-insights-unassign]")?.addEventListener("click", () => unassignSelected(root, state));
  root.querySelector("#insight-select-page")?.addEventListener("change", (event) => {
    currentPageRows(state).forEach((lead) => {
      if (event.target.checked) state.selectedIds.add(lead.id);
      else state.selectedIds.delete(lead.id);
    });
    renderTenderPage(root, state);
  });

  const bindFilter = (id, key, debounceMs = 0) => {
    let timer = null;
    root.querySelector(id)?.addEventListener("input", (event) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        state.filters[key] = event.target.value;
        state.page = 0;
        applyFilters(root, state);
      }, debounceMs);
    });
    root.querySelector(id)?.addEventListener("change", (event) => {
      state.filters[key] = event.target.value;
      state.page = 0;
      applyFilters(root, state);
    });
  };

  bindFilter("#insight-search", "search", 260);
  bindFilter("#insight-city", "city");
  bindFilter("#insight-category", "category");
  bindFilter("#insight-min-value", "minValue", 180);
  bindFilter("#insight-max-value", "maxValue", 180);
  bindFilter("#insight-contractor", "contractor");
  bindFilter("#insight-zone", "zone");
  bindFilter("#insight-repeat", "repeat");
  bindSearchableSelect(root, state, "ce");
  bindSearchableSelect(root, state, "cwe");
  bindSearchableSelect(root, state, "ge");
}

function renderInitialState(root, state) {
  renderMetrics(root, state);
  root.querySelector("#insight-ce-grid").innerHTML = `<div class="empty-state"><strong>CE intelligence pending</strong><span>Refresh to parse organisation chains.</span></div>`;
  root.querySelector("#insight-cwe-grid").innerHTML = `<div class="empty-state"><strong>CWE intelligence pending</strong><span>Dependent analytics load from CE/CWE/GE hierarchy.</span></div>`;
  root.querySelector("#insight-ge-grid").innerHTML = `<div class="empty-state"><strong>GE intelligence pending</strong><span>GE office analytics are generated from MES chain parsing.</span></div>`;
  root.querySelector("#insight-city-grid").innerHTML = `<div class="empty-state"><strong>Open intelligence feed</strong><span>Use Refresh to load Supabase tender analytics.</span></div>`;
  root.querySelector("#insight-contractor-grid").innerHTML = `<div class="empty-state"><strong>Contractor intelligence pending</strong><span>Insights load lazily for large CRM datasets.</span></div>`;
  root.querySelector("#insight-tender-body").innerHTML = `<tr><td colspan="${state.canAssign ? 12 : 11}"><div class="empty-state"><strong>Data Insights ready</strong><span>Open the Data Insights tab or press Refresh to load records.</span></div></td></tr>`;
}

async function loadInsights(root, state) {
  if (state.loading) return;
  state.loading = true;
  root.querySelector("#insight-tender-body").innerHTML = `<tr><td colspan="${state.canAssign ? 12 : 11}">Loading Supabase intelligence...</td></tr>`;

  const rows = [];
  let from = 0;
  while (true) {
    const { data, error } = await state.supabaseClient
      .from("crm_leads")
      .select("*")
      .order(CRM_LEAD_FIELDS.createdAt, { ascending: false })
      .range(from, from + FETCH_PAGE_SIZE - 1);

    if (error) {
      root.querySelector("#insight-tender-body").innerHTML = `<tr><td colspan="${state.canAssign ? 12 : 11}">${escapeHtml(error.message)}</td></tr>`;
      state.loading = false;
      return;
    }

    rows.push(...(data || []).map(enrichLead));
    if (!data || data.length < FETCH_PAGE_SIZE) break;
    from += FETCH_PAGE_SIZE;
  }

  state.leads = rows;
  state.loaded = true;
  state.loading = false;
  buildAnalytics(state);
  renderFilterOptions(root, state);
  applyFilters(root, state);
}

function enrichLead(lead) {
  const category = detectElectrical(lead) ? "Electrical" : "General";
  const hierarchy = parseOrganisationChain(lead[CRM_LEAD_FIELDS.organisationChain]);
  return {
    ...lead,
    insight_city: extractCity(lead),
    insight_category: category,
    insight_ce_command: lead[CRM_LEAD_FIELDS.ceCommand] || hierarchy.ce_command,
    insight_cwe_command: lead[CRM_LEAD_FIELDS.cweCommand] || lead[CRM_LEAD_FIELDS.cweOffice] || hierarchy.cwe_command,
    insight_ge_office: lead[CRM_LEAD_FIELDS.geOffice] || hierarchy.ge_office || extractOffice(lead),
    insight_mes_zone: lead[CRM_LEAD_FIELDS.mesZone] || detectZone(lead)
  };
}

function buildAnalytics(state) {
  const cityMap = new Map();
  const contractorMap = new Map();
  const ceMap = new Map();
  const cweMap = new Map();
  const geMap = new Map();

  state.leads.forEach((lead) => {
    const city = lead.insight_city;
    const contractor = cleanName(lead[CRM_LEAD_FIELDS.bidderName]) || "Unknown Contractor";
    const value = Number(lead[CRM_LEAD_FIELDS.awardedValue]) || 0;
    const isElectrical = lead.insight_category === "Electrical";
    const ce = lead.insight_ce_command || "Unmapped CE";
    const cwe = lead.insight_cwe_command || "Unmapped CWE";
    const ge = lead.insight_ge_office || "Unmapped GE";

    if (!cityMap.has(city)) cityMap.set(city, { city, contracts: 0, value: 0, contractors: new Set(), electricalContracts: 0, electricalValue: 0 });
    const cityStat = cityMap.get(city);
    cityStat.contracts += 1;
    cityStat.value += value;
    cityStat.contractors.add(contractor);
    if (isElectrical) {
      cityStat.electricalContracts += 1;
      cityStat.electricalValue += value;
    }

    if (!contractorMap.has(contractor)) {
      contractorMap.set(contractor, { name: contractor, tenders: 0, value: 0, electrical: 0, cities: new Set(), offices: new Map(), phones: new Set(), emails: new Set(), addresses: new Set() });
    }
    const contractorStat = contractorMap.get(contractor);
    contractorStat.tenders += 1;
    contractorStat.value += value;
    if (isElectrical) contractorStat.electrical += 1;
    contractorStat.cities.add(city);
    [lead[CRM_LEAD_FIELDS.contactNumber1], lead[CRM_LEAD_FIELDS.contactNumber2], lead[CRM_LEAD_FIELDS.contactNumber3]]
      .filter(Boolean)
      .forEach((phone) => contractorStat.phones.add(phone));
    if (lead[CRM_LEAD_FIELDS.email]) contractorStat.emails.add(lead[CRM_LEAD_FIELDS.email]);
    if (lead[CRM_LEAD_FIELDS.address]) contractorStat.addresses.add(lead[CRM_LEAD_FIELDS.address]);
    const office = lead.insight_ge_office || "Unmapped Office";
    contractorStat.offices.set(office, (contractorStat.offices.get(office) || 0) + 1);

    bumpHierarchy(ceMap, ce, lead, value, isElectrical);
    bumpHierarchy(cweMap, cwe, lead, value, isElectrical, { ce, ge });
    bumpHierarchy(geMap, ge, lead, value, isElectrical, { ce, cwe });
  });

  state.cityStats = Array.from(cityMap.values())
    .map((item) => ({ ...item, contractorCount: item.contractors.size }))
    .sort((a, b) => b.value - a.value);
  state.contractorStats = Array.from(contractorMap.values())
    .map((item) => ({
      ...item,
      cityPresence: item.cities.size,
      officeCoverage: item.offices.size,
      phones: Array.from(item.phones),
      emails: Array.from(item.emails),
      addresses: Array.from(item.addresses),
      repeatScore: Math.min(100, Math.round((item.tenders - 1) * 18 + item.cityPresence * 8 + item.electrical * 6)),
      topOffice: topMapValue(item.offices)
    }))
    .sort((a, b) => b.repeatScore - a.repeatScore || b.value - a.value);
  state.ceStats = finalizeHierarchy(ceMap);
  state.cweStats = finalizeHierarchy(cweMap);
  state.geStats = finalizeHierarchy(geMap);
}

function renderFilterOptions(root, state) {
  setOptions(root.querySelector("#insight-city"), unique(state.leads.map((lead) => lead.insight_city)), "All Cities");
  setOptions(root.querySelector("#insight-contractor"), unique(state.leads.map((lead) => cleanName(lead[CRM_LEAD_FIELDS.bidderName]))), "All Contractors");
  setOptions(root.querySelector("#insight-zone"), unique(state.leads.map((lead) => lead.insight_mes_zone)), "All MES Zones");
  renderSearchMenu(root, state, "ce");
  renderSearchMenu(root, state, "cwe");
  renderSearchMenu(root, state, "ge");
  if (state.canAssign) {
    const users = assignableUsers(state);
    root.querySelector("#insight-assign-user").innerHTML = `<option value="">Assign to sales user</option>${users.map((user) => `<option value="${user.id}">${escapeHtml(displayUserName(user))}</option>`).join("")}`;
  }
}

function bindSearchableSelect(root, state, key) {
  const input = root.querySelector(`#insight-${key}-search`);
  const menu = root.querySelector(`#insight-${key}-menu`);
  if (!input || !menu) return;
  let activeIndex = 0;
  let timer = null;

  input.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      activeIndex = 0;
      renderSearchMenu(root, state, key, input.value, activeIndex, true);
    }, 120);
  });
  input.addEventListener("focus", () => renderSearchMenu(root, state, key, input.value, activeIndex, true));
  input.addEventListener("keydown", (event) => {
    const options = menu.querySelectorAll("[data-select-value]");
    if (event.key === "ArrowDown") {
      event.preventDefault();
      activeIndex = Math.min(options.length - 1, activeIndex + 1);
      renderSearchMenu(root, state, key, input.value, activeIndex, true);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      activeIndex = Math.max(0, activeIndex - 1);
      renderSearchMenu(root, state, key, input.value, activeIndex, true);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const selected = options[activeIndex] || options[0];
      if (selected) chooseSearchValue(root, state, key, selected.dataset.selectValue);
    } else if (event.key === "Escape") {
      menu.classList.remove("open");
    } else if (event.key === "Backspace" && !input.value && state.filters[key]) {
      chooseSearchValue(root, state, key, "");
    }
  });
  menu.addEventListener("mousedown", (event) => {
    const value = event.target?.dataset?.selectValue;
    if (value !== undefined) chooseSearchValue(root, state, key, value);
  });
  document.addEventListener("click", (event) => {
    if (!root.contains(event.target)) menu.classList.remove("open");
  });
}

function renderSearchMenu(root, state, key, query = "", activeIndex = 0, forceOpen = false) {
  const menu = root.querySelector(`#insight-${key}-menu`);
  if (!menu) return;
  const values = hierarchyOptions(state, key);
  const q = String(query || "").toLowerCase();
  const filtered = fuzzyFilter(values, q).slice(0, 30);
  menu.innerHTML = `
    <button type="button" class="${!state.filters[key] ? "active" : ""}" data-select-value="">All ${key.toUpperCase()}</button>
    ${filtered.map((value, index) => `<button type="button" class="${state.filters[key] === value || index === activeIndex ? "active" : ""}" data-select-value="${escapeHtml(value)}">${escapeHtml(value)}</button>`).join("")}
  `;
  menu.classList.toggle("open", forceOpen);
}

function chooseSearchValue(root, state, key, value) {
  state.filters[key] = value || "";
  if (key === "ce") {
    state.filters.cwe = "";
    state.filters.ge = "";
  }
  if (key === "cwe") state.filters.ge = "";
  updateSearchInputs(root, state);
  renderSearchMenu(root, state, "ce");
  renderSearchMenu(root, state, "cwe");
  renderSearchMenu(root, state, "ge");
  state.page = 0;
  applyFilters(root, state);
}

function updateSearchInputs(root, state) {
  ["ce", "cwe", "ge"].forEach((key) => {
    const input = root.querySelector(`#insight-${key}-search`);
    if (input) input.value = state.filters[key] || "";
  });
}

function hierarchyOptions(state, key) {
  let rows = state.leads;
  if (key === "cwe" && state.filters.ce) rows = rows.filter((lead) => lead.insight_ce_command === state.filters.ce);
  if (key === "ge") {
    if (state.filters.ce) rows = rows.filter((lead) => lead.insight_ce_command === state.filters.ce);
    if (state.filters.cwe) rows = rows.filter((lead) => lead.insight_cwe_command === state.filters.cwe);
  }
  const field = key === "ce" ? "insight_ce_command" : key === "cwe" ? "insight_cwe_command" : "insight_ge_office";
  return unique(rows.map((lead) => lead[field]));
}

function fuzzyFilter(values, query) {
  if (!query) return values;
  return values
    .map((value) => ({ value, score: fuzzyScore(value, query) }))
    .filter((item) => item.score >= 0)
    .sort((a, b) => b.score - a.score || a.value.localeCompare(b.value))
    .map((item) => item.value);
}

function fuzzyScore(value, query) {
  const text = String(value || "").toLowerCase();
  if (text.includes(query)) return 100 - text.indexOf(query);
  let cursor = 0;
  let score = 0;
  for (const char of query) {
    const found = text.indexOf(char, cursor);
    if (found < 0) return -1;
    score += Math.max(1, 12 - (found - cursor));
    cursor = found + 1;
  }
  return score;
}

function applyFilters(root, state) {
  const f = state.filters;
  const q = f.search.trim().toLowerCase();
  const cleanQuery = cleanPhone(q);
  const contractorCounts = new Map();
  state.leads.forEach((lead) => {
    const name = cleanName(lead[CRM_LEAD_FIELDS.bidderName]);
    contractorCounts.set(name, (contractorCounts.get(name) || 0) + 1);
  });

  state.filtered = state.leads.filter((lead) => {
    const value = Number(lead[CRM_LEAD_FIELDS.awardedValue]) || 0;
    const contractor = cleanName(lead[CRM_LEAD_FIELDS.bidderName]);
    const searchable = [
      contractor,
      lead[CRM_LEAD_FIELDS.tenderTitle],
      lead.insight_city,
      lead.insight_ge_office,
      lead[CRM_LEAD_FIELDS.contactNumber1],
      lead[CRM_LEAD_FIELDS.contactNumber2],
      lead[CRM_LEAD_FIELDS.contactNumber3],
      lead[CRM_LEAD_FIELDS.email],
      lead[CRM_LEAD_FIELDS.address],
      cleanQuery ? cleanPhone(lead[CRM_LEAD_FIELDS.contactNumber1]) : "",
      cleanQuery ? cleanPhone(lead[CRM_LEAD_FIELDS.contactNumber2]) : "",
      cleanQuery ? cleanPhone(lead[CRM_LEAD_FIELDS.contactNumber3]) : ""
    ].join(" ").toLowerCase();

    if (q && !searchable.includes(q) && (!cleanQuery || !searchable.includes(cleanQuery))) return false;
    if (f.city && lead.insight_city !== f.city) return false;
    if (f.ce && lead.insight_ce_command !== f.ce) return false;
    if (f.cwe && lead.insight_cwe_command !== f.cwe) return false;
    if (f.ge && lead.insight_ge_office !== f.ge) return false;
    if (f.category && lead.insight_category !== f.category) return false;
    if (f.contractor && contractor !== f.contractor) return false;
    if (f.zone && lead.insight_mes_zone !== f.zone) return false;
    if (f.minValue && value < Number(f.minValue)) return false;
    if (f.maxValue && value > Number(f.maxValue)) return false;
    if (f.repeat === "repeat" && (contractorCounts.get(contractor) || 0) < 2) return false;
    if (f.repeat === "single" && (contractorCounts.get(contractor) || 0) > 1) return false;
    return true;
  });

  renderMetrics(root, state);
  renderHierarchyCards(root, state, "ce");
  renderHierarchyCards(root, state, "cwe");
  renderHierarchyCards(root, state, "ge");
  renderCityCards(root, state);
  renderContractors(root, state);
  renderTenderPage(root, state);
}

function renderMetrics(root, state) {
  const contractors = new Set(state.leads.map((lead) => cleanName(lead[CRM_LEAD_FIELDS.bidderName])).filter(Boolean));
  const repeatContractors = state.contractorStats.filter((item) => item.tenders > 1).length;
  const electrical = state.leads.filter((lead) => lead.insight_category === "Electrical").length;
  const assigned = state.leads.filter((lead) => lead[CRM_LEAD_FIELDS.assignedTo]).length;
  const highValue = state.leads.filter((lead) => (Number(lead[CRM_LEAD_FIELDS.awardedValue]) || 0) >= 10000000).length;
  const withPhone = state.leads.filter(hasAnyPhone).length;
  const withEmail = state.leads.filter(hasEmail).length;
  const phoneEmail = state.leads.filter((lead) => hasAnyPhone(lead) && hasEmail(lead)).length;
  const missingContact = state.leads.filter((lead) => !hasAnyPhone(lead) && !hasEmail(lead)).length;
  const contactAvailability = state.leads.length ? `${Math.round(((state.leads.length - missingContact) / state.leads.length) * 100)}%` : "0%";
  const metrics = [
    ["Total CE Commands", unique(state.leads.map((lead) => lead.insight_ce_command)).length],
    ["Total CWE Offices", unique(state.leads.map((lead) => lead.insight_cwe_command)).length],
    ["Total GE Offices", unique(state.leads.map((lead) => lead.insight_ge_office)).length],
    ["Electrical Opportunities", electrical],
    ["Phone Available", withPhone],
    ["Email Available", withEmail],
    ["Phone + Email", phoneEmail],
    ["Missing Contact", missingContact],
    ["Contact Availability", contactAvailability],
    ["Repeat Contractors", repeatContractors],
    ["High Value Tenders", highValue],
    ["Assigned Leads", assigned],
    ["Unassigned Leads", state.leads.length - assigned]
  ];
  root.querySelector("#insights-metrics").innerHTML = metrics.map(([label, value]) => `
    <div class="insight-metric"><div>${escapeHtml(value)}</div><span>${escapeHtml(label)}</span></div>
  `).join("");
}

function renderCityCards(root, state) {
  const visibleCities = state.cityStats
    .filter((city) => !state.filters.city || city.city === state.filters.city)
    .slice(0, 24);
  root.querySelector("#insight-city-grid").innerHTML = visibleCities.map((city) => `
    <button class="city-card ${state.filters.city === city.city ? "active" : ""}" data-city-card="${escapeHtml(city.city)}">
      <strong>${escapeHtml(city.city)}</strong>
      <span>${city.contracts} Contracts</span>
      <div>${formatMoneyShort(city.value)}</div>
      <small>${city.contractorCount} Contractors</small>
      <small>${city.electricalContracts} Electrical / ${formatMoneyShort(city.electricalValue)}</small>
    </button>
  `).join("") || `<div class="empty-state"><strong>No city intelligence yet</strong><span>Import tender data to generate city cards.</span></div>`;

  root.querySelectorAll("[data-city-card]").forEach((card) => {
    card.addEventListener("click", () => {
      const city = card.dataset.cityCard;
      state.filters.city = state.filters.city === city ? "" : city;
      root.querySelector("#insight-city").value = state.filters.city;
      state.page = 0;
      applyFilters(root, state);
    });
  });
}

function renderContractors(root, state) {
  const filteredContractors = new Set(state.filtered.map((lead) => cleanName(lead[CRM_LEAD_FIELDS.bidderName])));
  root.querySelector("#insight-contractor-grid").innerHTML = state.contractorStats
    .filter((item) => filteredContractors.has(item.name))
    .slice(0, 12)
    .map((item) => `
      <div class="contractor-card">
        <strong>${escapeHtml(item.name)}</strong>
        <span>${item.tenders} tenders / ${formatMoneyShort(item.value)}</span>
        <div class="contractor-meta">
          <small>${item.electrical} electrical</small>
          <small>${item.cityPresence} cities</small>
          <small>${item.officeCoverage} offices</small>
          <small>Score ${item.repeatScore}</small>
        </div>
        <em>${escapeHtml(item.topOffice || "Office frequency pending")}</em>
        <div class="contractor-contact">
          <span>${item.phones.slice(0, 3).map(renderContactNumber).join("") || "-"}</span>
          <span>${item.emails[0] ? renderEmail(item.emails[0]) : "-"}</span>
          <span>${escapeHtml(item.addresses[0] || "-")}</span>
        </div>
      </div>
    `).join("") || `<div class="empty-state"><strong>No contractors match filters</strong><span>Adjust filters or search text.</span></div>`;
}

function renderTenderPage(root, state) {
  const rows = currentPageRows(state);
  const totalPages = Math.max(1, Math.ceil(state.filtered.length / PAGE_SIZE));
  const colSpan = state.canAssign ? 12 : 11;
  root.querySelector("#insight-page-label").textContent = `Page ${state.page + 1} of ${totalPages} / ${state.filtered.length} tenders`;

  if (state.canAssign) {
    root.querySelector("#insight-selected-count").textContent = `${state.selectedIds.size} selected`;
    const pageSelect = root.querySelector("#insight-select-page");
    if (pageSelect) {
      pageSelect.checked = rows.length > 0 && rows.every((lead) => state.selectedIds.has(lead.id));
      pageSelect.indeterminate = rows.some((lead) => state.selectedIds.has(lead.id)) && !pageSelect.checked;
    }
  }

  root.querySelector("#insight-detail-title").textContent = state.filters.city ? `${state.filters.city} Tender Details` : "Tender Details";
  root.querySelector("#insight-detail-subtitle").textContent = `${state.filtered.length} matching tenders with contractor contacts, awarded values and electrical opportunity tags.`;

  root.querySelector("#insight-tender-body").innerHTML = rows.length ? rows.map((lead) => `
    <tr>
      ${state.canAssign ? `<td><input type="checkbox" data-insight-select="${lead.id}" ${state.selectedIds.has(lead.id) ? "checked" : ""}></td>` : ""}
      <td>${statusBadges(lead)}</td>
      <td>${escapeHtml(lead[CRM_LEAD_FIELDS.bidderName])}<br><span class="muted">${escapeHtml(lead.insight_ce_command || "")}</span></td>
      <td>${escapeHtml(lead[CRM_LEAD_FIELDS.tenderTitle])}<br><span class="muted">${escapeHtml(lead[CRM_LEAD_FIELDS.organisationChain] || "")}</span></td>
      <td>${formatMoney(lead[CRM_LEAD_FIELDS.awardedValue])}</td>
      <td>${escapeHtml(lead.insight_city)}</td>
      <td>${escapeHtml(lead.insight_ge_office || "-")}<br><span class="muted">${escapeHtml(lead.insight_mes_zone || "")}</span></td>
      <td>${renderContactNumber(lead[CRM_LEAD_FIELDS.contactNumber1])}</td>
      <td>${renderSecondaryContacts(lead)}</td>
      <td>${renderEmail(lead[CRM_LEAD_FIELDS.email])}</td>
      <td><span class="contact-address">${escapeHtml(lead[CRM_LEAD_FIELDS.address] || "-")}</span></td>
      <td><span class="badge ${lead.insight_category === "Electrical" ? "hot" : "cold"}">${escapeHtml(lead.insight_category)}</span></td>
    </tr>
  `).join("") : `<tr><td colspan="${colSpan}"><div class="empty-state"><strong>No tenders found</strong><span>Try clearing filters or importing more CRM leads.</span></div></td></tr>`;

  root.querySelectorAll("[data-insight-select]").forEach((checkbox) => {
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) state.selectedIds.add(checkbox.dataset.insightSelect);
      else state.selectedIds.delete(checkbox.dataset.insightSelect);
      renderTenderPage(root, state);
    });
  });
}

async function assignSelected(root, state) {
  if (!state.canAssign) return;
  const userId = root.querySelector("#insight-assign-user")?.value;
  if (!userId) return alert("Select a sales user first.");
  const selected = state.leads.filter((lead) => state.selectedIds.has(lead.id));
  if (!selected.length) return alert("Select at least one contractor/tender.");

  const now = new Date().toISOString();
  for (const lead of selected) {
    const previousOwner = lead[CRM_LEAD_FIELDS.assignedTo] || null;
    const payload = {
      [CRM_LEAD_FIELDS.assignedTo]: userId,
      [CRM_LEAD_FIELDS.assignedBy]: state.profile.id,
      [CRM_LEAD_FIELDS.assignmentTimestamp]: now,
      [CRM_LEAD_FIELDS.assignmentMode]: "manual",
      [CRM_LEAD_FIELDS.updatedAt]: now
    };
    const { error } = await state.supabaseClient.from("crm_leads").update(payload).eq(CRM_LEAD_FIELDS.id, lead.id);
    if (error) return alert(error.message);
    await state.supabaseClient.from("lead_assignments").insert({
      lead_id: lead.id,
      assigned_to: userId,
      assigned_by: state.profile.id,
      previous_assigned_to: previousOwner,
      reassignment: Boolean(previousOwner && previousOwner !== userId),
      assignment_mode: "manual",
      reason: "Manual assignment from Data Insights.",
      created_at: now
    });
  }

  state.selectedIds.clear();
  await loadInsights(root, state);
}

async function unassignSelected(root, state) {
  if (!state.canAssign) return;
  const selected = state.leads.filter((lead) => state.selectedIds.has(lead.id));
  if (!selected.length) return alert("Select at least one contractor/tender.");
  if (!confirm(`Unassign ${selected.length} selected lead(s)?`)) return;
  const { error } = await state.supabaseClient.from("crm_leads").update({
    [CRM_LEAD_FIELDS.assignedTo]: null,
    [CRM_LEAD_FIELDS.assignedBy]: null,
    [CRM_LEAD_FIELDS.assignmentTimestamp]: null,
    [CRM_LEAD_FIELDS.assignmentMode]: "unassigned",
    [CRM_LEAD_FIELDS.updatedAt]: new Date().toISOString()
  }).in(CRM_LEAD_FIELDS.id, selected.map((lead) => lead.id));
  if (error) return alert(error.message);
  state.selectedIds.clear();
  await loadInsights(root, state);
}

function bumpHierarchy(map, name, lead, value, isElectrical, relations = {}) {
  if (!map.has(name)) {
    map.set(name, { name, tenders: 0, value: 0, electrical: 0, contractors: new Set(), ge: new Set(), cwe: new Set(), ce: new Set(), highValue: 0 });
  }
  const item = map.get(name);
  item.tenders += 1;
  item.value += value;
  item.contractors.add(cleanName(lead[CRM_LEAD_FIELDS.bidderName]) || "Unknown Contractor");
  if (isElectrical) item.electrical += 1;
  if (value >= 10000000) item.highValue += 1;
  if (relations.ge) item.ge.add(relations.ge);
  if (relations.cwe) item.cwe.add(relations.cwe);
  if (relations.ce) item.ce.add(relations.ce);
}

function finalizeHierarchy(map) {
  return Array.from(map.values()).map((item) => ({
    ...item,
    contractorCount: item.contractors.size,
    geCount: item.ge.size,
    cweCount: item.cwe.size
  })).sort((a, b) => b.value - a.value);
}

function renderHierarchyCards(root, state, level) {
  const config = {
    ce: { grid: "#insight-ce-grid", key: "ce", stats: state.ceStats, title: "CE", hint: (item) => `${item.cweCount || 0} CWE links` },
    cwe: { grid: "#insight-cwe-grid", key: "cwe", stats: state.cweStats, title: "CWE", hint: (item) => `${item.geCount || 0} GE offices` },
    ge: { grid: "#insight-ge-grid", key: "ge", stats: state.geStats, title: "GE", hint: (item) => `${item.highValue || 0} high value` }
  }[level];
  const active = state.filters[level];
  const items = config.stats
    .filter((item) => !active || item.name === active)
    .filter((item) => {
      if (level === "cwe" && state.filters.ce) {
        return state.leads.some((lead) => lead.insight_cwe_command === item.name && lead.insight_ce_command === state.filters.ce);
      }
      if (level === "ge" && state.filters.cwe) {
        return state.leads.some((lead) => lead.insight_ge_office === item.name && lead.insight_cwe_command === state.filters.cwe);
      }
      if (level === "ge" && state.filters.ce) {
        return state.leads.some((lead) => lead.insight_ge_office === item.name && lead.insight_ce_command === state.filters.ce);
      }
      return true;
    })
    .slice(0, 12);
  root.querySelector(config.grid).innerHTML = items.map((item) => `
    <button class="city-card ${active === item.name ? "active" : ""}" data-hierarchy="${level}" data-value="${escapeHtml(item.name)}">
      <strong>${escapeHtml(item.name)}</strong>
      <span>${item.tenders} tenders / ${item.electrical} electrical</span>
      <div>${formatMoneyShort(item.value)}</div>
      <small>${item.contractorCount} contractors</small>
      <small>${escapeHtml(config.hint(item))}</small>
    </button>
  `).join("") || `<div class="empty-state"><strong>No ${config.title} analytics</strong><span>Hierarchy fields will appear after organisation chain parsing.</span></div>`;

  root.querySelectorAll(`[data-hierarchy="${level}"]`).forEach((card) => {
    card.addEventListener("click", () => {
      state.filters[level] = state.filters[level] === card.dataset.value ? "" : card.dataset.value;
      if (level === "ce") {
        state.filters.cwe = "";
        state.filters.ge = "";
      }
      if (level === "cwe") state.filters.ge = "";
      updateSearchInputs(root, state);
      state.page = 0;
      applyFilters(root, state);
    });
  });
}

function currentPageRows(state) {
  return state.filtered.slice(state.page * PAGE_SIZE, state.page * PAGE_SIZE + PAGE_SIZE);
}

function detectElectrical(lead) {
  const text = String(lead[CRM_LEAD_FIELDS.tenderTitle] || "").toLowerCase();
  return ELECTRICAL_TERMS.some((term) => new RegExp(`(^|[^a-z0-9])${escapeRegExp(term)}([^a-z0-9]|$)`, "i").test(text));
}

function extractCity(lead) {
  const text = [lead[CRM_LEAD_FIELDS.address], lead[CRM_LEAD_FIELDS.organisationChain], lead[CRM_LEAD_FIELDS.tenderTitle]].join(" ").toLowerCase();
  const found = CITY_HINTS.find((city) => text.includes(city.toLowerCase()));
  if (!found) return "Other";
  return found === "Bengaluru" ? "Bangalore" : found;
}

function extractOffice(lead) {
  const text = [lead[CRM_LEAD_FIELDS.organisationChain], lead[CRM_LEAD_FIELDS.tenderTitle], lead[CRM_LEAD_FIELDS.address]].join(" ");
  const match = text.match(/\b(?:GE|AGE|CWE)\s*(?:\([^)]+\))?\s*[A-Z0-9/ -]{0,28}/i);
  return match ? match[0].replace(/\s+/g, " ").trim() : "";
}

function detectZone(lead) {
  const city = extractCity(lead);
  if (["Delhi", "Meerut", "Noida", "Gurgaon"].includes(city)) return "Delhi NCR";
  if (["Ambala", "Chandigarh", "Pathankot", "Udhampur", "Jammu", "Leh", "Bareilly", "Lucknow"].includes(city)) return "North";
  if (["Mumbai", "Pune", "Jaipur", "Jodhpur", "Ahmedabad"].includes(city)) return "West";
  if (["Bangalore", "Chennai", "Hyderabad", "Kochi", "Secunderabad"].includes(city)) return "South";
  if (["Kolkata", "Shillong", "Siliguri", "Ranchi", "Jabalpur"].includes(city)) return "East";
  return "Unmapped";
}

function statusBadges(lead) {
  const badges = [];
  badges.push(lead[CRM_LEAD_FIELDS.assignedTo] ? ["assigned", "Assigned"] : ["cold", "Unassigned"]);
  if (lead[CRM_LEAD_FIELDS.priority] === "Hot") badges.push(["hot", "Hot Lead"]);
  if (lead[CRM_LEAD_FIELDS.nextFollowupAt]) badges.push(["warm", "Follow-up Pending"]);
  if (lead[CRM_LEAD_FIELDS.stage] === "Converted") badges.push(["converted", "Converted"]);
  return badges.map(([cls, text]) => `<span class="badge ${cls}">${text}</span>`).join(" ");
}

function setOptions(select, values, label) {
  if (!select) return;
  const current = select.value;
  select.innerHTML = `<option value="">${label}</option>${values.map((value) => `<option ${value === current ? "selected" : ""}>${escapeHtml(value)}</option>`).join("")}`;
}

function unique(values) {
  return Array.from(new Set(values.map((value) => String(value || "").trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b));
}

function topMapValue(map) {
  return Array.from(map.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || "";
}

function cleanName(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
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

function hasAnyPhone(lead) {
  return Boolean(cleanPhone(lead[CRM_LEAD_FIELDS.contactNumber1]) || cleanPhone(lead[CRM_LEAD_FIELDS.contactNumber2]) || cleanPhone(lead[CRM_LEAD_FIELDS.contactNumber3]));
}

function hasEmail(lead) {
  return Boolean(String(lead[CRM_LEAD_FIELDS.email] || "").trim());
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

function assignableUsers(state) {
  return state.getUsers().filter((user) =>
    ["user", "sales_executive", "manager", "sales_manager"].includes(String(user.role || "").toLowerCase()) &&
    user.active !== false &&
    user.is_active !== false
  );
}

function displayUserName(user) {
  return user.full_name || user.name || user.email || user.id;
}

function formatMoney(value) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(Number(value) || 0);
}

function formatMoneyShort(value) {
  const amount = Number(value) || 0;
  return amount >= 10000000 ? `Rs. ${(amount / 10000000).toFixed(1)}Cr` : `Rs. ${(amount / 100000).toFixed(0)}L`;
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function escapeHtml(value) {
  return String(value || "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
}
