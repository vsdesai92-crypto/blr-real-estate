"use strict";

const ZONES = ["North", "North-West", "Devanahalli"];
const ZONE_VAR = { "North": "--series-1", "North-West": "--series-2", "Devanahalli": "--series-3" };
const TYPE_OPTIONS = [
  ["residential", "All residential"],
  ["Residential/Group Housing", "Apartments & villas"],
  ["Plotted Development", "Plots"],
  ["Mixed Development", "Mixed"],
  ["Commercial", "Commercial"],
  ["all", "All types"],
];
const TYPE_SHORT = { "Residential/Group Housing": "Apartments", "Plotted Development": "Plots", "Mixed Development": "Mixed", "Commercial": "Commercial" };
const LISTING_TYPE = { "Residential/Group Housing": ["Apartment", "Villa / house"], "Plotted Development": ["Plot"] };
const PAGE = 50;
const CARD_BREAK = 720;

const state = { zone: "all", area: "all", type: "residential", q: "", due: false,
                projSort: ["registered", -1], listSort: ["date_seen", -1], projShown: PAGE };
let DATA = null;

const $ = (id) => document.getElementById(id);
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const zoneColor = (z) => css(ZONE_VAR[z] || "--axis");
const fmtInt = new Intl.NumberFormat("en-IN");
const fmtDate = (d) => d ? new Date(d + "T00:00:00").toLocaleDateString("en-IN", { month: "short", year: "numeric" }) : "";
const fmtDay = (d) => d ? new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "";
function fmtINR(v) {
  if (v == null) return "";
  if (v >= 1e7) return "₹" + (v / 1e7).toLocaleString("en-IN", { maximumFractionDigits: v >= 1e9 ? 0 : 1 }) + " Cr";
  if (v >= 1e5) return "₹" + (v / 1e5).toLocaleString("en-IN", { maximumFractionDigits: 1 }) + " L";
  return "₹" + fmtInt.format(Math.round(v));
}
const shortArea = (a) => a.replace("Bengaluru North", "BLR North").replace(/^Kasaba \((.+)\)$/, "$1 town").replace(/^Other \((.+)\)$/, "Other, $1");

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") n.className = v; else if (k === "text") n.textContent = v; else if (k === "style") n.style.cssText = v; else n.setAttribute(k, v);
  }
  for (const k of kids) if (k != null && k !== false) n.append(k);
  return n;
}
const SVGNS = "http://www.w3.org/2000/svg";
function sv(tag, attrs = {}, text) {
  const n = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, v);
  if (text != null) n.textContent = text;
  return n;
}
const warnIcon = () => { const s = sv("svg", { viewBox: "0 0 16 16", "aria-hidden": "true" }); s.append(sv("path", { d: "M8 1.5 15 14H1L8 1.5zM7.25 6v4h1.5V6h-1.5zm0 5v1.5h1.5V11h-1.5z" })); return s; };

/* ---------- theme ---------- */
function applyThemeChrome() {
  const dark = document.documentElement.dataset.theme === "dark";
  $("theme-btn").setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
  $("theme-color").setAttribute("content", dark ? "#0b0b0b" : "#f6f7f7");
}
function setupTheme() {
  applyThemeChrome();
  $("theme-btn").addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("theme", next); } catch (e) {}
    applyThemeChrome();
    if (DATA) render(false);
  });
}

/* ---------- filtering ---------- */
function typeMatches(t) {
  if (state.type === "all") return true;
  if (state.type === "residential") return t !== "Commercial";
  return t === state.type;
}
function listingTypeMatches(t) {
  if (state.type === "all" || state.type === "residential") return true;
  return (LISTING_TYPE[state.type] || []).includes(t);
}
function textMatches(obj, fields) {
  if (!state.q) return true;
  const q = state.q.toLowerCase();
  return fields.some((f) => (obj[f] || "").toString().toLowerCase().includes(q));
}
function filteredProjects({ ignoreDue = false, ignoreZone = false } = {}) {
  return DATA.projects.filter((p) =>
    (ignoreZone || state.zone === "all" || p.zone === state.zone) &&
    (ignoreZone || state.area === "all" || p.area === state.area) &&
    typeMatches(p.type) &&
    (ignoreDue || !state.due || p.past_due) &&
    textMatches(p, ["name", "promoter", "village", "reg_number", "address", "area"]));
}
function filteredListings() {
  return DATA.listings.filter((l) =>
    (state.zone === "all" || l.zone === state.zone) &&
    (state.area === "all" || l.area === state.area) &&
    listingTypeMatches(l.type) &&
    textMatches(l, ["title", "builder", "locality", "rera_reg", "notes", "area"]));
}

