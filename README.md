# My Health — Holistic Dashboard

A self-contained dashboard for a broad, holistic view of your general health,
built from your **Apple Health export** (which includes the Google Health /
Health Connect data you've synced into Apple Health).

This session can't pull your phone's Health data live — there's no live
connector here. The workflow instead is: export your data once, drop it in,
and the dashboard shows everything. It ships with realistic **sample data** so
it works the moment you open it.

> Want a quick read on your health *without* this repo? See
> [`prompt.md`](prompt.md) — a copy-paste prompt for the regular Claude app
> (the one with your Apple/Google Health connector) that pulls everything and
> summarizes it. No code required.

## What it shows

- **Activity** — steps, distance, flights, active energy, exercise minutes
- **Heart & cardio** — resting / average / walking heart rate, HRV, VO₂ max
- **Sleep** — duration by stage (deep, core, REM, awake)
- **Body** — weight, BMI, body fat %
- **Vitals** — blood oxygen, respiratory rate, blood pressure
- **Workouts** — full log plus a breakdown by type
- KPI snapshot cards with 7/30/90-day averages and trend arrows
- Date-range filtering (7D / 30D / 90D / 1Y / All)

## Quick start

```bash
# 1. Generate sample data (already committed, but to regenerate):
python3 scripts/generate_sample_data.py

# 2. Serve the dashboard locally:
python3 scripts/serve.py
# then open http://localhost:8000
```

Or just open `dashboard/index.html` directly and click **Import my data**.

## Using your own data

1. On your iPhone: **Health app → tap your profile photo (top right) →
   Export All Health Data**. You'll get an `export.zip`.
2. Two ways to load it:
   - **No code:** open the dashboard, click **Import my data**, and select the
     `export.xml` (unzip the export first). Parsed right in the browser.
   - **Recommended for large files:** drop `export.zip` (or `export.xml`) into
     the `data/` folder and run:
     ```bash
     python3 scripts/parse_health_export.py
     ```
     This writes `dashboard/data/health.json`, which the dashboard loads
     automatically in place of the sample data.

The export can be large (hundreds of MB). The Python parser streams it, so it
handles big files comfortably; the in-browser import is best for typical sizes.

## Files

| Path | Purpose |
|------|---------|
| `dashboard/index.html` | The dashboard UI |
| `dashboard/app.js` | Charts, KPIs, range filtering |
| `dashboard/health-parser.js` | In-browser Apple Health XML parser |
| `dashboard/styles.css` | Styling |
| `scripts/parse_health_export.py` | Parse `export.xml`/`.zip` → `health.json` |
| `scripts/generate_sample_data.py` | Create realistic sample data |
| `scripts/serve.py` | Tiny local web server |
| `prompt.md` | Copy-paste prompt for the connected Claude app |
| `data/` | Drop your `export.zip` / `export.xml` here |

Privacy: everything runs locally. Your health data never leaves your machine —
the only committed health data is synthetic sample data.

*Not medical advice. This is for personal awareness only.*
