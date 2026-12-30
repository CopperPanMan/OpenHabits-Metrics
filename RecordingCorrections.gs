// Historical corrections operate only on the selected metric rows and their
// configured dependents. Preview never calls ensureTodayColumn_ or writes a cell.
function correctionCheck_(condition, message) {
  if (!condition) throw new Error(message);
}

function withRecordingLock_(work) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try { return work(); }
  finally {
    try { SpreadsheetApp.flush(); }
    finally { lock.releaseLock(); }
  }
}

function correctionDay_(key) {
  var day = new Date(key + 'T00:00:00Z');
  correctionCheck_(typeof key === 'string' && /^\d{4}-\d\d-\d\d$/.test(key) &&
    isFinite(+day) && day.toISOString().slice(0, 10) === key, 'Choose a valid tracking date.');
  return +day / 86400000;
}

// Interpret the wall clock in the Sheet's tracking zone, including the part of
// the following morning inside the extension. Reject skipped/ambiguous DST times.
function correctionTime_(day, time, zone, extension, calendarDate) {
  correctionCheck_(typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time),
    'Enter the actual completion time in HH:MM.');
  var wall = Date.parse(day + 'T' + time + ':00Z');
  var matches = [];
  for (var n = 0; n <= (calendarDate ? 0 : 1); n++) {
    var candidate = wall + n * 86400000;
    var label = new Date(candidate).toISOString().slice(0, 16).replace('T', ' ');
    var offsets = [-43200000, 43200000].map(function (delta) {
      return parseClientNowOffsetMinutes_(Utilities.formatDate(new Date(candidate + delta), zone, 'Z'));
    });
    offsets.forEach(function (offset, i) {
      if (offsets.indexOf(offset) !== i || offset === null) return;
      var date = new Date(candidate - offset * 60000);
      if (Utilities.formatDate(date, zone, 'yyyy-MM-dd HH:mm') === label &&
          (calendarDate || getEffectiveDayKey_(date, extension) === day)) matches.push(date);
    });
  }
  correctionCheck_(matches.length === 1, 'This local time is missing or ambiguous. Check the tracking day and daylight saving time.');
  return matches[0];
}

function correctionNumber_(v, label) {
  var number = parseStoredNumberForAdd_(v);
  correctionCheck_(number !== null, 'Invalid stored number in ' + label + '. Check the Sheet.');
  return number;
}

function correctionValue_(metric, old, tuple, operation, occurred, extension) {
  var type = metric.dataType, existing = isCompletedCellValue_(old);
  var recordType = normalizeRecordType_(metric.recordType);
  if (operation === 'remove') {
    correctionCheck_(tuple.length === 1, 'Erase takes only the metric ID.');
    return '';
  }
  if (operation === 'log' && existing && recordType === 'keep_first') {
    throw new Error('A first value already exists for ' + metric.metricID + '. Choose Overwrite to replace it.');
  }
  if (type === 'timestamp') {
    correctionCheck_(occurred && tuple.length === 1, 'Provide a completion time for the timestamp.');
    if (metric.timestampSettings && metric.timestampSettings.writeMode === 'due_by') {
      var gate = evaluateDueByWriteGate_(metric, occurred, extension);
      correctionCheck_(!gate.warning && !gate.isLate, gate.warning ||
        'Completion was after the deadline for ' + (metric.displayName || metric.metricID) +
        ' on ' + getEffectiveDayKey_(occurred, extension) + '. Nothing was saved. Choose an individual metric to log it separately.');
    }
    return occurred;
  }
  correctionCheck_(tuple.length === 2, 'Enter a value for ' + metric.metricID + '.');
  var value = validateMetricValueForRecord_(type, tuple[1]);
  correctionCheck_(value.ok && value.value !== '', value.error || 'Use Erase to clear a value.');
  if (type === 'text') {
    correctionCheck_(!/^\s*=/.test(value.value), 'Text cannot start with a formula.');
  }
  if (operation === 'log' && recordType === 'add') {
    if (type === 'duration') {
      var prior = parseStoredDurationForAdd_(old);
      correctionCheck_(prior !== null && Math.abs(prior + value.seconds) <= 359999, 'Invalid or out-of-range duration.');
      return secondsToDurationString_(prior + value.seconds);
    }
    correctionCheck_(type === 'number', 'Only numbers and durations support Add.');
    var sum = correctionNumber_(old, metric.metricID) + value.value;
    correctionCheck_(Number.isFinite(sum), 'Number is out of range.');
    return sum;
  }
  return value.value;
}

