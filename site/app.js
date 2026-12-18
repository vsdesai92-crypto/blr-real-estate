"use strict";

const ZONES = ["North", "North-West", "Devanahalli"];
const ZONE_VAR = { "North": "--series-1", "North-West": "--series-2", "Devanahalli": "--series-3" };
const TYPE_OPTIONS = [
  ["residential", "All residential"],
  ["Residential/Group Housing", "Apartments & villas"],
  ["Plotted Development", "Plots"],
  ["Mixed Development", "Mixed development"],
  ["Commercial", "Commercial"],
  ["all", "Everything"],
];
const LISTING_TYPE = { "Residential/Group Housing": ["Apartment", "Villa / house"], "Plotted Development": ["Plot"] };
const PAGE = 100;

const state = { zone: "all", area: "all", type: "residential", q: "", due: false,
                projSort: ["registered", -1], listSort: ["date_seen", -1], projShown: PAGE };
let DATA = null;

const $ = (id) => document.getElementById(id);
const css = (v) => getComputedStyle(document.querySelector(".viz-root")).getPropertyValue(v).trim();
const fmtInt = new Intl.NumberFormat("en-IN");
const fmtDate = (d) => d ? new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "";
function fmtINR(v) {
  if (v == null) return "";
  if (v >= 1e7) return "₹" + (v / 1e7).toLocaleString("en-IN", { maximumFractionDigits: 2 }) + " Cr";
  if (v >= 1e5) return "₹" + (v / 1e5).toLocaleString("en-IN", { maximumFractionDigits: 1 }) + " L";
  return "₹" + fmtInt.format(Math.round(v));
}

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") n.className = v; else if (k === "text") n.textContent = v; else n.setAttribute(k, v);
  }
  for (const k of kids) if (k != null) n.append(k);
  return n;
}
const SVG = "http://www.w3.org/2000/svg";
function sv(tag, attrs = {}) {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, v);
  return n;
}

/* ---------- filtering ---------- */
function typeMatches(t) {
  if (state.type === "all") return true;
  if (state.type === "residential") return t !== "Commercial";
  return t === state.type;
}
function listingTypeMatches(t) {
  if (state.type === "all" || state.type === "residential") return true;
  const allowed = LISTING_TYPE[state.type];
  return allowed ? allowed.includes(t) : false;
}
function textMatches(obj, fields) {
  if (!state.q) return true;
  const q = state.q.toLowerCase();
  return fields.some((f) => (obj[f] || "").toString().toLowerCase().includes(q));
}
function filteredProjects(opts = {}) {
  return DATA.projects.filter((p) =>
    (state.zone === "all" || p.zone === state.zone) &&
    (state.area === "all" || p.area === state.area) &&
    typeMatches(p.type) &&
    (opts.ignoreDue || !state.due || p.past_due) &&
    textMatches(p, ["name", "promoter", "village", "reg_number", "address"]));
}
function filteredListings() {
  return DATA.listings.filter((l) =>
    (state.zone === "all" || l.zone === state.zone) &&
    (state.area === "all" || l.area === state.area) &&
    listingTypeMatches(l.type) &&
    textMatches(l, ["title", "builder", "locality", "rera_reg", "notes"]));
}

