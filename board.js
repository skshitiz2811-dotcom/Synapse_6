import {readRequests} from "./csv.js";
import {
  agencyOpenBacklog, boroughStats, byBorough, daily, datasetScope, distinct,
  fastestRisingIssue, largestDayChange, meanElapsed, medianElapsed, prepare,
  recurringIssues, resolutionSpeedBuckets, topRecurringHotspot,
} from "./counts.js";
import {agencyOpenChart, boroughChart, boroughHeatmap, dayChart, slaSpeedChart, updateMapTheme} from "./charts.js";

const byId = id => document.getElementById(id);
const numbers = new Intl.NumberFormat("en-US");
const pageSize = 12;

const borough = byId("borough");
const problem = byId("problem");
const agency = byId("agency");
const statusFilter = byId("status-filter");
const dayFilter = byId("day-filter");
const tableSearch = byId("table-search");
const compareA = byId("compare-a");
const compareB = byId("compare-b");
const upload = byId("upload");

let requests = [];
let currentVisible = [];
let currentPage = 0;
let loadVersion = 0;
let mapMode = "volume";
let sortField = "createdStamp";
let sortDirection = -1;
let toastTimer = null;
let inspectedCase = null;
const sortButtons = [...document.querySelectorAll("[data-sort]")];

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function showToast(message) {
  const toast = byId("toast");
  toast.textContent = message;
  toast.hidden = false;
  requestAnimationFrame(() => toast.classList.add("toast-show"));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.remove("toast-show");
    setTimeout(() => { toast.hidden = true; }, 220);
  }, 2400);
}

async function copyText(text, successMsg) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const temp = document.createElement("textarea");
    temp.value = text;
    document.body.append(temp);
    temp.select();
    document.execCommand("copy");
    temp.remove();
  }
  showToast(successMsg);
}

// Theme toggle (Light / Dark Glass)
function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  byId("theme-icon").textContent = theme === "dark" ? "☀" : "☾";
  updateMapTheme(theme);
  try { localStorage.setItem("civicpulse-theme", theme); } catch {}
}
const savedTheme = (() => {
  try { return localStorage.getItem("civicpulse-theme"); } catch { return null; }
})();
applyTheme(savedTheme === "dark" ? "dark" : "light");

byId("theme-toggle").addEventListener("click", () => {
  const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
  applyTheme(next);
});

// Map mode segmented toggle
function setMapMode(nextMode) {
  mapMode = nextMode;
  byId("map-mode-volume").classList.toggle("is-selected", mapMode === "volume");
  byId("map-mode-open").classList.toggle("is-selected", mapMode === "open");
  render();
}
byId("map-mode-volume").addEventListener("click", () => setMapMode("volume"));
byId("map-mode-open").addEventListener("click", () => setMapMode("open"));

function compareRows(left, right) {
  const a = left[sortField];
  const b = right[sortField];
  if (a === b) return left.id.localeCompare(right.id);
  if (a === null || a === "") return 1;
  if (b === null || b === "") return -1;
  const step = typeof a === "number" ? a - b : a.localeCompare(b);
  return step * sortDirection;
}

function updateSortLabels() {
  for (const button of sortButtons) {
    const header = button.closest("th");
    if (button.dataset.sort === sortField) {
      header.setAttribute("aria-sort", sortDirection === 1 ? "ascending" : "descending");
    } else {
      header.removeAttribute("aria-sort");
    }
  }
}

for (const button of sortButtons) {
  button.addEventListener("click", () => {
    const field = button.dataset.sort;
    if (field === sortField) {
      sortDirection *= -1;
    } else {
      sortField = field;
      sortDirection = -1;
    }
    updateSortLabels();
    newView();
  });
}

function selectOptions(select, values, placeholder) {
  select.replaceChildren(new Option(placeholder, ""));
  for (const value of values) select.add(new Option(value, value));
}

function hoursText(hours) {
  if (!Number.isFinite(hours)) return "—";
  if (hours >= 48) return `${hours.toFixed(1)} h (${(hours / 24).toFixed(1)} d)`;
  return `${hours.toFixed(1)} h`;
}

