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

const clusters = new Map([
  ["ADD", "#EE7777"],
  ["MUL", "#77EE77"],
  ["LEAF", "#7777EE"],
]);

const SUBS = {
  "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄",
  "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉",
  "a": "ₐ", "e": "ₑ", "h": "ₕ", "i": "ᵢ", "j": "ⱼ",
  "k": "ₖ", "l": "ₗ", "m": "ₘ", "n": "ₙ", "o": "ₒ",
  "p": "ₚ", "r": "ᵣ", "s": "ₛ", "t": "ₜ", "u": "ᵤ",
  "v": "ᵥ", "x": "ₓ",
};

// lightweight "latex-ish" rendering: unicode subscripts and times symbol
function pretty(s) {
  return s
    .replace(/_([0-9a-z]+)/g, (_, cs) => cs.split("").map(c => SUBS[c] || c).join(""))
    .replace(/ \* /g, "")
    .replace(/ - /g, " − ");
}

let renderer = null;
let graph = null;
let rootSet = new Set();
let inDegree = new Map();
let graphStats = null;
let hlStats = null;

function renderDag(dataset) {
  const container = document.getElementById("container");
  if (renderer) {
    renderer.kill();
  }
  container.innerHTML = "";

  graph = new graphology.DirectedGraph();

  rootSet = new Set((dataset.roots || []).map(r => String(r[1])));

  for (const node of dataset.nodes) {
    const key = String(node[0]);
    graph.addNode(key, {
      label: pretty(node[1]),
      size: 1,
      x: Math.random() * 100,
      y: Math.random() * 100,
      color: clusters.get(node[2]),
      kind: node[2],
      isRoot: rootSet.has(key)
    });
  }

  for (const [source, target] of dataset.edges) {
    const s = String(source), t = String(target);
    if (graph.hasNode(s) && graph.hasNode(t) && !graph.hasEdge(s, t)) {
      graph.addEdge(s, t, {
        size: 20,
        color: "#EEEEEE"
      });
    }
  }

  inDegree = new Map();
  graph.forEachEdge((e, attrs, source, target) => {
    inDegree.set(target, (inDegree.get(target) || 0) + 1);
  });

  const positions = graphologyLibrary.layoutForceAtlas2.inferSettings(graph);
  graphologyLibrary.layoutForceAtlas2.assign(
    graph,
    {
      iterations: 100,
      settings: positions,
    }
  );

  // Render
  renderer = new Sigma(graph, container, {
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
    // settings: {
    //   autoRescale: "once",
    //   enableNodeDrag: true,
    // },
    styles: {
      nodes: [
        {
          labelSize: 14,
          labelFont: "Inter, system-ui, sans-serif",
          opacity: 0.3,
          labelVisibility: "hidden",
          color: {attribute: "color"},
          label: {attribute: "label"},
          // labelPosition: "over",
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
          // then: { color: "#AAAAAA" }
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
          then: { color: "#AAAAAA" }
        },
      ]
    }
  });

  buildRootsPanel(dataset);

  graphStats = computeStats(null);
  hlStats = null;
  updateStats();

  const refList = graph.nodes()
    .map(n => ({ key: n, label: graph.getNodeAttributes(n).label, count: inDegree.get(n) || 0 }))
    .sort((a, b) => b.count - a.count || (a.label < b.label ? -1 : 1));
  const refScroll = document.getElementById("ref-scroll");
  refScroll.innerHTML = "";
  for (const r of refList) {
    const item = document.createElement("div");
    item.className = "ref-item";
    item.innerHTML = `<span>${r.label}</span><span class="ref-count">${r.count}</span>`;
    item.addEventListener("mouseenter", () => {
      hoverNode(r.key);
      item.classList.add("active");
    });
    item.addEventListener("mouseleave", () => {
      unhoverNode();
      item.classList.remove("active");
    });
    refScroll.appendChild(item);
  }

  renderBarChart(refList);

  renderer.on("enterNode", ({ node }) => {
    hoverNode(node);
  });

  renderer.on("leaveNode", ({ node }) => {
    unhoverNode();
  });
}

function highlightFrom(node) {
  if (!graph.hasNode(node)) return;
  let visited = new Set();
  let to_visit = [node];

  while (to_visit.length) {
    const n = to_visit.pop();
    visited.add(n);
    graph.outNeighbors(n).forEach(n => {
      if (!visited.has(n)) to_visit.push(n);
    });
  };

  visited.forEach(n => {
    renderer.setNodeState(n, { isActive: true });
    graph.forEachOutEdge(n, e => { renderer.setEdgeState(e, { isActive: true }); });
  });
  renderer.refresh({ skipIndexation: true });
  return visited;
}

function clearHighlight() {
  graph.nodes().forEach(n => {
    renderer.setNodeState(n, { isActive: false });
  });
  graph.edges().forEach(e => {
    renderer.setEdgeState(e, { isActive: false });
  });
  renderer.refresh({ skipIndexation: true });
}

