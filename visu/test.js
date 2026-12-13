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
      isRoot: view.rootSet.has(key)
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

  const positions = graphologyLibrary.layoutForceAtlas2.inferSettings(view.graph);
  graphologyLibrary.layoutForceAtlas2.assign(view.graph, {
    iterations: 100,
    settings: positions,
  });

  // Render
  view.renderer = new Sigma(view.graph, container, {
    customNodeState: {
      is_active: true,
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
          opacity: 0.3,
          labelVisibility: "hidden",
          color: {attribute: "color"},
          label: {attribute: "label"},
        },
        {
          x: {attribute: "x"},
          y: {attribute: "y"},
        },
        {
          whenData: { isRoot: true },
          then: {
            opacity: 0.5,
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

function hoverNode(view, node) {
  const visited = highlightFrom(view, node);
  const items = view.rootItems.get(String(node));
  if (items) items.forEach(i => i.classList.add("active"));
  showOverlay(describeNode(view, node));
  view.hlStats = computeStats(view, visited);
  updateStats(view);
}

function unhoverNode(view) {
  clearHighlight(view);
  view.rootItems.forEach(list => list.forEach(item => item.classList.remove("active")));
  hideOverlay();
  view.hlStats = null;
  updateStats(view);
}

function showOverlay(text) {
  const el = document.getElementById("overlay");
  el.textContent = text;
  el.style.display = "block";
}

function hideOverlay() {
  document.getElementById("overlay").style.display = "none";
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
  view.rootNames = new Map();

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
      hoverNode(view, hk);
      item.classList.add("active");
    });
    item.addEventListener("mouseleave", () => {
      unhoverNode(view);
      item.classList.remove("active");
    });
    listEl.appendChild(item);
    if (!view.rootItems.has(hk)) view.rootItems.set(hk, []);
    view.rootItems.get(hk).push(item);
    if (!view.rootNames.has(hk)) view.rootNames.set(hk, []);
    view.rootNames.get(hk).push(name);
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
    padding: [6, 6, 10, 28],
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
      { stroke: axisStroke, grid: { stroke: gridStroke, width: 1 }, size: 24 }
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

setupTabs();
setupDarkMode();
buildSelects();
if (dagManifest.length > 0) {
  currentEntry = dagManifest[0];
  document.getElementById("dag-select").value = currentEntry.id;
  refresh();
}