// Slide-Over Case Inspector Drawer
function openDrawer(request) {
  inspectedCase = request;
  byId("drawer-id").textContent = `Request #${request.id}`;
  const labelNormalized = request.rawProblem && request.rawProblem !== request.problem;
  const durationTitle = request.isOpen ? "Open age (to latest extract timestamp)" : "Time to close";
  const durationVal = request.isOpen ? hoursText(request.openAge) : hoursText(request.elapsed);

  byId("drawer-body").innerHTML = `
    <div class="drawer-status-row">
      <span class="badge ${request.isOpen ? "badge-open" : "badge-closed"}">${escapeHtml(request.status)}</span>
      <span class="drawer-agency">${escapeHtml(request.agency)} Desk</span>
    </div>

    <div class="drawer-section">
      <label>Problem type</label>
      <p class="drawer-strong">${escapeHtml(request.problem)}</p>
      ${labelNormalized ? `<small class="norm-note">Normalized from raw CSV label: "${escapeHtml(request.rawProblem)}"</small>` : ""}
    </div>

    <div class="drawer-grid">
      <div class="drawer-section">
        <label>Borough</label>
        <p>${escapeHtml(request.borough)}</p>
      </div>
      <div class="drawer-section">
        <label>${durationTitle}</label>
        <p class="drawer-strong">${escapeHtml(durationVal)}</p>
      </div>
    </div>

    <div class="drawer-timeline">
      <div class="tl-item">
        <span class="tl-dot tl-start"></span>
        <div>
          <label>Created timestamp</label>
          <p>${escapeHtml(request.created || "—")}</p>
        </div>
      </div>
      <div class="tl-item">
        <span class="tl-dot ${request.isOpen ? "tl-open" : "tl-done"}"></span>
        <div>
          <label>Closed timestamp</label>
          <p>${escapeHtml(request.closed || "Still unresolved (blank closed date)")}</p>
        </div>
      </div>
    </div>
  `;

  byId("drawer-backdrop").hidden = false;
  const drawer = byId("case-drawer");
  drawer.hidden = false;
  requestAnimationFrame(() => drawer.classList.add("drawer-open"));
}

function closeDrawer() {
  const drawer = byId("case-drawer");
  drawer.classList.remove("drawer-open");
  byId("drawer-backdrop").hidden = true;
  setTimeout(() => { drawer.hidden = true; }, 220);
}

byId("drawer-close").addEventListener("click", closeDrawer);
byId("drawer-backdrop").addEventListener("click", closeDrawer);

document.addEventListener("keydown", e => {
  if (e.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) {
    e.preventDefault();
    byId("ask-input").focus();
    return;
  }
  if (e.key === "Escape") {
    if (!byId("case-drawer").hidden) closeDrawer();
    if (!byId("drop-overlay").hidden) {
      dragDepth = 0;
      byId("drop-overlay").hidden = true;
    }
  }
});

byId("drawer-similar").addEventListener("click", () => {
  if (!inspectedCase) return;
  resetFiltersState();
  borough.value = inspectedCase.borough;
  problem.value = inspectedCase.problem;
  closeDrawer();
  newView();
  showToast(`Filtered to ${inspectedCase.borough} · ${inspectedCase.problem}`);
});

byId("drawer-copy").addEventListener("click", () => {
  if (!inspectedCase) return;
  const r = inspectedCase;
  const text = `311 Case #${r.id} | ${r.status} | ${r.agency} | ${r.borough} | ${r.problem} | Created: ${r.created} | ${r.isOpen ? "Open age: " + hoursText(r.openAge) : "Closed in: " + hoursText(r.elapsed)}`;
  copyText(text, `Copied Case #${r.id} summary`);
});

function requestRow(request) {
  const row = document.createElement("tr");
  row.tabIndex = 0;
  row.title = "Click to inspect full case dossier";
  const durationLabel = request.isOpen
    ? `Open · ${hoursText(request.openAge)}`
    : hoursText(request.elapsed);

  const cells = [
    request.id, request.created, request.problem, request.borough,
    request.agency, request.status, durationLabel,
  ];
  cells.forEach((value, idx) => {
    const cell = document.createElement("td");
    if (idx === 5 || idx === 6) {
      const badge = document.createElement("span");
      badge.className = request.isOpen ? "badge badge-open" : "badge badge-closed";
      badge.textContent = value || "—";
      cell.append(badge);
    } else {
      cell.textContent = value || "—";
    }
    row.append(cell);
  });

  row.addEventListener("click", () => openDrawer(request));
  row.addEventListener("keydown", e => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openDrawer(request);
    }
  });
  return row;
}

