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

export function prepare(rows) {
  const parsed = rows.map(row => {
    const start = timestamp(row.created);
    const end = timestamp(row.closed);
    const borough = (row.borough || "UNSPECIFIED").trim().toUpperCase();
    const agency = (row.agency || "UNKNOWN").trim().toUpperCase();
    const problem = (row.problem || "Unspecified").trim();
    const validElapsed = start !== null && end !== null && end >= start
      ? (end - start) / hour
      : null;

    return {
      ...row,
      borough,
      agency,
      problem,
      status: (row.status || (end === null ? "Open" : "Closed")).trim(),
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