/* ---------- filters UI ---------- */
function fillSelect(sel, options, value) {
  sel.replaceChildren(...options.map(([v, label]) => el("option", { value: v, text: label })));
  sel.value = value;
}
function renderZoneChips() {
  const base = filteredProjects({ ignoreZone: true, ignoreDue: true });
  const count = (z) => base.filter((p) => z === "all" || p.zone === z).length;
  const chips = [["all", "All zones"], ...ZONES.map((z) => [z, z])].map(([z, label]) => {
    const b = el("button", { class: "chip", type: "button", role: "radio", "aria-checked": String(state.zone === z) },
      z !== "all" ? el("span", { class: "dot", style: `background:${zoneColor(z)}` }) : null,
      label, el("span", { class: "n", text: fmtInt.format(count(z)) }));
    b.addEventListener("click", () => { state.zone = z; state.area = "all"; refreshAreaOptions(); render(); });
    return b;
  });
  $("zone-chips").replaceChildren(...chips);
}
function refreshAreaOptions() {
  const areas = new Map();
  for (const p of DATA.projects) if (state.zone === "all" || p.zone === state.zone) areas.set(p.area, (areas.get(p.area) || 0) + 1);
  for (const l of DATA.listings) if (l.area && (state.zone === "all" || l.zone === state.zone) && !areas.has(l.area)) areas.set(l.area, 0);
  const sorted = [...areas.keys()].sort((a, b) => (a.startsWith("Other") - b.startsWith("Other")) || a.localeCompare(b));
  if (state.area !== "all" && !areas.has(state.area)) state.area = "all";
  fillSelect($("f-area"), [["all", "All areas"], ...sorted.map((a) => [a, shortArea(a)])], state.area);
}
const PROJ_SORTS = [
  ["registered|-1", "Newest first"], ["completion|1", "Completion soonest"], ["size|-1", "Most units / plots"],
  ["project_cost|-1", "Highest project cost"], ["land_acres|-1", "Most land"], ["complaints|-1", "Most complaints"], ["name|1", "Name A–Z"],
];
function setupFilters() {
  fillSelect($("f-type"), TYPE_OPTIONS, state.type);
  fillSelect($("proj-sort"), PROJ_SORTS, state.projSort.join("|"));
  refreshAreaOptions();
  $("f-area").addEventListener("change", (e) => { state.area = e.target.value; render(); });
  $("f-type").addEventListener("change", (e) => { state.type = e.target.value; render(); });
  let t;
  $("f-q").addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => { state.q = e.target.value.trim(); render(); }, 180); });
  $("f-due").addEventListener("change", (e) => { state.due = e.target.checked; state.projShown = PAGE; renderProjects(); });
  $("proj-sort").addEventListener("change", (e) => { const [k, d] = e.target.value.split("|"); state.projSort = [k, +d]; state.projShown = PAGE; renderProjects(); });
  $("proj-more").addEventListener("click", () => { state.projShown += PAGE; renderProjects(); });
  document.querySelectorAll("[data-toggle]").forEach((b) => b.addEventListener("click", () => {
    const target = $(b.dataset.toggle);
    const card = target.parentElement;
    const showTable = target.classList.contains("hidden");
    target.classList.toggle("hidden", !showTable);
    card.querySelector(".chart").classList.toggle("hidden", showTable);
    const lg = card.querySelector(".legend");
    if (lg) lg.classList.toggle("hidden", showTable);
    b.textContent = showTable ? "Chart" : "Table";
  }));
}

/* ---------- helpers ---------- */
function quarterOf(d) { return `${d.slice(0, 4)}-Q${Math.floor((+d.slice(5, 7) - 1) / 3) + 1}`; }
function quarterList(n) {
  const now = new Date(); let y = now.getFullYear(), q = Math.floor(now.getMonth() / 3) + 1;
  const out = [];
  for (let i = 0; i < n; i++) { out.unshift(`${y}-Q${q}`); q--; if (q === 0) { q = 4; y--; } }
  return out;
}
function niceScale(v, ticks = 4) {
  if (v <= 0) return { max: ticks, step: 1 };
  const raw = v / ticks, p = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw && (s >= 1 ? Number.isInteger(s) : true)) || 10 * p;
  return { max: Math.ceil(v / step) * step, step };
}
const median = (a) => { const s = [...a].sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
function chartWidth(box) {
  const card = box.closest(".card");
  const cs = getComputedStyle(card);
  return Math.max(260, Math.floor(card.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)));
}