function showTable(visible) {
  const pages = Math.max(1, Math.ceil(visible.length / pageSize));
  currentPage = Math.max(0, Math.min(currentPage, pages - 1));
  const first = currentPage * pageSize;
  const rows = [...visible].sort(compareRows).slice(first, first + pageSize).map(requestRow);
  if (!rows.length) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 7;
    cell.className = "no-data";
    cell.textContent = "No requests match these filters.";
    row.append(cell);
    rows.push(row);
  }
  byId("requests").replaceChildren(...rows);
  byId("page-label").textContent = visible.length
    ? `${first + 1}–${Math.min(visible.length, first + pageSize)} of ${numbers.format(visible.length)}`
    : "0 requests";
  byId("prev").disabled = currentPage === 0;
  byId("next").disabled = currentPage === pages - 1;
}

function renderActivePills() {
  const container = byId("active-pills");
  const active = [
    {label: "Borough", val: borough.value, clear: () => { borough.value = ""; }},
    {label: "Problem", val: problem.value, clear: () => { problem.value = ""; }},
    {label: "Agency", val: agency.value, clear: () => { agency.value = ""; }},
    {label: "Status", val: statusFilter.value ? (statusFilter.value === "open" ? "Open only" : "Closed only") : "", clear: () => { statusFilter.value = ""; }},
    {label: "Date", val: dayFilter.value, clear: () => { dayFilter.value = ""; }},
    {label: "Search", val: tableSearch.value.trim(), clear: () => { tableSearch.value = ""; }},
  ].filter(item => item.val);

  if (!active.length) {
    container.innerHTML = `<span class="pill-empty">Showing full loaded extract</span>`;
    return;
  }

  const nodes = active.map(item => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "filter-pill";
    btn.innerHTML = `<span>${escapeHtml(item.label)}: <strong>${escapeHtml(item.val)}</strong></span> <i aria-hidden="true">×</i>`;
    btn.addEventListener("click", () => {
      item.clear();
      newView();
    });
    return btn;
  });
  container.replaceChildren(...nodes);
}

function updateMapInspector(stat) {
  const box = byId("map-inspector");
  if (!stat) {
    box.innerHTML = `Hover or tap a borough on the map to inspect its problem mix and backlog.`;
    return;
  }
  const activeTag = borough.value === stat.name ? `<span class="map-active-tag">Filtered</span>` : "";
  box.innerHTML = `
    <strong>${escapeHtml(stat.name)}</strong> ${activeTag}
    <span>· ${numbers.format(stat.total)} total</span>
    <span>· ${numbers.format(stat.open)} open (${stat.openPct}%)</span>
    <span>· Top issue: <strong>${escapeHtml(stat.topProblem)}</strong></span>
  `;
}

function renderShiftBrief() {
  const hotspot = topRecurringHotspot(requests);
  const hotspotBtn = byId("brief-hotspot-btn");
  if (hotspot) {
    byId("brief-hotspot-title").textContent = `${hotspot.borough}: ${hotspot.problem}`;
    byId("brief-hotspot-desc").textContent =
      `${numbers.format(hotspot.count)} requests concentrated here (${numbers.format(hotspot.open)} still open).`;
    hotspotBtn.disabled = false;
    hotspotBtn.onclick = () => {
      resetFiltersState();
      borough.value = hotspot.borough;
      problem.value = hotspot.problem;
      newView();
      byId("requests").scrollIntoView({behavior: "smooth", block: "nearest"});
    };
  } else {
    byId("brief-hotspot-title").textContent = "No hotspot detected";
    byId("brief-hotspot-desc").textContent = "Upload a CSV extract to identify concentrations.";
    hotspotBtn.disabled = true;
  }

  const backlog = agencyOpenBacklog(requests);
  const agingBtn = byId("brief-aging-btn");
  if (backlog.length) {
    const topDesk = backlog[0];
    byId("brief-aging-title").textContent = `${topDesk.agency} Desk (${numbers.format(topDesk.total)} open)`;
    byId("brief-aging-desc").textContent =
      `${numbers.format(topDesk.old)} cases open > 7 days · oldest case open ${hoursText(topDesk.maxAge)}.`;
    agingBtn.disabled = false;
    agingBtn.onclick = () => {
      resetFiltersState();
      agency.value = topDesk.agency;
      statusFilter.value = "open";
      sortField = "durationSort";
      sortDirection = -1;
      updateSortLabels();
      newView();
      byId("requests").scrollIntoView({behavior: "smooth", block: "nearest"});
    };
  } else {
    byId("brief-aging-title").textContent = "Zero open backlog";
    byId("brief-aging-desc").textContent = "All loaded requests have a closed timestamp.";
    agingBtn.disabled = true;
  }

  const surge = fastestRisingIssue(requests);
  const surgeBtn = byId("brief-surge-btn");
  if (surge) {
    const pctText = surge.pct !== null ? ` (+${surge.pct}%)` : " (new spike)";
    byId("brief-surge-title").textContent = `${surge.borough}: ${surge.problem}`;
    byId("brief-surge-desc").textContent =
      `Jumped from ${numbers.format(surge.early)} to ${numbers.format(surge.late)} cases${pctText} in later days.`;
    surgeBtn.disabled = false;
    surgeBtn.onclick = () => {
      resetFiltersState();
      borough.value = surge.borough;
      problem.value = surge.problem;
      newView();
      byId("requests").scrollIntoView({behavior: "smooth", block: "nearest"});
    };
  } else {
    byId("brief-surge-title").textContent = "Single-day extract";
    byId("brief-surge-desc").textContent = "Load a multi-day extract to compare early vs later surges.";
    surgeBtn.disabled = true;
  }
}

