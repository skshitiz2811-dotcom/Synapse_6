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

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Real Lat/Lng centroids for NYC 5 Boroughs + Indore Wards + Major Indian Cities
const REGION_COORDS = {
  "MANHATTAN": [40.7831, -73.9712],
  "BROOKLYN": [40.6501, -73.9496],
  "QUEENS": [40.7282, -73.7949],
  "BRONX": [40.8448, -73.8648],
  "STATEN ISLAND": [40.5795, -74.1502],

  "VIJAY NAGAR": [22.7533, 75.8937],
  "PALASIA": [22.7244, 75.8839],
  "BHAWARKUAN": [22.6926, 75.8676],
  "RAJWADA": [22.7186, 75.8553],
  "RAU": [22.6396, 75.8130],
  "SUDAMA NAGAR": [22.6975, 75.8333],
  "ANNAPURNA": [22.6908, 75.8371],
  "GEETA BHAWAN": [22.7176, 75.8842],
  "NIPANIA": [22.7654, 75.9102],
  "SUPER CORRIDOR": [22.7611, 75.8185],

  "INDORE": [22.7196, 75.8577],
  "BHOPAL": [23.2599, 77.4126],
  "DELHI": [28.6139, 77.2090],
  "NEW DELHI": [28.6139, 77.2090],
  "MUMBAI": [19.0760, 72.8777],
  "BENGALURU": [12.9716, 77.5946],
  "BANGALORE": [12.9716, 77.5946],
  "PUNE": [18.5204, 73.8567],
  "HYDERABAD": [17.3850, 78.4867],
  "JAIPUR": [26.9124, 75.7873],
  "CHENNAI": [13.0827, 80.2707],
  "KOLKATA": [22.5726, 88.3639],
  "AHMEDABAD": [23.0225, 72.5714],
};

const OSM_TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const TILE_ATTR = "&copy; OpenStreetMap contributors";

let leafletMap = null;
let tileLayer = null;
let markerLayer = null;
let lastGeoKey = "";

export function updateMapTheme() {
  if (!leafletMap || typeof window.L === "undefined") return;
  if (!tileLayer) {
    tileLayer = window.L.tileLayer(OSM_TILES, {
      attribution: TILE_ATTR,
      maxZoom: 19,
    }).addTo(leafletMap);
  }
}

function heatFill(ratio, mode) {
  const clamped = Math.max(0, Math.min(1, ratio));
  if (mode === "open") {
    return clamped > 0.65 ? "#d94f3d" : clamped > 0.35 ? "#e67e22" : "#f59e0b";
  }
  return clamped > 0.65 ? "#0f766e" : clamped > 0.35 ? "#14b8a6" : "#2563eb";
}

function fallbackZoneGrid(target, statsList, mode, selectedBorough, onSelect, onHover) {
  if (leafletMap) {
    leafletMap.remove();
    leafletMap = null;
    tileLayer = null;
    markerLayer = null;
    lastGeoKey = "";
  }
  target.classList.remove("has-leaflet");
  const maxVal = Math.max(1, ...statsList.map(s => mode === "open" ? s.open : s.total));
  const grid = document.createElement("div");
  grid.className = "zone-map-grid";
  for (const item of statsList) {
    const val = mode === "open" ? item.open : item.total;
    const isSelected = selectedBorough === item.name;
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "zone-tile" + (isSelected ? " zone-selected" : "");
    const ratio = val / maxVal;
    const alpha = (0.16 + ratio * 0.52).toFixed(2);
    tile.style.background = mode === "open"
      ? `rgba(217, 79, 61, ${alpha})`
      : `rgba(15, 138, 128, ${alpha})`;
    tile.innerHTML = `
      <span class="zone-name">${escapeHtml(formatBorough(item.name))}</span>
      <strong class="zone-count">${countLabel(val)} ${mode === "open" ? "open" : "cases"}</strong>
      <small class="zone-sub">${escapeHtml(item.topProblem)}</small>
    `;
    if (onHover) tile.addEventListener("mouseenter", () => onHover(item));
    if (onSelect) tile.addEventListener("click", () => onSelect(item.name));
    grid.append(tile);
  }
  target.replaceChildren(grid);
}

