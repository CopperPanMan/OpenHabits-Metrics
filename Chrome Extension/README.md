# Lockouts Client for Chrome

Blocks configured domains using OpenHabits rules, with optional duration logging and temporary unlocks.

Follow [Chrome website protection](../Repo%20Docs/guides/chrome.md) for installation, connection, usage logging, and testing. Load this **Chrome Extension** directory as an unpacked extension.

The extension uses `chrome.storage.local` for its own state. Server calls use JSON POST with the secret in the body. The additional `OpenHabits-Secret` header is not sufficient for Apps Script authentication. Duration logging submits elapsed values to a duration/add metric using `record_metric_iOS` by default.

Lockouts Client 0.2 reads **Blocks → Temporary Unlocks** from the connected Sheet. Durations, waits and cooldowns use the same rules as Allowed. Each Chrome profile keeps separate timers. Only an explicit metric hook records an unlock. Options that run Apple Shortcuts are unavailable on desktop.

To update, replace the files in the existing unpacked folder and click **Reload** on the extension card. The alarms permission lets Chrome recheck an active protected site when temporary access ends.
