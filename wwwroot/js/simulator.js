// Runs the simulation, plays it as an animation and draws the results
let sim = null, clock = 0, timer = null;

// With Excel data: what really happened (from the file) next to what the simulator predicts
function recorded(input) {
  if (!input.data.length) return "";
  const rows = [...input.data].sort((a, b) => a.arrival - b.arrival);
  const waits = rows.map(r => r.wait);
  const average = waits.reduce((a, b) => a + b, 0) / waits.length;
  const waited = waits.filter(w => w > 0.005).length;
  return card(`Recorded in the file vs simulated (${$("day").value})`,
    stats([["Recorded average wait (min)", fmt(average)], ["Simulated average wait (min)", fmt(sim.wq)],
      ["Recorded: patients who waited", `${waited} of ${rows.length}`], ["Recorded: longest wait", fmt(Math.max(...waits))]]) +
    "<p class='hint'><b>Recorded</b> waiting time of each patient, taken from the file:</p>" +
    bars(waits.slice(0, 60).map((_, i) => i + 1), [{ name: "Recorded wait, minutes", color: "#c2410c", values: waits.slice(0, 60) }]) +
    `<div class="words"><p>The <b>recorded</b> wait is service start minus arrival in the file. The <b>simulated</b> wait assumes a free doctor starts the next patient immediately. ` +
    (average - sim.wq >= 1 ? "The recorded wait is higher, so something besides busy doctors delayed patients, for example registration, breaks or doctors not being present. The file does not say which."
      : "The two are close, so busy doctors explain most of the waiting.") + "</p></div>");
}

async function runSimulation() {
  clearInterval(timer);
  const input = readForm();
  sim = await (await call("/api/simulate", post(input))).json();
  sim.doctors = input.servers;
  sim.end = Math.max(...sim.customers.map(c => c.end));

  // compare with the formula, only when the same kind of model exists
  let compare = "";
  if (input.discipline !== "p" && !input.data.length) {
    try {
      const m = await (await call("/api/model", post(input))).json();
      compare = card("Formula vs simulation", bars(["Wq", "W", "Lq", "L"], [
        { name: "Formula (long run)", color: "#94a3b8", values: [m.wq, m.w, m.lq, m.l] },
        { name: "Simulation", color: "#0f766e", values: [sim.wq, sim.w, sim.lq, sim.l] }]) +
        "<p>The formula is a long-run average. A short random run can differ.</p>");
    } catch (e) { compare = card("Formula vs simulation", e.message); }
  }

  $("simOut").innerHTML =
    await story(input) + card("Live clinic", `<div class="player"><button id="play">⏸ Pause</button><input type="range" id="time" min="0" max="${sim.end}" step="0.01">
      <select id="speed"><option value="0.1">Slow</option><option value="0.4" selected>Normal</option><option value="1.5">Fast</option></select><b id="clockText"></b></div>
      <div class="clinic"><div class="room"><b>Waiting room: <span id="waitCount">0</span></b><div class="people" id="waiting"></div></div>
      <div class="docs" id="docs"></div></div>
      <div class="key"><i class="high"></i>Priority 1 (emergency) <i></i>Other patients · Served: <b id="served">0</b> · Turned away: <b>${sim.turnedAway}</b></div>`) +
    recorded(input) + card("Simulated results for the whole run", stats([["Avg wait Wq (min)", fmt(sim.wq)], ["Time in system W", fmt(sim.w)], ["Lq", fmt(sim.lq)], ["L", fmt(sim.l)],
      ["Doctor utilisation", fmt(sim.utilisation)], ["Chance of waiting", fmt(sim.pWait)], ["Response time", fmt(sim.response)]])) +
    ganttCard() +
    `<div class="two">${card("Queue length over time", "<p class='hint'>Height = patients waiting at that minute.</p>" + queueGraph())}${card("Simulated waiting time of each patient", "<p class='hint'>One bar per patient. No bar = no waiting.</p>" +
      bars(sim.customers.slice(0, 60).map(c => c.id), [{ name: "Minutes (first 60)", color: "#2563eb", values: sim.customers.slice(0, 60).map(c => c.wait) }]))}</div>` +
    compare +
    (input.discipline === "fcfs" ? "" : card("By priority", table(["Priority", "Patients", "Wq", "W"], sim.classes.map(c => [c.priority, c.count, fmt(c.wq), fmt(c.w)])))) +
    card("Simulation table", table(["Patient", "Priority", "Arrival", "Service", "Start", "End", "Wait", "Turnaround", "Response"],
      sim.customers.map(c => [c.id, c.priority, fmt(c.arrival), fmt(c.service), fmt(c.start), fmt(c.end), fmt(c.wait), fmt(c.turnaround), fmt(c.response)])));

  $("zoom").onchange = () => $("chart").innerHTML = gantt(sim.gantt);
  clock = 0;
  $("play").onclick = () => timer ? pause() : play();
  $("time").oninput = () => { clock = +$("time").value; pause(); draw(); };
  play();
}