export function boroughHeatmap(target, statsList, mode = "volume", selectedBorough = "", onSelect = null, onHover = null) {
  if (!statsList.length) {
    if (leafletMap) {
      leafletMap.remove();
      leafletMap = null;
      tileLayer = null;
      lastGeoKey = "";
    }
    target.classList.remove("has-leaflet");
    empty(target, "No regional data available for this filter.");
    return;
  }

  const L = window.L;
  const mappedStats = statsList.filter(item => REGION_COORDS[item.name]);

  if (!L || !mappedStats.length) {
    fallbackZoneGrid(target, statsList, mode, selectedBorough, onSelect, onHover);
    return;
  }

  if (!leafletMap) {
    target.classList.add("has-leaflet");
    target.innerHTML = `
      <div id="leaflet-canvas" class="leaflet-canvas"></div>
      <div id="map-unspec-slot" class="map-unspec-slot"></div>
    `;
    const canvas = target.querySelector("#leaflet-canvas");
    leafletMap = L.map(canvas, {
      zoomControl: true,
      scrollWheelZoom: false,
      attributionControl: true,
    });
    updateMapTheme();
    markerLayer = L.layerGroup().addTo(leafletMap);
  }

  markerLayer.clearLayers();

  const maxMetric = Math.max(1, ...mappedStats.map(s => mode === "open" ? s.open : s.total));
  const bounds = [];

  for (const stat of mappedStats) {
    const coords = REGION_COORDS[stat.name];
    bounds.push(coords);
    const metric = mode === "open" ? stat.open : stat.total;
    const ratio = metric / maxMetric;
    const color = heatFill(ratio, mode);
    const isSelected = selectedBorough === stat.name;
    const radius = Math.round(18 + ratio * 24);

    L.circleMarker(coords, {
      radius: radius + (isSelected ? 12 : 8),
      color: isSelected ? "#ffffff" : color,
      weight: isSelected ? 2 : 0,
      fillColor: color,
      fillOpacity: isSelected ? 0.28 : 0.18,
      interactive: false,
    }).addTo(markerLayer);

    const core = L.circleMarker(coords, {
      radius,
      color: isSelected ? "#ffffff" : color,
      weight: isSelected ? 3 : 2,
      opacity: 0.95,
      fillColor: color,
      fillOpacity: isSelected ? 0.78 : 0.58,
      className: "leaflet-hotspot",
    }).addTo(markerLayer);

    const tooltipHtml = `
      <div class="map-tip">
        <strong>${escapeHtml(formatBorough(stat.name))}</strong>
        <div>${countLabel(stat.total)} total · <b>${countLabel(stat.open)} open</b> (${stat.openPct}%)</div>
        <div class="map-tip-prob">Top: ${escapeHtml(stat.topProblem)}</div>
        <div class="map-tip-hint">${isSelected ? "Click to clear filter" : "Click to filter dashboard"}</div>
      </div>
    `;
    core.bindTooltip(tooltipHtml, {
      direction: "top",
      offset: [0, -radius],
      className: "glass-tooltip",
      sticky: false,
    });

    const badgeIcon = L.divIcon({
      className: "map-count-badge" + (isSelected ? " is-selected" : ""),
      html: `<span>${escapeHtml(formatBorough(stat.name))}</span><strong>${countLabel(metric)}</strong>`,
      iconSize: [96, 34],
      iconAnchor: [48, 17],
    });
    const labelMarker = L.marker(coords, {icon: badgeIcon, interactive: true}).addTo(markerLayer);
    labelMarker.bindTooltip(tooltipHtml, {
      direction: "top",
      offset: [0, -18],
      className: "glass-tooltip",
    });

    const handleHover = () => { if (onHover) onHover(stat); };
    const handleClick = () => { if (onSelect) onSelect(stat.name); };

    core.on("mouseover", handleHover);
    core.on("click", handleClick);
    labelMarker.on("mouseover", handleHover);
    labelMarker.on("click", handleClick);
  }

  const geoKey = mappedStats.map(s => s.name).sort().join("|");
  if (geoKey !== lastGeoKey && bounds.length) {
    lastGeoKey = geoKey;
    leafletMap.fitBounds(bounds, {padding: [42, 42], maxZoom: 12});
  }

  const unspecSlot = target.querySelector("#map-unspec-slot");
  const unspec = statsList.find(s => s.name === "UNSPECIFIED");
  if (unspecSlot) {
    if (unspec && unspec.total > 0) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "unspec-map-pill" + (selectedBorough === "UNSPECIFIED" ? " is-selected" : "");
      const val = mode === "open" ? unspec.open : unspec.total;
      btn.textContent = `Unspecified area: ${countLabel(val)} ${mode === "open" ? "open" : "cases"}`;
      btn.addEventListener("mouseenter", () => { if (onHover) onHover(unspec); });
      btn.addEventListener("click", () => { if (onSelect) onSelect("UNSPECIFIED"); });
      unspecSlot.replaceChildren(btn);
    } else {
      unspecSlot.replaceChildren();
    }
  }
}

