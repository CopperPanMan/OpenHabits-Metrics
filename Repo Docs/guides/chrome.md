# Chrome website protection

The extension redirects configured websites to a block page. Connect it to your Metrics web app to apply [blocking rules](rules.md) on your computer.

## Install

1. Download or clone this repository and extract it if needed.
2. Open `chrome://extensions` in Chrome and enable **Developer mode**.
3. Choose **Load unpacked** and select the repository's **Chrome Extension** folder.
4. Open **Lockouts Client → Details → Extension options**.
5. Enter the domains to protect, your complete Apps Script `/exec` URL, and the same shared secret used in [basic setup](../setup.md). Save settings.

Domains also match their subdomains. Keep **Metric logging key** as `record_metric_iOS` for the provided server. Without a server URL, the extension can block the configured sites locally, but cannot use your Sheet's task/rationing rules.

## Test a rule

Use a task block requiring an unlogged completion metric. Open a protected website: you should see the block page. Log the metric, then retry the website; it should be allowed. For scheduled presets, use the global preset calendar configuration in [Rules and presets](rules.md#different-rules-on-different-days).

## Log website time

Create a duration metric with **Add**, such as `desktop_screen_time`. In extension options, enable screentime logging and enter that **Screen-time duration metric ID**. Apply your Sheet configuration before testing.

The extension times a protected website while its tab is active, its window is focused, the user is non-idle, and the server permits access. Leaving that session submits its elapsed duration. It does not collect all computer use. If you want phone and desktop use combined, configure both clients to add to the same metric; otherwise use distinct IDs.

Check the duration cell after a short permitted session. A duration block should refer to this same metric ID if it is meant to enforce that usage.

## Temporary unlocks

1. In the OpenHabits Config Editor, open **Blocks → Temporary Unlocks**. Set the order, wait, maximum access and cooldown for each option. Apply the configuration to the Sheet.
2. Open a blocked website. The page reads the options from the existing `config_snapshot` endpoint. A zero wait grants access immediately. Otherwise, click once to start the wait and again within five minutes after it finishes. Clicking early restarts the wait. Choosing another option replaces the pending request.
3. Check the expiry time. Configured access ends on a whole minute, up to 59 seconds early. Chrome rechecks the active protected site at expiry. Each cooldown starts then and applies only to that option, across protected sites in this profile. The phone and other profiles have independent clocks.

**On unlock → Log a metric** sends one recording per grant. Use a timestamp metric without a value or supply an explicit value for a numeric metric. No built-in unlock or session metrics are sent. A **Run a Shortcut** option is marked iPhone only and cannot grant website access.

The worker shares the list for up to one minute. After changing settings, reopen the site after that minute. Empty or fully disabled lists offer no unlocks. If Chrome already received a blocked decision but cannot read valid unlock settings, the block page offers **Retry**.

With no server URL or a Sheet that omits the entire Temporary Unlocks section, local options apply. These default to a 60-second wait for 20 minutes or a 30-second wait for 10 minutes. Only the optional local Illegal Unlock metric can be recorded in this mode, and only with a server.

## Update and troubleshoot

Replace files inside the existing unpacked folder and select **Reload** on the Lockouts Client card at `chrome://extensions`. Version 0.2 uses the alarms permission to recheck access at expiry. Keep the same folder to retain local settings. Sheet edits need no extension reinstall. Check the URL, secret and [server troubleshooting steps](maintenance.md#troubleshooting) if requests fail.

With a server URL configured, the desktop extension fails open: connection failures, timeouts, HTTP errors, authentication/configuration errors, and unreadable decisions allow website access. A notification explains the problem, at most once per minute and subject to your notification setting. Transient failures are retried once; each attempt has a three-second timeout. A valid blocked decision still redirects to the block page with the rule's explanation. After an outage, the next navigation or tab activation checks the server again, including when screen-time logging is enabled.

Logging is best effort, has a three-second timeout, and never holds up a temporary unlock or navigation. Failed recordings are not automatically replayed because an ambiguous timeout may already have recorded an additive duration. Without a server URL, the documented local blocking mode still blocks your configured sites.