function play() {
  if (clock >= sim.end) clock = 0;
  $("play").textContent = "⏸ Pause";
  timer = setInterval(() => {
    clock = Math.min(sim.end, clock + +$("speed").value);
    draw();
    if (clock >= sim.end) pause();
  }, 100);
}
function pause() { clearInterval(timer); timer = null; $("play").textContent = "▶ Play"; }

// Draw the clinic as it looks at the time "clock". People are redrawn only when something changes.
let lastPicture = "";
function draw() {
  const dot = c => `<span class="p ${c.priority === 1 && $("disc").value !== "fcfs" ? "high" : ""}">P${c.id}</span>`;
  const now = sim.gantt.filter(g => g.from <= clock && clock < g.to);
  const inService = new Set(now.map(g => g.customer));
  const waiting = sim.customers.filter(c => c.arrival <= clock && c.end > clock && !inService.has(c.id));
  let docs = "";
  for (let s = 1; s <= sim.doctors; s++) {
    const g = now.find(x => x.server === s);
    docs += `<div class="doc"><span>👨‍⚕️ Doctor ${s}<br><small>${g ? "busy" : "free"}</small></span>${g ? dot(sim.customers.find(c => c.id === g.customer)) : ""}</div>`;
  }
  const picture = docs + waiting.map(dot).join("");
  if (picture !== lastPicture || !$("docs").innerHTML) {
    lastPicture = picture;
    $("docs").innerHTML = docs;
    $("waiting").innerHTML = waiting.map(dot).join("");
  }
  $("waitCount").textContent = waiting.length;
  $("served").textContent = sim.customers.filter(c => c.end <= clock).length;
  $("time").value = clock;
  $("clockText").textContent = clock.toFixed(1) + " min";
}

const COLORS = ["#0f766e", "#2563eb", "#7c3aed", "#c2410c", "#be185d", "#4d7c0f", "#0369a1", "#a16207"];

// One row per doctor. Each block is one patient; the empty space is the doctor's free time.
function gantt(all) {
  const part = all.slice(0, 500), doctors = sim.doctors;
  const end = Math.max(...part.map(g => g.to));
  const zoom = $("zoom") ? $("zoom").value : "14";
  const scale = zoom === "fit" ? 900 / end : +zoom;
  const width = 90 + end * scale + 20, height = doctors * 46 + 34;
  const x = t => 90 + t * scale;
  const step = [1, 2, 5, 10, 20, 30, 60, 120, 240, 480, 960, 1920].find(v => v * scale >= 55) || 3840;
  const priority = $("disc").value !== "fcfs";

  let svg = `<svg width="${zoom === "fit" ? "100%" : width}" ${zoom === "fit" ? "" : `height="${height}"`} viewBox="0 0 ${width} ${height}">`;
  for (let s = 1; s <= doctors; s++) {
    const y = (s - 1) * 46;
    svg += `<rect x="90" y="${y + 3}" width="${end * scale}" height="40" fill="${s % 2 ? "#f1f7f6" : "#f8fbfb"}"/><text x="4" y="${y + 28}" style="font-size:13px;font-weight:600">Doctor ${s}</text>`;
  }
  for (let t = 0; t <= end; t += step)
    svg += `<line x1="${x(t)}" y1="0" x2="${x(t)}" y2="${doctors * 46}" stroke="#d5e5e2" stroke-dasharray="3 3"/><text x="${x(t)}" y="${doctors * 46 + 16}" text-anchor="middle">${t} min</text>`;
  for (const g of part) {
    const w = Math.max(2, (g.to - g.from) * scale), y = (g.server - 1) * 46 + 8;
    const color = priority ? (g.priority === 1 ? "#dc2626" : "#2563eb") : COLORS[(g.customer - 1) % COLORS.length];
    svg += `<g><title>Patient ${g.customer}: Doctor ${g.server}, from ${g.from.toFixed(1)} to ${g.to.toFixed(1)} min (${(g.to - g.from).toFixed(1)} min)</title>
      <rect x="${x(g.from)}" y="${y}" width="${w}" height="30" rx="5" fill="${color}" stroke="#fff" stroke-width="1.5"/>` +
      (w >= 26 ? `<text x="${x(g.from) + w / 2}" y="${y + 19}" text-anchor="middle" style="fill:#fff;font-weight:600">P${g.customer}</text>` : "") + "</g>";
  }
  return svg + "</svg>";
}

