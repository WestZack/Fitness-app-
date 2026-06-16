#!/usr/bin/env python3
"""
Parse an Apple Health export (export.xml) into a compact JSON file that the
dashboard can read.

Apple Health (with Google Health / Health Connect synced into it) exports a
single big XML file. This script streams through it with iterparse so it works
even when the file is hundreds of megabytes, aggregates everything into daily
summaries plus a per-workout log, and writes dashboard/data/health.json.

Usage:
    python3 scripts/parse_health_export.py path/to/export.xml
    python3 scripts/parse_health_export.py path/to/export.zip   # zip is fine too
    python3 scripts/parse_health_export.py                      # auto-find in ./data

No third-party dependencies — standard library only.
"""

from __future__ import annotations

import json
import math
import os
import sys
import zipfile
from collections import defaultdict
from datetime import datetime
from xml.etree import ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT_PATH = os.path.join(ROOT, "dashboard", "data", "health.json")

# --- How each HealthKit quantity type maps onto a daily field -----------------
# (field_name, how_to_aggregate_within_a_day)
#   sum  -> add every sample for the day (steps, energy, distance...)
#   mean -> average the day's samples (resting HR, weight, HRV...)
QUANTITY_TYPES = {
    "HKQuantityTypeIdentifierStepCount": ("steps", "sum"),
    "HKQuantityTypeIdentifierDistanceWalkingRunning": ("distanceKm", "sum"),
    "HKQuantityTypeIdentifierDistanceCycling": ("cyclingKm", "sum"),
    "HKQuantityTypeIdentifierFlightsClimbed": ("flightsClimbed", "sum"),
    "HKQuantityTypeIdentifierActiveEnergyBurned": ("activeEnergyKcal", "sum"),
    "HKQuantityTypeIdentifierBasalEnergyBurned": ("basalEnergyKcal", "sum"),
    "HKQuantityTypeIdentifierAppleExerciseTime": ("exerciseMinutes", "sum"),
    "HKQuantityTypeIdentifierAppleStandTime": ("standMinutes", "sum"),
    "HKQuantityTypeIdentifierRestingHeartRate": ("restingHeartRate", "mean"),
    "HKQuantityTypeIdentifierWalkingHeartRateAverage": ("walkingHeartRateAvg", "mean"),
    "HKQuantityTypeIdentifierHeartRateVariabilitySDNN": ("hrvSDNN", "mean"),
    "HKQuantityTypeIdentifierVO2Max": ("vo2Max", "mean"),
    "HKQuantityTypeIdentifierRespiratoryRate": ("respiratoryRate", "mean"),
    "HKQuantityTypeIdentifierOxygenSaturation": ("oxygenSaturation", "mean"),
    "HKQuantityTypeIdentifierBodyMass": ("weightKg", "mean"),
    "HKQuantityTypeIdentifierBodyMassIndex": ("bmi", "mean"),
    "HKQuantityTypeIdentifierBodyFatPercentage": ("bodyFatPct", "mean"),
    "HKQuantityTypeIdentifierLeanBodyMass": ("leanBodyMassKg", "mean"),
    "HKQuantityTypeIdentifierHeight": ("heightCm", "mean"),
    "HKQuantityTypeIdentifierBloodPressureSystolic": ("bloodPressureSystolic", "mean"),
    "HKQuantityTypeIdentifierBloodPressureDiastolic": ("bloodPressureDiastolic", "mean"),
    "HKQuantityTypeIdentifierBloodGlucose": ("bloodGlucose", "mean"),
    "HKQuantityTypeIdentifierBodyTemperature": ("bodyTempC", "mean"),
    "HKQuantityTypeIdentifierDietaryEnergyConsumed": ("dietaryEnergyKcal", "sum"),
    "HKQuantityTypeIdentifierDietaryWater": ("waterLiters", "sum"),
    "HKQuantityTypeIdentifierDietaryProtein": ("proteinG", "sum"),
}

# Workout activity type -> friendly label (only common ones; others fall back to
# whatever Apple stored, cleaned up).
WORKOUT_LABELS = {
    "HKWorkoutActivityTypeRunning": "Running",
    "HKWorkoutActivityTypeWalking": "Walking",
    "HKWorkoutActivityTypeCycling": "Cycling",
    "HKWorkoutActivityTypeHiking": "Hiking",
    "HKWorkoutActivityTypeSwimming": "Swimming",
    "HKWorkoutActivityTypeYoga": "Yoga",
    "HKWorkoutActivityTypeFunctionalStrengthTraining": "Strength",
    "HKWorkoutActivityTypeTraditionalStrengthTraining": "Strength",
    "HKWorkoutActivityTypeCoreTraining": "Core",
    "HKWorkoutActivityTypeHighIntensityIntervalTraining": "HIIT",
    "HKWorkoutActivityTypeElliptical": "Elliptical",
    "HKWorkoutActivityTypeRowing": "Rowing",
    "HKWorkoutActivityTypePilates": "Pilates",
    "HKWorkoutActivityTypeDance": "Dance",
    "HKWorkoutActivityTypeStairClimbing": "Stairs",
    "HKWorkoutActivityTypeMixedCardio": "Cardio",
}