// Compute a scheduled run in one pass. A missing scheduled calendar day breaks
// it even when there is no physical column. Only seed from before the correction.
function correctionStreaks_(metric, days, values, saved, target, today) {
  var schedule = normalizeScheduledDays_(metric.dates);
  var weekdays = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
  function expected(day) { return !schedule.length || schedule.indexOf(weekdays[((day + 4) % 7 + 7) % 7]) >= 0; }
  var run = 0, results = [];
  // A cutoff change can put two old column headers on one tracking day.
  // Prior columns are read-only. Count completion at most once per day,
  // even when the value and its saved streak are in different columns.
  for (var i = 0; i < days.length;) {
    var day = days[i], first = i, complete = false, seed = 0;
    if (i && day > days[i-1] + 1) {
      for (var gap = days[i-1] + 1; gap < day && gap <= days[i-1] + 7; gap++) {
        if (expected(gap)) { run = 0; break; }
      }
    }
    while (i < days.length && days[i] === day) {
      complete = complete || isCompletedCellValue_(values[i]);
      if (i < target && saved && isCompletedCellValue_(saved[i])) {
        seed = correctionNumber_(saved[i], 'prior streak');
      }
      i++;
    }
    var before = run;
    // Today's unfinished tracking window neither earns nor breaks a streak.
    var pending = day === today && !complete && expected(day);
    if (expected(day) && !pending) run = complete ? run + 1 : 0;
    run = Math.max(run, seed);
    for (var col = first; col < i; col++) results.push({ before: before, after: run, pending:pending });
  }
  // A day may have elapsed without a physical column. Check the schedule
  // through yesterday even if today's column doesn't exist yet.
  var last = days[days.length-1];
  for (var missing = last + 1; missing < today && missing <= last + 7; missing++) {
    if (expected(missing)) { run = 0; break; }
  }
  return { days:results, active:run };
}