/* ---------- filters UI ---------- */
function fillSelect(sel, options, value) {
  sel.replaceChildren(...options.map(([v, label]) => el("option", { value: v, text: label })));
  sel.value = value;
}
function refreshAreaOptions() {
  const areas = new Map();
  for (const p of DATA.projects) if (state.zone === "all" || p.zone === state.zone) areas.set(p.area, (areas.get(p.area) || 0) + 1);
  for (const l of DATA.listings) if (l.area && (state.zone === "all" || l.zone === state.zone) && !areas.has(l.area)) areas.set(l.area, 0);
  const sorted = [...areas.keys()].sort((a, b) => (a.startsWith("Other") - b.startsWith("Other")) || a.localeCompare(b));
  if (state.area !== "all" && !areas.has(state.area)) state.area = "all";
  fillSelect($("f-area"), [["all", "All areas"], ...sorted.map((a) => [a, a])], state.area);
}
function setupFilters() {
  fillSelect($("f-zone"), [["all", "All zones"], ...ZONES.map((z) => [z, z])], state.zone);
  fillSelect($("f-type"), TYPE_OPTIONS, state.type);
  refreshAreaOptions();
  $("f-zone").addEventListener("change", (e) => { state.zone = e.target.value; refreshAreaOptions(); render(); });
  $("f-area").addEventListener("change", (e) => { state.area = e.target.value; render(); });
  $("f-type").addEventListener("change", (e) => { state.type = e.target.value; render(); });
  let t;
  $("f-q").addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => { state.q = e.target.value.trim(); render(); }, 150); });
  $("f-due").addEventListener("change", (e) => { state.due = e.target.checked; state.projShown = PAGE; renderProjects(); });
  $("proj-more").addEventListener("click", () => { state.projShown += PAGE; renderProjects(); });
  document.querySelectorAll("[data-toggle]").forEach((b) => b.addEventListener("click", () => {
    const target = $(b.dataset.toggle);
    target.classList.toggle("hidden");
    b.textContent = target.classList.contains("hidden") ? "Show table" : "Hide table";
  }));
}

/* ---------- tiles ---------- */
function renderTiles(projects) {
  const today = new Date();
  const yearAgo = new Date(today.getFullYear() - 1, today.getMonth(), today.getDate()).toISOString().slice(0, 10);
  const recent = projects.filter((p) => p.registered >= yearAgo && p.status === "Approved");
  const units = recent.reduce((s, p) => s + (p.units || 0), 0);
  const plots = recent.reduce((s, p) => s + (p.plots || 0), 0);
  const due = projects.filter((p) => p.past_due).length;
  const listings = filteredListings();
  const tiles = [
    ["RERA projects", fmtInt.format(projects.length), "matching the filters"],
    ["Registered in last 12 months", fmtInt.format(recent.length), "new RERA approvals"],
    ["Homes launched, last 12 months", fmtInt.format(units), `units, plus ${fmtInt.format(plots)} plots`],
    ["Past proposed completion", fmtInt.format(due), "not marked Completed on RERA"],
    ["Listings tracked", fmtInt.format(listings.length), listings.length ? "with asking prices" : "none added yet"],
  ];
  $("tiles").replaceChildren(...tiles.map(([l, v, n]) =>
    el("div", { class: "tile" }, el("div", { class: "label", text: l }), el("div", { class: "value", text: v }), el("div", { class: "note", text: n }))));
}

/* ---------- tooltip ---------- */
const tip = () => $("tooltip");
function showTip(evt, title, rows) {
  const t = tip();
  t.replaceChildren(el("div", { class: "t-title", text: title }),
    ...rows.map(([color, name, value]) => el("div", { class: "row" },
      el("span", { class: "key" }, (() => { const i = el("i"); i.style.background = color; return i; })(), name),
      el("b", { text: value }))));
  t.hidden = false;
  let x, y;
  if (evt.clientX != null && evt.type !== "focus") { x = evt.clientX; y = evt.clientY; }
  else { const r = evt.target.getBoundingClientRect(); x = r.left + r.width / 2; y = r.top; }
  const w = t.offsetWidth, h = t.offsetHeight;
  t.style.left = Math.min(Math.max(8, x + 14), window.innerWidth - w - 8) + "px";
  t.style.top = Math.max(8, y - h - 12) + "px";
}
function hideTip() { tip().hidden = true; }
window.addEventListener("scroll", hideTip, { passive: true });

/* ---------- charts ---------- */
function niceScale(v, ticks = 4) {
  if (v <= 0) return { max: ticks, step: 1 };
  const raw = v / ticks, p = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw && (s >= 1 ? Number.isInteger(s) : true)) || 10 * p;
  return { max: Math.ceil(v / step) * step, step };
}
function legend(id, zones, kind) {
  $(id).replaceChildren(...zones.map((z) => {
    const i = el("i", { class: kind === "line" ? "line" : "" }); i.style.background = css(ZONE_VAR[z]);
    return el("span", {}, i, z);
  }));
}
function quarterList(n) {
  const now = new Date(); let y = now.getFullYear(), q = Math.floor(now.getMonth() / 3) + 1;
  const out = [];
  for (let i = 0; i < n; i++) { out.unshift(`${y}-Q${q}`); q--; if (q === 0) { q = 4; y--; } }
  return out;
}

