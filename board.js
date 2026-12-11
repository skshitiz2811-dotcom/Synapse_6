import {readRequests} from "./csv.js";
import {
  agencyOpenBacklog, byBorough, daily, distinct,
  largestDayChange, meanElapsed, medianElapsed, prepare, topRecurringHotspot,
} from "./counts.js";
import {agencyOpenChart, boroughChart, dayChart} from "./charts.js";

const byId = id => document.getElementById(id);
const numbers = new Intl.NumberFormat("en-US");
const pageSize = 12;

const borough = byId("borough");
const problem = byId("problem");
const agency = byId("agency");
const statusFilter = byId("status-filter");
const dayFilter = byId("day-filter");
const compareA = byId("compare-a");
const compareB = byId("compare-b");
const upload = byId("upload");

let requests = [];
let currentVisible = [];
let currentPage = 0;
let loadVersion = 0;
let sortField = "createdStamp";
let sortDirection = -1;
const sortButtons = [...document.querySelectorAll("[data-sort]")];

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

function requestRow(request) {
  const row = document.createElement("tr");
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
    ? (first + 1) + "–" + Math.min(visible.length, first + pageSize) + " of " + numbers.format(visible.length)
    : "0 requests";
  byId("prev").disabled = currentPage === 0;
  byId("next").disabled = currentPage === pages - 1;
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
      <h3>${s.name}</h3>
      <div class="metric-bar-wrap">
        <div class="metric-label"><span>Total requests</span><strong>${numbers.format(s.total)}</strong></div>
        <div class="bar-track"><div class="bar-fill fill-total" style="width:${(s.total / sharedMax) * 100}%"></div></div>
      </div>
      <div class="metric-bar-wrap">
        <div class="metric-label"><span>Still open (${s.openPct}%)</span><strong>${numbers.format(s.openCount)}</strong></div>
        <div class="bar-track"><div class="bar-fill fill-open" style="width:${(s.openCount / sharedMax) * 100}%"></div></div>
      </div>
      <p class="compare-detail"><strong>Avg close:</strong> ${hoursText(s.avgClose)}</p>
      <p class="compare-detail"><strong>Top issue:</strong> ${s.topProblem}</p>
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
  const foundAgency = agencies.find(a => new RegExp(`\\b${a.toLowerCase()}\\b`).test(lower));
  if (foundAgency) {
    agency.value = foundAgency;
    matchedNotes.push(`Agency = ${foundAgency}`);
  }

  const problems = distinct(requests, "problem");
  const stopWords = new Set(["open", "closed", "unresolved", "oldest", "aging", "in", "by", "for", "the", "show", "me", "cases", "requests"]);
  const tokens = lower.split(/\s+/).filter(w => w.length > 2 && !stopWords.has(w)
    && (!foundBorough || w !== foundBorough.toLowerCase())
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
  currentVisible = requests.filter(row =>
    (!borough.value || row.borough === borough.value) &&
    (!problem.value || row.problem === problem.value) &&
    (!agency.value || row.agency === agency.value) &&
    (!dayFilter.value || row.day === dayFilter.value) &&
    (!statusFilter.value || (statusFilter.value === "open" ? row.isOpen : !row.isOpen))
  );

  const openRows = currentVisible.filter(r => r.isOpen);
  const closedCount = currentVisible.length - openRows.length;
  const openPct = currentVisible.length ? Math.round((openRows.length / currentVisible.length) * 100) : 0;

  byId("count").textContent = numbers.format(currentVisible.length);
  byId("count-sub").textContent = `${numbers.format(closedCount)} closed · ${numbers.format(openRows.length)} open`;
  byId("open-count").textContent = numbers.format(openRows.length);
  byId("open-sub").textContent = `${openPct}% of matching requests`;
  byId("elapsed").textContent = hoursText(meanElapsed(currentVisible));
  byId("median-elapsed").textContent = hoursText(medianElapsed(currentVisible));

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

  showTable(currentVisible);
}

function showFile(text, title) {
  requests = prepare(readRequests(text));
  currentPage = 0;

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

  renderShiftBrief();
  renderComparison();
  render();
}

function newView() {
  currentPage = 0;
  render();
}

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
});

upload.addEventListener("change", async () => {
  const file = upload.files[0];
  if (!file) return;
  const version = ++loadVersion;
  upload.value = "";
  try {
    const text = await file.text();
    if (version === loadVersion) showFile(text, file.name);
  } catch (error) {
    if (version === loadVersion) byId("status").textContent = error.message;
  }
});

async function openSample() {
  try {
    const response = await fetch("data/requests.csv");
    if (!response.ok) throw new Error("Could not open the sample CSV.");
    const text = await response.text();
    if (!loadVersion) showFile(text, "NYC Open Data · August request sample");
  } catch (error) {
    if (!loadVersion) byId("status").textContent = error.message + " Use Open CSV to choose a file.";
  }
}

render();
openSample();