// Build-time replacement. No network, user configuration or secrets in this bundle.
const sources = /* OPENHABITS_BUNDLE */ null;
if (!sources) throw new Error("Use the OpenHabits shortcut generated from this release.");
const fs = FileManager.iCloud();
let root;
try { root = fs.bookmarkedPath("Shortcuts"); } catch (_) {}
if (!root && typeof FileManager.bookmarkedPath === "function") root = FileManager.bookmarkedPath("Shortcuts");
if (!root) throw new Error("In Scriptable create the Shortcuts bookmark for iCloud Drive/Shortcuts.");
const dir = fs.joinPath(fs.joinPath(root, "OpenHabits"), "OpenHabits Metrics");
function read(path) {
  if (!fs.fileExists(path)) return "";
  if (!fs.isFileDownloaded(path)) throw new Error("Download " + fs.fileName(path, true) + " in Files first.");
  return fs.readString(path);
}
const stored = read(fs.joinPath(dir, "settings.json"));
const settings = stored.trim() ? JSON.parse(stored) : {};
const changed = [];
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
for (const [name, source] of Object.entries(sources)) {
  const path = fs.joinPath(fs.documentsDirectory(), name);
  const previous = read(path);
  if (previous === source) continue;
  if (!source || !source.includes("Script.complete()")) throw new Error("Invalid script " + name);
  new AsyncFunction(source);
  changed.push({path, previous, source});
}
// Validate the whole bundle before replacing any managed file. Retain local edits.
for (const {path, previous, source} of changed) {
  if (previous) fs.writeString(path + "." + Date.now() + ".bak", previous);
  fs.writeString(path, source);
}
Script.setShortcutOutput({needsSetup:!settings.webAppId || !settings.openHabitsSecret,
  webAppId:settings.webAppId || ""});
Script.complete();