function renderLaunchChart(projects) {
  const quarters = quarterList(20);
  const zones = state.zone === "all" ? ZONES : [state.zone];
  const counts = new Map(quarters.map((q) => [q, Object.fromEntries(zones.map((z) => [z, 0]))]));
  for (const p of projects) {
    if (p.status !== "Approved" || !p.registered) continue;
    const q = `${p.registered.slice(0, 4)}-Q${Math.floor((+p.registered.slice(5, 7) - 1) / 3) + 1}`;
    if (counts.has(q) && zones.includes(p.zone)) counts.get(q)[p.zone]++;
  }
  legend("launch-legend", zones, "rect");
  const box = $("launch-chart");
  const totals = quarters.map((q) => zones.reduce((s, z) => s + counts.get(q)[z], 0));
  if (!totals.some(Boolean)) { box.replaceChildren(el("div", { class: "empty", text: "No RERA registrations match these filters in the last 5 years." })); }
  else {
    const W = 900, H = 260, m = { t: 10, r: 8, b: 28, l: 36 };
    const iw = W - m.l - m.r, ih = H - m.t - m.b;
    const { max, step: tstep } = niceScale(Math.max(...totals));
    const svg = sv("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "New RERA registrations per quarter by zone" });
    for (let v = 0, i = 0; v <= max + 1e-9; v += tstep, i++) {
      const y = m.t + ih - (v / max) * ih;
      svg.append(sv("line", { class: i ? "grid" : "axis", x1: m.l, x2: W - m.r, y1: y, y2: y }));
      const t = sv("text", { class: "tick", x: m.l - 6, y: y + 4, "text-anchor": "end" }); t.textContent = fmtInt.format(v); svg.append(t);
    }
    const step = iw / quarters.length, bw = Math.min(28, step * 0.62);
    quarters.forEach((q, i) => {
      const x = m.l + step * i + (step - bw) / 2;
      const g = sv("g", { class: "col", tabindex: 0, "aria-label": `${q}: ${totals[i]} projects` });
      let y = m.t + ih;
      const segs = zones.map((z) => [z, counts.get(q)[z]]).filter(([, v]) => v > 0);
      segs.forEach(([z, v], k) => {
        const h = (v / max) * ih;
        const top = k === segs.length - 1;
        const gap = k > 0 ? 2 : 0;
        const hh = Math.max(0, h - gap);
        const path = top ? roundedTop(x, y - h, bw, hh, Math.min(4, hh)) : `M${x},${y - h}h${bw}v${hh}h${-bw}z`;
        g.append(sv("path", { class: "seg", d: path, fill: css(ZONE_VAR[z]) }));
        y -= h;
      });
      g.append(sv("rect", { class: "hit", x: m.l + step * i, y: m.t, width: step, height: ih }));
      const rows = [...zones].reverse().map((z) => [css(ZONE_VAR[z]), z, fmtInt.format(counts.get(q)[z])]);
      if (zones.length > 1) rows.push(["transparent", "Total", fmtInt.format(totals[i])]);
      const show = (e) => showTip(e, q.replace("-", " "), rows);
      g.addEventListener("pointermove", show); g.addEventListener("focus", show);
      g.addEventListener("pointerleave", hideTip); g.addEventListener("blur", hideTip);
      svg.append(g);
      if (i % 4 === 0 || i === quarters.length - 1) {
        const t = sv("text", { class: "tick", x: m.l + step * i + step / 2, y: H - 8, "text-anchor": "middle" });
        t.textContent = q.replace("-", " "); svg.append(t);
      }
    });
    box.replaceChildren(svg);
  }
  // table view
  const head = ["Quarter", ...zones, ...(zones.length > 1 ? ["Total"] : [])];
  const rows = quarters.map((q, i) => [q.replace("-", " "), ...zones.map((z) => counts.get(q)[z]), ...(zones.length > 1 ? [totals[i]] : [])]).reverse();
  $("launch-table").replaceChildren(simpleTable(head, rows));
}
function roundedTop(x, y, w, h, r) {
  if (h <= 0) return "";
  r = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

function renderPriceChart(listings) {
  const zones = state.zone === "all" ? ZONES : [state.zone];
  const byKey = new Map();
  for (const l of listings) {
    if (!l.price_per_sqft || !zones.includes(l.zone)) continue;
    const k = l.month + "|" + l.zone;
    (byKey.get(k) || byKey.set(k, []).get(k)).push(l.price_per_sqft);
  }
  const months = [...new Set([...byKey.keys()].map((k) => k.split("|")[0]))].sort();
  const median = (a) => { const s = [...a].sort((x, y) => x - y), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
  const series = zones.map((z) => ({ z, pts: months.map((m) => { const v = byKey.get(m + "|" + z); return v ? { m, v: Math.round(median(v)), n: v.length } : null; }) }))
    .filter((s) => s.pts.some(Boolean));
  legend("price-legend", series.map((s) => s.z), "line");
  const box = $("price-chart");
  if (!months.length) {
    box.replaceChildren(el("div", { class: "empty", text: "No listings with price and size yet. Add rows to data/listings/manual.csv, or wait for a listing-site collector, and this chart fills in." }));
    $("price-table").replaceChildren();
    return;
  }
  const W = 900, H = 260, m = { t: 12, r: 110, b: 28, l: 56 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const all = series.flatMap((s) => s.pts.filter(Boolean).map((p) => p.v));
  const lo = Math.min(...all), hi = Math.max(...all);
  const min = Math.max(0, Math.floor((lo * 0.9) / 1000) * 1000);
  const { max: span, step: pstep } = niceScale(hi * 1.05 - min), max = min + span;
  const X = (i) => m.l + (months.length === 1 ? iw / 2 : (i / (months.length - 1)) * iw);
  const Y = (v) => m.t + ih - ((v - min) / (max - min)) * ih;
  const svg = sv("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Median listing price per square foot by month and zone" });
  for (let v = min, i = 0; v <= max + 1e-9; v += pstep, i++) {
    const y = Y(v);
    svg.append(sv("line", { class: i ? "grid" : "axis", x1: m.l, x2: W - m.r, y1: y, y2: y }));
    const t = sv("text", { class: "tick", x: m.l - 6, y: y + 4, "text-anchor": "end" }); t.textContent = "₹" + fmtInt.format(Math.round(v)); svg.append(t);
  }
  const every = Math.max(1, Math.ceil(months.length / 8));
  months.forEach((mo, i) => {
    if (i % every && i !== months.length - 1) return;
    const t = sv("text", { class: "tick", x: X(i), y: H - 8, "text-anchor": "middle" });
    t.textContent = new Date(mo + "-01T00:00:00").toLocaleDateString("en-IN", { month: "short", year: "2-digit" }); svg.append(t);
  });
  const labels = [];
  for (const s of series) {
    const color = css(ZONE_VAR[s.z]);
    let d = "", pen = false;
    s.pts.forEach((p, i) => { if (!p) { pen = false; return; } d += (pen ? "L" : "M") + X(i) + "," + Y(p.v); pen = true; });
    svg.append(sv("path", { d, fill: "none", stroke: color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }));
    s.pts.forEach((p, i) => { if (p) svg.append(sv("circle", { cx: X(i), cy: Y(p.v), r: 4, fill: color, stroke: css("--surface-1"), "stroke-width": 2 })); });
    const lastI = s.pts.map(Boolean).lastIndexOf(true);
    labels.push({ y: Y(s.pts[lastI].v), x: X(lastI), text: s.z });
  }
  labels.sort((a, b) => a.y - b.y);
  for (let i = 1; i < labels.length; i++) if (labels[i].y - labels[i - 1].y < 14) labels[i].y = labels[i - 1].y + 14;
  for (const l of labels) { const t = sv("text", { class: "dlabel", x: l.x + 8, y: l.y + 4 }); t.textContent = l.text; svg.append(t); }
  const cross = sv("line", { class: "cross", y1: m.t, y2: m.t + ih, visibility: "hidden" });
  svg.append(cross);
  const hit = sv("rect", { class: "hit", x: m.l, y: m.t, width: iw, height: ih, tabindex: 0, "aria-label": "Price chart, hover for values" });
  const at = (i, e) => {
    cross.setAttribute("x1", X(i)); cross.setAttribute("x2", X(i)); cross.setAttribute("visibility", "visible");
    const rows = series.map((s) => s.pts[i] ? [css(ZONE_VAR[s.z]), `${s.z} (${s.pts[i].n})`, "₹" + fmtInt.format(s.pts[i].v)] : [css(ZONE_VAR[s.z]), s.z, "–"]);
    showTip(e, new Date(months[i] + "-01T00:00:00").toLocaleDateString("en-IN", { month: "long", year: "numeric" }), rows);
  };
  let focusI = months.length - 1;
  hit.addEventListener("pointermove", (e) => {
    const r = svg.getBoundingClientRect(), px = ((e.clientX - r.left) / r.width) * W;
    focusI = months.length === 1 ? 0 : Math.max(0, Math.min(months.length - 1, Math.round(((px - m.l) / iw) * (months.length - 1))));
    at(focusI, e);
  });
  hit.addEventListener("focus", (e) => at(focusI, e));
  hit.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") focusI = Math.max(0, focusI - 1); else if (e.key === "ArrowRight") focusI = Math.min(months.length - 1, focusI + 1); else return;
    e.preventDefault(); at(focusI, { target: hit, type: "focus" });
  });
  const off = () => { cross.setAttribute("visibility", "hidden"); hideTip(); };
  hit.addEventListener("pointerleave", off); hit.addEventListener("blur", off);
  svg.append(hit);
  box.replaceChildren(svg);
  const head = ["Month", ...series.map((s) => s.z + " ₹/sq ft"), ...series.map((s) => s.z + " listings")];
  const rows = months.map((mo, i) => [mo, ...series.map((s) => s.pts[i] ? fmtInt.format(s.pts[i].v) : "–"), ...series.map((s) => s.pts[i] ? s.pts[i].n : 0)]).reverse();
  $("price-table").replaceChildren(simpleTable(head, rows));
}

/* ---------- tables ---------- */
function simpleTable(head, rows) {
  return el("table", {},
    el("thead", {}, el("tr", {}, ...head.map((h, i) => el("th", { class: i ? "num" : "", text: h })))),
    el("tbody", {}, ...rows.map((r) => el("tr", {}, ...r.map((c, i) => el("td", { class: i ? "num" : "", text: typeof c === "number" ? fmtInt.format(c) : c }))))));
}
function sortRows(rows, [key, dir]) {
  return [...rows].sort((a, b) => {
    const x = a[key], y = b[key];
    if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
    return (typeof x === "number" ? x - y : String(x).localeCompare(String(y))) * dir;
  });
}
function sortableTable(cols, rows, sortState, onSort) {
  const thead = el("tr", {}, ...cols.map((c) => {
    const th = el("th", { class: c.num ? "num" : "", text: c.label, scope: "col", tabindex: 0,
      "aria-sort": sortState[0] === c.key ? (sortState[1] > 0 ? "ascending" : "descending") : null });
    const go = () => onSort(c.key);
    th.addEventListener("click", go);
    th.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
    return th;
  }));
  return el("table", {}, el("thead", {}, thead),
    el("tbody", {}, ...rows.map((r) => el("tr", {}, ...cols.map((c) => { const td = el("td", { class: c.num ? "num" : "" }); const v = c.cell(r); if (v != null) td.append(v); return td; })))));
}
const PROJ_COLS = [
  { key: "name", label: "Project", cell: (p) => el("div", {}, el("a", { href: `https://karnataka-rera-projects.pages.dev/project/${encodeURIComponent(p.id)}`, target: "_blank", rel: "noopener", text: p.name || "(unnamed)" }), el("div", { class: "small", text: p.promoter || "" })) },
  { key: "area", label: "Area", cell: (p) => el("div", {}, document.createTextNode(p.area), el("div", { class: "small", text: [p.village, p.zone].filter(Boolean).join(" · ") })) },
  { key: "type", label: "Type", cell: (p) => el("div", {}, document.createTextNode(({ "Residential/Group Housing": "Apartments / villas", "Plotted Development": "Plots" })[p.type] || p.type || ""), el("div", { class: "small", text: p.stage || "" })) },
  { key: "registered", label: "Registered", cell: (p) => fmtDate(p.registered) },
  { key: "completion", label: "Completion", cell: (p) => el("div", {}, document.createTextNode(fmtDate(p.completion)), p.past_due ? el("div", {}, el("span", { class: "flag", text: "Past due" })) : null) },
  { key: "size", label: "Units / plots", num: true, cell: (p) => p.units ? fmtInt.format(p.units) + " units" : p.plots ? fmtInt.format(p.plots) + " plots" : "" },
  { key: "land_acres", label: "Land (acres)", num: true, cell: (p) => p.land_acres != null ? p.land_acres.toLocaleString("en-IN") : "" },
  { key: "project_cost", label: "Project cost", num: true, cell: (p) => fmtINR(p.project_cost) },
  { key: "complaints", label: "Complaints", num: true, cell: (p) => p.complaints ? fmtInt.format(p.complaints) : "" },
];
function renderProjects() {
  const all = filteredProjects();
  all.forEach((p) => { p.size = p.units || p.plots || null; p.complaints = (p.complaints_project || 0) || null; });
  const rows = sortRows(all, state.projSort);
  $("proj-count").textContent = `${fmtInt.format(rows.length)} projects. Click a name for full RERA details.`;
  $("proj-table").replaceChildren(sortableTable(PROJ_COLS, rows.slice(0, state.projShown), state.projSort, (k) => {
    state.projSort = [k, state.projSort[0] === k ? -state.projSort[1] : (["name", "area", "type"].includes(k) ? 1 : -1)];
    renderProjects();
  }));
  $("proj-more").classList.toggle("hidden", rows.length <= state.projShown);
  $("proj-more").textContent = `Show more (${fmtInt.format(rows.length - Math.min(rows.length, state.projShown))} left)`;
}
const LIST_COLS = [
  { key: "date_seen", label: "Seen", cell: (l) => fmtDate(l.date_seen) },
  { key: "title", label: "Listing", cell: (l) => el("div", {}, l.url && /^https?:\/\//.test(l.url) ? el("a", { href: l.url, target: "_blank", rel: "noopener nofollow", text: l.title || "Listing" }) : document.createTextNode(l.title || "Listing"), el("div", { class: "small", text: [l.builder, l.source].filter(Boolean).join(" · ") })) },
  { key: "area", label: "Area", cell: (l) => el("div", {}, document.createTextNode(l.area || ""), el("div", { class: "small", text: [l.locality, l.zone].filter(Boolean).join(" · ") })) },
  { key: "type", label: "Type", cell: (l) => l.type || "" },
  { key: "price_inr", label: "Price", num: true, cell: (l) => fmtINR(l.price_inr) },
  { key: "size_sqft", label: "Size (sq ft)", num: true, cell: (l) => l.size_sqft ? fmtInt.format(l.size_sqft) : "" },
  { key: "price_per_sqft", label: "₹ / sq ft", num: true, cell: (l) => l.price_per_sqft ? fmtInt.format(l.price_per_sqft) : "" },
];
function renderListings(listings) {
  $("list-count").textContent = listings.length ? `${fmtInt.format(listings.length)} listings` : "No listings yet. Add them to data/listings/manual.csv.";
  if (!listings.length) { $("list-table").replaceChildren(); return; }
  $("list-table").replaceChildren(sortableTable(LIST_COLS, sortRows(listings, state.listSort), state.listSort, (k) => {
    state.listSort = [k, state.listSort[0] === k ? -state.listSort[1] : -1];
    renderListings(filteredListings());
  }));
}

/* ---------- main ---------- */
function render() {
  state.projShown = PAGE;
  const projects = filteredProjects({ ignoreDue: true });
  const listings = filteredListings();
  renderTiles(projects);
  renderLaunchChart(projects);
  renderPriceChart(listings);
  renderProjects();
  renderListings(listings);
}

fetch("data.json").then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((d) => {
  DATA = d;
  $("meta").textContent = `RERA data as of ${fmtDate(d.rera_collected_at.slice(0, 10))} · ${fmtInt.format(d.projects.length)} projects`;
  setupFilters();
  render();
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", render);
}).catch((e) => { $("meta").textContent = "Could not load data.json (" + e.message + ")."; });
