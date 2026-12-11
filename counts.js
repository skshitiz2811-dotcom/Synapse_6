const hour = 3600000;

function clock(year, month, day, hours, minutes, seconds) {
  const value = new Date(Date.UTC(year, month - 1, day, hours, minutes, seconds));
  if (value.getUTCFullYear() !== year || value.getUTCMonth() !== month - 1 ||
      value.getUTCDate() !== day || hours > 23 || minutes > 59 || seconds > 59) {
    return null;
  }
  return value.getTime();
}

function timestamp(text) {
  if (!text) return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?$/.exec(text);
  if (iso) return clock(...iso.slice(1).map(part => Number(part || 0)));

  const parts = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([AP]M))?)?$/i.exec(text);
  if (!parts) return null;
  const [, month, day, year, h, m, s, period] = parts;
  let hours = Number(h || 0);
  if (period) {
    if (hours < 1 || hours > 12) return null;
    hours = hours % 12 + (period.toUpperCase() === "PM" ? 12 : 0);
  }
  return clock(Number(year), Number(month), Number(day), hours, Number(m || 0), Number(s || 0));
}

function cleanSpaces(text) {
  return String(text || "").trim().replace(/\s+/g, " ");
}

function toTitleCase(text) {
  return text.toLowerCase().replace(/\b[a-z]/g, ch => ch.toUpperCase());
}

// Merge case-variants like "ELEVATOR" and "Elevator" into one clean canonical label
function buildProblemMap(rows) {
  const groups = new Map();
  for (const row of rows) {
    const raw = cleanSpaces(row.problem) || "Unspecified";
    const key = raw.toLowerCase();
    const entry = groups.get(key) || new Map();
    entry.set(raw, (entry.get(raw) || 0) + 1);
    groups.set(key, entry);
  }
  const canonical = new Map();
  for (const [key, variants] of groups.entries()) {
    const sorted = [...variants.entries()].sort((a, b) => {
      const aMixed = a[0] !== a[0].toUpperCase() && a[0] !== a[0].toLowerCase();
      const bMixed = b[0] !== b[0].toUpperCase() && b[0] !== b[0].toLowerCase();
      if (aMixed !== bMixed) return aMixed ? -1 : 1;
      return b[1] - a[1];
    });
    const best = sorted[0][0];
    canonical.set(key, best === best.toUpperCase() && best.length > 4 ? toTitleCase(best) : best);
  }
  return canonical;
}

export function prepare(rows) {
  const problemLabels = buildProblemMap(rows);

  const parsed = rows.map(row => {
    const start = timestamp(row.created);
    const end = timestamp(row.closed);
    const borough = (cleanSpaces(row.borough) || "UNSPECIFIED").toUpperCase();
    const agency = (cleanSpaces(row.agency) || "UNKNOWN").toUpperCase();
    const rawProblem = cleanSpaces(row.problem) || "Unspecified";
    const problem = problemLabels.get(rawProblem.toLowerCase()) || rawProblem;
    const validElapsed = start !== null && end !== null && end >= start
      ? (end - start) / hour
      : null;

    return {
      ...row,
      borough,
      agency,
      rawProblem,
      problem,
      status: cleanSpaces(row.status) || (end === null ? "Open" : "Closed"),
      createdStamp: start,
      closedStamp: end,
      day: start === null ? "" : new Date(start).toISOString().slice(0, 10),
      elapsed: validElapsed,
      isOpen: end === null,
    };
  });

  let snapshotStamp = 0;
  for (const row of parsed) {
    if (row.createdStamp && row.createdStamp > snapshotStamp) snapshotStamp = row.createdStamp;
    if (row.closedStamp && row.closedStamp > snapshotStamp) snapshotStamp = row.closedStamp;
  }

  return parsed.map(row => {
    const openAge = row.isOpen && row.createdStamp !== null && snapshotStamp >= row.createdStamp
      ? (snapshotStamp - row.createdStamp) / hour
      : null;
    return {
      ...row,
      snapshotStamp,
      openAge,
      durationSort: row.isOpen ? openAge : row.elapsed,
    };
  });
}

