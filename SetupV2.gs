/**
 * OpenHabits Setup Experience V2.
 *
 * Mutable configuration lives in a protected, hidden sheet.  This file keeps
 * all administration behind functions invoked by the spreadsheet owner; the
 * public logging endpoint remains strict and never creates rows.
 */
var OPENHABITS_CONFIG_SHEET = '_OpenHabits Config';
var OPENHABITS_CONFIG_SCHEMA = 2;
var OPENHABITS_CONFIG_CACHE_KEY = 'openhabits-config-v2';
var OPENHABITS_BOUND_ID_KEY = 'OPENHABITS_BOUND_SPREADSHEET_ID';
var OPENHABITS_CONFIG_EDITOR_URL = 'https://copperpanman.github.io/OpenHabits-Metrics/';
var OPENHABITS_AUTO_OPEN_PROPERTY = 'openhabits-auto-open';

function openHabitsLoadAppConfig_() {
  var fallback = getCodeBackedAppConfig();
  try {
    var stored = openHabitsReadStoredConfig_();
    return stored && stored.config ? stored.config : fallback;
  } catch (error) {
    console.warn('OpenHabits stored config ignored: ' + error.message);
    return fallback;
  }
}

function openHabitsValidateConfig_(config) {
  var errors = [];
  var ids = {};
  if (!config || typeof config !== 'object' || Array.isArray(config)) return { ok: false, errors: ['Configuration must be a JSON object.'], warnings: [] };
  if (!config.trackingSheetName || typeof config.trackingSheetName !== 'string') errors.push('trackingSheetName is required.');
  if (!Array.isArray(config.metricSettings)) errors.push('metricSettings must be an array.');
  (Array.isArray(config.metricSettings) ? config.metricSettings : []).forEach(function (metric, index) {
    var label = 'metricSettings[' + index + ']';
    if (!metric || typeof metric !== 'object') { errors.push(label + ' must be an object.'); return; }
    var id = String(metric.metricID || '').trim();
    if (!id) errors.push(label + '.metricID is required.');
    else if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(id)) errors.push(label + '.metricID may only contain letters, numbers, underscores, and hyphens.');
    else if (ids[id] !== undefined) errors.push('Duplicate metricID: ' + id + '.');
    else ids[id] = index;
    if (!metric.displayName) errors.push(label + '.displayName is required.');
    if (['text', 'number', 'duration', 'timestamp'].indexOf(metric.dataType) < 0) errors.push(label + '.dataType must be text, number, duration, or timestamp.');
    if (metric.recordType === 'add' && ['number', 'duration'].indexOf(metric.dataType) < 0) errors.push(label + ' can only use add with number or duration.');
    var timestampWriteMode = metric.timestampSettings && metric.timestampSettings.writeMode || 'now';
    if (metric.dataType !== 'timestamp' && timestampWriteMode !== 'now') errors.push(label + ' timestamp write modes require timestamp data.');
    if (timestampWriteMode !== 'now' && timestampWriteMode !== 'due_by') errors.push(label + ' has an invalid timestamp write mode.');
    if (timestampWriteMode === 'due_by' && (!Array.isArray(metric.dates) || metric.dates.length === 0)) errors.push(label + ' due-by timestamps require at least one date rule.');
    if (timestampWriteMode === 'due_by') {
      (metric.dates || []).forEach(function (dateRule, dateIndex) {
        if (!Array.isArray(dateRule) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(dateRule[1] || ''))) errors.push(label + '.dates[' + dateIndex + '] requires a due-by time in HH:MM format.');
      });
    }
  });
  errors = errors.concat(openHabitsValidateStorageIds_(config));
  if (config.loggerMenu !== undefined && !errors.length) {
    try { openHabitsLoggerSnapshot_(config); }
    catch (error) { errors.push(error.message); }
  }
  openHabitsTemporaryUnlockIssues_(config).forEach(function (issue) { errors.push(issue.message); });
  var blockIds = {};
  var blocks = ((config.lockouts || {}).blocks) || [];
  if (!Array.isArray(blocks)) {
    errors.push('lockouts.blocks must be an array.');
    blocks = [];
  }
  blocks.forEach(function (block, index) {
    var blockId = String(block && block.id || '').trim();
    if (!blockId) errors.push('lockouts.blocks[' + index + '].id is required.');
    else if (blockIds[blockId]) errors.push('Duplicate lockout block ID: ' + blockId + '.');
    else blockIds[blockId] = true;
  });
  return { ok: errors.length === 0, errors: errors, warnings: [] };
}

