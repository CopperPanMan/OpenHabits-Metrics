# Build your own shortcuts

To try these examples, add **Text** to a new Apple Shortcut, paste one input below, and add **Run Shortcut**. Set its input to the Text output. Use the exact installed name of the receiving shortcut.

| Input | Receiver | Result |
| --- | --- | --- |
| No input | Insights | Open connection settings |
| No input | OpenHabits | Open the menu after setup |
| `[["flossed",1]]` | Insights or OpenHabits | Record a completion |
| `[["weight",155.4]]` | Insights or OpenHabits | Record a number |
| `[["day_notes","A good day"]]` | Insights or OpenHabits | Record text |
| `[["wake_up"]]` | Insights or OpenHabits | Record the current timestamp |
| `[["time_working","00:25:00"]]` | Insights or OpenHabits | Record a duration |
| `[["glass_of_water",1],["last_drank"]]` | Insights or OpenHabits | Submit multiple values together |
| `{"action":"log","id":"floss"}` | OpenHabits | Launch one configured check-in, asking for any live values |
| `{"action":"timer","id":"work","command":"start"}` | OpenHabits | Start if stopped |
| `{"action":"timer","id":"work","command":"stop"}` | OpenHabits | Stop if running |
| `{"action":"timer","id":"work","command":"toggle"}` | OpenHabits | Start or stop |
| `{"action":"shortcut","id":"weight"}` | OpenHabits | Run the configured custom shortcut |
| `{"action":"sync"}` | OpenHabits | Request a fresh snapshot |
| `{"action":"settings"}` | OpenHabits | Open Insights settings |

A metric array uses the **Metric ID** from the Sheet. A command targeting an item uses its **Menu Item ID** from [Logger Menu](logger.md). For example, the timer item `work` may refer to the metric `time_working`. Changing a menu label or its position keeps its command valid. The examples are illustrative. Use your own IDs.

**Insights** remains the shortest path for finished values, unattended automations, and callers that need the result dictionary. The **OpenHabits** launcher opens Scriptable and returns immediately. Its direct commands skip the list. It checks IDs against the synced configuration and opens a form only when prompted values are required. Invalid commands, unknown IDs, duplicate metrics, and wrong types are rejected before submission.

For timer recovery, `start_overwrite` replaces an unfinished start time and retains completed pending seconds. Use it only at a known session boundary. Existing [timer template](timers.md) callers still pass bare `start`, `stop`, or `start_overwrite` to their own timers.

## Variables and escaping

For a weight shortcut, use **Ask for Input → Number**, then **Text** with `[["weight",NUMBER]]`. Replace NUMBER with the actual Provided Input token, using a decimal point and no quotes. Run **Insights** with that text. Use the same number in a Health action if desired.

For arbitrary notes, use a configured form or serialize structured data. Interpolating a text token inside quotation marks can break JSON. For example, in a Scriptable inline action with the note as Parameter, use the following code, then pass its Text output to **Insights**.

```js
Script.setShortcutOutput(JSON.stringify([["day_notes", String(args.shortcutParameter)]]));
Script.complete();
```

Use one nonempty outer array. Every inner entry contains an ID and its value, except for timestamps, which take only an ID. Use JSON numbers, text strings and quoted `HH:MM:SS` durations. A batch may partially succeed. Check each entry's status and errors in the `metricsByID` array. Do not blindly resend an additive entry after a timeout.

## QR, NFC and automations

For an automation or NFC tag, open **5. Advanced → OpenHabits Shortcut Input** in the Config Editor. Select the action, choose **Copy command**, and use the **Text → Run Shortcut** pair above. The selection only previews the input. It leaves your saved menu unchanged.

For a printed code, use **4. QR Code Generator → OpenHabits menu item**. Pick the item directly in the generator, choose a timer action if needed, then choose **Generate QR Code**. Test it on the intended phone before printing. The [QR generator](launchers.md) also supports direct Insights codes and shortcuts launched by name.

Codes contain their input in plain text. Keep credentials and private notes out of them. The launcher adds URL encoding itself. The [HTTP API](../developer-keys.md) has its own authenticated request format.
