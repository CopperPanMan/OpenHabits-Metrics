# Allowed

Run Allowed to request a temporary unlock. Choose **Dismiss** or cancel to leave quietly. Neither requests access, changes a wait, runs a helper, logs a metric or consumes a cooldown. Choosing an option starts the request. Opening a protected app after the wait lets [Locked](Locked.md) grant it.

When Locked sends a nonempty message, Allowed skips the menu. It calls [OpenHabits Blocker](OpenHabits%20Blocker.md) with `allow` if installed, shows the message and starts the optional screen-time timer. Install the [matching release](OpenHabits.md#standard-build) of all three shortcuts together.

## All 36 actions

Use Text for dictionary values. Names after arrows are magic variables. For Match Text, use the Name property of Get My Shortcuts as text, with one name per line. Both scripts use Scriptable’s saved script with JSON input, Run in App off and Show When Run off. Use a dynamic name for Run Shortcut, with Show When Run off. Turn notification sound off.

| # | Action | Configuration |
| --- | --- | --- |
| 1 | Text | Shortcut Input → InputText |
| 2 | If | InputText is not blank |
| 3 | Get My Shortcuts | All shortcuts → InstalledShortcuts |
| 4 | Match Text | InstalledShortcuts names matching `(?m)^OpenHabits Blocker$` → OpenHabitsBlockerMatch |
| 5 | If | OpenHabitsBlockerMatch has any value |
| 6 | Text | `allow` → BlockerCommand |
| 7 | Text | `OpenHabits Blocker` → OpenHabitsBlockerName |
| 8 | Run Shortcut | OpenHabitsBlockerName with BlockerCommand |
| 9 | End If | For step 5 |
| 10 | Show Notification | InputText |
| 11 | Text | `Start Screen Time Timer` → TimerName |
| 12 | If | InstalledShortcuts names contain TimerName |
| 13 | Run Shortcut | TimerName with no input |
| 14 | End If | For step 12 |
| 15 | Stop This Shortcut |  |
| 16 | End If | For step 2 |
| 17 | Dictionary | `op` = `unlock_menu`, `includeDismiss` = `1` → MenuRequest |
| 18 | Run Script | OpenHabits Runtime with MenuRequest → MenuRaw |
| 19 | Get Dictionary from Input | MenuRaw → Menu |
| 20 | Get Dictionary Value | `notification` from Menu → Unavailable |
| 21 | If | Unavailable is not blank |
| 22 | Show Notification | Unavailable |
| 23 | Stop This Shortcut |  |
| 24 | End If | For step 21 |
| 25 | Get Dictionary Value | `prompt` from Menu → Prompt |
| 26 | Get Dictionary Value | `choices` from Menu → Choices |
| 27 | Choose from List | Choices with Prompt, Select Multiple off → Choice |
| 28 | If | Choice is not blank |
| 29 | If | Choice is not `Dismiss` |
| 30 | Dictionary | `op` = `begin_unlock`, `choice` = Choice → UnlockRequest |
| 31 | Run Script | OpenHabits Runtime with UnlockRequest → UnlockRaw |
| 32 | Get Dictionary from Input | UnlockRaw → Unlock |
| 33 | Get Dictionary Value | `notification` from Unlock → Notice |
| 34 | Show Notification | Notice |
| 35 | End If | For step 29 |
| 36 | End If | For step 28 |
