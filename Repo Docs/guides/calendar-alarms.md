# Calendar Alarms integration

[Calendar Alarms for iOS](https://github.com/CopperPanMan/Calendar-Alarms-for-iOS) can use Metrics data to show/speak reminders, skip completed tasks, or keep an alarm returning until a task is done. Both projects work independently.

## Connect once

1. Finish [Metrics setup](../setup.md) and install Calendar Alarms using its [Setup Guide](https://github.com/CopperPanMan/Calendar-Alarms-for-iOS/blob/main/Setup%20Guide.md).
2. In **OpenHabits**, choose **Sync OpenHabits**. Run **Calendar Alarms** to finish setup and approve permissions while the phone is unlocked.
3. For a Calendar Alarms shortcut that looks up **Update Lockout Cache**, change its receiver name and any matching installed-shortcut check to **OpenHabits**. Preserve the `fetch_new_cache` input and numeric `cacheOK` check. Keep the former helper until all callers have moved. Changing Metrics does not edit Calendar Alarms on your device.

The integration reads `Shortcuts/OpenHabits/OpenHabits Metrics/lockoutCache.json`. It does not need another web app deployment or a second secret.

## Show or speak a reminder

In the [Calendar Alarm Editor](https://copperpanman.github.io/Calendar-Alarms-for-iOS/), add an **OpenHabits Reminder** action, select the desired display/speech mode, and enter the exact Metrics IDs. The reminder can use completion, points, streak, and current value data.

For a custom call to **Calendar Alarms**, pass one action object:

```json
{"action":"openhabits_reminder","metricIDs":["last_drank"],"mode":"both"}
```

See the [Actions reference](https://github.com/CopperPanMan/Calendar-Alarms-for-iOS/blob/main/Calendar%20Alarms%20Actions%20Schema.md#openhabits-reminder) for other modes.

## Repeat until a task is done

In an alarm's task settings, enter the required metric IDs, a positive **Task Loop Minutes** interval, and a reschedule limit. Enable the first-fire task check if you also want to skip an alarm whose task is already complete. All listed metrics must be complete to stop the loop.

For example, require `last_drank`, repeat every `30` minutes, and set a small reschedule limit while testing. On a day when Last Drank is empty, paste the alarm configuration into a test event's notes and run **Calendar Alarm Engine** to sync. Let it fire, log the test metric in **OpenHabits**, and confirm that the follow-up is removed or stops repeating. If you have already tried the water demo today, use a new timestamp metric and a copy of the logger template instead.

Calendar Alarms refreshes task state for task-loop resets; a separate **Task Alarm Resetter** shortcut is not required. When calling Calendar Alarm Engine after an iOS recording, pass the original recording response as OpenHabits does for confirmed writes. Updating the Sheet manually changes completion state but does not rerun Metrics scoring.

A [correction](corrections.md) submitted through OpenHabits for the current tracking day can clear a matching task. The runtime uses the refreshed completion state and tracking window. A historical correction, removal or manual sync cannot trigger task cleanup.

See Calendar Alarms' [Task Looping reference](https://github.com/CopperPanMan/Calendar-Alarms-for-iOS/blob/main/Feature%20Reference.md#task-looping) for the alarm behavior and [JSON reference](https://github.com/CopperPanMan/Calendar-Alarms-for-iOS/blob/main/JSON%20Alarm%20Reference.md) for raw fields. Test these features once unlocked before relying on locked-phone execution.

## End a temporary app unlock

With **Calendar Alarm Engine** installed, Runtime saves a timed **Apps Unlocked** event in the configured **Lockout Calendar Name** when access starts. Include that calendar in Calendar Alarms. **Locked** runs the Engine after the save. The event ends at `calendarEnd` and requests a silent Home Screen action at offset zero. If the event cannot be saved, Locked warns you and skips the Engine. The local deadline and cooldown still apply, but the app may stay open until you leave it. See [temporary unlocks](ios-lockouts.md#need-a-temporary-exception).

### Upgrading the Calendar Alarms shortcut

Install **Calendar Alarms** and run it once before retiring **Calendar Alarms Actions**. The new Engine and QR Scanner accept both names in saved events. Existing Clock automations still call **Calendar Alarm Engine**. Keep your existing printed QR codes.

For a temporary app unlock, Locked already passes the installed shortcut names. OpenHabits prefers **Calendar Alarms** when present and keeps the original receiver during an upgrade. Sync OpenHabits after updating its bundled Runtime. No Sheet, Apps Script or Locked changes are needed.