// Supporting rows are write destinations, not references to logged metrics.
function openHabitsValidateStorageIds_(config) {
  var errors = [];
  var owners = Object.create(null);
  var metrics = Array.isArray(config.metricSettings) ? config.metricSettings : [];
  function reserve(id, label) {
    if (typeof id === 'string') id = id.trim();
    if (typeof id === 'string' && id && !owners[id]) owners[id] = label;
  }
  function add(id, label) {
    if (id === undefined || id === null || id === '') return;
    if (typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(id)) {
      errors.push(label + ' may only contain letters, numbers, underscores, and hyphens, starting with a letter or number.');
      return;
    }
    if (owners[id]) errors.push('Row ID "' + id + '" is shared by ' + owners[id] + ' and ' + label + '. Use a unique ID for each measurement, points, streak, and total row.');
    else owners[id] = label;
  }
  metrics.forEach(function (metric) {
    if (metric) reserve(metric.metricID, 'Metric ID for "' + metric.metricID + '"');
  });
  var globals = (config.lockouts || {}).globals || {};
  reserve(globals.cumulativeScreentimeID, 'Cumulative Screen Time ID');
  add(config.dailyPointsID, 'Daily Points ID');
  add(config.cumulativePointsID, 'Cumulative Points ID');
  metrics.forEach(function (metric) {
    if (!metric) return;
    var points = metric.points || {};
    var name = ' for metric "' + (metric.metricID || 'unnamed') + '"';
    if (Number(points.value || 0) !== 0 && !points.pointsID) errors.push('Points ID' + name + ' is required when the point value is nonzero.');
    add(points.pointsID, 'Points ID' + name);
    add((metric.streaks || {}).streaksID, 'Streak ID' + name);
  });
  return errors;
}

function openHabitsCollectRequiredRows_(config) {
  var rows = {};
  function add(id, label, kind) {
    id = typeof id === 'string' ? id.trim() : '';
    if (id && !rows[id]) rows[id] = { id: id, label: label || id, kind: kind || 'reference' };
  }
  (config.metricSettings || []).forEach(function (metric) {
    var name = metric.displayName || metric.metricID;
    add(metric.metricID, name, 'metric');
    add(metric.streaks && metric.streaks.streaksID, name + ' streak');
    add(metric.points && metric.points.pointsID, name + ' points');
  });
  add(config.dailyPointsID, 'Points today');
  add(config.cumulativePointsID, 'Points all time');
  var lockouts = config.lockouts || {};
  add(lockouts.globals && lockouts.globals.cumulativeScreentimeID, 'Cumulative screen time');
  (Array.isArray(lockouts.blocks) ? lockouts.blocks : []).forEach(function (block) {
    var specific = block.typeSpecific || {};
    add(specific.duration && specific.duration.screenTimeID, (block.id || 'Lockout') + ' screen time');
    (specific.task_block_IDs || []).forEach(function (id) { add(id, id); });
    add(specific.firstXMinutes && specific.firstXMinutes.timestampID, (block.id || 'Lockout') + ' timestamp');
  });
  return Object.keys(rows).map(function (id) { return rows[id]; });
}

function openHabitsPlanReconciliation_(config, existingRows) {
  var required = openHabitsCollectRequiredRows_(config);
  var seen = {};
  var duplicates = [];
  (existingRows || []).forEach(function (row) {
    var id = String((Array.isArray(row) ? row[0] : row.id) || '').trim();
    if (!id) return;
    if (seen[id]) duplicates.push(id); else seen[id] = true;
  });
  var missing = required.filter(function (row) { return !seen[row.id]; });
  var requiredMap = {};
  required.forEach(function (row) { requiredMap[row.id] = true; });
  var unused = Object.keys(seen).filter(function (id) { return !requiredMap[id]; });
  return { ok: duplicates.length === 0, required: required, missing: missing, duplicates: duplicates, retainedUnreferenced: unused };
}