/* ---------- tooltip ---------- */
function showTip(evt, title, rows) {
  const t = $("tooltip");
  t.replaceChildren(el("div", { class: "t-title", text: title }),
    ...rows.map(([color, name, value]) => el("div", { class: "row" },
      el("span", { class: "key" }, el("i", { style: `background:${color}` }), name), el("b", { text: value }))));
  t.hidden = false;
  let x, y;
  if (evt.clientX != null && evt.type !== "focus") { x = evt.clientX; y = evt.clientY; }
  else { const r = (evt.currentTarget || evt.target).getBoundingClientRect(); x = r.left + r.width / 2; y = r.top; }
  const w = t.offsetWidth, h = t.offsetHeight;
  t.style.left = Math.min(Math.max(8, x - w / 2), window.innerWidth - w - 8) + "px";
  t.style.top = (y - h - 14 < 8 ? y + 18 : y - h - 14) + "px";
}
function hideTip() { $("tooltip").hidden = true; }
function bindTip(node, title, rows) {
  const show = (e) => showTip(e, title, rows);
  node.addEventListener("pointermove", show);
  node.addEventListener("pointerdown", show);
  node.addEventListener("focus", show);
  node.addEventListener("pointerleave", hideTip);
  node.addEventListener("blur", hideTip);
}
window.addEventListener("scroll", hideTip, { passive: true });
document.addEventListener("pointerdown", (e) => { if (!e.target.closest(".chart")) hideTip(); });

/* ---------- tiles ---------- */
function sparkline(values, color) {
  const W = 120, H = 30, max = Math.max(1, ...values);
  const pts = values.map((v, i) => [(i / (values.length - 1)) * W, H - 3 - (v / max) * (H - 6)]);
  const s = sv("svg", { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "none", "aria-hidden": "true" });
  s.append(sv("path", { d: `M0,${H}L${pts.map((p) => p.join(",")).join("L")}L${W},${H}Z`, fill: color, opacity: ".14" }));
  s.append(sv("path", { d: "M" + pts.map((p) => p.join(",")).join("L"), fill: "none", stroke: color, "stroke-width": 2, "vector-effect": "non-scaling-stroke", "stroke-linejoin": "round" }));
  return s;
}
function shareBar(parts) {
  const total = parts.reduce((s, p) => s + p[1], 0) || 1;
  return el("div", {},
    el("div", { class: "share", role: "img", "aria-label": parts.map(([n, v]) => `${n} ${v}`).join(", ") },
      ...parts.filter((p) => p[1] > 0).map(([, v, c]) => el("i", { style: `width:${(v / total) * 100}%;background:${c}` }))),
    el("div", { class: "share-key" }, ...parts.map(([n, v, c]) => el("span", {}, el("i", { style: `background:${c}` }), `${n} ${Math.round((v / total) * 100)}%`))));
}
function renderTiles(projects) {
  const today = new Date();
  const yearAgo = new Date(today.getFullYear() - 1, today.getMonth(), today.getDate()).toISOString().slice(0, 10);
  const approved = projects.filter((p) => p.status === "Approved");
  const recent = approved.filter((p) => p.registered >= yearAgo);
  const units = recent.reduce((s, p) => s + (p.units || 0), 0);
  const plots = recent.reduce((s, p) => s + (p.plots || 0), 0);
  const due = projects.filter((p) => p.past_due).length;
  const qs = quarterList(12), qc = new Map(qs.map((q) => [q, 0]));
  for (const p of approved) if (p.registered) { const q = quarterOf(p.registered); if (qc.has(q)) qc.set(q, qc.get(q) + 1); }
  const listings = filteredListings().filter((l) => l.price_per_sqft);
  const lastMonth = listings.map((l) => l.month).sort().pop();
  const latest = lastMonth ? listings.filter((l) => l.month === lastMonth) : [];
  const ppsNow = latest.length ? median(latest.map((l) => l.price_per_sqft)) : null;

  const mix = state.zone === "all"
    ? ZONES.map((z) => [z, projects.filter((p) => p.zone === z).length, zoneColor(z)])
    : [["New", projects.filter((p) => p.stage === "New Project Launch").length, zoneColor(state.zone)],
       ["Ongoing", projects.filter((p) => p.stage === "Ongoing").length, css("--axis")],
       ["Done", projects.filter((p) => p.stage === "Completed").length, css("--muted-fill")]];

  const tile = (label, value, viz, cls = "") =>
    el("div", { class: "tile " + cls }, el("div", { class: "label", text: label }), value, viz ? el("div", { class: "viz" }, viz) : null);
  const val = (main, small) => el("div", { class: "value" }, main, small ? el("small", { text: small }) : null);

  $("tiles").replaceChildren(
    tile("Projects", val(fmtInt.format(projects.length)), shareBar(mix)),
    tile("New, last 12 mo", val(fmtInt.format(recent.length)), sparkline([...qc.values()], css("--brand"))),
    tile("Homes launched, 12 mo", val(fmtInt.format(units), "units"), el("div", { class: "note", text: `+ ${fmtInt.format(plots)} plots` })),
    tile("Past due", val(fmtInt.format(due), projects.length ? `${Math.round((due / projects.length) * 100)}%` : ""),
      el("div", { class: "note", text: "past RERA completion date" }), due ? "alert" : ""),
    tile("Asking price", val(ppsNow ? "₹" + fmtInt.format(Math.round(ppsNow)) : "–", ppsNow ? "/ sq ft" : ""),
      el("div", { class: "note", text: ppsNow ? `median, ${latest.length} listings` : "no listings yet" })),
  );
}

