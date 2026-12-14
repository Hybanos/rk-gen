const {
  extremityArrow,
  extremityBar,
  extremityCircle,
  extremityDiamond,
  extremitySquare,
  layerFill,
  layerPlain,
  pathCurved,
  pathLine,
  pathCurvedS,
} = Sigma.rendering;

const CLUSTERS = {
  light: new Map([
    ["ADD", "#EE7777"],
    ["MUL", "#77EE77"],
    ["LEAF", "#7777EE"],
  ]),
  dark: new Map([
    ["ADD", "#b05a5a"],
    ["MUL", "#5aa065"],
    ["LEAF", "#5f74b8"],
  ]),
};

let colorMode = "cluster";

function colorizeView(view) {
  const palette = isDark() ? CLUSTERS.dark : CLUSTERS.light;
  const orange = colorMode === "depth";
  const lo = orange
    ? (isDark() ? [42, 30, 26] : [255, 243, 224])
    : (isDark() ? [26, 30, 42] : [245, 247, 252]);
  const hi = orange
    ? (isDark() ? [255, 170, 90] : [194, 76, 8])
    : (isDark() ? [200, 220, 255] : [16, 42, 100]);
  const allNodes = new Set(view.graph.nodes());
  let max = 0;
  const memo = new Map();
  if (colorMode === "indegree") {
    for (const n of allNodes) max = Math.max(max, view.inDegree.get(n) || 0);
  } else if (colorMode === "depth") {
    for (const n of allNodes) max = Math.max(max, depthOf(view, n, allNodes, memo));
  }
  view.graph.forEachNode((n, attrs) => {
    let t = null;
    if (colorMode === "indegree") {
      t = max > 0 ? Math.log1p(view.inDegree.get(n) || 0) / Math.log1p(max) : 0;
    } else if (colorMode === "depth") {
      t = max > 0 ? (memo.get(n) || 0) / max : 0;
    } else {
      view.graph.setNodeAttribute(n, "color", palette.get(attrs.kind));
      return;
    }
    const c = lo.map((v, i) => Math.round(v + (hi[i] - v) * t));
    view.graph.setNodeAttribute(n, "color", `rgb(${c[0]},${c[1]},${c[2]})`);
  });
}

function applyColorMode() {
  for (const view of [viewA, viewB]) {
    if (!view || !view.graph) continue;
    colorizeView(view);
    view.renderer.refresh({ skipIndexation: true });
  }
}

const SUBS = {
  "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄",
  "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉",
  "a": "ₐ", "e": "ₑ", "h": "ₕ", "i": "ᵢ", "j": "ⱼ",
  "k": "ₖ", "l": "ₗ", "m": "ₘ", "n": "ₙ", "o": "ₒ",
  "p": "ₚ", "r": "ᵣ", "s": "ₛ", "t": "ₜ", "u": "ᵤ",
  "v": "ᵥ", "x": "ₓ",
};

// lightweight "latex-ish" rendering: unicode subscripts, implicit multiplication
function pretty(s) {
  return s
    .replace(/_([0-9a-z]+)/g, (_, cs) => cs.split("").map(c => SUBS[c] || c).join(""))
    .replace(/ \* /g, "")
    .replace(/ - /g, " − ");
}

