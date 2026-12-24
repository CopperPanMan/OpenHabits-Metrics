# OpenHabits

Optional Home Screen shortcut for iPhone. This is the complete four-action build. The menu and check-in form run in the foreground in [OpenHabits Logger.js](../../OpenHabits%20Logger.js). The Shortcuts actions only launch it. Shortcuts still handles the network requests through [Insights](Insights.md) and [Update Lockout Cache](Update%20Lockout%20Cache.md).

## Before building

1. Configure **Insights** and install **Update Lockout Cache**. Keep their names. Follow [Prepare Scriptable](../setup.md#prepare-scriptable), including the **Shortcuts** bookmark. Run both shortcuts once with your phone unlocked.
2. In Scriptable, create **OpenHabits Logger** and paste the entire [script](../../OpenHabits%20Logger.js), or copy the file into **iCloud Drive → Scriptable**. There is no change to the Insights installer. Verify the new script appears on the phone.
3. Follow [Enable the menu](../guides/logger.md#enable-the-menu) to apply your configuration and refresh the cache.

## Native actions in order

Create a shortcut named **OpenHabits**. No automation or Share Sheet trigger is required. In the input header choose **If there’s no input → Continue**. The header appears when you insert the Shortcut Input variable. Square brackets below identify magic variables. Replace each bracketed name with the indicated token, including its brackets.

| # | Action | Set exactly this value | Output |
| --- | --- | --- | --- |
| 1 | Text | `v1:[Shortcut Input]` | Text |
| 2 | URL Encode | **Encode** the **Text** from 1 | URL Encoded Text |
| 3 | Text | `scriptable:///run/OpenHabits%20Logger?request=[URL Encoded Text]` | Text |
| 4 | Open URLs | **Text** from 3, including the full scheme | End |

In action 1 type the literal `v1:` and immediately insert **Shortcut Input**. This prevents an empty manual launch from leaving URL Encode without a value. In action 3 paste the literal URL ending in `=`, then insert the output of action 2. Keep the three slashes, the encoded space and the two separate Text actions. Encode only the input, once. Leave the final action pointed at the second Text.

Run the shortcut with no input and approve opening Scriptable if prompted. Add it to the Home Screen. Use a separate test shortcut with **Text → Run Shortcut → OpenHabits** to try a [command](../guides/build-your-own-shortcuts.md). Callers supply plain JSON without the internal prefix.

## What happens after action 4

| Stage | Behavior |
| --- | --- |
| Input | Read `args.queryParameters.request`, strip `v1:`, and parse the remaining JSON. No input opens the menu or first-run setup. Invalid JSON and unknown item IDs fail before recording. |
| Menu | Read the local snapshot and logger timer file using the **Shortcuts** bookmark. Display configured actions, then Sync OpenHabits and Settings. Tapping a metric or group uses WebKit's native switch haptic where supported. Save, timers, named shortcuts and utility buttons add no vibration. |
| Check-in | Collect all prompted fields in one local form. Cancel returns to the menu or exits a directly opened form. Dismissal before Save sends nothing. Save serializes one batch, including fixed values and timestamps. |
| Record | Call **Insights** with JSON Text via the Shortcuts callback scheme. Inspect the returned recording response by metric ID. Never replay the whole request after partial success or a missing response. |
| Finish | For a confirmed metric batch or a canceled direct form, request dismissal immediately. For warnings, timer results and other messages, present an explicit Done button first. The internal Scriptable URL with `finish=1` ends without loading the menu, reading input or calling a shortcut. Scriptable controls dismissal and may remain foregrounded. |
| Timer | Save state before optional shortcut calls. Send the duration only on stop. Clear submitted seconds only for a matching, confirmed write or an explicit manual reconciliation. |
| Run Shortcut | Call the configured shortcut with its optional text. It handles any writes. |
| Sync OpenHabits | Call **Update Lockout Cache** without input. Keep that installed name for existing callers. Check for a new snapshot and menu. A throttled or failed refresh is reported. |
| Settings | Run **Insights** without input to open its existing setup flow. |

The launcher finishes when it opens Scriptable. It does not return the eventual recording dictionary to its caller. Use **Insights** directly for unattended automations or when the next action needs the response. Keep the phone unlocked for app switches, permissions, and forms. The companion uses [Scriptable URL schemes](https://scriptable.app/docs/reference/urlscheme/), [CallbackURL](https://scriptable.app/docs/reference/callbackurl/) and [Shortcuts callbacks](https://support.apple.com/guide/shortcuts/use-x-callback-url-apdcd7f20a6f/ios).

## On-device checks before sharing

- Open, cancel, and dismiss a grouped logger on a test Sheet. Try a one-minute pause, quotes, a backslash, an emoji, and multiline notes. Verify one batch on Save, no writes on cancellation, and a useful warning for an unconfirmed response.
- With system haptics enabled, check for a single tap on selecting a group and a one-tap metric. Scroll past rows without logging. Verify a confirmed write finishes without waiting for a button. Verify an error stays readable until Done or dismissal.
- Test an automatic completion, a zero, an additive value, a manual duration, and a named shortcut that writes its own value. Check the last one records exactly once.
- Start two different timers, stop one, and check the other still runs. Check repeated explicit starts/stops, both hook inputs, and time recovery after a failed stop.
- Add a metric, save, sync and log it without editing this shortcut. Move a group and rename it. Its old command should still work. Remove the group and check shared metrics remain.
- Check pre-existing Insights QR codes, timer templates, Calendar Alarms task cleanup, and app protection with and without the launcher installed.

The native launcher can be assembled on a Mac and synced. Test app switching, the response format and form lifetime on an iPhone before relying on it. This document does not publish an iCloud sharing link.
