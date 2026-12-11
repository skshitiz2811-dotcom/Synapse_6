const NS = "http://www.w3.org/2000/svg";

function svgNode(tag, attrs, label) {
  const node = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  if (label !== undefined) node.textContent = label;
  return node;
}

function empty(target, text) {
  const item = document.createElement("p");
  item.className = "no-data";
  item.textContent = text;
  target.replaceChildren(item);
}

function countLabel(count) {
  return count.toLocaleString("en-US");
}

function formatBorough(name) {
  return name.toLowerCase().replace(/\b\w/g, letter => letter.toUpperCase());
}

export function boroughChart(target, entries, selectedBorough = "", onSelect = null) {
  if (!entries.length) {
    empty(target, "No boroughs in this view.");
    return;
  }
  const available = 270;
  const rowHeight = 36;
  const left = 116;
  const top = 12;
  const bottom = top + rowHeight * entries.length;
  const max = Math.max(1, ...entries.map(([, count]) => count));
  const chart = svgNode("svg", {
    viewBox: "0 0 450 " + (bottom + 28),
    role: "img",
    "aria-label": entries.map(([name, count]) => name + ": " + count).join(", "),
  });

  for (let tick = 0; tick <= 4; tick++) {
    const x = left + available * tick / 4;
    chart.append(
      svgNode("line", {x1: x, x2: x, y1: 0, y2: bottom, class: "guide"}),
      svgNode("text", {x, y: bottom + 18, "text-anchor": "middle", class: "axis"},
        countLabel(Math.round(max * tick / 4))),
    );
  }

  entries.forEach(([name, count], index) => {
    const y = top + index * rowHeight;
    const width = Math.max(2, available * count / max);
    const label = formatBorough(name);
    const isSelected = selectedBorough === name;
    const group = svgNode("g", {class: "clickable-row" + (isSelected ? " is-active" : "")});
    const bar = svgNode("rect", {
      x: left, y, width, height: 20, rx: 3,
      class: "borough-bar" + (isSelected ? " bar-selected" : ""),
    });
    group.append(
      svgNode("title", {}, `${label}: ${countLabel(count)} requests (click to toggle filter)`),
      svgNode("text", {x: left - 10, y: y + 14, "text-anchor": "end", class: "axis"}, label),
      bar,
      svgNode("text", {x: left + width + 6, y: y + 14, class: "axis"}, countLabel(count)),
    );
    if (onSelect) {
      group.addEventListener("click", () => onSelect(name));
    }
    chart.append(group);
  });
  target.replaceChildren(chart);
}

export function dayChart(target, entries, selectedDay = "", onSelect = null) {
  if (!entries.length) {
    empty(target, "No readable dates in this view.");
    return;
  }
  const shown = entries.slice(-20);
  const left = 48;
  const top = 14;
  const floor = 156;
  const width = 386;
  const max = Math.max(1, ...shown.map(([, count]) => count));
  const step = width / shown.length;
  const chart = svgNode("svg", {
    viewBox: "0 0 450 190",
    role: "img",
    "aria-label": shown.map(([day, count]) => day + ": " + count).join(", "),
  });

  for (let tick = 0; tick <= 3; tick++) {
    const y = floor - (floor - top) * tick / 3;
    chart.append(
      svgNode("line", {x1: left, x2: left + width, y1: y, y2: y, class: "guide"}),
      svgNode("text", {x: left - 8, y: y + 4, "text-anchor": "end", class: "axis"},
        countLabel(Math.round(max * tick / 3))),
    );
  }

  shown.forEach(([day, count], index) => {
    const x = left + index * step + step / 2;
    const barWidth = Math.min(step * .68, 48);
    const height = Math.max(3, (floor - top) * count / max);
    const isSelected = selectedDay === day;
    const bar = svgNode("rect", {
      x: x - barWidth / 2, y: floor - height, width: barWidth, height, rx: 3,
      class: "day-bar clickable-bar" + (isSelected ? " bar-selected" : ""),
    });
    bar.append(svgNode("title", {}, `${day}: ${countLabel(count)} requests (click to toggle date)`));
    if (onSelect) {
      bar.addEventListener("click", () => onSelect(day));
    }
    chart.append(bar);
    if (index % Math.ceil(shown.length / 7) === 0) {
      chart.append(svgNode("text", {x, y: floor + 20, "text-anchor": "middle", class: "axis"},
        day.slice(5).replace("-", "/")));
    }
  });
  target.replaceChildren(chart);
}

export function agencyOpenChart(target, items, selectedAgency = "", onSelect = null) {
  const shown = items.slice(0, 7);
  if (!shown.length) {
    empty(target, "No open unresolved requests in this view.");
    return;
  }
  const available = 265;
  const rowHeight = 34;
  const left = 96;
  const top = 10;
  const bottom = top + rowHeight * shown.length;
  const max = Math.max(1, ...shown.map(item => item.total));
  const chart = svgNode("svg", {
    viewBox: "0 0 450 " + (bottom + 26),
    role: "img",
    "aria-label": shown.map(i => `${i.agency}: ${i.total} open`).join(", "),
  });

  for (let tick = 0; tick <= 4; tick++) {
    const x = left + available * tick / 4;
    chart.append(
      svgNode("line", {x1: x, x2: x, y1: 0, y2: bottom, class: "guide"}),
      svgNode("text", {x, y: bottom + 17, "text-anchor": "middle", class: "axis"},
        countLabel(Math.round(max * tick / 4))),
    );
  }

  shown.forEach((item, index) => {
    const y = top + index * rowHeight;
    const isSelected = selectedAgency === item.agency;
    const group = svgNode("g", {class: "clickable-row" + (isSelected ? " is-active" : "")});
    group.append(svgNode("title", {},
      `${item.agency}: ${item.total} open (${item.old} over 7d, ${item.mid} 1-7d, ${item.fresh} <24h). Click to inspect.`));
    group.append(svgNode("text", {x: left - 10, y: y + 14, "text-anchor": "end", class: "axis"}, item.agency));

    let cursorX = left;
    const segments = [
      {count: item.fresh, cls: "seg-fresh"},
      {count: item.mid, cls: "seg-mid"},
      {count: item.old, cls: "seg-old"},
    ];
    for (const seg of segments) {
      if (!seg.count) continue;
      const w = Math.max(2, available * seg.count / max);
      group.append(svgNode("rect", {x: cursorX, y, width: w, height: 19, rx: 2, class: seg.cls}));
      cursorX += w;
    }
    group.append(svgNode("text", {x: cursorX + 6, y: y + 14, class: "axis"},
      `${countLabel(item.total)} (${item.old} >7d)`));

    if (onSelect) {
      group.addEventListener("click", () => onSelect(item.agency));
    }
    chart.append(group);
  });

  target.replaceChildren(chart);
}