function correctionPlan_(request, now) {
  var cfg = getAppConfig(), sheet = sheet1, start = dataStartColumn;
  correctionCheck_(request && typeof request === 'object', 'Provide a correction request.');
  var zone = Session.getScriptTimeZone(), extension = Number(lateExtensionHours || 0);
  var operation = request.operation, entries = request.entries, day = request.day;
  // Old clients send a tracking day. New timestamp forms send an actual
  // calendar date. Resolve that instant once using the normal tracking clock.
  var occurred = null;
  if (request.calendarDate !== undefined) {
    correctionDay_(request.calendarDate);
    correctionCheck_(operation !== 'remove' && Array.isArray(entries) && entries.some(function(e) {
      var m = Array.isArray(e) && getMetricSettingById(e[0]).setting;
      return m && m.dataType === 'timestamp';
    }), 'Choose a tracking day for daily totals and erasures.');
    occurred = correctionTime_(request.calendarDate,request.time,zone,extension,true);
    day = getEffectiveDayKey_(occurred,extension);
  }
  var targetDay = correctionDay_(day);
  correctionCheck_(['log','correct','remove'].indexOf(operation) >= 0 && Array.isArray(entries) && entries.length,
    'Choose Log, Overwrite or Erase and at least one metric.');
  var today = correctionDay_(getEffectiveDayKey_(now, extension));
  correctionCheck_(targetDay <= today, 'Choose a tracking day that has already started.');
  if (!occurred && operation !== 'remove' && request.time) occurred = correctionTime_(day, request.time, zone, extension);
  correctionCheck_(!occurred || +occurred <= +now, 'Completion time is in the future.');
  var width = sheet.getLastColumn() - start + 1;
  correctionCheck_(width > 0, 'Start tracking before correcting a recording.');
  var headers = sheet.getRange(1, start, 1, width).getValues()[0];
  var days = headers.map(function (header) {
    var date = header instanceof Date ? header : new Date(header);
    correctionCheck_(header && isFinite(+date), 'Check the tracking date headers for blanks or invalid dates.');
    return correctionDay_(getEffectiveDayKey_(date, extension));
  });
  for (var d = 1; d < days.length; d++) {
    correctionCheck_(days[d] >= days[d-1], 'Tracking dates must be in chronological order.');
    if (days[d] === days[d-1] && days[d] >= targetDay) {
      var duplicateDate = new Date(days[d] * 86400000).toISOString().slice(0,10);
      throw new Error('Two columns share the tracking day ' + duplicateDate +
        '. Choose a day after that overlap or review the date headers first.');
    }
  }
  correctionCheck_(targetDay >= days[0], 'Choose a date within your tracking history.');
  var target = days.findIndex(function (d) { return d >= targetDay; });
  if (target < 0) target = width;
  var insert = days[target] !== targetDay;
  correctionCheck_(!insert || operation !== 'remove', 'There is no recording on that date.');
  if (insert) days.splice(target, 0, targetDay);
  var stamp = insert ? (occurred || (day === getEffectiveDayKey_(now, extension) ? now :
    correctionTime_(day, '12:00', zone, extension))) : null;
  var locations = Object.create(null);
  sheet.getRange(2, taskIdColumn, sheet.getLastRow()-1, 1).getValues().forEach(function (row, i) {
    var id = String(row[0]).trim();
    locations[id] = id in locations ? null : i+2;
  });
  var rows = Object.create(null);
  function read(id) {
    if (!id) return null;
    correctionCheck_(!rows[id], 'Duplicate or overlapping row ' + id + '.');
    var index = locations[id];
    correctionCheck_(Number.isInteger(index) && index > 1,
      'Missing or duplicate row for ' + id + '. Repair metric rows first.');
    var range = sheet.getRange(index, start, 1, width);
    var old = range.getValues()[0], formulas = range.getFormulas()[0];
    if (insert) { old.splice(target, 0, ''); formulas.splice(target, 0, ''); }
    rows[id] = { index:index, old:old, formulas:formulas, next:old.slice() };
    return rows[id].next;
  }
  function display(value, metric) {
    // Sheets can return duration-formatted cells as fractions of a day.
    // Keep that original value in the write plan for comparison and recovery.
    if (metric.dataType === 'duration' && typeof value === 'number') {
      return secondsToDurationString_(parseStoredDurationForAdd_(value));
    }
    return value instanceof Date ? Utilities.formatDate(value, zone, 'yyyy-MM-dd HH:mm') : value;
  }
  var daily = read(dailyPointsID), cumulative = read(cumulativePointsID);
  var changes = [], deltas = days.map(function () { return 0; });
  var warnings = [];
  entries.forEach(function (tuple) {
    correctionCheck_(Array.isArray(tuple) && typeof tuple[0] === 'string' && tuple[0], 'Invalid metric entry.');
    var id = tuple[0], matches = cfg.metricSettings.filter(function (m) { return m.metricID === id; });
    correctionCheck_(matches.length === 1, 'Unknown or duplicate metric ' + id + '.');
    var metric = matches[0], values = read(id);
    var points = read(metric.points && metric.points.pointsID);
    var streak = read(metric.streaks && metric.streaks.streaksID);
    correctionCheck_(points || !Number(metric.points && metric.points.value),
      'Historical scoring requires a points row for ' + id + '.');
    // Sheets may return a duration as a Date. Read elapsed hours from the
    // displayed row and keep the original cells for rollback and comparison.
    function durationAt(i) {
      var v = values[i];
      if (metric.dataType !== 'duration' || Object.prototype.toString.call(v) !== '[object Date]') return v;
      var row = rows[id];
      if (!row.elapsed) {
        row.elapsed = sheet.getRange(row.index, start, 1, width).getDisplayValues()[0];
        if (insert) row.elapsed.splice(target, 0, '');
      }
      var seconds = parseStoredDurationForAdd_(row.elapsed[i]);
      correctionCheck_(seconds !== null, 'Check duration formatting for ' + id + '. Use [h]:mm:ss.');
      return secondsToDurationString_(seconds);
    }
    var old = durationAt(target);
    correctionCheck_(operation !== 'remove' || isCompletedCellValue_(old),
      'No daily value to remove for ' + id + '. Choose an individual metric.');
    var before = streak ? correctionStreaks_(metric, days, values, streak, target, today).active : null;
    values[target] = correctionValue_(metric, old, tuple, operation, occurred, extension);
    var runs = correctionStreaks_(metric, days, values, streak, target, today);
    var change = { metricID:id, name:metric.displayName || id, previous:display(old, metric), value:display(values[target], metric),
      pointsDelta:0, targetPointsDelta:0, streakBefore:before,
      streakAfter:streak ? runs.active : null };
    if (points && metric.dataType === 'duration' && normalizeRecordType_(metric.recordType) === 'add') {
      warnings.push('Duration points use each day’s rounded total. Individual timed sessions are unavailable.');
    }
    for (var i = target; i < days.length; i++) {
      var complete = isCompletedCellValue_(values[i]);
      if (streak) streak[i] = runs.days[i].pending ? '' : runs.days[i].after;
      if (!points) continue;
      var value = durationAt(i);
      if (complete && metric.dataType === 'duration') {
        var seconds = parseStoredDurationForAdd_(value);
        correctionCheck_(seconds !== null, 'Invalid stored duration for ' + id + '.');
        value = secondsToDurationString_(seconds);
      }
      if (complete && metric.dataType === 'number') correctionNumber_(value, id);
      var award = complete ? calculatePointsDelta_(id, metric.dataType, value, null, getMultiplier_(id, runs.days[i].before)) : 0;
      var delta = award - correctionNumber_(points[i], 'points for ' + id);
      correctionCheck_(Number.isFinite(delta), 'Check scoring settings for ' + id + '.');
      if (complete || points[i] !== '' || i === target) points[i] = award;
      change.pointsDelta += delta;
      if (i === target) change.targetPointsDelta = delta;
      deltas[i] += delta;
    }
    changes.push(change);
  });

  // Keep all unrelated awards and adjustments. Blank cumulative cells inherit
  // the preceding balance, without double-counting an earlier correction.
  var running = 0, carry = 0;
  for (var j = 0; j < days.length; j++) {
    if (cumulative && isCompletedCellValue_(cumulative[j])) carry = correctionNumber_(cumulative[j], 'cumulative points');
    if (j < target) continue;
    running += deltas[j];
    if (daily && deltas[j]) daily[j] = correctionNumber_(daily[j], 'daily points') + deltas[j];
    if (cumulative && (running || (insert && j === target))) cumulative[j] = carry + running;
  }
  var writes = [];
  Object.keys(rows).forEach(function (id) {
    var row = rows[id], batch;
    for (var i = target; i < days.length; i++) {
      if (row.old[i] === row.next[i]) { batch = null; continue; }
      correctionCheck_(!(typeof row.old[i] === 'string' && /^\s*=/.test(row.old[i])),
        'Check the existing formula-like text in ' + id + '.');
      correctionCheck_(!row.formulas[i], 'A formula would be overwritten in ' + id + '. Check the Sheet.');
      if (!batch) {
        batch = {row:row.index, col:start+i, old:[], values:[]};
        writes.push(batch);
      }
      batch.old.push(row.old[i]);
      batch.values.push(row.next[i]);
    }
  });
  correctionCheck_(writes.length, 'No changes to save.');
  var preview = { operation:operation, day:day, through:new Date(days[days.length-1]*86400000).toISOString().slice(0,10),
    timezone:zone, inserted:insert, trackingDays:days.length-target, changes:changes,
    pointsDelta:running, targetPointsDelta:deltas[target], warnings:Array.from(new Set(warnings)) };
  if (occurred) preview.actual = Utilities.formatDate(occurred, zone, 'yyyy-MM-dd HH:mm');
  return { preview:preview, insert:insert, col:start+target, stamp:stamp, writes:writes,
    signature:JSON.stringify([operation,day,request.time || "",entries,spreadsheetID,sheet.getSheetId(),cfg,headers,rows,preview]) };
}

