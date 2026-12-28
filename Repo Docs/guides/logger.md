# One menu for everyday logging

The optional **OpenHabits** shortcut opens a local menu in Scriptable. Keep your existing one-tap loggers, timer shortcuts, printed codes, lockouts and automations. You can use both side by side. The new launcher opens apps in the foreground and needs an unlocked phone.

## Enable the menu

1. For a deployment from before the logger feature, back up your customizations and update [Main.gs](../../Main.gs) and [SetupV2.gs](../../SetupV2.gs) together. Update the existing web app deployment to a new version so its ID stays the same. The optional menu needs the corresponding Config Editor version. If testing an unmerged branch, open its `docs/index.html` with the adjacent JS and CSS files, or use a local web server. The published editor and starter Sheet may still use the older code.
2. In the Sheet, copy your current configuration. Load it into the editor, then choose **2. Edit Config → Logger Menu → Enable logger menu**. The **Set up logger menu** button under **4. QR Code Generator** takes you to the same tab. Enabling creates one item per configured metric in configuration order. Durations become timers. Select **Add logger** for manual duration entry.
3. Adjust the list, then choose **Finish and Copy for OpenHabits**. Paste into the Sheet panel and choose **Save and Apply**.
4. Set up **Insights**, **Update Lockout Cache**, Scriptable and the [four-action OpenHabits shortcut](../shortcut-actions/OpenHabits.md). Run **Update Lockout Cache** once on each phone. After later configuration changes choose **Sync OpenHabits** from the menu, then reopen it. This runs the same shortcut. Keep its installed name so Insights and existing automations can find it. Adding new metrics needs no edits to the shortcut.

Don't see a menu after sync? Check for a current deployment, a saved menu and the exact shortcut names above. Wait at least 15 seconds between refreshes. In Scriptable settings, verify a bookmark named **Shortcuts** pointing to the **Shortcuts** folder in iCloud Drive. Confirm that the snapshot is downloaded under `Shortcuts/OpenHabits/OpenHabits Metrics/lockoutCache.json`.

## Configure your menu

- **Metrics** owns display names, input types, recording rules, schedules, points and optional prompts. Once the menu is enabled, new metrics appear automatically. Turn off **Add to logger menu** for an automation-only measurement or a field used only in groups. This removes its standalone entries. Groups can still refer to it.
- **Logger Menu** sets the order on your phone. Each entry has a stable **Menu Item ID** that identifies the whole entry, even when it logs several metrics. Keep that ID to reuse existing QR codes and automations. Use the drag handle or arrows to move items. Enter an optional label or let it follow the primary metric. Multiple items can reference the same metric. Removing a menu entry leaves every measurement and Sheet row intact.
- **Move completed items to the bottom** defaults to off. When enabled, both parts retain configuration order. A group uses the first metric's completion. Nonempty values, including zero, can count as complete. Timers, additive primary metrics and standalone shortcuts stay in the main list. Running timers show Stop. Completed items remain selectable. Stale or missing status disables completion indicators and grouping.
- **Sync OpenHabits** and **Settings** stay at the bottom. Settings opens the existing Insights configuration. The menu reads cached information. Saves still require connectivity.

### Group example

Open **Floss** in Logger Menu. Keep the timestamp as the primary metric. Add your ratings and a text metric in order with **Add another metric**. Use the Metrics tab to enter prompts such as “Stress (1–10)”. A prompt describes the scale. It does not impose numeric bounds. Choose a fixed value where useful. Completions automatically supply 1 and timestamps need no input.

You can [add vibration when logging](../shortcut-actions/OpenHabits.md#optional-vibration-when-logging) using **OpenHabits Tap**. A one-tap entry vibrates on selection. A form stays in Scriptable until you choose **Save**. The vibration indicates that submission has started. Wait for the recording result before assuming the Sheet has changed.

A single form collects all requested values. **Cancel** discards the draft. **Save** sends all entries together once. The server determines timestamps and deadlines when processing the submission. Each metric retains its rules.

The menu clears on a one-tap action or Save. The logger requests dismissal automatically when the action finishes. Allow notifications from Scriptable for warnings, timer updates and sync results. If only some entries succeed or a confirmation is missing, check the Sheet and correct just the affected entries.

### Timers

Use an additive duration for accumulating multiple sessions. Timer items for the same duration reference the same logger timer. Different durations run independently. The logger keeps its own `loggerTimers.json` beside the lockout cache. Existing timers continue using `timerStates.json`. Start and stop through the same interface. Timing the same activity in both can double-count it. Use **Run Shortcut** to put an existing timer with custom actions on this menu.

An optional **On start** or **On stop** shortcut receives JSON text about the current interval only. For example, a stop passes the following data.

```json
{"metricID":"work_time","displayName":"Work","action":"stop","startTime":"2026-12-21T14:00:00.000Z","endTime":"2026-12-21T16:30:00.000Z","elapsedSeconds":9000}
```

Start has a null end time and zero elapsed seconds. Stopping saves pending time locally before calling hooks or recording. If the response is uncertain, **Review** the pending time against the Sheet. Submit the time only if it is missing. Confirm time already recorded to remove just that amount from the pending balance. Avoid simultaneous operations on the same timer across devices.

### Custom actions

**Run Shortcut** takes an installed shortcut name and optional input text. A Weight shortcut can ask for the measurement, write to Apple Health and send the metric to Insights. The launcher performs no second submission. Only configure shortcuts and hooks you trust. Avoid loops back into OpenHabits.

## Compatibility and removal

A configuration without `loggerMenu` keeps the existing snapshot format. Version 1 uses an ordered `items` array, optional `completedLast`, and optional `loggerPrompt` on each metric. The first entry in a log item's `fields` determines completion. The server builds the phone's metric list from the applied settings. The editor and server both validate references before saving.

```json
{
  "loggerMenu": {
    "version": 1,
    "completedLast": false,
    "items": [
      {"id":"glass","action":"log","fields":[{"metricID":"glass_of_water","value":1},{"metricID":"last_drank"}]},
      {"id":"work","action":"timer","metricID":"time_working"},
      {"id":"weight","action":"shortcut","shortcut":"Log Weight"}
    ]
  }
}
```

The optional local file `OpenHabits Logger Preview.json` in Scriptable's documents folder can supply a projected menu for pre-deployment testing. Only use a trusted local file with the matching metric IDs. It contains the version, items, completedLast and metrics from the projection. A synced menu takes precedence, including an intentionally empty one. Delete the preview after testing. **Preview uses live Insights.** Cancel before saving for a no-write check.

To stop using the feature, review any pending time, remove the OpenHabits launcher and its companion, and keep your previous shortcuts. The server field is optional. Removing it from the configuration also stops sending the menu.

Use [QR Code Generator](launchers.md#qr-codes) to run a menu item by scanning a code. For a custom automation, see [Build your own shortcuts](build-your-own-shortcuts.md).
