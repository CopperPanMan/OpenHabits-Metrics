# Quick launchers

[Feature guides](../features.md)

First [test a logger](metrics.md) manually. A launcher runs that same logging flow.

## QR codes

Open **4. QR Code Generator** in the [Config Editor](https://copperpanman.github.io/OpenHabits-Metrics/). The default mode runs an OpenHabits menu item directly, including any prompts in a group.

1. Load your configuration. If you haven't set up the menu, choose **Set up logger menu** and follow the [logger guide](logger.md). After editing the menu, use **Save and Apply** in the Sheet and **Sync OpenHabits** on your iPhone.
2. Under **OpenHabits menu item**, select an item by name and check its read-only **Menu Item ID**. For a timer, choose **Toggle** to start or stop it with the same code, or choose **Start** or **Stop** for a dedicated code.
3. Choose **Generate QR Code → Download PNG**. Scan the code with the Camera on an unlocked iPhone and verify the result before printing.

The code uses the Menu Item ID and action type. You can rename or reorder an item and edit the metrics in a group without reprinting. Keep its ID and action type the same, and sync the phone after edits. If you renamed the OpenHabits shortcut on your phone, enter its installed name under **Launch details** before generating the code.

### Other launch modes

- **Launch your shortcut by name** runs any installed Apple Shortcut. Enter its exact name. The shortcut can ask for input or perform other actions.
- **Launch Insights with metric input** sends one or more fixed values, completions or timestamps directly to Insights. Enter the installed name if you renamed Insights. Paste your metric text or generate it in **5. Advanced → Shortcut-ready metric text**, then choose **Use generated metric text**. Replace placeholders with fixed values. For a prompt at scan time, choose a menu item or a shortcut that asks for input.

Existing named shortcuts and Insights codes still work. Codes are generated locally and contain the launch URL in plain text. Keep private values out of them. The generator leaves connection credentials on your phone.

## NFC tags

In **Shortcuts → Automation**, add an **NFC** automation, scan/name your tag, and choose **Run Immediately** where available. To run a menu item, follow the [Shortcut input guide](build-your-own-shortcuts.md#qr-nfc-and-automations). For a dedicated logger, add **Run Shortcut** pointing to that shortcut. Scan the tag again and confirm the Sheet updates.

## Home Screen, widgets, and Siri

Use your logger Shortcut's **Add to Home Screen** option, add a Shortcuts widget and select it, or ask Siri to run it by name. These use the same logger and connection settings.

## Other automations

Choose the trigger in Shortcuts and run the desired logger. For an input-bearing logger, make sure the automation supplies the expected value or the logger asks for it. Run once with the phone unlocked to finish granting permissions before relying on unattended execution.