function applyCorrectionPlan_(plan) {
  var inserted = false, written = [];
  try {
    if (plan.insert) {
      if (plan.col > sheet1.getMaxColumns()) sheet1.insertColumnAfter(plan.col-1);
      else sheet1.insertColumnBefore(plan.col);
      inserted = true;
      sheet1.getRange(1, plan.col).setValue(plan.stamp);
    }
    plan.writes.forEach(function (batch) {
      var range = sheet1.getRange(batch.row, batch.col, 1, batch.values.length);
      range.setValues([batch.values]);
      written.push({range:range, old:batch.old});
    });
    SpreadsheetApp.flush();
  } catch (e) {
    // Apps Script writes can fail partway through. Restore touched ranges before
    // undoing the insertion so the saved column coordinates still match.
    var incomplete = false;
    written.reverse().forEach(function (item) {
      try { item.range.setValues([item.old]); } catch (_) { incomplete = true; }
    });
    try {
      if (inserted) sheet1.deleteColumn(plan.col);
      SpreadsheetApp.flush();
    } catch (_) { incomplete = true; }
    throw new Error(incomplete ? 'Recovery incomplete. Check Sheet version history before continuing.' :
      'Could not save the correction. Check the Sheet before previewing again.');
  }
}

// The preview token is single-use. Only the digest of the inputs and affected
// rows is cached. The client never supplies the cells, scores or writes.
function recordingCorrection_(data, commit) {
  var previousContext = openHabitsRequestContext_;
  // A modal call has no doPost context. Reuse a single config for the entire
  // preview, including every later day's multiplier calculation.
  openHabitsRequestContext_ = {config:null,trackingSheet:null,sheets:[]};
  try {
    return withRecordingLock_(function () {
      var cache = CacheService.getScriptCache();
      var key = 'correction:' + (commit ? data.token : Utilities.getUuid());
      if (commit) correctionCheck_(typeof data.token === 'string' && data.token.length <= 64, 'Preview again.');
      var prior = commit ? cache.get(key) : null;
      if (commit) {
        correctionCheck_(prior, 'Preview expired or already used. Check the Sheet and preview again.');
        cache.remove(key);
      }
      loadSettings('recording_correction');
      var plan = correctionPlan_(data.request, new Date());
      var digest = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, plan.signature, Utilities.Charset.UTF_8));
      if (!commit) {
        cache.put(key, digest, 300);
        return {ok:true, token:key.slice('correction:'.length), preview:plan.preview};
      }
      correctionCheck_(digest === prior, 'The Sheet or configuration changed. Preview again.');
      applyCorrectionPlan_(plan);
      return {ok:true, applied:true, day:plan.preview.day, pointsDelta:plan.preview.pointsDelta};
    });
  } catch (error) {
    return {ok:false, errors:[error.message || 'Check the Sheet and preview again.']};
  } finally {
    openHabitsRequestContext_ = previousContext;
  }
}

