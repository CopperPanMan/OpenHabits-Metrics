# Log retroactively or correct a recording

Use this when a habit happened earlier, an entry was wrong or a daily value should be cleared. You can go back to the first tracking date. A missing day inside that history is inserted in date order when you confirm.

## On iPhone

1. Run **OpenHabits → Log Retroactively**. Choose **Earlier today**, **Yesterday** or another date. Use the timezone shown on screen.
2. Select a menu item or individual metric. A group lets you review all its values together. Hidden items remain available. For a timer, enter the elapsed duration. This leaves running timers and pending intervals untouched.
3. Choose an operation and enter the values. For timestamps, enter when the activity actually happened. Enter the actual calendar date for any group containing a timestamp. With a 5 a.m. cutoff, Tuesday at 1 a.m. counts toward Monday for the entire group. The preview shows both dates. For daily totals and erasures choose the tracking day directly. If a group includes a missed deadline, the preview explains which metric blocked it and saves nothing. To record the actual time on its own, select the timestamp under **All metrics**.
4. **Preview changes**. Review the old and new values, current streaks and the point adjustments for the selected day and later days. **Confirm correction** saves the entire group. **‹ Back** restores the form with your entries and requires another preview. **Cancel** returns to the logger. The system close button exits. All three leave your Sheet unchanged.

| Change | Effect |
| --- | --- |
| Log using recording rules | Uses the metric's current recording rule. Adds to an additive value, replaces an overwrite value or protects an existing first value. |
| Overwrite | Replaces the daily value, including an existing first value. Enter the desired total for an additive metric. |
| Erase | Clears the entire daily value of each selected metric. Choose an individual metric to keep the rest of a group. |

## In Google Sheets

Select a metric cell under a date in the tracking tab, then choose **OpenHabits → Correct Recording**. The dialog looks up the metric and day. Preview and confirm as on the phone. Choose **Sync OpenHabits** on your devices afterward. Editing a cell directly still bypasses scoring.

For **Earlier today** on iPhone, OpenHabits can also clear a matching task alarm. It checks the edited metrics against a fresh snapshot and forwards only confirmed completions for the current tracking day. Older days, removals, previews and Sheet-only edits leave alarms alone. If refresh fails, the saved edit still counts. Check the Sheet before trying again.

## How recalculation works

The current streak counts completed scheduled days. While today's tracking window is open, an unfinished day keeps yesterday’s streak active without adding a day or writing a zero. After carryover ends, a missed scheduled day breaks the run. An unscheduled day preserves it.

The preview uses **your current configuration**. It recalculates each selected metric's scheduled streak and awards from the chosen date through the last tracking column. It applies only the differences from the stored metric points to daily totals and carries those adjustments into later cumulative totals. Earlier history, other metrics and unrelated adjustments stay in place.

OpenHabits stores one value per metric per tracking day. An additive duration is scored from the rounded daily total because the individual intervals are unavailable. A correction cannot undo a single addition automatically. Correct the total instead. Historical edits do not replay Notion writes, Calendar Alarm cleanup, timer actions or other automations.

If an older cutoff puts two columns on the same tracking day, an edit after that overlap counts the earlier day only once for streaks. A correction that would write into or across an overlap stops for review.

The preview expires after five minutes. Changes to the configuration or relevant cells require a fresh preview. A missing row, ambiguous time, formula in a write destination or invalid input stops the correction. If a save is interrupted, check the Sheet before retrying. Apps Script attempts to reverse partial writes. Use Sheet version history if it reports incomplete recovery.

## Install and verify

1. In the bound Apps Script project, update [Main.gs](../../Main.gs) and [SetupV2.gs](../../SetupV2.gs). Add [RecordingCorrections.gs](../../RecordingCorrections.gs) as a script and [CorrectRecording.html](../../CorrectRecording.html) as HTML. Save, reload the Sheet and deploy a new version of the existing web app.
2. Rebuild [OpenHabits](../shortcut-actions/OpenHabits.md#foreground-and-historical-recordings) to include the updated Runtime and Logger. Run it without input once and choose **Sync OpenHabits**. The phone requires a configured Logger Menu.
3. On a private test Sheet, try a missed timestamp between two completed days. Cancel first, then repeat and confirm. Compare the selected day's points, next scheduled multiplier and cumulative total. Correct an additive duration and remove a test entry. Confirm an unrelated metric and an active timer stay unchanged. A test shortcut shares the connected Sheet.