// Only Sheet UI entry points register the actual container. A copied project
// can repair a stale automatic binding without changing a manual override.
function openHabitsRegisterBoundSheet_() {
  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (!active) return;
  var id = active.getId();
  var properties = PropertiesService.getScriptProperties();
  if (id && properties.getProperty(OPENHABITS_BOUND_ID_KEY) !== id) {
    properties.setProperty(OPENHABITS_BOUND_ID_KEY, id);
    CacheService.getScriptCache().remove(OPENHABITS_CONFIG_CACHE_KEY);
  }
}

function openHabitsSpreadsheet_() {
  var active;
  try { active = SpreadsheetApp.getActiveSpreadsheet(); }
  catch (error) { /* The deployed web app has no active document. */ }
  if (active) return active;
  var properties = PropertiesService.getScriptProperties();
  var propertyName = getCodeBackedAppConfig().scriptProperties.spreadsheetId;
  var id = properties.getProperty(propertyName);
  if (!id && propertyName !== 'spreadsheetId') id = properties.getProperty('spreadsheetId');
  if (!id) id = properties.getProperty(OPENHABITS_BOUND_ID_KEY);
  if (!id) {
    throw new Error('Open OpenHabits from the Sheet menu once to connect this copy. For a standalone deployment, set the spreadsheet ID script property.');
  }
  return SpreadsheetApp.openById(id);
}

function openHabitsReadStoredConfig_() {
  var cache = CacheService.getScriptCache();
  var cached = cache.get(OPENHABITS_CONFIG_CACHE_KEY);
  if (cached) return JSON.parse(cached);
  var sheet = openHabitsSpreadsheet_().getSheetByName(OPENHABITS_CONFIG_SHEET);
  if (!sheet || sheet.getLastRow() < 5 || !String(sheet.getRange('B5').getValue() || '').trim()) return null;
  var record = {
    schemaVersion: Number(sheet.getRange('B2').getValue()),
    revision: Number(sheet.getRange('B3').getValue()),
    updatedAt: String(sheet.getRange('B4').getValue()),
    config: JSON.parse(String(sheet.getRange('B5').getValue()))
  };
  var validation;
  if (record.schemaVersion !== OPENHABITS_CONFIG_SCHEMA) throw new Error('Unsupported config schema ' + record.schemaVersion + '.');
  validation = openHabitsValidateConfig_(record.config);
  if (!validation.ok) {
    var previousJson = String(sheet.getRange('B7').getValue() || '');
    if (!previousJson) throw new Error(validation.errors.join(' '));
    record.config = JSON.parse(previousJson);
    record.revision = Number(sheet.getRange('B6').getValue()) || record.revision;
    validation = openHabitsValidateConfig_(record.config);
    if (!validation.ok) throw new Error('Active and previous configurations are invalid. ' + validation.errors.join(' '));
    console.warn('OpenHabits is using the previous valid configuration because the active revision is invalid.');
  }
  cache.put(OPENHABITS_CONFIG_CACHE_KEY, JSON.stringify(record), 21600);
  return record;
}

function openHabitsEnsureConfigSheet_() {
  var spreadsheet = openHabitsSpreadsheet_();
  var sheet = spreadsheet.getSheetByName(OPENHABITS_CONFIG_SHEET);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(OPENHABITS_CONFIG_SHEET);
    sheet.getRange('A1:B7').setValues([
      ['OpenHabits configuration', 'Do not edit this protected data manually'],
      ['Schema version', ''], ['Active revision', ''], ['Updated at', ''],
      ['Active JSON', ''], ['Previous revision', ''], ['Previous JSON', '']
    ]);
  }
  sheet.hideSheet();
  try { if (!sheet.getProtections(SpreadsheetApp.ProtectionType.SHEET).length) sheet.protect().setDescription('Managed by OpenHabits'); } catch (ignore) {}
  return sheet;
}

