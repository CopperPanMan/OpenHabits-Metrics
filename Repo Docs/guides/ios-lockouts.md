# Set up and use iOS app protection

Use your recorded metrics to decide when distracting apps are available. For example, social apps can stay blocked until you have planned your day, or close once you have used your daily allowance.

When you open a protected app, **Locked** checks the rules. If blocked, it pauses media, shows your message, and sends you Home (or runs your configured shortcut). When the rules allow access, you can use the app normally. **Allowed** also lets you request a temporary unlock.

Start with one app and the day-plan example below. After it works, expand the apps and rules you protect.

## Install and connect

Complete [setup](../setup.md). Install **OpenHabits**, **Locked** and **Allowed** from the [same build](../shortcut-actions/OpenHabits.md#standard-build). Run **OpenHabits** once before enabling automations. When upgrading, preserve your existing automation and remove any direct blocking-app calls from the main shortcuts by replacing their actions with the new release.

Create one writable calendar named **App Lockout Settings** in Apple Calendar, or enter its exact name under **Blocks → Advanced Block Settings → Lockout Calendar Name**. The same calendar holds all-day presets and optional timed expiry events. Save the configuration in the Sheet and choose **Sync OpenHabits**. Approve Scriptable calendar access. With block rules configured, setup and manual sync warn about missing, duplicate or read-only calendars. Check the warning before enabling automation. The configuration still syncs.

## 1. Require a day plan before social apps

1. In the Config Editor, add a **Timestamp** metric called **Day Plan**, with ID `day_plan`, keeping the first recording of the day. Apply the configuration to the Sheet.
2. In **Logger Menu**, add a menu item for **Day Plan**. Leave it unlogged for the first protection test.
3. Add a block using **Require completed metrics**, selecting `day_plan`. For this first test, use a full-day window (`00:00`–`00:00`), create a preset named `everyday` and assign it to the block, and set the message to “Plan your day, then log Day Plan in OpenHabits to unlock.”
4. In the lockout calendar, create an all-day event titled `everyday`, starting today and repeating daily. On iOS a day with no preset has no blocks.
5. **Save and Apply**, then choose **Sync OpenHabits**.

This uses a new metric so the earlier demos do not accidentally satisfy the rule. You can change the block's hours after testing.

## 2. Connect the apps you want to protect

<a id="ios-27-app-automation"></a>
<details>
<summary><strong>iOS 27 and newer</strong></summary>

If your imported **Locked** shortcut includes a **When App Is Opened** automation, select your protected apps there and enable it to run immediately. Start with one app you can safely use for testing.

If your installed copy has no included automation, create an **App → Is Opened → Run Immediately** personal automation that runs **Locked**, using the same steps described for iOS 26 below.

</details>

<a id="ios-26-app-automation"></a>
<details>
<summary><strong>iOS 26</strong></summary>

1. Open **Shortcuts → Automation** and create an **App** automation.
2. Select your protected app, choose **Is Opened**, and **Run Immediately**.
3. Have the automation run **Locked**.

Add more apps to this automation after your first test passes.

</details>

Open the protected app once with the phone unlocked and approve permissions. If an imported Run Shortcut or Run Script action has a stale connection, reselect the installed shortcut/script in that action.

## 3. Verify both outcomes

- **Before logging Day Plan:** open the protected app. It should send you Home and show your block message.
- **After planning** choose **Day Plan** in OpenHabits, confirm the timestamp in your Sheet and reopen the app. OpenHabits refreshes local state after recording. Use **Sync OpenHabits** if needed.

If either outcome fails, check that the automation is enabled, the rule references `day_plan`, today’s all-day preset event is `everyday`, and the cache has been refreshed. [Troubleshooting](maintenance.md#troubleshooting) covers connection and file errors.

## Everyday use

Keep **OpenHabits** somewhere convenient, such as a widget or Home Screen icon. Each new tracking day, your apps stay protected until you finish planning and log it. The starter's tracking day begins at 05:00; [Late Extension Hours](maintenance.md#timezone-settings) controls that boundary.

You do not need to reopen the configurator every day. Log your metrics normally; OpenHabits updates the local cache, and the app-open automation checks access whenever you enter a protected app.

Choose **Sync OpenHabits** after changing configuration, after changing timezone, or when a recording from Notion/another device has not reached your phone. Locked requests refreshes when needed, but the phone still needs a usable local snapshot. Test permission prompts unlocked before relying on the automations.

<a id="temporary-unlocks"></a>
### Need a temporary exception?

Run **Allowed** without input. Choose an option, leave the protected app closed during the wait, then open it. Early entry restarts the wait. Opening another protected app during a session keeps the same deadline.

#### Customize the menu

Choose **Dismiss** at the top of the list to leave without starting an unlock or changing any pending request. For first-time setup, follow these steps.

1. Use the current Config Editor and an Apps Script deployment that supports temporary unlocks. [Rebuild OpenHabits](../shortcut-actions/OpenHabits.md) and run it to install the updated **OpenHabits Runtime**. The 93 native actions are unchanged.
2. Update [Allowed](../shortcut-actions/Allowed.md) and [Locked](../shortcut-actions/Locked.md) together. Confirm the app-open automation runs **Locked**. Move any blocking-app session actions into your optional helper.
3. Open **Blocks → Temporary Unlocks** in the Config Editor. New configurations and imports without an unlock list start with these editable options. Existing lists keep their order and settings.

| Option | Wait | Access up to | Cooldown after access ends | On unlock |
| --- | --- | --- | --- | --- |
| Quick Unlock | Instant | 2 minutes | 10 minutes | None |
| Standard Unlock | 120 seconds | 10 minutes | 30 minutes | None |

Expand an option to change its name, enable it, set its times or choose **On unlock**. Reorder, remove or add options. Removing or disabling every option turns off temporary requests on iPhone and Chrome. An empty list stays empty when you reopen the editor. Use **Finish and Copy**, **Save and Apply** in the Sheet and then **Sync OpenHabits** on the phone after each change. Subsequent edits require no shortcut rebuild.

- **Wait** accepts 0 to 86,400 seconds. A zero wait is ready immediately. Open a protected app within five minutes after the wait ends. Choosing a different option replaces a pending request.
- **Access up to** accepts 2 to 1,440 whole minutes. Expiry uses the same whole minute as the optional Clock alarm. A two-minute grant at 12:00:37 ends at 12:02:00. This leaves at least a minute even if you open the app just before the minute changes.
- **Cooldown** is in whole minutes, starting at expiry. Set zero to allow immediate reuse. Cooldowns apply to the selected option across all protected apps. For the example above, Quick Unlock returns at 12:12. Standard Unlock has its own cooldown. Allowing only Quick Unlock gives you a single exception with a shared ten-minute cooldown.
- **Log a metric** uses the selected metric's normal recording and points rules. To count unlocks, choose a numeric metric with **Add** and a value of `1`. Assign negative points to it if desired. A timestamp records automatically. Text and duration metrics use a fixed value.
- **Run a shortcut** calls a shortcut by its exact name with no input. Choose a shortcut you trust and have tested. For example, use a shortcut that asks why you need access. The action runs after access starts. A missing shortcut or failed log cannot revoke the grant.

Try the Quick option with one protected app. Open it twice, verify a single recording or shortcut run, and check **Allowed** again after expiry for the next available time. Without an expiry alarm, the next app opening checks the deadline.

<details>
<summary>Original unlock menu and optional penalty logger</summary>

Older setups that have never saved an unlock list may still offer a 60-second wait for up to 19 minutes and a 30-second penalty wait for up to 9 minutes. Complete the original attempt within five minutes. Clock rounding can shorten either session by almost a minute.

To deduct points on the original penalty grant, create a **Done / not done** metric such as `screen_time_lock_off` with **Add** and a negative point value such as `-2`. Set Maximum Streak Multiplier to `1` for a fixed deduction. Create **Log Screen Time Lock Off** with **Text** containing `[["screen_time_lock_off",1]]` and **Run Shortcut → OpenHabits** with that text as input. Use your own metric ID. Without that helper, original penalty grants deduct no points. Custom options use their own **On unlock** choice.

</details>

For an expiry alarm that sends you Home while an app is still open, use [Calendar Alarms integration](calendar-alarms.md#end-a-temporary-app-unlock).

<a id="track-protected-app-time"></a>
## Add a screen-time allowance

A duration rule needs recorded app time. OpenHabits does not read Apple's Screen Time totals.

1. Add an additive duration metric such as `screen_time`. Under **Logger Menu**, create a timer for just that metric. You can hide it. Save, apply and sync. Duplicate the [Toggle Timer Template](timers.md#optional-native-timer-template) as **Toggle Screen Time Timer**. Set its first **Text** to the timer's **Menu Item ID**. If reusing an existing shortcut, update its actions before sending `start_overwrite`.
2. Create **Start Screen Time Timer** with a Text action containing `start_overwrite`, then a Run Shortcut action calling **Toggle Screen Time Timer** with that Text as input. This starts a fresh interval at each new allowed app session, recovering from a missed stop. Allowed finds the helper by its exact name. The [helper readouts](../shortcut-actions/Toggle%20Timer%20Template.md#screen-time-helper-readouts) show the complete start and stop flows.
3. Create **Stop Screen Time Timer** with a Run Shortcut action calling **Toggle Screen Time Timer** with input `stop`. Create an **App → Is Closed → Run Immediately** automation, select all of your protected apps, and have it run **Stop Screen Time Timer** whenever any of those apps closes.
4. In **Locked**'s temporary-grant branch (`Route is allow`), also call **Start Screen Time Timer** if temporary sessions should count toward the allowance. That branch bypasses Allowed.
5. Test a short allowed app session, close the app, and verify the elapsed duration appears in the Sheet. Then add a **Screen-time limit** rule referencing `screen_time`, with the allowance and hours you want. Apply and refresh the cache.

Once measured time reaches the allowance, the next protected app opening blocks access. Rationing can release that allowance gradually instead; see [Rules and presets](rules.md).

If an app-close automation misses a stop, the next ordinary `start` keeps the old timestamp. `start_overwrite` discards that unfinished interval and starts now without recording the gap; completed pending seconds are preserved. Use this helper only at new session boundaries; retain ordinary `start` for blind repeated start commands. Update the installed timer before changing its caller: an unmodified timer may treat `start_overwrite` as a toggle and stop the active interval. No server or Runtime update is needed. Test a deliberately missed stop followed by a new start and stop; only the new interval, plus any completed pending duration, should be submitted. A stop arriving before the next overwrite can still record the stale interval. See the [timer guide](timers.md) for an example.

## Different rules for workdays and weekends

Presets select groups of rules using an all-day calendar event. For example, use `workday` and `weekend` presets in a calendar named **App Lockout Settings**. [Rules and presets](rules.md#different-rules-on-different-days) covers the setup and how to share that selection with Chrome.

On iOS, no preset means no blocks. Runtime 1.2.0 remembers expected presets for today and the next seven days, refreshing that forecast once a day when an app opening reaches rule evaluation. If today’s expected event disappears, its rules continue for two minutes from the first observed absence. Reopening does not restart the countdown. When the countdown has passed and the event is still absent, today’s expectation is cleared. A different preset takes effect immediately.

Use **Allowed** for a temporary exception instead of deleting a day’s preset or disabling an automation. Temporary unlocks keep working during a deletion countdown. Calendar errors retain expectations and report a failure instead of treating the day as empty. Approve Scriptable’s calendar access with the phone unlocked when first running the updated scripts.

The runtime stores its registry in `presetRegistry.json` beside the other state files, leaving `settings.json` alone. The existing Locked actions and shared shortcut links remain compatible. The registry can only remember events it has actually observed.

## Optional blocking app

Create [OpenHabits Blocker](../shortcut-actions/OpenHabits%20Blocker.md) to start your blocking session on `block` and stop it on `allow`. The three main shortcuts detect this helper by name. Leave it out if you only want the Home Screen redirect.

The app-open automation acts when you enter an app. Continuous enforcement and returning you Home at a temporary session's deadline need the optional blocking-app or Calendar Alarms setup above. [Chrome website protection](chrome.md) applies Metrics rules on your computer.