/* ---------- chart: launches per quarter ---------- */
function legend(id, zones, kind) {
  $(id).replaceChildren(...zones.map((z) => el("span", {}, el("i", { class: kind === "line" ? "line" : "", style: `background:${zoneColor(z)}` }), z)));
}
function roundedTop(x, y, w, h, r) {
  if (h <= 0) return "";
  r = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}
function renderLaunchChart(projects) {
  const box = $("launch-chart");
  const W = chartWidth(box), narrow = W < 520;
  const quarters = quarterList(narrow ? 12 : 20);
  const zones = state.zone === "all" ? ZONES : [state.zone];
  const counts = new Map(quarters.map((q) => [q, Object.fromEntries(zones.map((z) => [z, 0]))]));
  for (const p of projects) {
    if (p.status !== "Approved" || !p.registered) continue;
    const q = quarterOf(p.registered);
    if (counts.has(q) && zones.includes(p.zone)) counts.get(q)[p.zone]++;
  }
  legend("launch-legend", zones, "rect");
  const totals = quarters.map((q) => zones.reduce((s, z) => s + counts.get(q)[z], 0));
  const head = ["Quarter", ...zones, ...(zones.length > 1 ? ["Total"] : [])];
  $("launch-table").replaceChildren(simpleTable(head, quarters.map((q, i) => [q.replace("-", " "), ...zones.map((z) => counts.get(q)[z]), ...(zones.length > 1 ? [totals[i]] : [])]).reverse()));
  if (!totals.some(Boolean)) { box.replaceChildren(el("div", { class: "empty", text: "No RERA registrations match these filters." })); return; }

  const H = narrow ? 190 : 230, m = { t: 8, r: 4, b: 24, l: 30 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const { max, step: tstep } = niceScale(Math.max(...totals));
  const svg = sv("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: "img", "aria-label": "New RERA projects per quarter by zone" });
  for (let v = 0; v <= max + 1e-9; v += tstep) {
    const y = m.t + ih - (v / max) * ih;
    svg.append(sv("line", { class: v ? "grid" : "axis", x1: m.l, x2: W - m.r, y1: y, y2: y }));
    svg.append(sv("text", { class: "tick", x: m.l - 6, y: y + 4, "text-anchor": "end" }, fmtInt.format(v)));
  }
  const step = iw / quarters.length, bw = Math.max(6, Math.min(26, step * 0.64));
  quarters.forEach((q, i) => {
    const x = m.l + step * i + (step - bw) / 2;
    const g = sv("g", { class: "col", tabindex: 0, "aria-label": `${q}: ${totals[i]} projects` });
    let y = m.t + ih;
    const segs = zones.map((z) => [z, counts.get(q)[z]]).filter(([, v]) => v > 0);
    segs.forEach(([z, v], k) => {
      const h = (v / max) * ih, gap = k > 0 ? 2 : 0, hh = Math.max(0, h - gap);
      const d = k === segs.length - 1 ? roundedTop(x, y - h, bw, hh, Math.min(4, hh)) : `M${x},${y - h}h${bw}v${hh}h${-bw}z`;
      g.append(sv("path", { class: "seg", d, fill: zoneColor(z) }));
      y -= h;
    });
    g.append(sv("rect", { class: "hit", x: m.l + step * i, y: m.t, width: step, height: ih }));
    const rows = [...zones].reverse().map((z) => [zoneColor(z), z, fmtInt.format(counts.get(q)[z])]);
    if (zones.length > 1) rows.push(["transparent", "Total", fmtInt.format(totals[i])]);
    bindTip(g, q.replace("-", " "), rows);
    svg.append(g);
    if (q.endsWith("Q1")) svg.append(sv("text", { class: "tick", x: m.l + step * i + step / 2, y: H - 6, "text-anchor": "middle" }, q.slice(0, 4)));
  });
  box.replaceChildren(svg);
}

/* ---------- chart: busiest areas ---------- */
function renderAreaChart(projects) {
  const box = $("area-chart");
  const W = chartWidth(box), narrow = W < 520;
  const by = new Map();
  for (const p of projects) {
    const a = by.get(p.area) || by.set(p.area, { area: p.area, zone: p.zone, n: 0, units: 0, plots: 0 }).get(p.area);
    a.n++; a.units += p.units || 0; a.plots += p.plots || 0;
  }
  const rows = [...by.values()].sort((a, b) => b.n - a.n);
  $("area-table").replaceChildren(simpleTable(["Area", "Zone", "Projects", "Units", "Plots"], rows.map((r) => [shortArea(r.area), r.zone, r.n, r.units, r.plots])));
  if (!rows.length) { box.replaceChildren(el("div", { class: "empty", text: "No projects match these filters." })); return; }
  const top = rows.slice(0, narrow ? 8 : 10);
  const rowH = 28, labelW = Math.min(160, Math.round(W * 0.42)), valW = 40;
  const H = top.length * rowH + 4;
  const bx = labelW + 10, bwMax = W - bx - valW;
  const max = top[0].n;
  const svg = sv("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: "img", "aria-label": "Projects by area" });
  const maxChars = Math.floor(labelW / 6.8);
  top.forEach((r, i) => {
    const y = i * rowH + 2, bh = 16, by0 = y + (rowH - bh) / 2;
    const g = sv("g", { class: "bar-row", tabindex: 0, role: "button", "aria-label": `${shortArea(r.area)}: ${r.n} projects. Filter to this area` });
    let name = shortArea(r.area);
    if (name.length > maxChars) name = name.slice(0, maxChars - 1) + "…";
    g.append(sv("text", { class: "blabel", x: labelW, y: by0 + 12, "text-anchor": "end" }, name));
    const w = Math.max(6, (r.n / max) * bwMax);
    g.append(sv("path", { class: "bar", d: `M${bx},${by0}h${w - 4}q4,0 4,4v${bh - 8}q0,4 -4,4h${-(w - 4)}z`, fill: zoneColor(r.zone) }));
    g.append(sv("text", { class: "bval", x: bx + w + 6, y: by0 + 12 }, fmtInt.format(r.n)));
    g.append(sv("rect", { class: "hit", x: 0, y, width: W, height: rowH }));
    bindTip(g, shortArea(r.area), [[zoneColor(r.zone), r.zone, ""], ["transparent", "Projects", fmtInt.format(r.n)],
      ["transparent", "Units", fmtInt.format(r.units)], ["transparent", "Plots", fmtInt.format(r.plots)]]);
    const choose = () => { state.zone = r.zone; refreshAreaOptions(); state.area = r.area; $("f-area").value = r.area; render(); };
    g.addEventListener("click", choose);
    g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choose(); } });
    svg.append(g);
  });
  box.replaceChildren(svg);
}