export function slaSpeedChart(target, buckets) {
  if (!buckets.totalClosed) {
    empty(target, "No closed requests with valid close times in this view.");
    return;
  }

  const items = [
    {label: "< 6 hours", sub: "Rapid response", count: buckets.fast, cls: "sla-fast"},
    {label: "6 – 24 hours", sub: "Same-day close", count: buckets.sameDay, cls: "sla-same"},
    {label: "1 – 3 days", sub: "Standard queue", count: buckets.multiDay, cls: "sla-multi"},
    {label: "3+ days", sub: "Extended delay", count: buckets.slow, cls: "sla-slow"},
  ];

  const barSegments = items.map(item => {
    const pct = (item.count / buckets.totalClosed) * 100;
    return pct > 0
      ? `<div class="sla-seg ${item.cls}" style="width:${pct.toFixed(2)}%" title="${item.label}: ${countLabel(item.count)} (${Math.round(pct)}%)"></div>`
      : "";
  }).join("");

  const rowsHtml = items.map(item => {
    const pct = Math.round((item.count / buckets.totalClosed) * 100);
    return `
      <div class="sla-item">
        <div class="sla-item-head">
          <span><i class="dot ${item.cls}"></i><strong>${item.label}</strong></span>
          <span class="sla-pct">${pct}%</span>
        </div>
        <div class="sla-item-sub">
          <span>${item.sub}</span>
          <strong>${countLabel(item.count)} cases</strong>
        </div>
      </div>
    `;
  }).join("");

  const within24Pct = Math.round(((buckets.fast + buckets.sameDay) / buckets.totalClosed) * 100);

  target.innerHTML = `
    <div class="sla-summary">
      <div>
        <span class="sla-big">${within24Pct}%</span>
        <span class="sla-caption">closed within 24 hours</span>
      </div>
      <span class="sla-total">${countLabel(buckets.totalClosed)} closed total</span>
    </div>
    <div class="sla-bar" role="img" aria-label="${within24Pct}% closed within 24 hours">${barSegments}</div>
    <div class="sla-grid">${rowsHtml}</div>
  `;
}

export function boroughChart(target, entries, selectedBorough = "", onSelect = null) {
  if (!entries.length) {
    empty(target, "No boroughs in this view.");
    return;
  }
  const available = 266;
  const rowHeight = 37;
  const left = 118;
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
    const width = Math.max(3, available * count / max);
    const label = formatBorough(name);
    const isSelected = selectedBorough === name;
    const group = svgNode("g", {class: "clickable-row" + (isSelected ? " is-active" : "")});
    const track = svgNode("rect", {x: left, y, width: available, height: 20, rx: 5, class: "bar-bg-track"});
    const bar = svgNode("rect", {
      x: left, y, width, height: 20, rx: 5,
      class: "borough-bar" + (isSelected ? " bar-selected" : ""),
    });
    group.append(
      svgNode("title", {}, `${label}: ${countLabel(count)} requests (click to toggle filter)`),
      svgNode("text", {x: left - 10, y: y + 14, "text-anchor": "end", class: "axis axis-label"}, label),
      track,
      bar,
      svgNode("text", {x: left + width + 7, y: y + 14, class: "axis axis-value"}, countLabel(count)),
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
  const top = 16;
  const floor = 156;
  const width = 386;
  const max = Math.max(1, ...shown.map(([, count]) => count));
  const step = width / shown.length;
  const chart = svgNode("svg", {
    viewBox: "0 0 450 192",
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
    const barWidth = Math.min(step * .62, 46);
    const height = Math.max(4, (floor - top) * count / max);
    const isSelected = selectedDay === day;
    const group = svgNode("g", {class: "clickable-bar"});
    const bar = svgNode("rect", {
      x: x - barWidth / 2, y: floor - height, width: barWidth, height, rx: 5,
      class: "day-bar" + (isSelected ? " bar-selected" : ""),
    });
    group.append(
      svgNode("title", {}, `${day}: ${countLabel(count)} requests (click to toggle date)`),
      bar,
    );
    if (shown.length <= 8) {
      group.append(svgNode("text", {
        x, y: floor - height - 5, "text-anchor": "middle", class: "axis axis-value",
      }, countLabel(count)));
    }
    if (onSelect) {
      group.addEventListener("click", () => onSelect(day));
    }
    chart.append(group);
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
  const available = 250;
  const rowHeight = 35;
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
    group.append(
      svgNode("title", {},
        `${item.agency}: ${item.total} open (${item.old} over 7d, ${item.mid} 1-7d, ${item.fresh} <24h). Click to inspect.`),
      svgNode("text", {x: left - 10, y: y + 14, "text-anchor": "end", class: "axis axis-label"}, item.agency),
      svgNode("rect", {x: left, y, width: available, height: 19, rx: 4, class: "bar-bg-track"}),
    );

    let cursorX = left;
    const segments = [
      {count: item.fresh, cls: "seg-fresh"},
      {count: item.mid, cls: "seg-mid"},
      {count: item.old, cls: "seg-old"},
    ];
    for (const seg of segments) {
      if (!seg.count) continue;
      const w = Math.max(3, available * seg.count / max);
      group.append(svgNode("rect", {x: cursorX, y, width: w, height: 19, rx: 3, class: seg.cls}));
      cursorX += w;
    }
    group.append(svgNode("text", {x: cursorX + 7, y: y + 14, class: "axis axis-value"},
      `${countLabel(item.total)} (${item.old} >7d)`));

    if (onSelect) {
      group.addEventListener("click", () => onSelect(item.agency));
    }
    chart.append(group);
  });

  target.replaceChildren(chart);
}