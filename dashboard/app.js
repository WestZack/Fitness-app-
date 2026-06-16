/* Holistic health dashboard — loads daily health data and renders it. */
(function () {
  "use strict";

  const state = { data: null, range: 30, charts: {} };
  const COLORS = {
    accent: "#ff4d6d", blue: "#4dabf7", green: "#51cf66",
    purple: "#9775fa", orange: "#ff922b", yellow: "#ffd43b", dim: "#8b98a5",
  };

  const $ = (sel) => document.querySelector(sel);

  // ---- Data loading -----------------------------------------------------
  async function loadData() {
    for (const path of ["data/health.json", "data/sample-health.json"]) {
      try {
        const res = await fetch(path, { cache: "no-store" });
        if (res.ok) return await res.json();
      } catch (e) { /* fall through (e.g. file:// fetch blocked) */ }
    }
    return null;
  }

  function handleFile(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        let data;
        if (file.name.toLowerCase().endsWith(".xml")) {
          data = window.HealthParser.parse(reader.result);
        } else {
          data = JSON.parse(reader.result);
        }
        state.data = data;
        render();
      } catch (err) {
        alert("Could not read that file: " + err.message);
      }
    };
    reader.readAsText(file);
  }

  // ---- Helpers ----------------------------------------------------------
  function sortedDays() {
    return Object.keys(state.data.daily).sort();
  }

  function rangeDays() {
    const all = sortedDays();
    if (state.range === "all") return all;
    return all.slice(-Number(state.range));
  }

  function series(field) {
    return rangeDays().map((d) => {
      const v = state.data.daily[d][field];
      return v === undefined ? null : v;
    });
  }

  function nums(field) {
    return series(field).filter((v) => v !== null && !isNaN(v));
  }

  const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const round = (v, d = 0) => (v == null ? null : Number(v.toFixed(d)));

  function latest(field) {
    const days = rangeDays();
    for (let i = days.length - 1; i >= 0; i--) {
      const v = state.data.daily[days[i]][field];
      if (v !== undefined) return v;
    }
    return null;
  }

  // Compare first half vs second half of range for a trend arrow.
  function trend(field, goodIsUp = true) {
    const vals = nums(field);
    if (vals.length < 4) return null;
    const mid = Math.floor(vals.length / 2);
    const a = avg(vals.slice(0, mid));
    const b = avg(vals.slice(mid));
    if (a === null || b === null || a === 0) return null;
    const pct = ((b - a) / Math.abs(a)) * 100;
    if (Math.abs(pct) < 2) return { dir: "flat", pct };
    const improving = goodIsUp ? pct > 0 : pct < 0;
    return { dir: improving ? "up" : "down", pct };
  }

  // ---- KPI cards --------------------------------------------------------
  function kpiCard({ label, value, unit, sub, color, trendField, goodIsUp }) {
    const t = trendField ? trend(trendField, goodIsUp) : null;
    let trendHtml = "";
    if (t) {
      const arrow = t.dir === "up" ? "▲" : t.dir === "down" ? "▼" : "■";
      trendHtml = `<span class="trend ${t.dir}">${arrow} ${Math.abs(t.pct).toFixed(0)}%</span>`;
    }
    return `<div class="kpi" style="--kpi-color:${color}">
      <div class="kpi-label">${label}</div>
      <div class="kpi-value">${value ?? "—"}${unit ? `<span class="unit">${unit}</span>` : ""}</div>
      <div class="kpi-sub">${sub || ""} ${trendHtml}</div>
    </div>`;
  }

  function renderKpis() {
    const stepsAvg = avg(nums("steps"));
    const activeAvg = avg(nums("activeEnergyKcal"));
    const exAvg = avg(nums("exerciseMinutes"));
    const sleepAvg = avg(nums("sleepHours"));
    const cards = [
      kpiCard({ label: "Avg Steps", value: stepsAvg ? round(stepsAvg).toLocaleString() : "—",
        sub: "per day", color: COLORS.blue, trendField: "steps", goodIsUp: true }),
      kpiCard({ label: "Active Energy", value: activeAvg ? round(activeAvg) : "—", unit: "kcal",
        sub: "avg/day", color: COLORS.orange, trendField: "activeEnergyKcal", goodIsUp: true }),
      kpiCard({ label: "Exercise", value: exAvg ? round(exAvg) : "—", unit: "min",
        sub: "avg/day", color: COLORS.green, trendField: "exerciseMinutes", goodIsUp: true }),
      kpiCard({ label: "Resting HR", value: round(avg(nums("restingHeartRate"))), unit: "bpm",
        sub: "avg", color: COLORS.accent, trendField: "restingHeartRate", goodIsUp: false }),
      kpiCard({ label: "HRV", value: round(avg(nums("hrvSDNN"))), unit: "ms",
        sub: "avg", color: COLORS.purple, trendField: "hrvSDNN", goodIsUp: true }),
      kpiCard({ label: "Sleep", value: sleepAvg ? round(sleepAvg, 1) : "—", unit: "hrs",
        sub: "avg/night", color: COLORS.blue, trendField: "sleepHours", goodIsUp: true }),
      kpiCard({ label: "VO₂ Max", value: round(latest("vo2Max"), 1), unit: "",
        sub: "latest", color: COLORS.green, trendField: "vo2Max", goodIsUp: true }),
      kpiCard({ label: "Weight", value: round(latest("weightKg"), 1), unit: "kg",
        sub: "latest", color: COLORS.yellow, trendField: "weightKg", goodIsUp: false }),
      kpiCard({ label: "Blood Oxygen", value: round(avg(nums("oxygenSaturation")), 1), unit: "%",
        sub: "avg", color: COLORS.blue }),
      kpiCard({ label: "Workouts", value: workoutsInRange().length, unit: "",
        sub: "in range", color: COLORS.accent }),
    ];
    $("#kpiGrid").innerHTML = cards.join("");
  }

  function workoutsInRange() {
    const days = new Set(rangeDays());
    return (state.data.workouts || []).filter((w) => days.has(w.date));
  }

  // ---- Charts -----------------------------------------------------------
  const baseOpts = {
    responsive: true, maintainAspectRatio: false,
    plugins: { legend: { labels: { color: COLORS.dim, boxWidth: 12, font: { size: 11 } } } },
    scales: {
      x: { ticks: { color: COLORS.dim, maxTicksLimit: 8, font: { size: 10 } }, grid: { color: "#222a35" } },
      y: { ticks: { color: COLORS.dim, font: { size: 10 } }, grid: { color: "#222a35" } },
    },
  };

  function makeChart(id, config) {
    if (typeof Chart === "undefined") return;
    if (state.charts[id]) state.charts[id].destroy();
    const ctx = document.getElementById(id);
    if (ctx) state.charts[id] = new Chart(ctx, config);
  }

  function labels() {
    return rangeDays().map((d) => d.slice(5)); // MM-DD
  }

  function lineSet(label, field, color, opts = {}) {
    return {
      label, data: series(field), borderColor: color,
      backgroundColor: color + "33", borderWidth: 2, pointRadius: 0,
      tension: 0.3, spanGaps: true, fill: opts.fill || false, ...opts,
    };
  }

  function renderCharts() {
    const L = labels();

    makeChart("stepsChart", {
      type: "bar",
      data: { labels: L, datasets: [{ label: "Steps", data: series("steps"),
        backgroundColor: COLORS.blue + "cc", borderRadius: 3 }] },
      options: baseOpts,
    });

    makeChart("energyChart", {
      type: "line",
      data: { labels: L, datasets: [lineSet("Active kcal", "activeEnergyKcal", COLORS.orange, { fill: true })] },
      options: baseOpts,
    });

    makeChart("exerciseChart", {
      type: "bar",
      data: { labels: L, datasets: [{ label: "Exercise min", data: series("exerciseMinutes"),
        backgroundColor: COLORS.green + "cc", borderRadius: 3 }] },
      options: baseOpts,
    });

    makeChart("hrChart", {
      type: "line",
      data: { labels: L, datasets: [
        lineSet("Resting HR", "restingHeartRate", COLORS.accent),
        lineSet("Avg HR", "heartRateAvg", COLORS.blue),
        lineSet("Walking HR", "walkingHeartRateAvg", COLORS.purple),
      ] },
      options: baseOpts,
    });

    makeChart("hrvChart", {
      type: "line",
      data: { labels: L, datasets: [lineSet("HRV (SDNN)", "hrvSDNN", COLORS.purple, { fill: true })] },
      options: baseOpts,
    });

    makeChart("vo2Chart", {
      type: "line",
      data: { labels: L, datasets: [lineSet("VO₂ Max", "vo2Max", COLORS.green)] },
      options: baseOpts,
    });

    // Sleep stacked
    const stage = (k) => rangeDays().map((d) => {
      const s = state.data.daily[d].sleepStages;
      return s ? (s[k] || 0) : null;
    });
    makeChart("sleepChart", {
      type: "bar",
      data: { labels: L, datasets: [
        { label: "Deep", data: stage("deep"), backgroundColor: COLORS.purple },
        { label: "Core", data: stage("core"), backgroundColor: COLORS.blue },
        { label: "REM", data: stage("rem"), backgroundColor: COLORS.green },
        { label: "Awake", data: stage("awake"), backgroundColor: COLORS.dim },
      ] },
      options: { ...baseOpts, scales: { x: { ...baseOpts.scales.x, stacked: true }, y: { ...baseOpts.scales.y, stacked: true } } },
    });

    makeChart("vitalsChart", {
      type: "line",
      data: { labels: L, datasets: [
        lineSet("Resp. rate", "respiratoryRate", COLORS.blue),
        { ...lineSet("Blood O₂ %", "oxygenSaturation", COLORS.green), yAxisID: "y1" },
      ] },
      options: { ...baseOpts, scales: { ...baseOpts.scales,
        y1: { position: "right", ticks: { color: COLORS.dim, font: { size: 10 } }, grid: { drawOnChartArea: false } } } },
    });

    makeChart("bodyChart", {
      type: "line",
      data: { labels: L, datasets: [
        lineSet("Weight kg", "weightKg", COLORS.yellow),
        { ...lineSet("Body fat %", "bodyFatPct", COLORS.orange), yAxisID: "y1" },
      ] },
      options: { ...baseOpts, scales: { ...baseOpts.scales,
        y1: { position: "right", ticks: { color: COLORS.dim, font: { size: 10 } }, grid: { drawOnChartArea: false } } } },
    });

    makeChart("bpChart", {
      type: "line",
      data: { labels: L, datasets: [
        lineSet("Systolic", "bloodPressureSystolic", COLORS.accent),
        lineSet("Diastolic", "bloodPressureDiastolic", COLORS.blue),
      ] },
      options: baseOpts,
    });

    // Workout mix doughnut
    const mix = {};
    workoutsInRange().forEach((w) => { mix[w.type] = (mix[w.type] || 0) + 1; });
    const mixColors = [COLORS.accent, COLORS.blue, COLORS.green, COLORS.orange, COLORS.purple, COLORS.yellow, COLORS.dim];
    makeChart("workoutMixChart", {
      type: "doughnut",
      data: { labels: Object.keys(mix), datasets: [{ data: Object.values(mix), backgroundColor: mixColors, borderWidth: 0 }] },
      options: { responsive: true, maintainAspectRatio: false,
        plugins: { legend: { position: "right", labels: { color: COLORS.dim, boxWidth: 12, font: { size: 11 } } } } },
    });
  }

  function renderTable() {
    const rows = workoutsInRange().slice().reverse().slice(0, 50).map((w) => `
      <tr>
        <td>${w.date}</td>
        <td><span class="pill">${w.type}</span></td>
        <td>${w.durationMin} min</td>
        <td>${w.distanceKm ? w.distanceKm + " km" : "—"}</td>
        <td>${w.energyKcal ? w.energyKcal + " kcal" : "—"}</td>
      </tr>`).join("");
    $("#workoutTable").querySelector("tbody").innerHTML =
      rows || `<tr><td colspan="5" class="empty">No workouts in this range.</td></tr>`;
  }

  // ---- Render orchestration --------------------------------------------
  function render() {
    if (!state.data || !state.data.daily || !Object.keys(state.data.daily).length) {
      $("#subtitle").textContent = "No data loaded. Click “Import my data” to load an export.";
      return;
    }
    const r = state.data.dateRange || {};
    const srcLabel = state.data.source === "sample"
      ? "Showing sample data — import your Apple Health export to see your own numbers."
      : "Your Apple Health data";
    $("#subtitle").textContent = `${srcLabel}  ·  ${r.start || "?"} → ${r.end || "?"}`;
    $("#footerNote").textContent =
      `${Object.keys(state.data.daily).length} days · ${(state.data.workouts || []).length} workouts · generated ${(state.data.generatedAt || "").slice(0,10)}`;
    renderKpis();
    renderCharts();
    renderTable();
  }

  // ---- Events -----------------------------------------------------------
  $("#rangeGroup").addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    state.range = btn.dataset.range === "all" ? "all" : Number(btn.dataset.range);
    $("#rangeGroup").querySelectorAll("button").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    render();
  });

  $("#fileInput").addEventListener("change", (e) => {
    if (e.target.files[0]) handleFile(e.target.files[0]);
  });

  // ---- Init -------------------------------------------------------------
  loadData().then((data) => {
    state.data = data;
    render();
  });
})();