// deterministic PRNG so the force layout starts from the same positions on every reload
function hashSeed(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeView(containerId) {
  return {
    containerId,
    graph: null,
    renderer: null,
    rootSet: new Set(),
    inDegree: new Map(),
    rootItems: new Map(),
    rootNames: new Map(),
    rootNameToKeys: new Map(),
    labelToKeys: new Map(),
    overlayEl: null,
    graphStats: null,
    hlStats: null,
    refList: [],
    entry: null,
    ui: {},
  };
}

const viewA = makeView("view-a");
viewA.ui = { stats: "stats", refScroll: "ref-scroll", hist: "hist-chart", roots: "roots-list" };
let viewB = null;

function ui(view, key) {
  const id = view.ui[key];
  return id ? document.getElementById(id) : null;
}

function renderDag(view, dataset) {
  const container = document.getElementById(view.containerId);
  if (view.renderer) view.renderer.kill();
  container.innerHTML = "";

  const tag = document.createElement("div");
  tag.className = "dag-tag";
  tag.textContent = view.entry ? labelFor(view.entry.id) : "";
  container.appendChild(tag);

  const overlay = document.createElement("div");
  overlay.className = "eq-overlay";
  container.appendChild(overlay);
  view.overlayEl = overlay;

  const rand = mulberry32(hashSeed(view.entry ? view.entry.id : "default"));
  const palette = isDark() ? CLUSTERS.dark : CLUSTERS.light;
  const edgeColor = isDark() ? "#3f3f3f" : "#EEEEEE";

  view.graph = new graphology.DirectedGraph();
  view.rootSet = new Set((dataset.roots || []).map(r => String(r[1])));

  for (const node of dataset.nodes) {
    const key = String(node[0]);
    view.graph.addNode(key, {
      label: pretty(node[1]),
      size: 1,
      x: rand() * 100,
      y: rand() * 100,
      color: palette.get(node[2]),
      kind: node[2],
      isRoot: showRootOutline && view.rootSet.has(key)
    });
  }

  for (const [source, target] of dataset.edges) {
    const s = String(source), t = String(target);
    if (view.graph.hasNode(s) && view.graph.hasNode(t) && !view.graph.hasEdge(s, t)) {
      view.graph.addEdge(s, t, {
        size: 20,
        color: edgeColor
      });
    }
  }

  view.inDegree = new Map();
  view.graph.forEachEdge((e, attrs, source, target) => {
    view.inDegree.set(target, (view.inDegree.get(target) || 0) + 1);
  });

  colorizeView(view);

  view.labelToKeys = new Map();
  view.graph.forEachNode((n, attrs) => {
    if (!view.labelToKeys.has(attrs.label)) view.labelToKeys.set(attrs.label, []);
    view.labelToKeys.get(attrs.label).push(n);
  });

  view.rootNames = new Map();
  view.rootNameToKeys = new Map();
  for (const [name, h] of dataset.roots || []) {
    const k = String(h);
    if (!view.rootNames.has(k)) view.rootNames.set(k, []);
    view.rootNames.get(k).push(name);
    if (!view.rootNameToKeys.has(name)) view.rootNameToKeys.set(name, []);
    view.rootNameToKeys.get(name).push(k);
  }

  const positions = graphologyLibrary.layoutForceAtlas2.inferSettings(view.graph);
  graphologyLibrary.layoutForceAtlas2.assign(view.graph, {
    iterations: 100,
    settings: positions,
  });

  // Render
  view.renderer = new Sigma(view.graph, container, {
    customNodeState: {
      is_active: true,
      isDim: false,
      isDimRoot: false,
    },
    customEdgeState: {
      is_active: true,
    },
    customGraphState: {
      is_active: true,
    },
    primitives: {
      depthLayers: ["edges", "nodes", "topEdges", "topNodes", "activeNodes"],
      edges: {
        extremities: [extremityArrow()],
      },
    },
    styles: {
      nodes: [
        {
          labelSize: 14,
          labelFont: "Inter, system-ui, sans-serif",
          labelColor: isDark() ? "#e8e8e8" : "#222222",
          opacity: 1,
          labelVisibility: "hidden",
          color: {attribute: "color"},
          label: {attribute: "label"},
        },
        {
          x: {attribute: "x"},
          y: {attribute: "y"},
        },
        {
          whenState: "isDim",
          then: { opacity: 0.3 }
        },
        {
          whenState: "isDimRoot",
          then: { opacity: 0.5 }
        },
        {
          whenData: { isRoot: true },
          then: {
            backdropVisibility: "visible",
            backdropColor: "transparent",
            backdropBorderColor: "#888888",
            backdropBorderWidth: 2,
            backdropPadding: 3,
            backdropCornerRadius: 8
          }
        },
        {
          whenState: "isActive",
          then: { opacity: 1 }
        },
        {
          whenState: "isActive",
          then: { labelVisibility: "visible" }
        },
      ],
      edges: [
        {
          color: {attribute: "color"},
          size: 2,
          head: "arrow",
        },
        {
          whenState: "isActive",
          then: { color: isDark() ? "#9a9a9a" : "#AAAAAA" }
        },
      ]
    }
  });

  if (ui(view, "roots")) buildRootsPanel(view, dataset);

  view.graphStats = computeStats(view, null);
  view.hlStats = null;
  updateStats(view);
  buildRefList(view);
  renderBarChart(view);

  view.renderer.on("enterNode", ({ node }) => hoverNode(view, node));
  view.renderer.on("leaveNode", () => unhoverNode(view));

  applyDim(view);
}

function highlightFrom(view, node) {
  if (!view.graph.hasNode(node)) return new Set();
  let visited = new Set();
  let to_visit = [node];

  while (to_visit.length) {
    const n = to_visit.pop();
    visited.add(n);
    view.graph.outNeighbors(n).forEach(n => {
      if (!visited.has(n)) to_visit.push(n);
    });
  };

  visited.forEach(n => {
    view.renderer.setNodeState(n, { isActive: true });
    view.graph.forEachOutEdge(n, e => { view.renderer.setEdgeState(e, { isActive: true }); });
  });
  view.renderer.refresh({ skipIndexation: true });
  return visited;
}

function clearHighlight(view) {
  view.graph.nodes().forEach(n => {
    view.renderer.setNodeState(n, { isActive: false });
  });
  view.graph.edges().forEach(e => {
    view.renderer.setEdgeState(e, { isActive: false });
  });
  view.renderer.refresh({ skipIndexation: true });
}

function otherView(view) {
  const o = view === viewA ? viewB : viewA;
  return o && o.renderer ? o : null;
}

function hoverNode(view, node, onlyName) {
  const visited = highlightFrom(view, node);
  const items = view.rootItems.get(String(node));
  if (items) items.forEach(i => i.classList.add("active"));
  showOverlay(view, describeNode(view, node));
  view.hlStats = computeStats(view, visited);
  updateStats(view);

  // in compare mode, highlight the corresponding nodes in the other graph:
  // equation hovers match by that root's name, other root nodes by all their
  // names, plain nodes by label
  const other = otherView(view);
  if (other) {
    const names = onlyName ? [onlyName] : (view.rootNames.get(String(node)) || []);
    let keys;
    if (names.length > 0) {
      keys = [];
      for (const nm of names) {
        for (const k of (other.rootNameToKeys.get(nm) || [])) keys.push(k);
      }
    } else {
      const label = view.graph.getNodeAttributes(String(node)).label;
      keys = other.labelToKeys.get(label) || [];
    }
    const visitedOther = new Set();
    for (const k of keys) {
      for (const n of highlightFrom(other, k)) visitedOther.add(n);
    }
    if (visitedOther.size > 0) {
      other.hlStats = computeStats(other, visitedOther);
      showOverlay(other, describeNode(other, keys[0]));
    } else {
      other.hlStats = null;
      hideOverlay(other);
    }
    updateStats(other);
  }
}

function unhoverNode(view) {
  clearHighlight(view);
  view.rootItems.forEach(list => list.forEach(item => item.classList.remove("active")));
  const other = otherView(view);
  if (other) {
    clearHighlight(other);
    other.rootItems.forEach(list => list.forEach(item => item.classList.remove("active")));
    other.hlStats = null;
    hideOverlay(other);
    updateStats(other);
  }
  hideOverlay(view);
  view.hlStats = null;
  updateStats(view);
}

function showOverlay(view, text) {
  if (!view.overlayEl) return;
  view.overlayEl.textContent = text;
  view.overlayEl.style.display = "block";
}

function hideOverlay(view) {
  if (view.overlayEl) view.overlayEl.style.display = "none";
}

function describeNode(view, n) {
  const label = view.graph.getNodeAttributes(String(n)).label;
  const names = view.rootNames.get(String(n));
  if (names && names.length) return names.map(pretty).join(", ") + " = " + label;
  return label;
}

function buildRootsPanel(view, dataset) {
  const listEl = document.getElementById("roots-list");
  listEl.innerHTML = "";
  view.rootItems = new Map();

  let jacobianHeaderAdded = false;
  for (const [name, h] of dataset.roots || []) {
    if (!jacobianHeaderAdded && name.startsWith("∂")) {
      const header = document.createElement("div");
      header.className = "root-header";
      header.textContent = "Jacobian";
      listEl.appendChild(header);
      jacobianHeaderAdded = true;
    }
    const item = document.createElement("div");
    item.className = "root-item";
    item.textContent = pretty(name);
    item.title = pretty(name);
    const hk = String(h);
    item.addEventListener("mouseenter", () => {
      hoverNode(view, hk, name);
      item.classList.add("active");
    });
    item.addEventListener("mouseleave", () => {
      unhoverNode(view);
      item.classList.remove("active");
    });
    listEl.appendChild(item);
    if (!view.rootItems.has(hk)) view.rootItems.set(hk, []);
    view.rootItems.get(hk).push(item);
  }
}

function depthOf(view, n, set, memo) {
  if (memo.has(n)) return memo.get(n);
  let d = 0;
  view.graph.forEachOutEdge(n, (e, attrs, source, target) => {
    if (set.has(target)) d = Math.max(d, depthOf(view, target, set, memo) + 1);
  });
  memo.set(n, d);
  return d;
}

function computeStats(view, set) {
  const nodes = set ? [...set] : view.graph.nodes();
  const s = set || new Set(view.graph.nodes());
  const memo = new Map();
  let add = 0, mul = 0, leaf = 0, edges = 0, roots = 0, shared = 0, depth = 0;
  for (const n of nodes) {
    const a = view.graph.getNodeAttributes(n);
    if (a.kind === "ADD") add++;
    else if (a.kind === "MUL") mul++;
    else leaf++;
    if (view.rootSet.has(n)) roots++;
    if ((view.inDegree.get(n) || 0) > 1) shared++;
    view.graph.forEachOutEdge(n, () => { edges++; });
    depth = Math.max(depth, depthOf(view, n, s, memo));
  }
  return { nodes: nodes.length, edges, roots, add, mul, leaf, depth, shared };
}

const STAT_LABELS = [
  ["nodes", "nodes"],
  ["edges", "edges"],
  ["roots", "root nodes"],
  ["add", "additions"],
  ["mul", "multiplications"],
  ["leaf", "leaves"],
  ["depth", "max depth"],
  ["shared", "shared nodes"],
];

function updateStats(view) {
  const el = ui(view, "stats");
  if (!el) return;
  let html = `<table><tr><th></th><th>Graph</th><th>Highlighted</th></tr>`;
  for (const [key, label] of STAT_LABELS) {
    const g = view.graphStats ? view.graphStats[key] : "";
    const h = view.hlStats ? view.hlStats[key] : "—";
    html += `<tr><td>${label}</td><td>${g}</td><td>${h}</td></tr>`;
  }
  el.innerHTML = html + `</table>`;
}

function buildRefList(view) {
  const refScroll = ui(view, "refScroll");
  if (!refScroll) return;
  view.refList = view.graph.nodes()
    .map(n => ({ key: n, label: view.graph.getNodeAttributes(n).label, count: view.inDegree.get(n) || 0 }))
    .sort((a, b) => b.count - a.count || (a.label < b.label ? -1 : 1));
  refScroll.innerHTML = "";
  for (const r of view.refList) {
    const item = document.createElement("div");
    item.className = "ref-item";
    item.innerHTML = `<span>${r.label}</span><span class="ref-count">${r.count}</span>`;
    item.addEventListener("mouseenter", () => {
      hoverNode(view, r.key);
      item.classList.add("active");
    });
    item.addEventListener("mouseleave", () => {
      unhoverNode(view);
      item.classList.remove("active");
    });
    refScroll.appendChild(item);
  }
}

function renderBarChart(view) {
  if (typeof uPlot === "undefined") return;
  const histEl = ui(view, "hist");
  if (!histEl) return;
  const top = view.refList
    .filter(r => view.graph.getNodeAttributes(r.key).kind === "LEAF")
    .slice(0, 10);
  const dark = isDark();
  const axisStroke = dark ? "#bbbbbb" : "#555555";
  const gridStroke = dark ? "#333333" : "#dddddd";
  const cats = top.map(r => r.label);
  const xData = top.map((_, i) => i);
  const yData = top.map(r => r.count);
  histEl.innerHTML = "";
  new uPlot({
    width: histEl.clientWidth || 230,
    height: 170,
    padding: [6, 4, 10, 4],
    legend: { show: false },
    series: [
      {},
      {
        label: "ref count",
        fill: "#4a6fa5",
        stroke: "#4a6fa5",
        paths: uPlot.paths.bars({ size: [0.6] })
      }
    ],
    scales: {
      x: { time: false, range: [-0.5, top.length - 0.5] },
      y: { range: [0, null] }
    },
    axes: [
      {
        stroke: axisStroke,
        grid: { show: false },
        ticks: { show: false },
        space: 15,
        rotate: 45,
        size: 80,
        gap: 4,
        values: (u, splits) => splits.map(v => cats[Math.round(v)] || "")
      },
      {
        stroke: axisStroke,
        grid: { show: false },
        ticks: { show: false },
        size: 22,
        values: (u, splits) => splits.map(v => Math.round(v))
      }
    ]
  }, [xData, yData], histEl);
}

function labelFor(id) {
  return id
    .replace(/^dag_/, "")
    .replace(/p(\d+)/, "p=$1")
    .replace(/s(\d+)/, "s=$1")
    .replace(/_/g, " ");
}

let currentEntry = null;
let compareEntry = null;

function loadScript(file, cb) {
  const script = document.createElement("script");
  script.src = file;
  script.onload = () => cb(dataset);
  document.body.appendChild(script);
}

function refresh() {
  loadScript(currentEntry.file, (d) => {
    viewA.entry = currentEntry;
    renderDag(viewA, d);
    document.getElementById("panel-a-title").textContent = labelFor(currentEntry.id);
    if (compareEntry && viewB) {
      loadScript(compareEntry.file, (d2) => {
        viewB.entry = compareEntry;
        renderDag(viewB, d2);
      });
    }
  });
}

function setupTabs() {
  const names = ["settings", "equations"];
  const tabs = {};
  const modes = {};
  for (const name of names) {
    tabs[name] = document.getElementById("tab-" + name);
    modes[name] = document.getElementById("mode-" + name);
    tabs[name].addEventListener("click", () => {
      for (const n of names) {
        if (n === name) {
          tabs[n].classList.add("active");
          modes[n].style.display = "";
        } else {
          tabs[n].classList.remove("active");
          modes[n].style.display = "none";
        }
      }
    });
  }
}

function buildSelects() {
  const sel = document.getElementById("dag-select");
  const cmp = document.getElementById("compare-select");

  const none = document.createElement("option");
  none.value = "";
  none.textContent = "— none —";
  cmp.appendChild(none);

  for (const entry of dagManifest) {
    const o1 = document.createElement("option");
    o1.value = entry.id;
    o1.textContent = labelFor(entry.id);
    sel.appendChild(o1);
    const o2 = document.createElement("option");
    o2.value = entry.id;
    o2.textContent = labelFor(entry.id);
    cmp.appendChild(o2);
  }

  sel.addEventListener("change", () => {
    currentEntry = dagManifest.find(e => e.id === sel.value);
    refresh();
  });

  cmp.addEventListener("change", () => {
    const id = cmp.value;
    compareEntry = id ? dagManifest.find(e => e.id === id) : null;
    if (compareEntry) {
      if (!viewB) {
        viewB = makeView("view-b");
        viewB.ui = { stats: "stats-b", refScroll: "ref-scroll-b", hist: "hist-chart-b" };
      }
      document.getElementById("view-b").style.display = "";
      document.getElementById("panel-b").style.display = "";
      document.getElementById("panel-b-title").textContent = labelFor(compareEntry.id);
    } else {
      document.getElementById("view-b").style.display = "none";
      document.getElementById("panel-b").style.display = "none";
      if (viewB && viewB.renderer) {
        viewB.renderer.kill();
        viewB.renderer = null;
      }
    }
    refresh();
  });
}

function isDark() {
  return document.body.classList.contains("dark");
}

let dimNodes = true;
let showRootOutline = true;

function applyRootOutline(view) {
  if (!view.graph || !view.renderer) return;
  view.graph.forEachNode(n => {
    view.graph.setNodeAttribute(n, "isRoot", showRootOutline && view.rootSet.has(n));
  });
  view.renderer.refresh({ skipIndexation: true });
}

function setupRootOutline() {
  const toggle = document.getElementById("root-outline");
  try {
    if (localStorage.getItem("rootOutline") === "0") showRootOutline = false;
  } catch (e) {}
  toggle.checked = showRootOutline;
  toggle.addEventListener("change", () => {
    showRootOutline = toggle.checked;
    try {
      localStorage.setItem("rootOutline", showRootOutline ? "1" : "0");
    } catch (e) {}
    applyRootOutline(viewA);
    if (viewB) applyRootOutline(viewB);
  });
}

function applyDim(view) {
  if (!view.graph || !view.renderer) return;
  view.graph.forEachNode(n => {
    if (view.rootSet.has(n)) {
      view.renderer.setNodeState(n, { isDim: false, isDimRoot: dimNodes });
    } else {
      view.renderer.setNodeState(n, { isDim: dimNodes, isDimRoot: false });
    }
  });
  view.renderer.refresh({ skipIndexation: true });
}

function setupDimNodes() {
  const toggle = document.getElementById("dim-nodes");
  try {
    if (localStorage.getItem("dimNodes") === "0") dimNodes = false;
  } catch (e) {}
  toggle.checked = dimNodes;
  toggle.addEventListener("change", () => {
    dimNodes = toggle.checked;
    try {
      localStorage.setItem("dimNodes", dimNodes ? "1" : "0");
    } catch (e) {}
    applyDim(viewA);
    if (viewB) applyDim(viewB);
  });
}

function setupDarkMode() {
  const toggle = document.getElementById("dark-mode");
  let dark = true; // dark is the default; only an explicit "off" disables it
  try {
    if (localStorage.getItem("darkMode") === "0") dark = false;
  } catch (e) {}
  toggle.checked = dark;
  if (dark) document.body.classList.add("dark");
  toggle.addEventListener("change", () => {
    if (toggle.checked) document.body.classList.add("dark");
    else document.body.classList.remove("dark");
    try {
      localStorage.setItem("darkMode", toggle.checked ? "1" : "0");
    } catch (e) {}
    if (currentEntry) refresh(); // re-render graphs/charts with theme-aware colors
  });
}

function setupColorMode() {
  const sel = document.getElementById("color-mode");
  sel.addEventListener("change", () => {
    colorMode = sel.value;
    applyColorMode();
  });
}

setupTabs();
setupDarkMode();
setupDimNodes();
setupRootOutline();
setupColorMode();
buildSelects();
if (dagManifest.length > 0) {
  currentEntry = dagManifest[0];
  document.getElementById("dag-select").value = currentEntry.id;
  refresh();
}
