# Insights

**OpenHabits** submits recordings and shows feedback. You can configure performance messages for each metric independently of scheduled reminders.

## Performance feedback when logging

Enable **Insights** for a metric in the Config Editor. Choose whether higher or lower values are better and which kinds of feedback you want: comparisons with previous days, recent averages, raw values, or streaks. **Metrics → Metric Settings → Insight Defaults** controls the comparison dates, average span, and positive/negative performance frequency.

Probabilities control how often feedback is selected; an insight is not guaranteed on every recording. Comparisons also need suitable history. Text metrics do not support numeric performance comparisons.

**Save and Apply**, then log through a shortcut that calls **OpenHabits**. Start with a number or duration metric with several days of history if you want to test comparisons. The Sheet is the place to verify that the recording succeeded even when no comparison appears.

## Scheduled reminders

For a reminder that names a metric, checks its completion, or repeats until it is done, use [Calendar Alarms integration](calendar-alarms.md). Choose its event notes and reminder schedule to suit your routine.
