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
const backupStamp = Date.now();
for (const {path,previous} of changed) {
  if (!fs.fileExists(path)) continue;
  const backup = path + "." + backupStamp + ".bak";
  if (fs.fileExists(backup)) throw Error("An OpenHabits upgrade is already in progress.");
  fs.writeString(backup,previous);
  if (fs.readString(backup) !== previous) throw Error("Could not verify an OpenHabits backup.");
}
const applied = [];
try {
  for (const file of changed) {
    if (read(file.path) !== file.previous) throw Error("OpenHabits changed during installation. Please retry.");
    applied.push({...file, existed:fs.fileExists(file.path)});
    fs.writeString(file.path,file.source);
    if (fs.readString(file.path) !== file.source) throw Error("OpenHabits script verification failed.");
  }
} catch (error) {
  let incomplete = false;
  for (const file of applied.reverse()) {
    try {
      if (file.existed) fs.writeString(file.path,file.previous);
      else if (fs.fileExists(file.path)) fs.remove(file.path);
    } catch (_) { incomplete = true; }
  }
  if (incomplete) throw Error("Could not restore every script. Check the OpenHabits backups in Scriptable.");
  throw error;
}
Script.setShortcutOutput({needsSetup:!settings.webAppId || !settings.openHabitsSecret,
  webAppId:settings.webAppId || ""});
Script.complete();