function renderRecurring(visible) {
  const body = byId("recurring-body");
  const list = recurringIssues(visible);
  if (!list.length) {
    body.innerHTML = `<tr><td colspan="6" class="no-data">No recurring borough-problem pairs in this view.</td></tr>`;
    return;
  }
  const rows = list.map(item => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><strong>${escapeHtml(item.borough)}</strong></td>
      <td>${escapeHtml(item.problem)}</td>
      <td><span class="day-pill">${item.dayCount} / ${Math.max(1, item.totalDays)} days</span></td>
      <td>${numbers.format(item.total)}</td>
      <td>${numbers.format(item.open)}</td>
      <td><button type="button" class="mini-btn">Inspect</button></td>
    `;
    tr.querySelector("button").addEventListener("click", () => {
      borough.value = item.borough;
      problem.value = item.problem;
      newView();
      byId("requests").scrollIntoView({behavior: "smooth", block: "nearest"});
    });
    return tr;
  });
  body.replaceChildren(...rows);
}

function renderComparison() {
  const view = byId("compare-view");
  const bA = compareA.value;
  const bB = compareB.value;
  if (!bA || !bB) {
    view.innerHTML = `<p class="no-data">Select two boroughs above to compare them on the same scale.</p>`;
    return;
  }

  function statsFor(name) {
    const subset = requests.filter(r => r.borough === name);
    const openCount = subset.filter(r => r.isOpen).length;
    const avgClose = meanElapsed(subset);
    const probCounts = new Map();
    for (const r of subset) probCounts.set(r.problem, (probCounts.get(r.problem) || 0) + 1);
    const topProb = [...probCounts.entries()].sort((a, b) => b[1] - a[1])[0];
    return {
      name,
      total: subset.length,
      openCount,
      openPct: subset.length ? Math.round((openCount / subset.length) * 100) : 0,
      avgClose,
      topProblem: topProb ? `${topProb[0]} (${topProb[1]})` : "—",
    };
  }

  const sA = statsFor(bA);
  const sB = statsFor(bB);
  const sharedMax = Math.max(1, sA.total, sB.total);

  const cardHtml = s => `
    <div class="compare-card">
      <h3>${escapeHtml(s.name)}</h3>
      <div class="metric-bar-wrap">
        <div class="metric-label"><span>Total requests</span><strong>${numbers.format(s.total)}</strong></div>
        <div class="bar-track"><div class="bar-fill fill-total" style="width:${(s.total / sharedMax) * 100}%"></div></div>
      </div>
      <div class="metric-bar-wrap">
        <div class="metric-label"><span>Still open (${s.openPct}%)</span><strong>${numbers.format(s.openCount)}</strong></div>
        <div class="bar-track"><div class="bar-fill fill-open" style="width:${(s.openCount / sharedMax) * 100}%"></div></div>
      </div>
      <p class="compare-detail"><strong>Avg close:</strong> ${hoursText(s.avgClose)}</p>
      <p class="compare-detail"><strong>Top issue:</strong> ${escapeHtml(s.topProblem)}</p>
    </div>
  `;

  view.innerHTML = `<div class="compare-grid">${cardHtml(sA)}${cardHtml(sB)}</div>`;
}

function resetFiltersState() {
  borough.value = "";
  problem.value = "";
  agency.value = "";
  statusFilter.value = "";
  dayFilter.value = "";
  tableSearch.value = "";
}

function runAskQuery(rawQuery) {
  const q = rawQuery.trim();
  const feedback = byId("ask-feedback");
  if (!q) return;

  if (/^(reset|clear|all)$/i.test(q)) {
    resetFiltersState();
    byId("ask-input").value = "";
    feedback.textContent = "Filters cleared.";
    newView();
    return;
  }

  resetFiltersState();
  const lower = q.toLowerCase();
  const matchedNotes = [];

  if (/\b(open|unresolved|pending|backlog|oldest|aging)\b/.test(lower)) {
    statusFilter.value = "open";
    matchedNotes.push("Status = Open");
    if (/\b(oldest|aging)\b/.test(lower)) {
      sortField = "durationSort";
      sortDirection = -1;
      updateSortLabels();
      matchedNotes.push("Sorted by oldest");
    }
  } else if (/\b(closed|resolved|done)\b/.test(lower)) {
    statusFilter.value = "closed";
    matchedNotes.push("Status = Closed");
  }

  const boroughs = distinct(requests, "borough");
  const foundBorough = boroughs.find(b => lower.includes(b.toLowerCase()));
  if (foundBorough) {
    borough.value = foundBorough;
    matchedNotes.push(`Borough = ${foundBorough}`);
  }

  const agencies = distinct(requests, "agency");
  const foundAgency = agencies.find(a => new RegExp(`\\b${escapeRegex(a.toLowerCase())}\\b`).test(lower));
  if (foundAgency) {
    agency.value = foundAgency;
    matchedNotes.push(`Agency = ${foundAgency}`);
  }

  const problems = distinct(requests, "problem");
  const stopWords = new Set(["open", "closed", "unresolved", "oldest", "aging", "in", "by", "for", "the", "show", "me", "cases", "requests"]);
  const tokens = lower.split(/\s+/).filter(w => w.length > 2 && !stopWords.has(w)
    && (!foundBorough || !foundBorough.toLowerCase().includes(w))
    && (!foundAgency || w !== foundAgency.toLowerCase()));

  if (tokens.length) {
    const exactProb = problems.find(p => tokens.every(tok => p.toLowerCase().includes(tok)))
      || problems.find(p => tokens.some(tok => p.toLowerCase().includes(tok)));
    if (exactProb) {
      problem.value = exactProb;
      matchedNotes.push(`Problem = ${exactProb}`);
    }
  }

  feedback.textContent = matchedNotes.length
    ? "Applied: " + matchedNotes.join(" · ")
    : "No exact field matched — try a borough, agency (e.g. HPD), 'open', or 'oldest'.";
  newView();
}

function render() {
  const q = tableSearch.value.trim().toLowerCase();

  const mapRows = requests.filter(row =>
    (!problem.value || row.problem === problem.value) &&
    (!agency.value || row.agency === agency.value) &&
    (!dayFilter.value || row.day === dayFilter.value) &&
    (!statusFilter.value || (statusFilter.value === "open" ? row.isOpen : !row.isOpen)) &&
    (!q || row.id.toLowerCase().includes(q) || row.problem.toLowerCase().includes(q)
      || row.agency.toLowerCase().includes(q) || row.borough.toLowerCase().includes(q))
  );

  currentVisible = mapRows.filter(row => !borough.value || row.borough === borough.value);

  const openRows = currentVisible.filter(r => r.isOpen);
  const closedCount = currentVisible.length - openRows.length;
  const openPct = currentVisible.length ? Math.round((openRows.length / currentVisible.length) * 100) : 0;

  byId("count").textContent = numbers.format(currentVisible.length);
  byId("count-sub").textContent = `${numbers.format(closedCount)} closed · ${numbers.format(openRows.length)} open`;
  byId("open-count").textContent = numbers.format(openRows.length);
  byId("open-sub").textContent = `${openPct}% of matching requests`;
  byId("elapsed").textContent = hoursText(meanElapsed(currentVisible));
  byId("median-elapsed").textContent = hoursText(medianElapsed(currentVisible));

  renderActivePills();

  const mapStats = boroughStats(mapRows);
  boroughHeatmap(
    byId("borough-map"),
    mapStats,
    mapMode,
    borough.value,
    clicked => {
      borough.value = borough.value === clicked ? "" : clicked;
      newView();
    },
    hovered => updateMapInspector(hovered),
  );
  const activeStat = mapStats.find(s => s.name === borough.value) || mapStats[0] || null;
  updateMapInspector(activeStat);

  slaSpeedChart(byId("sla-chart"), resolutionSpeedBuckets(currentVisible));

  boroughChart(byId("borough-chart"), byBorough(currentVisible), borough.value, clicked => {
    borough.value = borough.value === clicked ? "" : clicked;
    newView();
  });

  const dayEntries = daily(currentVisible);
  byId("day-callout").textContent = largestDayChange(dayEntries);
  dayChart(byId("day-chart"), dayEntries, dayFilter.value, clickedDay => {
    dayFilter.value = dayFilter.value === clickedDay ? "" : clickedDay;
    newView();
  });

  agencyOpenChart(byId("agency-chart"), agencyOpenBacklog(currentVisible), agency.value, clickedAgency => {
    if (agency.value === clickedAgency && statusFilter.value === "open") {
      agency.value = "";
      statusFilter.value = "";
    } else {
      agency.value = clickedAgency;
      statusFilter.value = "open";
    }
    newView();
  });

  renderRecurring(currentVisible);
  showTable(currentVisible);
}

function showFile(text, title, notify = false) {
  requests = prepare(readRequests(text));
  currentPage = 0;
  resetFiltersState();

  const boroughs = distinct(requests, "borough");
  selectOptions(borough, boroughs, "All boroughs");
  selectOptions(problem, distinct(requests, "problem"), "All problems");
  selectOptions(agency, distinct(requests, "agency"), "All agencies");
  selectOptions(dayFilter, distinct(requests, "day"), "All dates");

  selectOptions(compareA, boroughs, "Select Borough A");
  selectOptions(compareB, boroughs, "Select Borough B");
  const rankedBoroughs = byBorough(requests).map(([b]) => b).filter(b => b !== "UNSPECIFIED");
  if (rankedBoroughs[0]) compareA.value = rankedBoroughs[0];
  if (rankedBoroughs[1]) compareB.value = rankedBoroughs[1];

  byId("source-name").textContent = title;
  byId("status").textContent = numbers.format(requests.length) + " requests loaded";
  byId("ask-feedback").textContent = "";

  const scope = datasetScope(requests);
  byId("scope-text").innerHTML =
    `<strong>Extract scope &amp; limits:</strong> ${numbers.format(scope.total)} requests across ` +
    `${scope.dayCount} day(s) (${scope.firstDay} to ${scope.lastDay}) · ` +
    `${numbers.format(scope.openCount)} unresolved · ` +
    `${numbers.format(scope.unspecified)} UNSPECIFIED borough rows. ` +
    `No street coordinates included; open age is measured to latest extract timestamp (${scope.snapshot}).`;

  renderShiftBrief();
  renderComparison();
  render();
  if (notify) showToast(`Loaded ${numbers.format(requests.length)} requests from ${title}`);
}

function newView() {
  currentPage = 0;
  render();
}

async function handleCsvFile(file) {
  if (!file) return;
  const version = ++loadVersion;
  try {
    const text = await file.text();
    if (version === loadVersion) showFile(text, file.name, true);
  } catch (error) {
    if (version === loadVersion) {
      byId("status").textContent = error.message;
      showToast("CSV Error: " + error.message);
    }
  }
}

// Reliable Drag-and-Drop CSV anywhere on window
function hasFiles(event) {
  return Array.from(event.dataTransfer?.types || []).includes("Files");
}

let dragDepth = 0;
window.addEventListener("dragenter", e => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth++;
  byId("drop-overlay").hidden = false;
});
window.addEventListener("dragover", e => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
});
window.addEventListener("dragleave", e => {
  if (!hasFiles(e)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) byId("drop-overlay").hidden = true;
});
window.addEventListener("drop", e => {
  e.preventDefault();
  dragDepth = 0;
  byId("drop-overlay").hidden = true;
  const file = e.dataTransfer?.files?.[0];
  if (file) handleCsvFile(file);
});
byId("drop-overlay").addEventListener("click", () => {
  dragDepth = 0;
  byId("drop-overlay").hidden = true;
});

byId("ask-form").addEventListener("submit", event => {
  event.preventDefault();
  runAskQuery(byId("ask-input").value);
});

for (const chip of document.querySelectorAll(".ask-chip")) {
  chip.addEventListener("click", () => {
    const q = chip.dataset.query;
    byId("ask-input").value = q === "reset" ? "" : q;
    runAskQuery(q);
  });
}

byId("filters").addEventListener("submit", event => event.preventDefault());
byId("filters").addEventListener("reset", event => {
  event.preventDefault();
  resetFiltersState();
  byId("ask-input").value = "";
  byId("ask-feedback").textContent = "";
  newView();
});

for (const el of [borough, problem, agency, statusFilter, dayFilter]) {
  el.addEventListener("change", newView);
}
tableSearch.addEventListener("input", newView);
compareA.addEventListener("change", renderComparison);
compareB.addEventListener("change", renderComparison);

byId("prev").addEventListener("click", () => { currentPage--; render(); });
byId("next").addEventListener("click", () => { currentPage++; render(); });

byId("export-csv").addEventListener("click", () => {
  if (!currentVisible.length) return;
  const headers = ["Unique Key", "Created Date", "Closed Date", "Agency", "Problem", "Borough", "Status"];
  const escapeCell = val => `"${String(val ?? "").replace(/"/g, '""')}"`;
  const lines = [
    headers.join(","),
    ...currentVisible.map(r => [r.id, r.created, r.closed, r.agency, r.problem, r.borough, r.status].map(escapeCell).join(",")),
  ];
  const blob = new Blob([lines.join("\n")], {type: "text/csv;charset=utf-8;"});
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "311-filtered-extract.csv";
  link.click();
  URL.revokeObjectURL(url);
  showToast(`Exported ${numbers.format(currentVisible.length)} filtered rows`);
});

