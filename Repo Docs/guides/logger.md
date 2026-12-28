# One menu for everyday logging

Run **OpenHabits** on your iPhone. Select a one-tap log, complete a check-in, toggle a timer or launch a custom shortcut. **Sync OpenHabits** and **Settings** are always available.

## Enable the menu

1. Complete [setup](../setup.md). For a previous logger installation, update [SetupV2.gs](../../SetupV2.gs) and [SetupV2Launcher.html](../../SetupV2Launcher.html) in your Sheet's bound Apps Script project. Deploy a new version of the existing web app. Installations from before the logger also need [Main.gs](../../Main.gs). Use the matching editor. For local testing open `docs/index.html` alongside its CSS and JavaScript files.
2. In your Sheet, use **Copy Current Configuration**, then **Open Config Editor → Load Copied Configuration**. Under **2. Edit Config → Logger Menu**, choose **Enable logger menu** if needed. This creates one item per existing metric in configuration order.
3. Choose **Finish and Copy for OpenHabits**. Paste in the Sheet panel and choose **Save and Apply**. On the iPhone, choose **Sync OpenHabits**. If you just synced, wait 15 seconds before requesting another snapshot.

## Configure your menu

- Drag to reorder, or use the arrows. **Move to bottom when completed** is checked by default for new eligible entries. A group uses its first metric. Both groups keep the order you chose. Timers, additive metrics and custom shortcuts stay in the main list. Stale snapshots never demote items.
- **Hide** moves an entry to **Hidden items** in the editor. Choose **Show** to restore it. A hidden entry still works from a QR code or custom shortcut. The Metrics tab can show or hide a standalone entry without affecting groups.
- **+ Add menu item** creates one card. Pick the metric or choose **Run a shortcut**. Selecting a single duration defaults to a timer. Choose **Enter a duration** for manual input, fixed values or a group.
- A **Menu Item ID** is generated automatically. Find it in the card's **Advanced** section. Hiding, renaming and moving preserve the ID. Deleting the menu item keeps the metric and history but breaks links to that item. Changing its ID or switching between a timer, log and shortcut also requires updating launchers.
- To set up QR codes, NFC and other automations, see [quick launchers](launchers.md). Hidden timers with pending time must be shown again to review that time.

### Group example

Open **Floss** in Logger Menu. Keep its timestamp first. Choose **Add another metric** for each rating and note. Set **Input prompt** for a rating to “How was today, from 1 to 10?” Another check-in can ask for the same metric in different words. Use **Remove metric** to take a field out of a group.

**Cancel** discards the draft. **Save** sends every answer together once. Timestamps and deadlines apply when the server processes the batch. OpenHabits vibrates on a one-tap menu submission or Save, then handles the response. The logger requests dismissal automatically. iOS may bring Scriptable forward for the acknowledgment. Allow notifications for warnings. Check the Sheet before retrying a partial or uncertain result.

### Timers

Use an additive duration for accumulating multiple sessions. Timer items for the same duration reference the same logger timer. Different durations run independently. The logger keeps its own `loggerTimers.json` beside the lockout cache. Existing timers continue using `timerStates.json`. Start and stop through the same interface. Timing the same activity in both can double-count it. Use **Run Shortcut** to put an existing timer with custom actions on this menu.

An optional **On start** or **On stop** shortcut receives JSON text about the current interval only. For example, a stop passes the following data.

```json
{"metricID":"work_time","displayName":"Work","action":"stop","startTime":"2026-12-21T14:00:00.000Z","endTime":"2026-12-21T16:30:00.000Z","elapsedSeconds":9000}
```

Start has a null end time and zero elapsed seconds. Stopping saves pending time locally before calling hooks or recording. If the response is uncertain, **Review** the pending time against the Sheet. Submit the time only if it is missing. Confirm time already recorded to remove just that amount from the pending balance. Avoid simultaneous operations on the same timer across devices.

### Custom shortcuts

Choose **Run a shortcut** and enter the exact installed name and optional text input. For example, a Weight shortcut can ask for the measurement, save it to Health and pass a [metric array](build-your-own-shortcuts.md) to OpenHabits. Avoid loops back to the same item.

## Configuration example

```json
{
  "loggerMenu": {
    "version": 1,
    "items": [
      {"id":"night","action":"log","completedLast":true,"fields":[{"metricID":"floss"},{"metricID":"rating","prompt":"Rate today from 1 to 10"}]},
      {"id":"water","hidden":true,"action":"log","fields":[{"metricID":"glass_of_water","value":1}]},
      {"id":"work","action":"timer","metricID":"time_working"},
      {"id":"weight","action":"shortcut","shortcut":"Log Weight"}
    ]
  }
}
```

A configuration without `loggerMenu` retains its previous snapshot shape. Existing items without a per-item flag inherit the old menu setting. Older metric-level prompts remain a fallback. Direct logging works without a menu.
