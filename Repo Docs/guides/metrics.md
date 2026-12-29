# Create and log metrics

[Feature guides](../features.md) · [Setup](../setup.md)

A metric stores one resulting value each day. Repeated recordings replace, retain, or add to that value according to its settings.

## Create a metric

Use the Config Editor to choose the value type and how repeated recordings behave, then **Save and Apply** in the Sheet panel. Keep the generated Metric ID unless you want a different one; your logger uses that ID.

Loaded metrics start collapsed. Each header shows the type and whether points and streaks are enabled. Open a header to edit its fields; advanced sections stay collapsed until you open them. Search or use **Expand All / Collapse All** to navigate a larger configuration. Use each header’s grab handle to reorder metrics with a mouse or touch, or use the up/down arrows. New or duplicated metrics open automatically. Shared logging settings, Sheet columns, and integrations live under the collapsed **Metric Settings** section at the top.

Select **Create folder** beside **Add metric**, enter a name on the new folder tile, and select **Save name**. Drag a metric onto the middle of a folder header to move it inside, including when the folder is closed. Click a folder header to open or close it. Drag a child back between main-list tiles, or onto the main-list drop area that appears while dragging, to move it out. An insertion line shows a reorder destination; a highlighted folder shows a move inside. The **Move to folder** field also works without dragging.

Folder tiles can be reordered among the main-list cards and renamed or removed using their header buttons. Removing a folder returns its metrics to the main list. Folders have one level. Search finds metrics and folder names across the list, temporarily opening matching folders and restoring your collapsed state when cleared. Folder membership, empty folders, and tile positions are saved with your configuration and survive copy/save/reimport; changes support Undo/Redo without changing metric IDs or Sheet history.

| Track | Recipe/type | Example logger Text |
| --- | --- | --- |
| A task you completed | Completion | `[["flossed",1]]` |
| A count or rating | Number | `[["mood",8]]` |
| A note | Text | `[["daily_note","A good day"]]` |
| When something happened | Timestamp | `[["last_drank"]]` |
| Elapsed time | Duration | `[["time_working","00:25:00"]]` |

The IDs in these examples must exist in your configuration. The **Done / not done** recipe stores a number and marks the metric as a completion so the generator supplies `1` automatically. For an older completion metric, choose **Done / not done** under **What are you tracking?**; ordinary numeric metrics keep accepting input. A timestamp records the current time without a supplied value. A duration value uses `HH:MM:SS` (hours:minutes:seconds).

## Make its logger

When the [OpenHabits menu](logger.md) is enabled, new metrics appear after **Save and Apply** and **Sync OpenHabits**. Choose an item to log it. Set prompts and fixed values under **Logger Menu**. A single duration starts as a timer.

For a dedicated shortcut, open **Advanced → Log metrics directly from a custom shortcut**. Select one or more metrics and choose **Generate metric text**. Replace each placeholder with a value or an appropriate variable. Add **Text**, then **Run Shortcut → OpenHabits**, passing the text as input. See [variables and escaping](build-your-own-shortcuts.md#variables-and-escaping) before using arbitrary free-form text.

Use the [QR generator](launchers.md) to launch one item or send known values without writing a shortcut.

## Schedules and completion

In **Advanced → Date Rules**, choose the days that should count toward the metric's scheduled streak. A missing schedule means every day. Logging outside those days is still possible; the schedule is not a general recording lock.

For a deadline, use the **Due-by task** recipe, add a date rule for each applicable weekday, and set its **Due By** time. Test before and after that time. A late `keep_first` recording makes no write; late `overwrite` clears that day's value and its points. The due time is a deadline, not an alarm; use [Calendar Alarms](calendar-alarms.md) to schedule reminders.

Completion means the effective day's cell is nonempty, not that it meets a numeric target. A logged `0` counts as complete. To block apps until a task is done, use a separate completion/timestamp metric instead of expecting a count to reach a goal.

Changing a saved Metric ID requires updating its loggers and rule references; the old history row is retained. See [Maintenance](maintenance.md).