function openHabitsPreviewConfig(configJson) {
  var config;
  try { config = typeof configJson === 'string' ? JSON.parse(configJson) : configJson; } catch (error) { return { ok: false, errors: ['Invalid JSON: ' + error.message] }; }
  var validation = openHabitsValidateConfig_(config);
  if (!validation.ok) return validation;
  var referenceErrors = openHabitsValidateBlockReferences_(config);
  if (referenceErrors.length) return { ok: false, errors: referenceErrors, warnings: [] };
  var tracking = openHabitsSpreadsheet_().getSheetByName(config.trackingSheetName);
  var values = tracking && tracking.getLastRow() ? openHabitsReadIdAndLabelRows_(tracking, config) : [];
  var plan = openHabitsPlanReconciliation_(config, values.slice(1));
  return { ok: plan.ok, errors: plan.duplicates.length ? ['Duplicate Tracking Data IDs: ' + plan.duplicates.join(', ')] : [], warnings: validation.warnings, plan: plan };
}

// Validate new saves without preventing older configurations from loading for repair.
// Only the active rule type's references matter; other type settings may be retained.
function openHabitsValidateBlockReferences_(config) {
  var errors = [];
  var metrics = config.metricSettings || [];
  (((config.lockouts || {}).blocks) || []).forEach(function (block, index) {
    if (!block) return;
    var specific = block.typeSpecific || {};
    var references, expectedType, field;
    if (block.type === 'duration_block') {
      references = [(specific.duration || {}).screenTimeID];
      expectedType = 'duration'; field = 'Screen Time Metric ID';
    } else if (block.type === 'firstXMinutesAfterTimestamp_block') {
      references = [(specific.firstXMinutes || {}).timestampID];
      expectedType = 'timestamp'; field = 'Timestamp Metric ID';
    } else if (block.type === 'task_block') {
      references = Array.isArray(specific.task_block_IDs) ? specific.task_block_IDs : [];
      field = 'Required Metric ID';
      if (!references.length) errors.push('Block ' + (index + 1) + ': choose at least one required metric.');
    } else return;
    references.forEach(function (id) {
      var label = 'Block ' + (index + 1) + ': ';
      var metric = metrics.find(function (metric) { return metric.metricID === id; });
      if (typeof id !== 'string' || !id.trim()) errors.push(label + field + ' is required.');
      else if (!metric) errors.push(label + 'referenced Metric ID "' + id + '" was not found.');
      else if (expectedType && metric.dataType !== expectedType) errors.push(label + field + ' must reference a ' + expectedType + ' metric; "' + id + '" is ' + metric.dataType + '.');
    });
  });
  return errors;
}

function openHabitsSaveAndApply(configJson, options) {
  options = options || {};
  var config;
  try { config = typeof configJson === 'string' ? JSON.parse(configJson) : configJson; } catch (error) { return { ok: false, errors: ['Invalid JSON: ' + error.message] }; }
  var preview = openHabitsPreviewConfig(config);
  if (!preview.ok) return preview;
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sheet = openHabitsEnsureConfigSheet_();
    var oldRevision = Number(sheet.getRange('B3').getValue()) || 0;
    var oldJson = String(sheet.getRange('B5').getValue() || '');
    var revision = oldRevision + 1;
    var added = [];
    // Reconciliation only appends/fills rows, so do it before activating the new
    // revision. A Sheet write failure can never leave a half-activated config.
    if (options.reconcile !== false) added = openHabitsApplyReconciliation_(config, preview.plan);
    sheet.getRange('B6:B7').setValues([[oldRevision], [oldJson]]);
    var record = { schemaVersion: OPENHABITS_CONFIG_SCHEMA, revision: revision, updatedAt: new Date().toISOString(), config: config };
    sheet.getRange('B2:B5').setValues([[record.schemaVersion], [record.revision], [record.updatedAt], [JSON.stringify(config)]]);
    CacheService.getScriptCache().put(OPENHABITS_CONFIG_CACHE_KEY, JSON.stringify(record), 21600);
    return { ok: true, revision: revision, addedRows: added, retainedUnreferenced: preview.plan.retainedUnreferenced, warnings: preview.warnings || [] };
  } finally { lock.releaseLock(); }
}