// Container-bound dialog entry points. HTTP callers pass the usual secret
// through doPost; no credentials or deployment URLs are embedded in the HTML.
function openHabitsCorrectionPreview(request) {
  return recordingCorrection_({request:request}, false);
}

function openHabitsCorrectionApply(request, token) {
  return recordingCorrection_({request:request, token:token}, true);
}

function openHabitsCorrectSelection() {
  var ui = SpreadsheetApp.getUi();
  try {
    loadSettings('recording_correction');
    var selection = SpreadsheetApp.getActiveRange();
    correctionCheck_(selection && selection.getNumRows() === 1 && selection.getNumColumns() === 1 &&
      selection.getSheet().getSheetId() === sheet1.getSheetId() && selection.getRow() > 1 &&
      selection.getColumn() >= dataStartColumn, 'Select a single metric cell under a tracking date.');
    var id = sheet1.getRange(selection.getRow(), taskIdColumn).getValue();
    var metric = getMetricSettingById(id).setting;
    correctionCheck_(metric, 'Select a metric cell instead of a points, total or streak cell.');
    var date = sheet1.getRange(1, selection.getColumn()).getValue();
    correctionCheck_(date instanceof Date && isFinite(+date), 'Select a dated tracking column.');
    var old = selection.getValue(), zone = Session.getScriptTimeZone();
    var template = HtmlService.createTemplateFromFile('CorrectRecording');
    template.selection = {id:id, name:metric.displayName || id, type:metric.dataType,
      calendarDate:old instanceof Date ? Utilities.formatDate(old, zone, 'yyyy-MM-dd') : getEffectiveDayKey_(date, lateExtensionHours),
      day:getEffectiveDayKey_(date, lateExtensionHours), timezone:zone, extension:lateExtensionHours,
      additive:normalizeRecordType_(metric.recordType) === 'add',
      value:old instanceof Date ? Utilities.formatDate(old, zone, 'HH:mm') :
        metric.dataType === 'duration' && typeof old === 'number' ? secondsToDurationString_(parseStoredDurationForAdd_(old)) : old};
    ui.showModalDialog(template.evaluate().setWidth(460).setHeight(550), 'Correct Recording');
  } catch (error) { ui.alert(error.message); }
}