byId("copy-handoff").addEventListener("click", () => {
  const openRows = currentVisible.filter(r => r.isOpen);
  const topDesk = agencyOpenBacklog(currentVisible)[0];
  const sampleIds = [...currentVisible]
    .sort((a, b) => (b.openAge ?? -1) - (a.openAge ?? -1))
    .slice(0, 5)
    .map(r => `${r.id} (${r.agency}, ${r.borough}, ${r.isOpen ? "Open " + hoursText(r.openAge) : "Closed"})`);

  const activeFilters = [
    borough.value && `Borough=${borough.value}`,
    problem.value && `Problem=${problem.value}`,
    agency.value && `Agency=${agency.value}`,
    statusFilter.value && `Status=${statusFilter.value}`,
    dayFilter.value && `Date=${dayFilter.value}`,
    tableSearch.value.trim() && `Search="${tableSearch.value.trim()}"`,
  ].filter(Boolean).join(", ") || "None (Full extract)";

  const note = [
    `311 SHIFT HANDOFF SUMMARY (${byId("source-name").textContent})`,
    `Filters: ${activeFilters}`,
    `Volume: ${numbers.format(currentVisible.length)} requests (${numbers.format(openRows.length)} open, avg close ${hoursText(meanElapsed(currentVisible))})`,
    topDesk ? `Priority Open Desk: ${topDesk.agency} (${topDesk.total} open, ${topDesk.old} over 7d, oldest ${hoursText(topDesk.maxAge)})` : `Priority Open Desk: None`,
    `Traceable Request IDs:`,
    ...sampleIds.map(id => `  - ${id}`),
  ].join("\n");

  copyText(note, "Shift handoff summary copied to clipboard ✓");
});

upload.addEventListener("change", () => {
  const file = upload.files[0];
  upload.value = "";
  if (file) handleCsvFile(file);
});

async function openSample() {
  try {
    const response = await fetch("data/requests.csv");
    if (!response.ok) throw new Error("Could not open the sample CSV.");
    const text = await response.text();
    if (!loadVersion) showFile(text, "NYC Open Data · August request sample", false);
  } catch (error) {
    if (!loadVersion) byId("status").textContent = error.message + " Use Open CSV or drop a file here.";
  }
}

render();
openSample();