function openHabitsApplyReconciliation_(config, plan) {
  var spreadsheet = openHabitsSpreadsheet_();
  var tracking = spreadsheet.getSheetByName(config.trackingSheetName);
  if (!tracking) {
    tracking = spreadsheet.insertSheet(config.trackingSheetName);
    tracking.getRange(1, 1, 1, 3).setValues([['Metric ID', 'Metric', new Date()]]);
  }
  var idColumn = config.sheetConfig && config.sheetConfig.taskIdColumn || 1;
  var labelColumn = config.sheetConfig && config.sheetConfig.labelColumn || 2;
  openHabitsFillBlankLabels_(tracking, config, plan.required);
  if (!plan.missing.length) return [];
  var start = Math.max(2, tracking.getLastRow() + 1);
  var width = Math.max(idColumn, labelColumn);
  var output = plan.missing.map(function (row) {
    var values = new Array(width);
    for (var i = 0; i < width; i++) values[i] = '';
    values[idColumn - 1] = row.id;
    values[labelColumn - 1] = row.label;
    return values;
  });
  tracking.getRange(start, 1, output.length, width).setValues(output);
  return plan.missing;
}

function openHabitsReadIdAndLabelRows_(tracking, config) {
  var lastRow = tracking.getLastRow();
  if (!lastRow) return [];
  var idColumn = config.sheetConfig && config.sheetConfig.taskIdColumn || 1;
  var labelColumn = config.sheetConfig && config.sheetConfig.labelColumn || 2;
  var firstColumn = Math.min(idColumn, labelColumn);
  var values = tracking.getRange(1, firstColumn, lastRow, Math.abs(labelColumn - idColumn) + 1).getValues();
  return values.map(function (row) { return [row[idColumn - firstColumn], row[labelColumn - firstColumn]]; });
}

function openHabitsFillBlankLabels_(tracking, config, requiredRows) {
  if (tracking.getLastRow() < 2) return;
  var idColumn = config.sheetConfig && config.sheetConfig.taskIdColumn || 1;
  var labelColumn = config.sheetConfig && config.sheetConfig.labelColumn || 2;
  var rows = openHabitsReadIdAndLabelRows_(tracking, config);
  var labels = {};
  requiredRows.forEach(function (row) { labels[row.id] = row.label; });
  rows.slice(1).forEach(function (row, index) {
    var id = String(row[0] || '').trim();
    if (id && labels[id] && !String(row[1] || '').trim()) tracking.getRange(index + 2, labelColumn).setValue(labels[id]);
  });
}

function openHabitsUndoLastConfigChange() {
  var sheet = openHabitsEnsureConfigSheet_();
  var json = String(sheet.getRange('B7').getValue() || '');
  if (!json) return { ok: false, errors: ['There is no previous configuration to restore.'] };
  return openHabitsSaveAndApply(json, { reconcile: true });
}

function openHabitsImportCodeConfig() { return openHabitsSaveAndApply(getCodeBackedAppConfig(), { reconcile: true }); }

function openHabitsGetEditorBootstrap() {
  var stored = openHabitsReadStoredConfig_();
  return { config: stored ? stored.config : getCodeBackedAppConfig(), revision: stored ? stored.revision : 0, status: openHabitsSetupStatus() };
}

function openHabitsGetConfigBridgeData() {
  var stored = openHabitsReadStoredConfig_();
  var sheet = openHabitsSpreadsheet_().getSheetByName(OPENHABITS_CONFIG_SHEET);
  return {
    configJson: JSON.stringify(stored ? stored.config : getCodeBackedAppConfig(), null, 2),
    updatedAt: stored ? stored.updatedAt : '',
    editorUrl: OPENHABITS_CONFIG_EDITOR_URL,
    autoOpen: openHabitsShouldAutoOpen_(),
    hasPreviousConfig: !!(sheet && String(sheet.getRange('B7').getValue() || '').trim()),
    status: openHabitsSetupStatus()
  };
}