def parse_date(raw: str):
    """Apple dates look like '2026-01-15 08:30:00 -0500'. Return (datetime, day-string)."""
    if not raw:
        return None, None
    try:
        dt = datetime.strptime(raw[:19], "%Y-%m-%d %H:%M:%S")
    except ValueError:
        return None, None
    return dt, dt.strftime("%Y-%m-%d")


def to_km(value: float, unit: str) -> float:
    unit = (unit or "").lower()
    if unit in ("mi", "mile", "miles"):
        return value * 1.60934
    if unit in ("m", "meter", "meters"):
        return value / 1000.0
    return value  # already km


def to_kg(value: float, unit: str) -> float:
    unit = (unit or "").lower()
    if unit in ("lb", "lbs", "pound", "pounds"):
        return value * 0.453592
    if unit in ("st", "stone"):
        return value * 6.35029
    return value


def to_cm(value: float, unit: str) -> float:
    unit = (unit or "").lower()
    if unit in ("in", "inch", "inches"):
        return value * 2.54
    if unit in ("ft", "foot", "feet"):
        return value * 30.48
    if unit in ("m", "meter", "meters"):
        return value * 100.0
    return value


def to_kcal(value: float, unit: str) -> float:
    unit = (unit or "").lower()
    if unit in ("kj", "kilojoule", "kilojoules"):
        return value * 0.239006
    if unit in ("cal",):  # small calorie
        return value / 1000.0
    return value


class DayBucket:
    """Accumulates samples for one calendar day, then collapses to a summary."""

    __slots__ = ("sums", "means", "hr", "sleep")

    def __init__(self):
        self.sums = defaultdict(float)
        self.means = defaultdict(list)      # field -> [values]
        self.hr = []                         # raw heart-rate samples
        self.sleep = defaultdict(float)      # stage -> hours

    def summary(self):
        out = {}
        for field, total in self.sums.items():
            out[field] = round(total, 2)
        for field, values in self.means.items():
            if values:
                out[field] = round(sum(values) / len(values), 2)
        if self.hr:
            out["heartRateAvg"] = round(sum(self.hr) / len(self.hr))
            out["heartRateMin"] = round(min(self.hr))
            out["heartRateMax"] = round(max(self.hr))
        if self.sleep:
            total_sleep = sum(h for stage, h in self.sleep.items() if stage != "awake")
            out["sleepHours"] = round(total_sleep, 2)
            out["sleepStages"] = {k: round(v, 2) for k, v in self.sleep.items()}
        return out


def find_input(arg: str | None) -> str:
    if arg:
        return arg
    # Look for an export in ./data
    data_dir = os.path.join(ROOT, "data")
    for name in ("export.xml", "export.zip", "apple_health_export.zip"):
        p = os.path.join(data_dir, name)
        if os.path.exists(p):
            return p
    raise SystemExit(
        "No export file given and none found in ./data.\n"
        "Drop your Apple Health export.zip (or export.xml) into the data/ folder, "
        "or pass the path:\n"
        "    python3 scripts/parse_health_export.py /path/to/export.zip"
    )


def open_xml(path: str):
    """Return a file-like object for the XML, transparently handling a .zip."""
    if path.lower().endswith(".zip"):
        zf = zipfile.ZipFile(path)
        # Apple stores it at apple_health_export/export.xml
        member = next((n for n in zf.namelist() if n.endswith("export.xml")), None)
        if not member:
            raise SystemExit(f"No export.xml found inside {path}")
        return zf.open(member)
    return open(path, "rb")