function renderBarChart(refList) {
  if (typeof uPlot === "undefined") return;
  const top = refList.slice(0, 10);
  const cats = top.map(r => r.label);
  const xData = top.map((_, i) => i);
  const yData = top.map(r => r.count);
  const el = document.getElementById("hist-chart");
  el.innerHTML = "";
  new uPlot({
    width: el.clientWidth || 230,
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
        stroke: "#555",
        grid: { show: false },
        ticks: { show: false },
        space: 15,
        rotate: 45,
        size: 80,
        gap: 4,
        values: (u, splits) => splits.map(v => cats[Math.round(v)] || "")
      },
      { stroke: "#555", grid: { stroke: "#ddd", width: 1 }, size: 24 }
    ]
  }, [xData, yData], el);
}

function hoverNode(node) {
  const visited = highlightFrom(node);
  const items = rootItems.get(String(node));
  if (items) items.forEach(i => i.classList.add("active"));
  showOverlay(describeNode(node));
  hlStats = computeStats(visited);
  updateStats();
}

function unhoverNode() {
  clearHighlight();
  rootItems.forEach(list => list.forEach(item => item.classList.remove("active")));
  hideOverlay();
  hlStats = null;
  updateStats();
}

let rootItems = new Map();
let rootNames = new Map();

function showOverlay(text) {
  const el = document.getElementById("overlay");
  el.textContent = text;
  el.style.display = "block";
}

function hideOverlay() {
  document.getElementById("overlay").style.display = "none";
}

function describeNode(n) {
  const label = graph.getNodeAttributes(String(n)).label;
  const names = rootNames.get(String(n));
  if (names && names.length) return names.map(pretty).join(", ") + " = " + label;
  return label;
}

function buildRootsPanel(dataset) {
  const panel = document.getElementById("roots-panel");
  panel.innerHTML = "";
  rootItems = new Map();
  rootNames = new Map();

  const h1 = document.createElement("h1");
  h1.textContent = "Roots";
  panel.appendChild(h1);

  let jacobianHeaderAdded = false;
  for (const [name, h] of dataset.roots || []) {
    if (!jacobianHeaderAdded && name.startsWith("∂")) {
      const header = document.createElement("div");
      header.className = "root-header";
      header.textContent = "Jacobian";
      panel.appendChild(header);
      jacobianHeaderAdded = true;
    }
    const item = document.createElement("div");
    item.className = "root-item";
    item.textContent = pretty(name);
    item.title = pretty(name);
    const hk = String(h);
    item.addEventListener("mouseenter", () => {
      hoverNode(hk);
      item.classList.add("active");
    });
    item.addEventListener("mouseleave", () => {
      unhoverNode();
      item.classList.remove("active");
    });
    panel.appendChild(item);
    if (!rootItems.has(hk)) rootItems.set(hk, []);
    rootItems.get(hk).push(item);
    if (!rootNames.has(hk)) rootNames.set(hk, []);
    rootNames.get(hk).push(name);
  }
}

function depthOf(n, set, memo) {
  if (memo.has(n)) return memo.get(n);
  let d = 0;
  graph.forEachOutEdge(n, (e, attrs, source, target) => {
    if (set.has(target)) d = Math.max(d, depthOf(target, set, memo) + 1);
  });
  memo.set(n, d);
  return d;
}

function computeStats(set) {
  const nodes = set ? [...set] : graph.nodes();
  const s = set || new Set(graph.nodes());
  const memo = new Map();
  let add = 0, mul = 0, leaf = 0, edges = 0, roots = 0, shared = 0, depth = 0;
  for (const n of nodes) {
    const a = graph.getNodeAttributes(n);
    if (a.kind === "ADD") add++;
    else if (a.kind === "MUL") mul++;
    else leaf++;
    if (rootSet.has(n)) roots++;
    if ((inDegree.get(n) || 0) > 1) shared++;
    graph.forEachOutEdge(n, () => { edges++; });
    depth = Math.max(depth, depthOf(n, s, memo));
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

function updateStats() {
  let html = `<table><tr><th></th><th>Graph</th><th>Highlighted</th></tr>`;
  for (const [key, label] of STAT_LABELS) {
    const g = graphStats ? graphStats[key] : "";
    const h = hlStats ? hlStats[key] : "—";
    html += `<tr><td>${label}</td><td>${g}</td><td>${h}</td></tr>`;
  }
  document.getElementById("stats").innerHTML = html + `</table>`;
}

function labelFor(id) {
  return id
    .replace(/^dag_/, "")
    .replace(/p(\d+)/, "p=$1")
    .replace(/s(\d+)/, "s=$1")
    .replace(/_/g, " ");
}

function loadDag(entry) {
  document.getElementById("dag-info").textContent =
    `${entry.nodes} nodes, ${entry.edges} edges, ${entry.roots} roots`;
  const script = document.createElement("script");
  script.src = entry.file;
  script.onload = () => renderDag(dataset);
  document.body.appendChild(script);
}

const select = document.getElementById("dag-select");
for (const entry of dagManifest) {
  const option = document.createElement("option");
  option.value = entry.id;
  option.textContent = labelFor(entry.id);
  select.appendChild(option);
}
select.addEventListener("change", () => {
  const entry = dagManifest.find(e => e.id === select.value);
  if (entry) loadDag(entry);
});
if (dagManifest.length > 0) {
  loadDag(dagManifest[0]);
}
