# Locked

Install the [matching release](OpenHabits.md#standard-build) of **OpenHabits**, **Locked** and **Allowed**. Run OpenHabits and sync before enabling your [app-open automation](../guides/ios-lockouts.md#2-connect-the-apps-you-want-to-protect). Keep all three names exact. The shortcut has no calendar selection or import questions. Select the apps on your own phone.

## How access is decided

- Runtime reads the synced **Lockout Calendar Name**, resolves today's all-day preset and prepares the input for **lockouts**. A task retry reevaluates once without granting access or starting another retry.
- A block calls [OpenHabits Blocker](OpenHabits%20Blocker.md) with `block` when installed. It also pauses media and runs the matching rule's redirect or sends you Home. A normal pass calls [Allowed](Allowed.md) with a message.
- Temporary access calls the helper with `allow` directly. Only the first grant has a CalendarEnd. With Calendar Alarm Engine installed, Runtime saves **Apps Unlocked** in the configured calendar before returning RunEngine. Locked calls the Engine only on a successful save. The chosen unlock action still runs once. A failed save warns that automatic exit is unavailable. Local expiry and cooldown remain in effect.

## All 121 actions

Use Text for dictionary values. Names after arrows are magic variables. For Match Text, use the Name property of Get My Shortcuts as text, with one name per line. Both scripts use Scriptable’s saved script with JSON input, Run in App off and Show When Run off. Use a dynamic name for Run Shortcut, with Show When Run off. Turn notification sound off.

| # | Action | Configuration |
| --- | --- | --- |
| 1 | Text | Shortcut Input → InputText |
| 2 | Get My Shortcuts | All shortcuts → InstalledShortcuts |
| 3 | Match Text | InstalledShortcuts names matching `(?m)^OpenHabits Blocker$` → OpenHabitsBlockerMatch |
| 4 | Match Text | InstalledShortcuts names matching `(?m)^Calendar Alarm Engine$` → CalendarAlarmEngineMatch |
| 5 | If | CalendarAlarmEngineMatch has any value |
| 6 | Text | `1` → WithExpiry |
| 7 | Otherwise | For step 5 |
| 8 | Text | `0` → WithoutExpiry |
| 9 | End If | For step 5 |
| 10 | Dictionary | `op` = `app_open_v2`, `input` = InputText, `expiry` = If Result from step 9 → OpenRequest |
| 11 | Run Script | OpenHabits Runtime with OpenRequest → OpenResultRaw |
| 12 | Get Dictionary from Input | OpenResultRaw → OpenResult |
| 13 | Get Dictionary Value | `route` from OpenResult → Route |
| 14 | If | Route is `evaluate` |
| 15 | Get Dictionary Value | `evaluatorInput` from OpenResult → EvaluatorInputJSON |
| 16 | Run Script | lockouts with EvaluatorInputJSON → EvaluationRaw |
| 17 | Get Dictionary from Input | EvaluationRaw → Evaluation |
| 18 | Get Dictionary Value | `status` from Evaluation → Status |
| 19 | If | Status is `blocked` |
| 20 | Get Dictionary Value | `block` from Evaluation → Block |
| 21 | Get Dictionary Value | `message` from Block → BlockMessage |
| 22 | Get Dictionary Value | `type` from Block → BlockType |
| 23 | If | InputText is not `task_block` |
| 24 | If | OpenHabitsBlockerMatch has any value |
| 25 | Text | `block` → BlockerCommand |
| 26 | Text | `OpenHabits Blocker` → OpenHabitsBlockerName |
| 27 | Run Shortcut | OpenHabitsBlockerName with BlockerCommand |
| 28 | End If | For step 24 |
| 29 | Pause | Pause playing media |
| 30 | Get Dictionary Value | `shortcut` from Evaluation → BlockShortcut |
| 31 | Get Dictionary Value | `name` from BlockShortcut → ShortcutName |
| 32 | If | ShortcutName is not blank |
| 33 | Get Dictionary Value | `input` from BlockShortcut → BlockShortcutInput |
| 34 | Run Shortcut | ShortcutName with BlockShortcutInput |
| 35 | Otherwise | For step 32 |
| 36 | Go to Home Screen |  |
| 37 | End If | For step 32 |
| 38 | Show Notification | BlockMessage |
| 39 | If | BlockType is `task_block` |
| 40 | Text | `fetch_new_cache` → Refresh |
| 41 | Text | `OpenHabits` → OpenHabitsName |
| 42 | Run Shortcut | OpenHabitsName with Refresh |
| 43 | Text | `task_block` → Retry |
| 44 | Text | `Locked` → LockedName |
| 45 | Run Shortcut | LockedName with Retry |
| 46 | End If | For step 39 |
| 47 | Otherwise | For step 23 |
| 48 | If | BlockType is not `task_block` |
| 49 | Show Notification | BlockMessage |
| 50 | End If | For step 48 |
| 51 | End If | For step 23 |
| 52 | Stop This Shortcut |  |
| 53 | End If | For step 19 |
| 54 | If | Status is `allowed` |
| 55 | Get Dictionary Value | `ui` from Evaluation → UI |
| 56 | Get Dictionary Value | `message` from UI → AllowedMessage |
| 57 | If | AllowedMessage is not blank |
| 58 | Text | AllowedMessage → Message |
| 59 | Otherwise | For step 57 |
| 60 | Text | `Apps are allowed.` → DefaultMessage |
| 61 | End If | For step 57 |
| 62 | Text | `Allowed` → AllowedName |
| 63 | Run Shortcut | AllowedName with If Result from step 61 |
| 64 | Stop This Shortcut |  |
| 65 | End If | For step 54 |
| 66 | If | OpenHabitsBlockerMatch has any value |
| 67 | Text | `block` → BlockerCommand |
| 68 | Text | `OpenHabits Blocker` → OpenHabitsBlockerName |
| 69 | Run Shortcut | OpenHabitsBlockerName with BlockerCommand |
| 70 | End If | For step 66 |
| 71 | Pause | Pause playing media |
| 72 | Go to Home Screen |  |
| 73 | Show Notification | `OpenHabits: lockout evaluation failed.` |
| 74 | Stop This Shortcut |  |
| 75 | End If | For step 14 |
| 76 | If | Route is `allow` |
| 77 | If | OpenHabitsBlockerMatch has any value |
| 78 | Text | `allow` → BlockerCommand |
| 79 | Text | `OpenHabits Blocker` → OpenHabitsBlockerName |
| 80 | Run Shortcut | OpenHabitsBlockerName with BlockerCommand |
| 81 | End If | For step 77 |
| 82 | Get Dictionary Value | `calendarEnd` from OpenResult → CalendarEnd |
| 83 | If | CalendarEnd has any value |
| 84 | Get Dictionary Value | `penalty` from OpenResult → Penalty |
| 85 | If | Penalty is yes |
| 86 | If | InstalledShortcuts names contain `Log Screen Time Lock Off` |
| 87 | Text | `Log Screen Time Lock Off` → LogScreenTimeLockOffName |
| 88 | Run Shortcut | LogScreenTimeLockOffName with no input |
| 89 | End If | For step 86 |
| 90 | End If | For step 85 |
| 91 | Get Dictionary Value | `runEngine` from OpenResult → RunEngine |
| 92 | If | RunEngine is yes |
| 93 | Text | `Calendar Alarm Engine` → CalendarAlarmEngineName |
| 94 | Run Shortcut | CalendarAlarmEngineName with no input |
| 95 | End If | For step 92 |
| 96 | Get Dictionary Value | `unlockShortcut` from OpenResult → UnlockShortcut |
| 97 | If | UnlockShortcut has any value |
| 98 | If | InstalledShortcuts names contain UnlockShortcut |
| 99 | Get Dictionary Value | `unlockInput` from OpenResult → UnlockInput |
| 100 | If | UnlockInput has any value |
| 101 | Run Shortcut | UnlockShortcut with UnlockInput |
| 102 | Otherwise | For step 100 |
| 103 | Run Shortcut | UnlockShortcut with no input |
| 104 | End If | For step 100 |
| 105 | Otherwise | For step 98 |
| 106 | Show Notification | Missing unlock shortcut: UnlockShortcut |
| 107 | End If | For step 98 |
| 108 | End If | For step 97 |
| 109 | End If | For step 83 |
| 110 | Otherwise | For step 76 |
| 111 | If | OpenHabitsBlockerMatch has any value |
| 112 | Text | `block` → BlockerCommand |
| 113 | Text | `OpenHabits Blocker` → OpenHabitsBlockerName |
| 114 | Run Shortcut | OpenHabitsBlockerName with BlockerCommand |
| 115 | End If | For step 111 |
| 116 | Pause | Pause playing media |
| 117 | Go to Home Screen |  |
| 118 | End If | For step 76 |
| 119 | Get Dictionary Value | `notification` from OpenResult → OpenNotification |
| 120 | Show Notification | OpenNotification |
| 121 | Stop This Shortcut |  |
