/*
 * In-browser parser for Apple Health export.xml.
 * Produces the same shape the Python parser writes, so the dashboard can load
 * either one. Uses a regex sweep instead of DOMParser so it stays memory-light
 * on large exports. For very large files (hundreds of MB) prefer the Python
 * script, but this handles typical exports fine on desktop.
 */
(function (global) {
  "use strict";

  const QUANTITY_TYPES = {
    StepCount: ["steps", "sum"],
    DistanceWalkingRunning: ["distanceKm", "sum"],
    DistanceCycling: ["cyclingKm", "sum"],
    FlightsClimbed: ["flightsClimbed", "sum"],
    ActiveEnergyBurned: ["activeEnergyKcal", "sum"],
    BasalEnergyBurned: ["basalEnergyKcal", "sum"],
    AppleExerciseTime: ["exerciseMinutes", "sum"],
    AppleStandTime: ["standMinutes", "sum"],
    RestingHeartRate: ["restingHeartRate", "mean"],
    WalkingHeartRateAverage: ["walkingHeartRateAvg", "mean"],
    HeartRateVariabilitySDNN: ["hrvSDNN", "mean"],
    VO2Max: ["vo2Max", "mean"],
    RespiratoryRate: ["respiratoryRate", "mean"],
    OxygenSaturation: ["oxygenSaturation", "mean"],
    BodyMass: ["weightKg", "mean"],
    BodyMassIndex: ["bmi", "mean"],
    BodyFatPercentage: ["bodyFatPct", "mean"],
    Height: ["heightCm", "mean"],
    BloodPressureSystolic: ["bloodPressureSystolic", "mean"],
    BloodPressureDiastolic: ["bloodPressureDiastolic", "mean"],
  };

  const WORKOUT_LABELS = {
    Running: "Running", Walking: "Walking", Cycling: "Cycling", Hiking: "Hiking",
    Swimming: "Swimming", Yoga: "Yoga", FunctionalStrengthTraining: "Strength",
    TraditionalStrengthTraining: "Strength", CoreTraining: "Core",
    HighIntensityIntervalTraining: "HIIT", Elliptical: "Elliptical",
    Rowing: "Rowing", Pilates: "Pilates", Dance: "Dance", MixedCardio: "Cardio",
  };

  function attr(tagText, name) {
    const m = tagText.match(new RegExp(name + '="([^"]*)"'));
    return m ? m[1] : null;
  }

  function dayOf(dateStr) {
    return dateStr ? dateStr.slice(0, 10) : null;
  }

  function toKm(v, unit) {
    unit = (unit || "").toLowerCase();
    if (unit.startsWith("mi")) return v * 1.60934;
    if (unit === "m") return v / 1000;
    return v;
  }
  function toKg(v, unit) {
    unit = (unit || "").toLowerCase();
    if (unit.startsWith("lb")) return v * 0.453592;
    return v;
  }
  function toKcal(v, unit) {
    unit = (unit || "").toLowerCase();
    if (unit.startsWith("kj")) return v * 0.239006;
    return v;
  }

  function parse(xmlText) {
    const days = {};
    const workouts = [];

    function bucket(day) {
      if (!days[day]) days[day] = { sums: {}, means: {}, hr: [], sleep: {} };
      return days[day];
    }

    // Records
    const recordRe = /<Record\b([^>]*?)\/?>/g;
    let m;
    while ((m = recordRe.exec(xmlText)) !== null) {
      const t = m[1];
      const rtypeFull = attr(t, "type") || "";
      const rtype = rtypeFull.replace("HKQuantityTypeIdentifier", "").replace("HKCategoryTypeIdentifier", "");
      const start = attr(t, "startDate");
      const day = dayOf(start);
      if (!day) continue;
      const rawVal = attr(t, "value");
      const unit = attr(t, "unit") || "";

      if (rtype === "HeartRate") {
        const v = parseFloat(rawVal);
        if (!isNaN(v)) bucket(day).hr.push(v);
      } else if (rtype === "SleepAnalysis") {
        const end = attr(t, "endDate");
        const s = new Date(start.replace(" ", "T"));
        const e = new Date(end.replace(" ", "T"));
        const hrs = Math.max((e - s) / 3.6e6, 0);
        const stage = (rawVal || "").toLowerCase();
        let key = "core";
        if (stage.includes("deep")) key = "deep";
        else if (stage.includes("rem")) key = "rem";
        else if (stage.includes("awake")) key = "awake";
        const b = bucket(dayOf(end) || day).sleep;
        b[key] = (b[key] || 0) + hrs;
      } else if (rtype === "MindfulSession") {
        const end = attr(t, "endDate");
        const s = new Date(start.replace(" ", "T"));
        const e = new Date(end.replace(" ", "T"));
        const mins = Math.max((e - s) / 6e4, 0);
        const b = bucket(day).sums;
        b.mindfulMinutes = (b.mindfulMinutes || 0) + mins;
      } else if (QUANTITY_TYPES[rtype]) {
        let v = parseFloat(rawVal);
        if (isNaN(v)) continue;
        const [field, how] = QUANTITY_TYPES[rtype];
        if (field === "distanceKm" || field === "cyclingKm") v = toKm(v, unit);
        else if (field === "weightKg") v = toKg(v, unit);
        else if (field.endsWith("Kcal")) v = toKcal(v, unit);
        else if (field === "oxygenSaturation" && v <= 1.5) v *= 100;
        else if (field === "bodyFatPct" && v <= 1.5) v *= 100;
        if (how === "sum") {
          const b = bucket(day).sums;
          b[field] = (b[field] || 0) + v;
        } else {
          const b = bucket(day).means;
          (b[field] = b[field] || []).push(v);
        }
      }
    }

    // Workouts
    const workoutRe = /<Workout\b([^>]*?)>/g;
    while ((m = workoutRe.exec(xmlText)) !== null) {
      const t = m[1];
      const day = dayOf(attr(t, "startDate"));
      const atypeRaw = (attr(t, "workoutActivityType") || "").replace("HKWorkoutActivityType", "");
      const label = WORKOUT_LABELS[atypeRaw] || atypeRaw || "Workout";
      let dur = parseFloat(attr(t, "duration") || "0");
      const durUnit = (attr(t, "durationUnit") || "min").toLowerCase();
      if (durUnit.startsWith("s")) dur /= 60;
      const dist = attr(t, "totalDistance");
      const distKm = dist ? toKm(parseFloat(dist), attr(t, "totalDistanceUnit") || "km") : null;
      const energy = attr(t, "totalEnergyBurned");
      const energyKcal = energy ? toKcal(parseFloat(energy), attr(t, "totalEnergyBurnedUnit") || "kcal") : null;
      workouts.push({
        date: day,
        type: label,
        durationMin: Math.round(dur * 10) / 10,
        distanceKm: distKm ? Math.round(distKm * 100) / 100 : null,
        energyKcal: energyKcal ? Math.round(energyKcal) : null,
      });
    }

    // Collapse buckets to daily summaries
    const daily = {};
    Object.keys(days).sort().forEach((day) => {
      const b = days[day];
      const out = {};
      for (const f in b.sums) out[f] = Math.round(b.sums[f] * 100) / 100;
      for (const f in b.means) {
        const arr = b.means[f];
        out[f] = Math.round((arr.reduce((a, c) => a + c, 0) / arr.length) * 100) / 100;
      }
      if (b.hr.length) {
        out.heartRateAvg = Math.round(b.hr.reduce((a, c) => a + c, 0) / b.hr.length);
        out.heartRateMin = Math.round(Math.min(...b.hr));
        out.heartRateMax = Math.round(Math.max(...b.hr));
      }
      const sleepKeys = Object.keys(b.sleep);
      if (sleepKeys.length) {
        const total = sleepKeys.filter((k) => k !== "awake").reduce((a, k) => a + b.sleep[k], 0);
        out.sleepHours = Math.round(total * 100) / 100;
        out.sleepStages = {};
        sleepKeys.forEach((k) => (out.sleepStages[k] = Math.round(b.sleep[k] * 100) / 100));
      }
      if (Object.keys(out).length) daily[day] = out;
    });

    workouts.sort((a, b) => (a.date || "").localeCompare(b.date || ""));
    const allDays = Object.keys(daily).sort();
    return {
      generatedAt: new Date().toISOString(),
      source: "apple_health_export",
      dateRange: { start: allDays[0] || null, end: allDays[allDays.length - 1] || null },
      daily,
      workouts,
    };
  }

  global.HealthParser = { parse };
})(window);
