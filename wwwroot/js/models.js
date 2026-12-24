// Input form, model buttons and formula results
for (const id of ["aType", "sType"])
  $(id).innerHTML = ["exponential", "constant", "uniform", "normal", "gamma"].map(x => `<option>${x}</option>`).join("");

// Each button fills the form for one model: [arrival, service, mean gap, mean service, doctors, K, rule]
const PRESETS = {
  "M/M/1": ["exponential", "exponential", 5, 4, 1, 0, "fcfs"],
  "M/M/c": ["exponential", "exponential", 5, 8, 2, 0, "fcfs"],
  "M/G/1": ["exponential", "normal", 5, 4, 1, 0, "fcfs"],
  "M/G/c": ["exponential", "normal", 5, 8, 2, 0, "fcfs"],
  "G/G/1": ["uniform", "uniform", 5, 4, 1, 0, "fcfs"],
  "G/G/c": ["uniform", "uniform", 5, 8, 2, 0, "fcfs"],
  "M/D/1": ["exponential", "constant", 5, 4, 1, 0, "fcfs"],
  "M/M/1/K": ["exponential", "exponential", 5, 4, 1, 5, "fcfs"],
  "M/M/c/K": ["exponential", "exponential", 5, 8, 2, 6, "fcfs"],
  "Priority M/M/1": ["exponential", "exponential", 5, 4, 1, 0, "np"],
  "Priority M/M/c": ["exponential", "exponential", 5, 8, 2, 0, "np"]
};
for (const [name, p] of Object.entries(PRESETS)) {
  const button = document.createElement("button");
  button.textContent = name;
  button.onclick = () => {
    ["aType", "sType", "aMean", "sMean", "servers", "capacity", "disc"].forEach((id, i) => $(id).value = p[i]);
    $("source").value = "random";
    $("go").click();
  };
  $("presets").appendChild(button);
}

function readForm() {
  const dist = p => ({ type: $(p + "Type").value, mean: +$(p + "Mean").value, sd: +$(p + "Sd").value });
  const shares = $("disc").value === "fcfs" ? [] : $("shares").value.split(",").map(Number);
  let data = [];
  if (page === "sim" && $("source").value === "excel") {
    if (!excel) throw new Error("First load a file in Data & Chi-square.");
    data = excel.rows.filter(r => r.day === $("day").value);
  }
  return { arrival: dist("a"), service: dist("s"), servers: +$("servers").value, capacity: +$("capacity").value,
    shares, discipline: $("disc").value, customers: +$("count").value, seed: +$("seed").value, data };
}

