# Metric logger example

For a configurable menu item, use the [two-action Home Screen logger](Logger%20Template.md). For a fixed metric array, create a shortcut with the actions below. Vibration is optional. If you already use the Metric(s) Logger Template, keep its name, icon and custom actions and point **Run Shortcut** to **OpenHabits**.

```text
VIBRATE DEVICE
TEXT: [["glass_of_water",1],["last_drank"]]
    -> MetricText
RUN SHORTCUT: OpenHabits
    Input: MetricText
```

Replace the entries in **Text** with your own metric IDs and values. Timestamps take just the ID. Add **Ask for Input** for a live value. See [logger examples](../guides/metrics.md) for customization. Verify the Run Shortcut binding when publishing or importing.