function ganttCard() {
  return card("Gantt chart: which doctor saw which patient, and when",
    `<p class="hint">Each block is one patient (P1 = first patient). Longer block = longer checkup. Empty space = doctor is free. Scroll sideways, and point at a block for details.</p>
     <label style="display:inline-block;width:180px">Zoom<select id="zoom"><option value="fit">Whole run</option><option value="14" selected>Normal</option><option value="30">Close up</option></select></label>
     <div id="chart" style="overflow-x:auto;padding:8px 0">${gantt(sim.gantt)}</div>` +
    (sim.gantt.length > 500 ? "<p class='hint'>Showing the first 500 blocks.</p>" : ""));
}

// Explains the chosen settings and the results in everyday words
async function story(input) {
  const one = v => (+v).toFixed(1), percent = v => Math.round(v * 100);
  const fromExcel = input.data.length > 0;
  const letter = t => t === "exponential" ? "M" : t === "constant" ? "D" : "G";
  const name = `${letter(input.arrival.type)}/${letter(input.service.type)}/${input.servers}` + (input.capacity ? `/${input.capacity}` : "");
  const meaning = { M: "random (exponential)", D: "fixed", G: "general (any pattern)" };
  const rule = { fcfs: "first come, first served (no priority)", np: "priority without interrupting the current checkup", p: "priority that interrupts the current checkup" }[input.discipline];
  const total = sim.customers.length + sim.turnedAway;
  const longest = Math.max(...sim.customers.map(c => c.wait));
  const waited = sim.customers.filter(c => c.wait > 0.005).length;

  const meaningList = [
    `<b>${letter(input.arrival.type)}</b>: arrivals are ${meaning[letter(input.arrival.type)]}`,
    `<b>${letter(input.service.type)}</b>: checkup times are ${meaning[letter(input.service.type)]}`,
    `<b>${input.servers}</b>: number of doctors`
  ];
  if (input.capacity) meaningList.push(`<b>${input.capacity}</b>: most patients allowed in the clinic at once`);

  const selected = (fromExcel
      ? `The patients come from the Excel file (${$("day").value}): ${total} arrivals with their recorded checkup times. The mean, SD and patient boxes are not used to create them.`
      : `${total} patients are created by random numbers. One arrives every ${input.arrival.mean} minutes and a checkup takes ${input.service.mean} minutes, on average.`) +
    ` There ${input.servers === 1 ? "is 1 doctor" : `are ${input.servers} doctors`}, and the rule is <b>${rule}</b>.`;

  const happened = [
    `<b>${sim.customers.length}</b> patients were seen.` + (sim.turnedAway ? ` <b>${sim.turnedAway}</b> were turned away because the clinic was full (capacity ${input.capacity}).` : ""),
    `<b>${waited}</b> of them had to wait. The other ${sim.customers.length - waited} went straight to a doctor.`,
    `<b>Average wait (Wq):</b> ${one(sim.wq)} minutes. <b>Longest wait:</b> ${one(longest)} minutes.`,
    `<b>Time in clinic (W):</b> ${one(sim.w)} minutes on average, waiting plus checkup.`,
    `<b>Queue (Lq):</b> ${one(sim.lq)} patients waiting on average.`,
    `<b>Doctors busy (utilisation):</b> ${percent(sim.utilisation)}% of the time.`
  ];
  if (input.discipline !== "fcfs")
    sim.classes.forEach(c => happened.push(`<b>Priority ${c.priority}</b> (${c.count} patients): average wait ${one(c.wq)} minutes.`));

  let why = sim.utilisation >= 0.85 ? "The doctors were busy almost all the time, so a new patient often found nobody free."
    : sim.utilisation >= 0.6 ? "The doctors were fairly busy. Waiting happened mainly when patients came close together or checkups ran long."
    : "The doctors had plenty of free time, so there was little waiting.";
  if (sim.turnedAway) why += " The capacity limit kept the queue short, but some patients got no service.";
  if (input.discipline !== "fcfs") why += " Higher priority patients go ahead, so the others wait longer.";

  // the same patients again, with one more doctor
  let suggestion = "A comparison with one more doctor is not available.";
  if (input.servers < 50) {
    try {
      const more = await (await call("/api/simulate", post({ ...input, servers: input.servers + 1 }))).json();
      suggestion = `We ran the same scenario with <b>${input.servers + 1} doctors</b>: average wait ${one(sim.wq)} → <b>${one(more.wq)} minutes</b>, ` +
        `doctors busy ${percent(sim.utilisation)}% → ${percent(more.utilisation)}%` +
        (sim.turnedAway ? `, turned away ${sim.turnedAway} → ${more.turnedAway}` : "") + ". " +
        (sim.wq - more.wq >= 2 || sim.turnedAway - more.turnedAway >= 5 ? "Another doctor is worth considering if the budget allows."
          : "The gain is small, so the current number of doctors looks enough for this scenario.");
    } catch (e) { }
  }

  return card(`In simple words: model ${name}`,
    `<div class="words"><h4>What ${name} means</h4><ul>${meaningList.map(t => `<li>${t}</li>`).join("")}</ul>
     <h4>What was selected</h4><p>${selected}</p>
     <h4>What happened</h4><ul>${happened.map(t => `<li>${t}</li>`).join("")}</ul>
     <h4>Why</h4><p>${why}</p>
     <h4>Result and suggestion</h4><p>${suggestion}</p>
     <p class="hint">This describes one simulated run, not the real clinic.</p></div>`);
}