/* ---------- chart: price per sq ft ---------- */
function renderPriceChart(listings) {
  const box = $("price-chart");
  const zones = state.zone === "all" ? ZONES : [state.zone];
  const byKey = new Map();
  for (const l of listings) {
    if (!l.price_per_sqft || !zones.includes(l.zone)) continue;
    const k = l.month + "|" + l.zone;
    (byKey.get(k) || byKey.set(k, []).get(k)).push(l.price_per_sqft);
  }
  const months = [...new Set([...byKey.keys()].map((k) => k.split("|")[0]))].sort();
  const series = zones.map((z) => ({ z, pts: months.map((mo) => { const v = byKey.get(mo + "|" + z); return v ? { v: Math.round(median(v)), n: v.length } : null; }) }))
    .filter((s) => s.pts.some(Boolean));
  legend("price-legend", series.map((s) => s.z), "line");
  if (!months.length) {
    box.replaceChildren(el("div", { class: "empty" }, "No listings yet. Add rows to ", el("code", { text: "data/listings/manual.csv" }), "."));
    $("price-table").replaceChildren();
    return;
  }
  const W = chartWidth(box), narrow = W < 520;
  const H = narrow ? 190 : 230, m = { t: 10, r: narrow ? 78 : 96, b: 24, l: 42 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const all = series.flatMap((s) => s.pts.filter(Boolean).map((p) => p.v));
  const min = Math.max(0, Math.floor((Math.min(...all) * 0.9) / 1000) * 1000);
  const { max: span, step: pstep } = niceScale(Math.max(...all) * 1.05 - min), max = min + span;
  const X = (i) => m.l + (months.length === 1 ? iw / 2 : (i / (months.length - 1)) * iw);
  const Y = (v) => m.t + ih - ((v - min) / (max - min)) * ih;
  const mLabel = (mo, long) => new Date(mo + "-01T00:00:00").toLocaleDateString("en-IN", long ? { month: "long", year: "numeric" } : { month: "short", year: "2-digit" });
  const svg = sv("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: "img", "aria-label": "Median asking price per sq ft by month and zone" });
  for (let v = min; v <= max + 1e-9; v += pstep) {
    const y = Y(v);
    svg.append(sv("line", { class: v === min ? "axis" : "grid", x1: m.l, x2: W - m.r, y1: y, y2: y }));
    svg.append(sv("text", { class: "tick", x: m.l - 6, y: y + 4, "text-anchor": "end" }, "₹" + (v >= 1000 ? (v / 1000).toLocaleString("en-IN", { maximumFractionDigits: 1 }) + "k" : v)));
  }
  const every = Math.max(1, Math.ceil(months.length / Math.max(1, Math.floor(iw / 56))));
  months.forEach((mo, i) => { if (i % every === 0) svg.append(sv("text", { class: "tick", x: X(i), y: H - 6, "text-anchor": "middle" }, mLabel(mo))); });
  const labels = [];
  for (const s of series) {
    const color = zoneColor(s.z);
    let d = "", pen = false;
    s.pts.forEach((p, i) => { if (!p) { pen = false; return; } d += (pen ? "L" : "M") + X(i) + "," + Y(p.v); pen = true; });
    svg.append(sv("path", { d, fill: "none", stroke: color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }));
    s.pts.forEach((p, i) => { if (p) svg.append(sv("circle", { cx: X(i), cy: Y(p.v), r: 4, fill: color, stroke: css("--surface-1"), "stroke-width": 2 })); });
    const lastI = s.pts.map(Boolean).lastIndexOf(true);
    labels.push({ y: Y(s.pts[lastI].v), x: X(lastI), text: s.z });
  }
  labels.sort((a, b) => a.y - b.y);
  for (let i = 1; i < labels.length; i++) if (labels[i].y - labels[i - 1].y < 14) labels[i].y = labels[i - 1].y + 14;
  for (const l of labels) svg.append(sv("text", { class: "dlabel", x: l.x + 8, y: l.y + 4 }, l.text));
  const cross = sv("line", { class: "cross", y1: m.t, y2: m.t + ih, visibility: "hidden" });
  svg.append(cross);
  const hit = sv("rect", { class: "hit", x: m.l, y: m.t, width: iw, height: ih, tabindex: 0, "aria-label": "Price chart; use arrow keys for values" });
  let fi = months.length - 1;
  const at = (i, e) => {
    cross.setAttribute("x1", X(i)); cross.setAttribute("x2", X(i)); cross.setAttribute("visibility", "visible");
    showTip(e, mLabel(months[i], true), series.map((s) => [zoneColor(s.z), `${s.z}${s.pts[i] ? ` (${s.pts[i].n})` : ""}`, s.pts[i] ? "₹" + fmtInt.format(s.pts[i].v) : "–"]));
  };
  const pick = (e) => {
    const r = svg.getBoundingClientRect(), px = ((e.clientX - r.left) / r.width) * W;
    fi = months.length === 1 ? 0 : Math.max(0, Math.min(months.length - 1, Math.round(((px - m.l) / iw) * (months.length - 1))));
    at(fi, e);
  };
  hit.addEventListener("pointermove", pick); hit.addEventListener("pointerdown", pick);
  hit.addEventListener("focus", (e) => at(fi, e));
  hit.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") fi = Math.max(0, fi - 1); else if (e.key === "ArrowRight") fi = Math.min(months.length - 1, fi + 1); else return;
    e.preventDefault(); at(fi, { currentTarget: hit, type: "focus" });
  });
  const off = () => { cross.setAttribute("visibility", "hidden"); hideTip(); };
  hit.addEventListener("pointerleave", off); hit.addEventListener("blur", off);
  svg.append(hit);
  box.replaceChildren(svg);
  const head = ["Month", ...series.map((s) => `${s.z} ₹/sq ft`), ...series.map((s) => `${s.z} n`)];
  $("price-table").replaceChildren(simpleTable(head, months.map((mo, i) => [mLabel(mo), ...series.map((s) => s.pts[i] ? fmtInt.format(s.pts[i].v) : "–"), ...series.map((s) => s.pts[i] ? s.pts[i].n : 0)]).reverse()));
}

