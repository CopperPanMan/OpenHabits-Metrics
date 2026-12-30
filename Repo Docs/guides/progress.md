# Progress on iPhone

The logger shows today’s points and recorded time next to timers when the synced values are current. Running time is included after it is saved. The small chart next to **Progress** uses the last seven completed days from the local dashboard cache. It appears after opening Progress for this tracking day. Opening the logger itself makes no history request.

Open **OpenHabits → Progress**. Tap **‹ Back** on a chart to return to Progress or on the dashboard to return to the logger. The dashboard shows total points and a few metrics. Tap **7D**, **14D** or **30D** to compare the last completed tracking days with the preceding period of the same length. The date range ends yesterday according to your Sheet's timezone and carryover setting. Today's unfinished day is excluded from both periods.

Tap a card to inspect a day, drag across the graph or use the arrows. Compare the number of logged days in each period. For sums and durations, the average per logged day helps distinguish a change in frequency from a change in amount. The selected date shows the daily value and its recorded points when available. **All metrics** includes metrics without a visible logger item. Use the back link to return to logging.

## Choose your dashboard

In **Config Editor → Logger Menu → Progress dashboard**, use **+ Pin a metric**, choose a metric and move it up or down. Check **Lower is better** for a metric such as distracting app time. This changes the comparison color only. The arrow always follows the actual change. **Unpin** leaves the metric available in All metrics. **Use automatic suggestions** picks up to five recently logged metrics across different chart types.

Choose **Finish and Copy for OpenHabits** and **Save and Apply** in the Sheet. On the phone, use **Sync OpenHabits** for menu changes, then open Progress for refreshed charts.

| Metric | Card and detail |
| --- | --- |
| Daily points | Sum of the points already recorded in the daily totals row |
| Duration | Total time, daily bars and average per logged day |
| Additive number | Sum of daily values and daily bars |
| Other numbers | Average over logged days and a trend line |
| Timestamp, completion or text | Days with an entry and a tappable calendar |

A blank is a gap. A logged zero counts toward averages. Missing numeric history has no comparison. The calendar counts days with a value, including an entry that did not earn points. Points reflect saved awards without rerunning current scoring rules. Text contents and timestamp values stay in the Sheet.

## Refresh and privacy

Progress reads at most 61 tracking columns to cover 60 completed days plus today. Opening the dashboard makes one authenticated read. Selecting a chart or changing the range uses the same data. A saved snapshot on this device can appear immediately while the new one loads. If refresh fails, the saved time and **Retry** remain visible. The chart cache is local to Scriptable and scoped to the connected deployment.

No history is added to lockout snapshots or alarm requests. Your existing Sheet charts still work. There is no separate entry table or migration. A daily total cannot reconstruct individual sessions.

For an existing installation, update the four [Apps Script files](corrections.md#install-and-verify) and deploy a new version at the same URL. Install the matching [OpenHabits shortcut](../shortcut-actions/OpenHabits.md) and run it once with no input.
