# Holistic Health Prompt

Copy everything between the lines and paste it into the regular Claude app
(the one connected to your Apple Health / Google Health / Health Connect data).
This coding session can't reach that data — the consumer app with the health
connector can.

---

You have access to my connected health data (Apple Health / Google Health / Health Connect). Pull everything available and build me one comprehensive, holistic baseline of my general health. Don't ask me clarifying questions first — pull what's there, then tell me what was missing.

**Time windows:** For every metric, give the most recent value, the 7-day average, the 30-day average, the 90-day average, and the 12-month direction (improving / stable / declining). Note my personal min and max where it's meaningful.

**Cover every category you can find data for:**

1. **Activity & Movement** — daily steps, walking/running distance, cycling distance, flights climbed, active energy (kcal), resting/basal energy, exercise minutes, stand hours, and how often I hit my move goal.
2. **Workouts** — list each workout with date, type, duration, distance, calories, and average/max heart rate. Then summarize: workouts per week, total time, and a breakdown by workout type.
3. **Heart & Cardio** — resting heart rate, average and walking heart rate, heart rate range during exercise, heart rate variability (HRV / SDNN), VO₂ max / cardio fitness, and any high/low/irregular heart-rate notifications.
4. **Sleep & Recovery** — total sleep per night, time in each stage (deep, core/light, REM, awake), how consistent my sleep schedule is, and the recent trend.
5. **Body Measurements** — weight, BMI, body fat %, lean body mass, height, waist if present.
6. **Vitals** — blood oxygen (SpO₂), respiratory rate, body temperature, blood pressure (systolic/diastolic), blood glucose if present.
7. **Nutrition & Hydration** — calories consumed, water, protein/macros, caffeine — whatever is logged.
8. **Mindfulness & Stress** — mindful minutes, plus any stress or mood logs.
9. **Anything else present** — cycle tracking, ECG, audio/headphone exposure, walking steadiness, environmental data, etc.

**Format the answer as a holistic health snapshot:**
- Open with a one-paragraph plain-language summary of how I'm doing overall right now.
- Then a dashboard table of the key indicators: each row showing current value, 30-day average, and a trend arrow (▲ / ▼ / ■).
- A short section per category above with my actual numbers and what they mean for me.
- **What stands out** — call out what's notably good and what's worth keeping an eye on. State clearly that you're not a doctor and this isn't medical advice; flag anything worth raising with one.
- **Data gaps** — list any categories with no data so I know what to start tracking.
- Use my real numbers (not generic textbook ranges), convert to the units I use, and keep it skimmable with headers and bullets.

If some data can't be accessed, tell me exactly which connection or permission is missing and how to turn it on — then give me the fullest picture you can from what is available.

---

## Tips
- Paste it where the **health connector is enabled** (consumer Claude app with Apple Health / Health Connect linked).
- If it can't see your data, the connector isn't linked on that surface — enable the health connection in settings, then paste again.
- Trim categories you don't track, or add a line like "focus most on sleep and cardio" to weight it.