function openHabitsSetupStatus() {
  var checks = [];
  var spreadsheet = openHabitsSpreadsheet_();
  var stored;
  try { stored = openHabitsReadStoredConfig_(); checks.push({ id: 'config', state: stored ? 'pass' : 'warning', message: stored ? 'The saved configuration is valid.' : 'Using the bundled configuration until your first save.' }); }
  catch (error) { checks.push({ id: 'config', state: 'fail', message: error.message }); }
  var config = stored ? stored.config : getCodeBackedAppConfig();
  var tracking = spreadsheet.getSheetByName(config.trackingSheetName);
  checks.push({ id: 'tracking', state: tracking ? 'pass' : 'fail', message: tracking ? config.trackingSheetName + ' exists.' : config.trackingSheetName + ' is missing.' });
  if (tracking) {
    var rows = openHabitsReadIdAndLabelRows_(tracking, config).slice(1);
    var plan = openHabitsPlanReconciliation_(config, rows);
    checks.push({ id: 'rows', state: plan.duplicates.length ? 'fail' : plan.missing.length ? 'warning' : 'pass', message: plan.duplicates.length ? 'Duplicate IDs: ' + plan.duplicates.join(', ') : plan.missing.length ? plan.missing.length + ' required rows are missing.' : 'All required rows are present.' });
  }
  checks.push({ id: 'timezone', state: Session.getScriptTimeZone() ? 'pass' : 'fail', message: 'Script timezone: ' + (Session.getScriptTimeZone() || 'not set') });
  checks.push({ id: 'secret', state: PropertiesService.getScriptProperties().getProperty('OPENHABITS_SECRET') ? 'pass' : 'warning', message: PropertiesService.getScriptProperties().getProperty('OPENHABITS_SECRET') ? 'Request secret is configured.' : 'Add OPENHABITS_SECRET before connecting clients.' });
  return { ok: !checks.some(function (check) { return check.state === 'fail'; }), checks: checks };
}

function onOpen() {
  var menu = SpreadsheetApp.getUi().createMenu('OpenHabits')
    .addItem('Open OpenHabits', 'openHabitsShowLauncher');
  if (typeof openHabitsCorrectSelection === 'function') menu.addItem('Correct Recording', 'openHabitsCorrectSelection');
  menu.addToUi();
  // The sidebar may be disabled or need authorization. Register separately.
  try { openHabitsRegisterBoundSheet_(); }
  catch (error) { console.warn('Open OpenHabits from the Sheet menu to finish connecting this copy.'); }
  // A restricted simple trigger can add a menu but lack the permission to
  // show a sidebar. Keep the manual action available for authorization.
  if (openHabitsShouldAutoOpen_()) {
    try { openHabitsShowLauncher(); }
    catch (error) { console.warn('OpenHabits sidebar unavailable on open. Use OpenHabits → Open OpenHabits.'); }
  }
}

function openHabitsInclude_(filename) { return HtmlService.createHtmlOutputFromFile(filename).getContent(); }
function openHabitsShowLauncher() {
  openHabitsRegisterBoundSheet_();
  var template = HtmlService.createTemplateFromFile('SetupV2Launcher');
  template.editorUrl = OPENHABITS_CONFIG_EDITOR_URL;
  SpreadsheetApp.getUi().showSidebar(template.evaluate().setTitle('OpenHabits'));
}

function openHabitsShouldAutoOpen_() {
  try { return PropertiesService.getUserProperties().getProperty(OPENHABITS_AUTO_OPEN_PROPERTY) !== 'false'; }
  catch (ignore) { return true; }
}

function openHabitsSetAutoOpen(enabled) {
  PropertiesService.getUserProperties().setProperty(OPENHABITS_AUTO_OPEN_PROPERTY, enabled ? 'true' : 'false');
  return { ok: true, autoOpen: !!enabled };
}

function openHabitsRepairMetricRows() {
  var stored = openHabitsReadStoredConfig_();
  var config = stored ? stored.config : getCodeBackedAppConfig();
  var preview = openHabitsPreviewConfig(config);
  if (!preview.ok) return preview;
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var added = openHabitsApplyReconciliation_(config, preview.plan);
    return { ok: true, addedRows: added, retainedUnreferenced: preview.plan.retainedUnreferenced };
  } finally { lock.releaseLock(); }
}

