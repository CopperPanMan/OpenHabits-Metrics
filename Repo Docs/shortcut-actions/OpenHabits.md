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

### Optional vibration when logging

Create or update **OpenHabits Tap** with these three actions. This helper receives the complete metric batch, vibrates once, runs Insights and returns its recording result in the same trip through Shortcuts.

| # | Action | Set exactly this value |
| --- | --- | --- |
| 1 | Vibrate Device | On a Mac you can copy this action from the [Metric(s) Logger Template](Metric(s)%20Logger%20Template.md). It runs on iPhone. |
| 2 | Run Shortcut | Select **Insights**. Expand the action and set **Input** to **Shortcut Input**. |
| 3 | Stop and Output | Select **Shortcut Result** from action 2. Set **If there’s nowhere to output** to **Do Nothing**. |

In the helper's input header, choose **If there’s no input → Stop and Respond** and leave the response blank. This prevents an empty run from opening Insights settings.

In **OpenHabits**, append `&tap=1` after the URL Encoded Text token in action 3. The complete line is `scriptable:///run/OpenHabits%20Logger?request=[URL Encoded Text]&tap=1`. Remove the suffix to send future batches directly to Insights without vibration.

If upgrading from the vibration-only helper, verify that **OpenHabits Tap** has all three actions on the phone before recording. With the local preview file, **Preview 4 · Tap helper on** confirms the script and launcher setting. The helper syncs separately. **Sync OpenHabits** refreshes the configuration from the Sheet.

## What happens after action 4

| Stage | Behavior |
| --- | --- |
| Input | Read `args.queryParameters.request`, strip `v1:`, and parse the remaining JSON. No input opens the menu or first-run setup. Invalid JSON and unknown Menu Item IDs fail before recording. |
| Menu | Read the local snapshot and logger timer file using the **Shortcuts** bookmark. Display configured actions, then Sync OpenHabits and Settings. Rows use buttons and ignore drags. Opening a form stays in Scriptable. |
| Check-in | Collect all prompted fields in one local form. Cancel returns to the menu or exits a directly opened form. Dismissal before Save sends nothing. Save serializes one batch, including fixed values and timestamps. |
| Record | Send the validated JSON batch once. With `tap=1`, a menu log goes through **OpenHabits Tap** on selection or Save. Other metric submissions go directly to **Insights**. Check each metric in the response. A missing or partial reply never triggers a second submission. |
| Finish | Clear the menu on selection or Save. After the action, request dismissal automatically. Warnings, timer and sync results use notifications. Allow notifications from Scriptable to see them. The internal `finish=1` URL exits without dispatching any input. Scriptable controls dismissal and may remain foregrounded. |
| Timer | Save state before optional shortcut calls. Send the duration only on stop. Clear submitted seconds only for a matching, confirmed write or an explicit manual reconciliation. |
| Run Shortcut | Call the configured shortcut with its optional text. It handles any writes. |
| Sync OpenHabits | Call **Update Lockout Cache** without input. Keep that installed name for existing callers. Check for a new snapshot and menu. A throttled or failed refresh is reported. |
| Settings | Run **Insights** without input to open its existing setup flow. |

The launcher finishes when it opens Scriptable. It does not return the eventual recording dictionary to its caller. Use **Insights** directly for unattended automations or when the next action needs the response. Keep the phone unlocked for app switches, permissions, and forms. The companion uses [Scriptable URL schemes](https://scriptable.app/docs/reference/urlscheme/), [CallbackURL](https://scriptable.app/docs/reference/callbackurl/) and [Shortcuts callbacks](https://support.apple.com/guide/shortcuts/use-x-callback-url-apdcd7f20a6f/ios).

## On-device checks before sharing

- Open, cancel, and dismiss a grouped logger on a test Sheet. Try a one-minute pause, quotes, a backslash, an emoji, and multiline notes. Verify one batch on Save, no writes on cancellation, and a useful warning for an unconfirmed response.
- Scroll in both directions starting on a group, a one-tap metric and a timer. Verify no actions fire. With the helper enabled, expect one trip to Shortcuts and one vibration per submission. For forms this happens on Save. Opening and canceling a form should stay in Scriptable. Verify automatic dismissal and warnings by notification.
- Test an automatic completion, a zero, an additive value, a manual duration, and a named shortcut that writes its own value. Check the last one records exactly once.
- Start two different timers, stop one, and check the other still runs. Check repeated explicit starts/stops, both hook inputs, and time recovery after a failed stop.
- Add a metric, save, sync and log it without editing this shortcut. Move a group and rename it. Its old command should still work. Remove the group and check shared metrics remain.
- Check pre-existing Insights QR codes, timer templates, Calendar Alarms task cleanup, and app protection with and without the launcher installed.

The native launcher can be assembled on a Mac and synced. Test app switching, the response format and form lifetime on an iPhone before relying on it. This document does not publish an iCloud sharing link.
