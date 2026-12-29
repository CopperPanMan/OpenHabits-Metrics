# Track time

Tap a timer once to start and again to stop. Only stopping records time. Use the same timer from a Home Screen icon, the OpenHabits menu or a QR code. You can start from one and stop from another.

## Make your own timer

1. In the Config Editor, choose a **Duration** metric. Choose **Add** to accumulate multiple sessions.
2. Under **Logger Menu**, add a menu item and select just that metric. It defaults to a timer. If you only want an icon or automation, hide the item. Keep it configured so OpenHabits can resolve its ID.
3. Use **Save and Apply** in the Sheet and **Sync OpenHabits** on your iPhone.
4. For a dedicated button, use the template below or copy the timer's **toggle** command from **Advanced → Trigger a menu item from a custom shortcut**. In a new shortcut, paste the command into **Text** and pass it to **Run Shortcut → OpenHabits**. Pick a name and icon, then **Add to Home Screen**.

## Optional native timer template

The [Toggle Timer Template](../shortcut-actions/Toggle%20Timer%20Template.md) supports a tap to toggle and explicit input from other shortcuts. Duplicate it for each icon. In the first **Text**, enter the **Menu Item ID** from the card's **Advanced** section. For example, the starter timer uses `work` and OpenHabits resolves that to the metric `time_working`. Keep **OpenHabits** as the receiver.

To preserve an existing Home Screen button, keep its original shortcut, name and icon. Save a backup, then update the actions inside that shortcut using the [11-action readout](../shortcut-actions/Toggle%20Timer%20Template.md#native-actions-in-order). Finish active sessions and reconcile any pending time first. The installer leaves your personal shortcuts alone.

| Input to the template | Effect |
| --- | --- |
| None or `toggle` | Start when stopped, stop when running |
| `start` | Start only if stopped |
| `stop` | Stop only if running |
| `start_overwrite` | Start now, discarding any running interval and preserving completed pending seconds |

The last option is useful for [screen-time automations](ios-lockouts.md#add-a-screen-time-allowance) where opening an app marks a new session. If a 9 AM close was missed and you restart at 2 PM, stopping at 2:05 PM adds five minutes. Use ordinary `start` if the same session might trigger multiple starts.

## Calendar, Focus and other actions

Put custom device actions in separate shortcuts and select them as **On start** or **On stop** on the timer card. For instance, an On stop shortcut can add a calendar event from the [interval it receives](logger.md#timers). OpenHabits already handles recording, so leave recording actions out of the hooks. Hooks belong to the selected menu item. Use that same item for every launcher that should run them.

## Recover pending time

OpenHabits saves the stopped interval before running device actions or contacting the Sheet. If a write is uncertain, check the Sheet before using **Review** in the menu. Temporarily show a hidden timer and sync if needed. Confirm a write already present or submit the missing time. A later stop keeps additional time pending until you resolve the earlier write.

Timer items for one metric share `iCloud Drive/Shortcuts/OpenHabits/OpenHabits Metrics/timerStates.json`. Avoid simultaneous changes on different devices. **OpenHabits Test** and **Toggle Timer Test** use `timerStatesTest.json` together. They still record to the connected Sheet.