// Validate the opt-in configuration and project only the fields the phone needs.
// Missing menu = legacy config. Empty items = intentionally empty menu.
function openHabitsLoggerSnapshot_(config) {
  var menu = config.loggerMenu;
  if (menu === undefined) return null;
  if (!menu || menu.version !== 1 || !Array.isArray(menu.items) ||
      ['completedLast', 'showPoints'].some(function (k) { return menu[k] !== undefined && typeof menu[k] !== 'boolean'; })) {
    throw new Error('Logger Menu requires version 1, a list of items and boolean menu switches.');
  }

  var metrics = config.metricSettings.map(function (m) {
    var entry = { metricID: m.metricID, displayName: m.displayName, dataType: m.dataType, recordType: m.recordType || 'overwrite' };
    if (m.dataType === 'number' && m.inputMode === 'completion') entry.inputMode = 'completion';
    if (typeof m.loggerPrompt === 'string' && m.loggerPrompt.trim()) entry.prompt = m.loggerPrompt.trim();
    return entry;
  });
  var byID = Object.create(null);
  metrics.forEach(function (m) { byID[m.metricID] = m; });
  if (menu.progress !== undefined) {
    var pinned = Object.create(null);
    if (!menu.progress || !Array.isArray(menu.progress.pins)) throw new Error('Progress requires a list of pinned metrics.');
    menu.progress.pins.forEach(function(pin) {
      if (!pin || typeof pin.metricID !== 'string' || !byID[pin.metricID] || pinned[pin.metricID] ||
          (pin.lowerBetter !== undefined && typeof pin.lowerBetter !== 'boolean')) {
        throw new Error('Choose each configured Progress metric once and check its comparison direction.');
      }
      pinned[pin.metricID] = true;
    });
  }
  var ids = Object.create(null);
  var items = menu.items.map(function (item, index) {
    function check(valid, message) {
      if (!valid) throw new Error('Logger item ' + (index + 1) + ' — ' + message);
    }
    check(item && typeof item.id === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(item.id) && !ids[item.id], 'Choose a unique ID using letters, digits, underscores or hyphens.');
    ids[item.id] = true;
    var result = { id: item.id, action: item.action };
    ['hidden', 'completedLast'].forEach(function (key) {
      if (item[key] === undefined) return;
      check(typeof item[key] === 'boolean', key + ' must be a checkbox.');
      result[key] = item[key];
    });
    if (item.name !== undefined) {
      check(typeof item.name === 'string', 'Use a text label.');
      if (item.name.trim()) result.name = item.name.trim();
    }
    function shortcut(name) {
      check(typeof name === 'string' && name.trim() && name.trim().toLowerCase() !== 'openhabits', 'Choose an existing shortcut other than OpenHabits.');
      return name.trim();
    }
    if (item.action === 'shortcut') {
      result.shortcut = shortcut(item.shortcut);
      if (item.input !== undefined) {
        check(typeof item.input === 'string', 'Use text for the shortcut input.');
        result.input = item.input;
      }
    } else if (item.action === 'timer') {
      check(typeof item.metricID === 'string' && byID[item.metricID] && byID[item.metricID].dataType === 'duration', 'Choose a duration metric.');
      result.metricID = item.metricID;
      if (item.onStart) result.onStart = shortcut(item.onStart);
      if (item.onStop) result.onStop = shortcut(item.onStop);
    } else {
      check(item.action === 'log' && Array.isArray(item.fields) && item.fields.length, 'Choose at least one metric to log.');
      var seen = Object.create(null);
      result.fields = item.fields.map(function (field) {
        var id = field && field.metricID;
        var m = byID[id];
        check(typeof id === 'string' && m && !seen[id], 'Choose each configured metric only once.');
        seen[id] = true;
        var f = { metricID: id };
        if (field.prompt !== undefined) {
          check(typeof field.prompt === 'string', 'Use text for the input prompt.');
          if (field.prompt.trim()) f.prompt = field.prompt.trim();
        }
        if (field.value !== undefined) {
          var v = field.value;
          check((m.dataType === 'number' && Number.isFinite(v) && (m.inputMode !== 'completion' || v === 1)) ||
            (m.dataType === 'text' && typeof v === 'string' && v.trim()) ||
            (m.dataType === 'duration' && typeof v === 'string' && /^-?\d{2,}:[0-5]\d:[0-5]\d$/.test(v)),
            'Invalid fixed value for ' + id + '.');
          f.value = v;
        }
        return f;
      });
    }
    return result;
  });
  return { version: 1, completedLast: menu.completedLast === true, showPoints: menu.showPoints !== false, items: items, metrics: metrics };
}