function queueGraph() {
  const points = [];
  for (let i = 0; i <= 300; i++) {
    const t = sim.end * i / 300;
    const inService = sim.gantt.filter(g => g.from <= t && t < g.to).length;
    points.push(Math.max(0, sim.customers.filter(c => c.arrival <= t && c.end > t).length - inService));
  }
  const max = Math.max(1, ...points);
  const line = points.map((v, i) => `${30 + i * 2.2},${180 - 160 * v / max}`).join(" ");
  return `<svg viewBox="0 0 700 200" width="100%"><text x="4" y="24">${max}</text><text x="10" y="184">0</text><line x1="30" y1="180" x2="690" y2="180" stroke="#9bb"/>
    <polyline points="${line}" fill="none" stroke="#dc2626" stroke-width="2"/><text x="30" y="196">0 min</text><text x="620" y="196">${sim.end.toFixed(0)} min</text></svg>`;
}

$("export").onclick = async () => {
  try {
    const blob = await (await call("/api/export", post(readForm()))).blob();
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "simulation_results.xlsx";
    link.click();
  } catch (e) { $("err").textContent = e.message; }
};

// remove old results when an input changes
document.querySelector("#work .form").addEventListener("input", () => { clearInterval(timer); timer = null; $("simOut").innerHTML = ""; });
document.head.insertAdjacentHTML("beforeend",
  "<style>.words{font-size:14px;line-height:1.7}.words h4{margin:14px 0 2px;color:var(--teal);border-bottom:1px solid var(--soft)}.words ul{margin:4px 0;padding-left:20px}.hint{font-size:12px;color:#567}#chart svg text{font-size:11px}</style>");

// smaller graphs, and no empty graphs when nobody waits in the simulation
document.head.insertAdjacentHTML("beforeend", "<style>svg[viewBox^='0 0 700']{max-height:240px}</style>");
new MutationObserver(() => {
  const box = document.querySelector("#simOut .two");
  if (!box || !sim || sim.customers.some(c => c.wait > 0.005)) return;
  box.style.display = "block";
  box.innerHTML = card("No queue in this simulation", "<p>A doctor was always free when a patient arrived, so the simulated queue and waiting time are zero.</p>");
}).observe($("simOut"), { childList: true });