// Explains the results in everyday words: your input, what happens, why, and a suggestion
async function explain(input, m) {
  const one = v => (+v).toFixed(1);
  const percent = v => Math.round(v * 100);
  const doctors = n => n === 1 ? "1 doctor" : `${n} doctors`;

  const entered = `A patient arrives every <b>${input.arrival.mean} minutes</b> on average (${input.arrival.type}). ` +
    `One checkup takes <b>${input.service.mean} minutes</b> on average (${input.service.type}). ` +
    `There ${input.servers === 1 ? "is" : "are"} <b>${doctors(input.servers)}</b>` +
    (input.capacity ? ` and room for only <b>${input.capacity} patients</b>, including those being seen.` : " and no limit on waiting space.");

  const happens = [
    `<b>Waiting time (Wq):</b> a patient waits ${one(m.wq)} minutes on average before seeing a doctor.`,
    `<b>Total time (W):</b> a patient spends ${one(m.w)} minutes in the clinic, waiting plus checkup.`,
    `<b>Queue length (Lq):</b> on average ${one(m.lq)} patients are waiting.`,
    `<b>Patients in clinic (L):</b> on average ${one(m.l)} are inside, waiting or being seen.`,
    `<b>Utilisation (ρ):</b> each doctor is busy about ${percent(m.rho)}% of the time.`
  ];
  if (m.p0 != null) happens.push(`<b>Empty clinic (P0):</b> there is no patient at all about ${percent(m.p0)}% of the time.`);
  if (input.capacity) happens.push(`<b>Turned away:</b> about ${percent(m.blocked)} of every 100 arriving patients find the clinic full.`);
  if (m.classes.length)
    m.classes.forEach(c => happens.push(`<b>Priority ${c.priority}:</b> these patients wait ${one(c.wq)} minutes on average.`));

  let why = m.rho >= 0.85 ? "The doctors are busy almost all the time, so a few close arrivals quickly build a queue."
    : m.rho >= 0.6 ? "The doctors are fairly busy. A queue forms when patients arrive close together or a checkup runs long."
    : "The doctors have plenty of free time, so the queue stays small.";
  if (input.arrival.type !== "exponential" || input.service.type !== "exponential")
    why += " More irregular times mean more waiting; steadier times mean less.";
  if (m.classes.length) why += " Higher priority patients go first, so they wait less and the others wait longer.";
  if (!m.exact) why += " These values are estimates, because there is no exact formula for this model.";

  // what if there was one more doctor?
  let suggestion = "";
  try {
    const more = await (await call("/api/model", post({ ...input, servers: input.servers + 1 }))).json();
    suggestion = `With <b>${doctors(input.servers + 1)}</b>, the average wait would change from ${one(m.wq)} to <b>${one(more.wq)} minutes</b>, ` +
      `and each doctor would be busy ${percent(more.rho)}% of the time. ` +
      (m.wq - more.wq >= 2 ? "Adding a doctor is worth considering if the budget allows."
        : "The saving is small, so another doctor may not be worth the cost.");
  } catch (e) { suggestion = "A comparison with one more doctor is not available for this input."; }

  return card("In simple words",
    `<div class="words"><h4>What you entered</h4><p>${entered}</p>
     <h4>What happens</h4><ul>${happens.map(h => `<li>${h}</li>`).join("")}</ul>
     <h4>Why</h4><p>${why}</p>
     <h4>Suggestion for this scenario</h4><p>${suggestion}</p></div>`);
}

async function runModel() {
  const input = readForm();
  if (input.discipline === "p") throw new Error("Preemptive priority is shown in the Live Simulator.");
  const m = await (await call("/api/model", post(input))).json();
  let html = card(`Model ${m.model} ${m.exact ? "· exact formulas" : "· approximate formulas"}`,
    stats([["λ per minute", fmt(m.lambda)], ["µ per minute", fmt(m.mu)], ["Utilisation ρ", fmt(m.rho)],
      ["P0 (empty)", m.p0 == null ? "-" : fmt(m.p0)], ["Lq (waiting)", fmt(m.lq)], ["Wq (min)", fmt(m.wq)],
      ["W (min)", fmt(m.w)], ["L (in clinic)", fmt(m.l)], ...(input.capacity ? [["Turned away", fmt(m.blocked)]] : [])]));
  html += await explain(input, m);
  html += card("Step by step", `<ol class="steps">${m.steps.map(s => `<li>${s}</li>`).join("")}</ol>`);
  if (m.classes.length)
    html += card("With priority (non-preemptive)",
      table(["Priority", "Lq", "Wq (min)", "W (min)", "L"], m.classes.map(c => [c.priority, fmt(c.lq), fmt(c.wq), fmt(c.w), fmt(c.l)])) +
      bars(m.classes.map(c => "Priority " + c.priority), [{ name: "Waiting time", color: "#0f766e", values: m.classes.map(c => c.wq) }]));
  if (m.probabilities)
    html += card("Probability of n patients in the clinic",
      bars(m.probabilities.map((_, i) => i), [{ name: "Pn", color: "#2563eb", values: m.probabilities }]));
  $("modelOut").innerHTML = html;
}

$("go").onclick = async () => {
  $("err").textContent = "";
  try { await (page === "sim" ? runSimulation() : runModel()); }
  catch (e) { (page === "sim" ? $("simOut") : $("modelOut")).innerHTML = ""; $("err").textContent = e.message; }
};

// remove old results as soon as any input changes, so they never mismatch
document.querySelector("#work .form").addEventListener("input", () => {
  $("modelOut").innerHTML = "";
});
document.head.insertAdjacentHTML("beforeend",
  "<style>.words{font-size:14px;line-height:1.6}.words h4{margin:12px 0 2px;color:var(--teal)}.words ul{margin:4px 0;padding-left:20px}</style>");
