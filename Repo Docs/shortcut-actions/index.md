# Native shortcut actions

[OpenHabits](OpenHabits.md) handles setup, the menu, direct logging, vibration, local cache refresh, feedback, Calendar Alarm Engine cleanup and optional Notion updates. It is the only required Metrics shortcut. See the [input guide](../guides/build-your-own-shortcuts.md) for examples, including commands for hidden items.

| Optional shortcut | Native actions |
| --- | --- |
| Locked | [Evaluate rules and handle optional unlock hooks](Locked.md) |
| Allowed | [Build the 29-action temporary unlock chooser](Allowed.md) |
| Logger Template | [Build a dedicated log or group icon with four actions](Logger%20Template.md) |
| Toggle Timer Template | [Build a dedicated timer icon with the 11-action template](Toggle%20Timer%20Template.md) |

For a dedicated metric button, use the [short logger example](Metric%28s%29%20Logger%20Template.md) or copy a command from the Config Editor. No extra download is required.

Existing [Insights](Insights.md) and [Update Lockout Cache](Update%20Lockout%20Cache.md) readouts are historical. Keep old shortcuts until any personal callers, including Calendar Alarms, have been retargeted. The [native interface](../native-shortcut-interface.md) documents both the new flow and existing Scriptable calls.

Use **Get Dictionary from Input** immediately after Scriptable dictionary results. Treat `cacheOK` as numeric 0 or 1. Treat `ok` and `writeToNotion` as Booleans. Configure personal calendar, app, wallpaper and Focus choices on the phone.
