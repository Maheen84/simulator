// Shared helpers: page switching, inputs, tables and graphs
const $ = id => document.getElementById(id);
const fmt = v => (+v).toFixed(3);
let excel = null;              // result of the last Excel file read
let page = "home";

const table = (head, rows) => `<div class="scroll"><table><tr>${head.map(h => `<th>${h}</th>`).join("")}</tr>` +
  rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join("")}</tr>`).join("") + `</table></div>`;
const stats = items => `<div class="stats">${items.map(([k, v]) => `<div>${k}<b>${v}</b></div>`).join("")}</div>`;
const card = (title, body) => `<div class="card"><h3>${title}</h3>${body}</div>`;

// Simple bar graph. series = [{name, color, values}]
function bars(labels, series) {
  const W = 700, H = 220, max = Math.max(1e-9, ...series.flatMap(s => s.values));
  const group = (W - 50) / labels.length, width = group * 0.8 / series.length;
  let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%"><text x="0" y="14">${max.toFixed(2)}</text><line x1="40" y1="190" x2="${W}" y2="190" stroke="#9bb"/>`;
  labels.forEach((label, i) => {
    series.forEach((s, j) => {
      const h = 170 * s.values[i] / max;
      svg += `<rect x="${45 + i * group + j * width}" y="${190 - h}" width="${Math.max(1, width - 1)}" height="${h}" rx="2" fill="${s.color}"><title>${label}: ${fmt(s.values[i])}</title></rect>`;
    });
    if (labels.length <= 16 || i % Math.ceil(labels.length / 15) === 0)
      svg += `<text x="${45 + i * group + group * 0.4}" y="204" text-anchor="middle">${label}</text>`;
  });
  series.forEach((s, j) => svg += `<rect x="${50 + j * 160}" y="210" width="10" height="10" fill="${s.color}"/><text x="${65 + j * 160}" y="219">${s.name}</text>`);
  return svg.replace(`viewBox="0 0 ${W} ${H}"`, `viewBox="0 0 ${W} 224"`) + "</svg>";
}

async function call(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error((await response.text()).replace(/^"|"$/g, "") || "Request failed");
  return response;
}
const post = body => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

function show(name) {
  page = name;
  const work = name === "models" || name === "sim";
  for (const id of ["home", "work", "data", "about"]) $(id).hidden = id !== (work ? "work" : name);
  document.querySelectorAll("aside button").forEach(b => b.classList.toggle("on", b.dataset.page === name));
  if (!work) return;
  $("workTitle").textContent = name === "sim" ? "Live Simulator" : "Queuing Models";
  $("go").textContent = name === "sim" ? "▶ Run simulation" : "Calculate";
  document.querySelectorAll(".simOnly").forEach(e => e.hidden = name !== "sim");
  $("modelOut").hidden = name !== "models";
  $("simOut").hidden = name !== "sim";
  $("err").textContent = "";
}
document.querySelectorAll("aside button").forEach(b => b.onclick = () => show(b.dataset.page));
document.querySelectorAll("[data-go]").forEach(a => a.onclick = () => show(a.dataset.go));