// Shared contract with the Config Editor and the bound Sheet. Keep both
// validators in sync so a pasted configuration receives the same checks.
function openHabitsTemporaryUnlockIssues_(config) {
  const policy = (config.lockouts || {}).temporaryUnlocks;
  if (policy === undefined) return [];
  if (!policy || policy.version !== 1 || !Array.isArray(policy.items)) {
    return [{message:'Temporary Unlocks requires version 1 and an ordered list of options.'}];
  }
  const ids = new Set(), names = new Set(), errors = [];
  const metrics = Array.isArray(config.metricSettings) ? config.metricSettings : [];
  policy.items.forEach((item,index) => {
    const fail = (field, message) => errors.push({index, field, message:'Unlock option ' + (index+1) + ' · ' + message});
    if (!item || typeof item !== 'object') return fail('Option name','Invalid option.');
    if (typeof item.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(item.id) || ids.has(item.id)) {
      fail('Option name','Each option needs a unique ID.');
    }
    ids.add(item.id);
    const name = typeof item.name === 'string' ? item.name.trim().toLowerCase() : '';
    if (!name || /[\r\n]/.test(name) || names.has(name)) fail('Option name','Choose a unique name on one line.');
    names.add(name);
    if (typeof item.enabled !== 'boolean') fail('Enabled','Choose whether this option is enabled.');
    if (!Number.isSafeInteger(item.waitSeconds) || item.waitSeconds < 0 || item.waitSeconds > 86400) {
      fail('Wait (seconds)','Use a whole number of seconds from 0 to 86400.');
    }
    if (!Number.isSafeInteger(item.accessMinutes) || item.accessMinutes < 2 || item.accessMinutes > 1440) {
      fail('Access up to (minutes)','Use 2 to 1440 whole minutes for the expiry alarm.');
    }
    if (!Number.isSafeInteger(item.cooldownMinutes) || item.cooldownMinutes < 0 ||
        !Number.isSafeInteger(item.cooldownMinutes * 60000) || item.cooldownMinutes * 60000 > 8e15) {
      fail('Cooldown (minutes)','Use a nonnegative whole number of minutes.');
    }
    const hook = item.onUnlock;
    if (hook === undefined) return;
    if (hook && hook.action === 'shortcut') {
      const name = typeof hook.shortcut === 'string' ? hook.shortcut.trim() : '';
      if (!name || /^(allowed|locked|openhabits|openhabits test)$/i.test(name)) {
        fail('Shortcut name','Choose a separate installed shortcut. Avoid a loop back to OpenHabits.');
      }
    } else if (hook && hook.action === 'log') {
      const metric = metrics.find(m => m && m.metricID === hook.metricID);
      if (!metric) return fail('Metric','Select a configured metric.');
      const v = hook.value;
      switch (metric.dataType) {
        case 'number':
          if (!Number.isFinite(v)) fail('Value','Enter a numeric value.');
          break;
        case 'duration':
          if (typeof v !== 'string' || !/^-?\d{2}:[0-5]\d:[0-5]\d$/.test(v)) fail('Value','Use HH:MM:SS for the duration.');
          break;
        case 'text':
          if (typeof v !== 'string' || !v.trim() || /^\s*=/.test(v)) fail('Value','Enter text without a leading formula.');
          break;
        case 'timestamp':
          if (v !== undefined) fail('Metric','A timestamp records the grant time automatically. Reselect this metric.');
          break;
        default: fail('Metric','Unsupported metric type.');
      }
    } else fail('On unlock','Choose a valid action.');
  });
  return errors;
}
