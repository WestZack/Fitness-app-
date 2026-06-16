#!/usr/bin/env python3
"""
Generate a year of realistic-looking sample health data so the dashboard works
out of the box before you import your real Apple Health export.

Writes dashboard/data/sample-health.json. The dashboard loads your real
health.json if it exists and falls back to this sample file otherwise.

Standard library only.
"""

from __future__ import annotations

import json
import math
import os
import random
from datetime import date, datetime, timedelta

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT_PATH = os.path.join(ROOT, "dashboard", "data", "sample-health.json")

random.seed(42)

WORKOUT_TYPES = ["Running", "Strength", "Cycling", "Walking", "HIIT", "Yoga"]


def clamp(v, lo, hi):
    return max(lo, min(hi, v))


def main():
    end = date.today()
    start = end - timedelta(days=364)

    daily = {}
    workouts = []

    # Slow-moving baselines that drift over the year.
    weight = 78.0
    resting_hr_base = 60.0
    vo2 = 39.0

    day = start
    i = 0
    while day <= end:
        i += 1
        dow = day.weekday()  # 0 = Monday
        is_weekend = dow >= 5
        # Seasonal + weekly rhythm for activity.
        season = math.sin((i / 365.0) * 2 * math.pi)

        # Gentle fitness improvement over the year.
        weight = clamp(weight - 0.006 + random.uniform(-0.15, 0.15), 72, 80)
        resting_hr_base = clamp(resting_hr_base - 0.004 + random.uniform(-0.3, 0.3), 52, 64)
        vo2 = clamp(vo2 + 0.004 + random.uniform(-0.1, 0.1), 38, 46)

        base_steps = 7800 + season * 1200 + (1500 if not is_weekend else -500)
        steps = int(clamp(base_steps + random.uniform(-2500, 3500), 1500, 21000))
        distance = round(steps / 1320.0 + random.uniform(-0.3, 0.3), 2)  # ~km
        flights = int(clamp(random.gauss(11, 5), 0, 35))

        active_energy = int(clamp(steps * 0.045 + random.uniform(-80, 160), 120, 1100))
        basal_energy = int(clamp(random.gauss(1650, 60), 1450, 1850))
        exercise_minutes = int(clamp(active_energy / 11 + random.uniform(-8, 12), 0, 110))
        stand_minutes = int(clamp(random.gauss(11, 2), 4, 14) * 60 / 60 * 12)  # ~stand hours*?

        resting_hr = round(clamp(resting_hr_base + random.uniform(-2, 2), 48, 70))
        walking_hr = round(clamp(resting_hr + random.uniform(35, 55), 90, 130))
        hr_avg = round(clamp(resting_hr + 14 + random.uniform(-4, 8), 60, 95))
        hr_min = round(clamp(resting_hr - random.uniform(2, 6), 44, 60))
        hr_max = round(clamp(120 + random.uniform(0, 55), 120, 185))
        hrv = round(clamp(random.gauss(52, 10), 22, 90))

        respiratory = round(clamp(random.gauss(15, 1.2), 11, 19), 1)
        spo2 = round(clamp(random.gauss(97.5, 0.8), 94, 100), 1)

        bmi = round(weight / (1.79 ** 2), 1)
        body_fat = round(clamp(18 + (weight - 75) * 0.6 + random.uniform(-1, 1), 12, 26), 1)

        # Sleep: most nights logged, occasional gap.
        record = {
            "steps": steps,
            "distanceKm": distance,
            "flightsClimbed": flights,
            "activeEnergyKcal": active_energy,
            "basalEnergyKcal": basal_energy,
            "exerciseMinutes": exercise_minutes,
            "standMinutes": stand_minutes,
            "restingHeartRate": resting_hr,
            "walkingHeartRateAvg": walking_hr,
            "heartRateAvg": hr_avg,
            "heartRateMin": hr_min,
            "heartRateMax": hr_max,
            "hrvSDNN": hrv,
            "vo2Max": round(vo2, 1),
            "respiratoryRate": respiratory,
            "oxygenSaturation": spo2,
            "weightKg": round(weight, 1),
            "bmi": bmi,
            "bodyFatPct": body_fat,
        }

        if random.random() > 0.06:
            total_sleep = clamp(random.gauss(7.3, 0.8), 4.5, 9.5)
            deep = round(total_sleep * random.uniform(0.13, 0.20), 2)
            rem = round(total_sleep * random.uniform(0.18, 0.26), 2)
            awake = round(random.uniform(0.1, 0.5), 2)
            core = round(total_sleep - deep - rem, 2)
            record["sleepHours"] = round(total_sleep, 2)
            record["sleepStages"] = {"deep": deep, "core": core, "rem": rem, "awake": awake}

        if random.random() < 0.15:
            record["mindfulMinutes"] = int(clamp(random.gauss(12, 5), 3, 30))

        if i % 14 == 0:  # log blood pressure roughly biweekly
            record["bloodPressureSystolic"] = round(clamp(random.gauss(118, 6), 102, 138))
            record["bloodPressureDiastolic"] = round(clamp(random.gauss(76, 5), 62, 90))

        daily[day.isoformat()] = record

        # Workouts: ~4 per week, clustered on certain days.
        workout_today = (
            (dow in (0, 2, 4) and random.random() < 0.8)
            or (is_weekend and random.random() < 0.6)
        )
        if workout_today:
            wtype = random.choice(WORKOUT_TYPES)
            dur = round(clamp(random.gauss(42, 14), 18, 95), 1)
            if wtype in ("Running", "Cycling", "Walking"):
                dist = round(dur / 60 * random.uniform(6, 14), 2)
            else:
                dist = None
            energy = round(dur * random.uniform(7, 12))
            workouts.append({
                "date": day.isoformat(),
                "type": wtype,
                "durationMin": dur,
                "distanceKm": dist,
                "energyKcal": energy,
            })

        day += timedelta(days=1)

    payload = {
        "generatedAt": datetime.now().isoformat(timespec="seconds"),
        "source": "sample",
        "dateRange": {"start": start.isoformat(), "end": end.isoformat()},
        "daily": daily,
        "workouts": workouts,
    }

    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    with open(OUT_PATH, "w") as f:
        json.dump(payload, f, separators=(",", ":"))

    print(f"Wrote {len(daily)} days and {len(workouts)} workouts to {OUT_PATH}")


if __name__ == "__main__":
    main()
