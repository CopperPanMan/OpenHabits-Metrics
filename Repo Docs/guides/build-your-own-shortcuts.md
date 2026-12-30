# Build your own shortcuts

To try these examples, add **Text** to a new Apple Shortcut, paste one input below, and add **Run Shortcut**. Set its input to the Text output. Use the exact installed name of the receiving shortcut.

| Input | Receiver | Result |
| --- | --- | --- |
| No input | OpenHabits | Install scripts and connect on first use, then open the menu |
| `[["flossed",1]]` | OpenHabits | Record a completion |
| `[["weight",155.4]]` | OpenHabits | Record a number |
| `[["day_notes","A good day"]]` | OpenHabits | Record text |
| `[["wake_up"]]` | OpenHabits | Record the current timestamp |
| `[["time_working","00:25:00"]]` | OpenHabits | Record a duration |
| `[["glass_of_water",1],["last_drank"]]` | OpenHabits | Submit multiple values together |
| `{"action":"log","id":"floss"}` | OpenHabits | Launch one configured check-in, asking for any live values |
| `{"action":"timer","id":"work","command":"start"}` | OpenHabits | Start if stopped |
| `{"action":"timer","id":"work","command":"stop"}` | OpenHabits | Stop if running |
| `{"action":"timer","id":"work","command":"toggle"}` | OpenHabits | Start or stop |
| `{"action":"timer","id":"work","command":"start_overwrite"}` | OpenHabits | Discard any active interval and start now |
| `{"action":"shortcut","id":"weight"}` | OpenHabits | Run the configured custom shortcut |
| `fetch_new_cache` | OpenHabits | Background cache refresh for Calendar Alarms and Locked. Returns numeric `cacheOK` in a dictionary |
| `{"action":"sync"}` | OpenHabits | Request a fresh snapshot |
| `{"action":"settings"}` | OpenHabits | Open connection settings |

A metric array uses the **Metric ID** from the Sheet. A command targeting an item uses its **Menu Item ID** from [Logger Menu](logger.md). For example, the timer item `work` may refer to the metric `time_working`. Changing a menu label or its position keeps its command valid. The examples are illustrative. Use your own IDs.

A **metric array** goes directly to the Sheet and returns the recording response. A **menu command** resolves a synced item by ID, including hidden items. The [Home Screen logger](../shortcut-actions/Logger%20Template.md) sends `log`. Groups with only timestamps, completions or fixed inputs use the native recording path. Prompts, Settings and `shortcut` commands open the foreground logger and can return before a form is submitted. Direct sync and timer commands stay in Shortcuts.

A direct timer command uses the same state as its menu item. Use `start_overwrite` only at a known session boundary. It retains completed pending seconds. The optional [timer template](timers.md) takes a plain `start`, `stop`, `toggle` or `start_overwrite` as input. When tapped without input, it sends `toggle`.

### Optional vibration

Add `"vibrate":true` to a `log`, `timer` or `shortcut` command for one vibration on receipt. For a direct batch, send `{"action":"submit","entries":[["glass_of_water",1],["last_drank"]],"vibrate":true}`. Ordinary arrays and commands copied from Advanced request no vibration. The [QR generator](launchers.md#qr-codes) enables it by default. Vibration indicates the request reached OpenHabits. Check the result to verify a write.

## Variables and escaping

For a weight shortcut, use **Ask for Input → Number**, then **Text** with `[["weight",NUMBER]]`. Replace NUMBER with the actual Provided Input token, using a decimal point and no quotes. Run **OpenHabits** with that text. Use the same number in a Health action if desired.

For arbitrary notes, use a configured form or serialize structured data. Interpolating a text token inside quotation marks can break JSON. For example, in a Scriptable inline action with the note as Parameter, use the following code, then pass its Text output to **OpenHabits**.

```js
Script.setShortcutOutput(JSON.stringify([["day_notes", String(args.shortcutParameter)]]));
Script.complete();
```

Use one nonempty outer array. Every inner entry contains an ID and its value, except for timestamps, which take only an ID. Use JSON numbers, text strings and quoted `HH:MM:SS` durations. A batch may partially succeed. Check each entry's status and errors in the `metricsByID` array. Do not blindly resend an additive entry after a timeout.

## QR, NFC and automations

For an NFC tag or another automation, first create a shortcut. Open **Advanced → Trigger a menu item from a custom shortcut** in the Config Editor, choose the item, then **Copy command**. Paste it into **Text** and pass the result to **Run Shortcut → OpenHabits**. Set the automation trigger to run that shortcut.

For a QR code, select a menu item in the [QR generator](launchers.md). A direct code is available when every value is already known. Keep credentials and private notes out of codes. The [HTTP API](../developer-keys.md) has its own authenticated request format.
