// Keep the overview sparse. The full list of records lives in the sections below.
// Only connect a copy or an observation to its own source.
export function layoutMap({ project, sources, related }) {
  const originals = sources.filter(s => !s.mirrorOf);
  const receipt = project.receipts.find(r => r.confidence === "primary") ??
    project.receipts.find(r => r.confidence === "provisional") ?? project.receipts[0];
  const cited = originals.find(s => s.id === receipt?.source);
  const first = originals.find(s => s !== cited) ?? originals[0];
  const second = cited && cited !== first ? cited : originals.find(s => s !== first);
  const copy = sources.find(s => s.mirrorOf && [first.id, second?.id].includes(s.mirrorOf));
  const nodes = [];
  const edges = [];
  function node(kind, label, x, y, id) {
    const point = { kind, label, x, y, id };
    nodes.push(point);
    return point;
  }
  const center = node("project", project.name, 268, 154, project.id);
  const a = node("source", first.name, 108, second ? 88 : 122, first.id);
  edges.push([a, center]);
  if (second) {
    const b = node("source", second.name, 137, 233, second.id);
    edges.push([b, center]);
  }
  if (copy) {
    const parent = nodes.find(n => n.id === copy.mirrorOf);
    const mirror = parent === a ? node("copy", copy.name, 317, 55, copy.id) :
      node("copy", copy.name, 81, 155, copy.id);
    edges.push([mirror, parent]);
  }
  if (receipt) {
    const label = receipt.confidence === "primary" ? {
      idea: "Idea", draft: "Draft", local: "Local test", deployed: "Deployment",
      live: "Live check", adopted: "Adoption", impact: "Measured impact"
    }[receipt.level] : receipt.confidence === "provisional" ? "Provisional" : "Superseded";
    const r = node("evidence", label, 366, 254);
    r.receiptIndex = project.receipts.indexOf(receipt);
    edges.push([r, center], [r, nodes.find(n => n.id === cited.id)]);
  }
  if (related.length) {
    const other = node("related", related[0].name, 445, 124, related[0].id);
    edges.push([center, other]);
  }
  return { nodes, edges };
}

// A repeatable texture drawn once, independent of registry data and viewport size.
let particleField;
function drawField() {
  if (particleField) return particleField;
  const canvas = element("canvas");
  canvas.width = 1500;
  canvas.height = 840;
  canvas.setAttribute("aria-hidden", "true");
  const pen = canvas.getContext("2d");
  if (!pen) return canvas;
  pen.scale(2, 2);
  let seed = 1327;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const scatter = () => (random() + random() + random() - 1.5);
  function dot(x, y, size, color, alpha) {
    pen.globalAlpha = alpha;
    pen.fillStyle = color;
    pen.beginPath();
    pen.arc(x, y, size, 0, Math.PI * 2);
    pen.fill();
  }
  for (let i = 0; i < 900; i++) {
    dot(random() * 750, random() * 420, .3 + random() ** 5, "#cfdbff", .12 + random() * .42);
  }
  // Two thin, twisting sheets of points suggest neighborhoods in a vector space.
  for (let i = 0; i < 14500; i++) {
    const t = random();
    const x = t * 750;
    const y = 322 - 224 * t + 49 * Math.sin(t * 8.3 - .65);
    const spread = 14 + 80 * Math.sin(4.1 * t + .15) ** 2;
    const offset = scatter() * spread;
    const color = t < .36 ? "#739fff" : t > .71 ? "#a099ff" : "#aaa3ff";
    dot(x + offset * .58, y + offset, .25 + random() ** 3 * .85, color, .10 + random() ** 2 * .55);
  }
  for (let i = 0; i < 29; i++) {
    pen.beginPath();
    pen.strokeStyle = i < 12 ? "#6f9dff" : "#ac99ff";
    pen.lineWidth = .62;
    pen.globalAlpha = .065 + random() * .095;
    pen.moveTo(0, 222 + i * 5);
    pen.bezierCurveTo(267, 475 - 9 * i, 414 + 6 * i, -42 + 8 * i, 750, 56 + 6 * i);
    pen.stroke();
  }
  particleField = canvas;
  return canvas;
}

function connectionMap(scoped, focusSection, visitProject) {
  const { nodes, edges } = layoutMap(scoped);
  const ns = "http://www.w3.org/2000/svg";
  const lines = document.createElementNS(ns, "svg");
  lines.setAttribute("viewBox", "0 0 540 320");
  lines.setAttribute("preserveAspectRatio", "none");
  lines.setAttribute("aria-hidden", "true");
  const plot = group("plot", drawField(), lines);
  plot.setAttribute("role", "group");
  plot.setAttribute("aria-label", "Project connections preview");
  function emphasize(selected) {
    const linked = new Set([selected]);
    edges.forEach(([from, to], index) => {
      const adjacent = from === selected || to === selected;
      if (adjacent) linked.add(from).add(to);
      lines.children[index].classList.toggle("lit", adjacent);
    });
    plot.querySelectorAll(".vertex").forEach((mark, index) => {
      mark.classList.toggle("dimmed", Boolean(selected) && !linked.has(nodes[index]));
    });
  }
  for (const [from, to] of edges) {
    const path = document.createElementNS(ns, "path");
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const curvature = from.kind === "copy" ? .13 : -.09;
    const cx = (from.x + to.x) / 2 - dy * curvature;
    const cy = (from.y + to.y) / 2 + dx * curvature;
    path.setAttribute("d", `M${from.x} ${from.y} Q${cx} ${cy} ${to.x} ${to.y}`);
    path.setAttribute("class", "link " + from.kind);
    lines.append(path);
  }
  const roles = { source: "Source", related: "Related project", copy: "Copy", evidence: "Evidence", project: "Project" };
  for (const point of nodes) {
    const { kind, label, id, x, y } = point;
    const action = () => kind === "related" ? visitProject(id) : focusSection(kind, kind === "evidence" ? point.receiptIndex : id);
    const mark = kind === "project" ? element("div") : button("", action);
    mark.className = "vertex " + kind;
    mark.style.left = x / 540 * 100 + "%";
    mark.style.top = y / 320 * 100 + "%";
    mark.title = roles[kind] + " · " + label;
    if (kind !== "project") {
      mark.setAttribute("aria-label", mark.title);
      mark.onpointerenter = mark.onfocus = () => emphasize(point);
      mark.onpointerleave = mark.onblur = () => emphasize(null);
    }
    const caption = element("span", label, "caption");
    if (y < 148) caption.classList.add("above");
    mark.append(element("span", undefined, "beacon"), caption);
    plot.append(mark);
  }
  return plot;
}