/* ---------- tables ---------- */
function simpleTable(head, rows) {
  return el("table", {},
    el("thead", {}, el("tr", {}, ...head.map((h, i) => el("th", { class: i ? "num" : "", text: h, scope: "col" })))),
    el("tbody", {}, ...rows.map((r) => el("tr", {}, ...r.map((c, i) => el("td", { class: i ? "num" : "", text: typeof c === "number" ? fmtInt.format(c) : c }))))));
}
function sortRows(rows, [key, dir]) {
  return [...rows].sort((a, b) => {
    const x = a[key], y = b[key];
    if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
    return (typeof x === "number" ? x - y : String(x).localeCompare(String(y))) * dir;
  });
}
function dataTable(cols, rows, sortState, onSort, zoneOf) {
  const cards = $("proj-table").clientWidth < CARD_BREAK;
  const thead = el("tr", {}, ...cols.map((c) => {
    const th = el("th", { class: [c.num ? "num" : "", "sortable"].join(" "), text: c.label, scope: "col", tabindex: 0,
      "aria-sort": sortState[0] === c.key ? (sortState[1] > 0 ? "ascending" : "descending") : null });
    th.addEventListener("click", () => onSort(c.key));
    th.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSort(c.key); } });
    return th;
  }));
  return el("table", { class: "data-table" + (cards ? " cards" : "") }, el("thead", {}, thead),
    el("tbody", {}, ...rows.map((r) => el("tr", { style: `--zone:${zoneColor(zoneOf(r))}` }, ...cols.map((c) => {
      const td = el("td", { class: [c.num ? "num" : "", c.cls || ""].join(" "), "data-label": cards && c.cardLabel ? c.cardLabel : null });
      const v = c.cell(r); if (v != null && v !== "") td.append(v); return td;
    })))));
}
const typeBadge = (p) => el("span", { class: "badge" }, el("span", { class: "dot", style: `background:${zoneColor(p.zone)}` }), TYPE_SHORT[p.type] || p.type || "");
const PROJ_COLS = [
  { key: "name", label: "Project", cls: "c-main", cell: (p) => el("div", {},
      el("a", { class: "name", href: `https://karnataka-rera-projects.pages.dev/project/${encodeURIComponent(p.id)}`, target: "_blank", rel: "noopener", text: p.name || "(unnamed)" }),
      el("div", { class: "small", text: [p.promoter, [p.village, shortArea(p.area)].filter(Boolean).join(", ")].filter(Boolean).join(" · ") })) },
  { key: "type", label: "Type", cell: (p) => el("div", {}, typeBadge(p), el("div", { class: "small", text: p.stage === "New Project Launch" ? "New launch" : p.stage || "" })) },
  { key: "registered", label: "Registered", cls: "c-hide-mobile", cell: (p) => fmtDate(p.registered) },
  { key: "completion", label: "Completion", cardLabel: "Due", cls: "c-right", cell: (p) => el("div", {}, fmtDate(p.completion),
      p.past_due ? el("div", {}, el("span", { class: "flag" }, warnIcon(), "Past due")) : null) },
  { key: "size", label: "Units / plots", num: true, cell: (p) => p.units ? fmtInt.format(p.units) + " units" : p.plots ? fmtInt.format(p.plots) + " plots" : "" },
  { key: "project_cost", label: "Project cost", num: true, cls: "c-right", cell: (p) => fmtINR(p.project_cost) },
  { key: "land_acres", label: "Land", num: true, cls: "c-hide-mobile", cell: (p) => p.land_acres != null ? p.land_acres.toLocaleString("en-IN") + " ac" : "" },
  { key: "complaints", label: "Complaints", num: true, cls: "c-hide-mobile", cell: (p) => p.complaints ? fmtInt.format(p.complaints) : "" },
];
function renderProjects() {
  const all = filteredProjects();
  all.forEach((p) => { p.size = p.units || p.plots || null; p.complaints = p.complaints_project || null; });
  const rows = sortRows(all, state.projSort);
  $("proj-count").textContent = fmtInt.format(rows.length);
  const sortVal = state.projSort.join("|");
  if ([...$("proj-sort").options].some((o) => o.value === sortVal)) $("proj-sort").value = sortVal;
  $("proj-table").replaceChildren(rows.length
    ? dataTable(PROJ_COLS, rows.slice(0, state.projShown), state.projSort, (k) => {
        state.projSort = [k, state.projSort[0] === k ? -state.projSort[1] : (["name", "type", "completion"].includes(k) ? 1 : -1)];
        renderProjects();
      }, (p) => p.zone)
    : el("div", { class: "empty", text: "No projects match these filters." }));
  const left = rows.length - Math.min(rows.length, state.projShown);
  $("proj-more").classList.toggle("hidden", left <= 0);
  $("proj-more").textContent = `Show ${fmtInt.format(Math.min(PAGE, left))} more`;
}
const LIST_COLS = [
  { key: "title", label: "Listing", cls: "c-main", cell: (l) => el("div", {},
      l.url && /^https?:\/\//.test(l.url) ? el("a", { class: "name", href: l.url, target: "_blank", rel: "noopener nofollow", text: l.title || "Listing" }) : el("span", { class: "name", text: l.title || "Listing" }),
      el("div", { class: "small", text: [l.builder, [l.locality, l.area && shortArea(l.area)].filter(Boolean).join(", ")].filter(Boolean).join(" · ") })) },
  { key: "type", label: "Type", cell: (l) => l.type || "" },
  { key: "date_seen", label: "Seen", cls: "c-right", cell: (l) => fmtDay(l.date_seen) },
  { key: "price_inr", label: "Price", num: true, cell: (l) => fmtINR(l.price_inr) },
  { key: "size_sqft", label: "Size", num: true, cell: (l) => l.size_sqft ? fmtInt.format(l.size_sqft) + " sq ft" : "" },
  { key: "price_per_sqft", label: "₹ / sq ft", num: true, cls: "c-right", cell: (l) => l.price_per_sqft ? "₹" + fmtInt.format(l.price_per_sqft) + "/sq ft" : "" },
];
function renderListings(listings) {
  $("list-count").textContent = fmtInt.format(listings.length);
  if (!listings.length) {
    $("list-table").replaceChildren(el("div", { class: "empty" }, "No listings yet. Add rows to ", el("code", { text: "data/listings/manual.csv" }), "."));
    return;
  }
  $("list-table").replaceChildren(dataTable(LIST_COLS, sortRows(listings, state.listSort), state.listSort, (k) => {
    state.listSort = [k, state.listSort[0] === k ? -state.listSort[1] : -1];
    renderListings(filteredListings());
  }, (l) => l.zone));
}

/* ---------- main ---------- */
function render(resetPaging = true) {
  if (resetPaging) state.projShown = PAGE;
  hideTip();
  const projects = filteredProjects({ ignoreDue: true });
  const listings = filteredListings();
  renderZoneChips();
  renderTiles(projects);
  renderLaunchChart(projects);
  renderAreaChart(projects);
  renderPriceChart(listings);
  renderProjects();
  renderListings(listings);
}

setupTheme();
fetch("data.json").then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((d) => {
  DATA = d;
  $("meta").textContent = `RERA · updated ${fmtDay(d.rera_collected_at.slice(0, 10))}`;
  setupFilters();
  render();
  let lastW = window.innerWidth, t;
  window.addEventListener("resize", () => {
    if (window.innerWidth === lastW) return;
    lastW = window.innerWidth;
    clearTimeout(t); t = setTimeout(() => render(false), 150);
  });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (e) => {
    let saved = null; try { saved = localStorage.getItem("theme"); } catch (err) {}
    if (!saved) { document.documentElement.dataset.theme = e.matches ? "dark" : "light"; applyThemeChrome(); render(false); }
  });
}).catch((e) => { $("meta").textContent = "Couldn't load data (" + e.message + ")"; });

if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