def main():
    src = find_input(sys.argv[1] if len(sys.argv) > 1 else None)
    print(f"Reading {src} ...")

    days: dict[str, DayBucket] = defaultdict(DayBucket)
    workouts = []
    record_count = 0

    stream = open_xml(src)
    context = ET.iterparse(stream, events=("end",))
    for _, elem in context:
        tag = elem.tag

        if tag == "Record":
            record_count += 1
            rtype = elem.get("type", "")
            _, day = parse_date(elem.get("startDate") or elem.get("creationDate"))
            if day is None:
                elem.clear()
                continue

            raw_value = elem.get("value")
            unit = elem.get("unit", "")

            # Heart rate gets min/avg/max treatment.
            if rtype == "HKQuantityTypeIdentifierHeartRate":
                try:
                    days[day].hr.append(float(raw_value))
                except (TypeError, ValueError):
                    pass

            elif rtype == "HKCategoryTypeIdentifierSleepAnalysis":
                _, end_day = parse_date(elem.get("endDate"))
                sdt, _ = parse_date(elem.get("startDate"))
                edt, _ = parse_date(elem.get("endDate"))
                if sdt and edt:
                    hours = max((edt - sdt).total_seconds() / 3600.0, 0)
                    stage = (raw_value or "").replace(
                        "HKCategoryValueSleepAnalysis", ""
                    ).lower()
                    if "deep" in stage:
                        bucket = "deep"
                    elif "rem" in stage:
                        bucket = "rem"
                    elif "core" in stage or "asleepunspecified" in stage or stage == "asleep":
                        bucket = "core"
                    elif "awake" in stage:
                        bucket = "awake"
                    else:
                        bucket = "core"
                    # Attribute the night to the morning you woke up on.
                    days[end_day or day].sleep[bucket] += hours

            elif rtype == "HKCategoryTypeIdentifierMindfulSession":
                sdt, _ = parse_date(elem.get("startDate"))
                edt, _ = parse_date(elem.get("endDate"))
                if sdt and edt:
                    mins = max((edt - sdt).total_seconds() / 60.0, 0)
                    days[day].sums["mindfulMinutes"] += mins

            elif rtype in QUANTITY_TYPES:
                field, how = QUANTITY_TYPES[rtype]
                try:
                    value = float(raw_value)
                except (TypeError, ValueError):
                    elem.clear()
                    continue

                # Unit normalisation per field.
                if field in ("distanceKm", "cyclingKm"):
                    value = to_km(value, unit)
                elif field == "weightKg" or field == "leanBodyMassKg":
                    value = to_kg(value, unit)
                elif field == "heightCm":
                    value = to_cm(value, unit)
                elif field in ("activeEnergyKcal", "basalEnergyKcal", "dietaryEnergyKcal"):
                    value = to_kcal(value, unit)
                elif field == "oxygenSaturation" and value <= 1.5:
                    value *= 100.0  # fraction -> percent
                elif field == "bodyFatPct" and value <= 1.5:
                    value *= 100.0

                if how == "sum":
                    days[day].sums[field] += value
                else:
                    days[day].means[field].append(value)

            elem.clear()

        elif tag == "Workout":
            _, day = parse_date(elem.get("startDate"))
            atype = elem.get("workoutActivityType", "")
            label = WORKOUT_LABELS.get(
                atype, atype.replace("HKWorkoutActivityType", "") or "Workout"
            )
            duration = float(elem.get("duration") or 0)
            if (elem.get("durationUnit") or "min").lower() in ("s", "sec", "second", "seconds"):
                duration /= 60.0

            dist = elem.get("totalDistance")
            dist_km = to_km(float(dist), elem.get("totalDistanceUnit", "km")) if dist else None
            energy = elem.get("totalEnergyBurned")
            energy_kcal = to_kcal(float(energy), elem.get("totalEnergyBurnedUnit", "kcal")) if energy else None

            workouts.append({
                "date": day,
                "type": label,
                "durationMin": round(duration, 1),
                "distanceKm": round(dist_km, 2) if dist_km else None,
                "energyKcal": round(energy_kcal) if energy_kcal else None,
            })
            elem.clear()

    stream.close()

    daily = {day: bucket.summary() for day, bucket in sorted(days.items())}
    # Drop any empty days.
    daily = {d: s for d, s in daily.items() if s}
    workouts.sort(key=lambda w: w["date"] or "")

    all_days = sorted(daily.keys())
    payload = {
        "generatedAt": datetime.now().isoformat(timespec="seconds"),
        "source": "apple_health_export",
        "dateRange": {
            "start": all_days[0] if all_days else None,
            "end": all_days[-1] if all_days else None,
        },
        "daily": daily,
        "workouts": workouts,
    }

    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    with open(OUT_PATH, "w") as f:
        json.dump(payload, f, separators=(",", ":"))

    print(f"Parsed {record_count:,} records and {len(workouts):,} workouts "
          f"across {len(daily):,} days.")
    print(f"Wrote {OUT_PATH}")
    print("Open the dashboard to see your data: python3 scripts/serve.py")


if __name__ == "__main__":
    main()