export function distinct(rows, field) {
  return [...new Set(rows.map(row => row[field]).filter(Boolean))]
    .sort((left, right) => left.localeCompare(right));
}

function countBy(rows, field) {
  const counts = new Map();
  for (const row of rows) {
    const value = row[field];
    if (value) counts.set(value, (counts.get(value) || 0) + 1);
  }
  return [...counts.entries()];
}

export function daily(rows) {
  return countBy(rows, "day").sort(([left], [right]) => left.localeCompare(right));
}

export function byBorough(rows) {
  return countBy(rows, "borough").sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export function boroughStats(rows) {
  const map = new Map();
  for (const row of rows) {
    const name = row.borough || "UNSPECIFIED";
    let item = map.get(name);
    if (!item) {
      item = {name, total: 0, open: 0, closedSum: 0, closedCount: 0, probs: new Map()};
      map.set(name, item);
    }
    item.total++;
    if (row.isOpen) item.open++;
    if (Number.isFinite(row.elapsed)) {
      item.closedSum += row.elapsed;
      item.closedCount++;
    }
    item.probs.set(row.problem, (item.probs.get(row.problem) || 0) + 1);
  }
  return [...map.values()].map(item => {
    const top = [...item.probs.entries()].sort((a, b) => b[1] - a[1])[0];
    return {
      name: item.name,
      total: item.total,
      open: item.open,
      openPct: item.total ? Math.round((item.open / item.total) * 100) : 0,
      avgClose: item.closedCount ? item.closedSum / item.closedCount : null,
      topProblem: top ? top[0] : "—",
      topProblemCount: top ? top[1] : 0,
    };
  }).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}

export function meanElapsed(rows) {
  const times = rows.map(row => row.elapsed).filter(Number.isFinite);
  if (!times.length) return null;
  return times.reduce((sum, time) => sum + time, 0) / times.length;
}

export function medianElapsed(rows) {
  const times = rows.map(row => row.elapsed).filter(Number.isFinite).sort((a, b) => a - b);
  if (!times.length) return null;
  const mid = Math.floor(times.length / 2);
  return times.length % 2 ? times[mid] : (times[mid - 1] + times[mid]) / 2;
}

export function resolutionSpeedBuckets(rows) {
  const buckets = {fast: 0, sameDay: 0, multiDay: 0, slow: 0, totalClosed: 0};
  for (const row of rows) {
    if (!Number.isFinite(row.elapsed)) continue;
    buckets.totalClosed++;
    if (row.elapsed < 6) buckets.fast++;
    else if (row.elapsed < 24) buckets.sameDay++;
    else if (row.elapsed <= 72) buckets.multiDay++;
    else buckets.slow++;
  }
  return buckets;
}

export function agencyOpenBacklog(rows) {
  const map = new Map();
  for (const row of rows) {
    if (!row.isOpen) continue;
    const entry = map.get(row.agency) || {agency: row.agency, total: 0, fresh: 0, mid: 0, old: 0, maxAge: 0};
    entry.total++;
    const age = row.openAge ?? 0;
    if (age < 24) entry.fresh++;
    else if (age <= 168) entry.mid++;
    else entry.old++;
    if (age > entry.maxAge) entry.maxAge = age;
    map.set(row.agency, entry);
  }
  return [...map.values()].sort((a, b) => b.old - a.old || b.total - a.total || a.agency.localeCompare(b.agency));
}

export function topRecurringHotspot(rows) {
  const pairs = new Map();
  for (const row of rows) {
    if (!row.borough || row.borough === "UNSPECIFIED") continue;
    const key = row.borough + "|||" + row.problem;
    const current = pairs.get(key) || {borough: row.borough, problem: row.problem, count: 0, open: 0};
    current.count++;
    if (row.isOpen) current.open++;
    pairs.set(key, current);
  }
  const sorted = [...pairs.values()].sort((a, b) => b.count - a.count || b.open - a.open);
  return sorted[0] || null;
}

// Compare early half of days vs later half of days to surface fastest-rising problem
export function fastestRisingIssue(rows) {
  const days = distinct(rows, "day");
  if (days.length < 2) return null;
  const split = Math.floor(days.length / 2);
  const earlySet = new Set(days.slice(0, split));
  const lateSet = new Set(days.slice(split));

  const pairs = new Map();
  for (const row of rows) {
    if (!row.day || !row.borough || row.borough === "UNSPECIFIED") continue;
    const key = row.borough + "|||" + row.problem;
    const item = pairs.get(key) || {borough: row.borough, problem: row.problem, early: 0, late: 0, open: 0};
    if (earlySet.has(row.day)) item.early++;
    else if (lateSet.has(row.day)) item.late++;
    if (row.isOpen) item.open++;
    pairs.set(key, item);
  }

  const rising = [...pairs.values()]
    .map(item => ({
      ...item,
      diff: item.late - item.early,
      pct: item.early > 0 ? Math.round(((item.late - item.early) / item.early) * 100) : null,
    }))
    .filter(item => item.diff > 0)
    .sort((a, b) => b.diff - a.diff || (b.pct ?? 0) - (a.pct ?? 0));

  return rising[0] || null;
}

export function recurringIssues(rows) {
  const totalDays = new Set(rows.map(r => r.day).filter(Boolean)).size;
  const groups = new Map();
  for (const row of rows) {
    if (!row.borough || row.borough === "UNSPECIFIED") continue;
    const key = row.borough + "|||" + row.problem;
    const item = groups.get(key) || {
      borough: row.borough,
      problem: row.problem,
      days: new Set(),
      total: 0,
      open: 0,
    };
    if (row.day) item.days.add(row.day);
    item.total++;
    if (row.isOpen) item.open++;
    groups.set(key, item);
  }
  const all = [...groups.values()].map(item => ({
    ...item,
    dayCount: item.days.size,
    totalDays,
  }));
  const repeated = totalDays >= 2 ? all.filter(item => item.dayCount >= 2) : all;
  return (repeated.length ? repeated : all)
    .sort((a, b) => b.dayCount - a.dayCount || b.total - a.total || b.open - a.open)
    .slice(0, 6);
}

export function datasetScope(rows) {
  const days = distinct(rows, "day");
  const unspecified = rows.filter(r => r.borough === "UNSPECIFIED").length;
  const openCount = rows.filter(r => r.isOpen).length;
  const snapshot = rows[0]?.snapshotStamp
    ? new Date(rows[0].snapshotStamp).toISOString().slice(0, 10)
    : "unknown";
  return {
    total: rows.length,
    dayCount: days.length,
    firstDay: days[0] || "—",
    lastDay: days[days.length - 1] || "—",
    unspecified,
    openCount,
    snapshot,
  };
}

export function largestDayChange(dayEntries) {
  if (dayEntries.length < 2) {
    return dayEntries.length === 1
      ? `Showing ${dayEntries[0][1].toLocaleString("en-US")} requests on ${dayEntries[0][0]}.`
      : "No multi-day timeline available in this selection.";
  }
  let best = null;
  for (let i = 1; i < dayEntries.length; i++) {
    const [prevDay, prevCount] = dayEntries[i - 1];
    const [currDay, currCount] = dayEntries[i];
    const diff = currCount - prevCount;
    if (!best || Math.abs(diff) > Math.abs(best.diff)) {
      const pct = prevCount > 0 ? Math.round((diff / prevCount) * 100) : 0;
      best = {prevDay, currDay, prevCount, currCount, diff, pct};
    }
  }
  const direction = best.diff >= 0 ? "rose" : "dropped";
  const sign = best.diff >= 0 ? "+" : "";
  return `Largest shift: requests ${direction} by ${sign}${best.diff.toLocaleString("en-US")} (${sign}${best.pct}%) from ${best.prevDay.slice(5)} to ${best.currDay.slice(5)}.`;
}