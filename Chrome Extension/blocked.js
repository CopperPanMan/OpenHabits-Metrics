const params = new URLSearchParams(window.location.search);
const target = params.get('target') || '';
document.getElementById('target').textContent = target;
document.getElementById('message').textContent = params.get('message') || 'This site is currently blocked by your lockout settings.';
const options = document.getElementById('options');
const statusEl = document.getElementById('status');
const retry = document.getElementById('retry');
let busy = false;
let timer;

function render(state) {
  const items = state.items;
  if (state.active) {
    options.replaceChildren();
    statusEl.textContent = 'Access is already active. Reopen the site to continue.';
    return;
  }
  if (!items.length) {
    options.replaceChildren();
    statusEl.textContent = 'No temporary unlocks enabled.';
    return;
  }
  // Preserve keyboard focus while countdowns run.
  if (items.length !== options.children.length || items.some((item, i) => options.children[i].dataset.id !== item.id)) {
    options.replaceChildren(...items.map(item => {
      const button = document.createElement('button');
      button.dataset.id = item.id;
      button.className = 'unlock-button';
      button.addEventListener('click', () => refresh(item.id));
      return button;
    }));
  }
  items.forEach((item, i) => {
    const button = options.children[i];
    const details = [item.name];
    button.disabled = item.phoneOnly || item.cooldownSeconds > 0;
    if (item.phoneOnly) details.push('iPhone only (runs a Shortcut)');
    else if (item.cooldownSeconds) details.push('Available in ' + item.cooldownSeconds + 's');
    else {
      if (item.remainingSeconds === 0) details.push('Claim now');
      else if (item.remainingSeconds) details.push(item.remainingSeconds + 's left');
      else details.push(item.waitSeconds ? 'Wait ' + item.waitSeconds + 's' : 'Instant');
      details.push('Up to ' + item.accessMinutes + ' min');
      if (item.cooldownMinutes) details.push(item.cooldownMinutes + ' min cooldown');
      if (item.metricID) details.push('Logs ' + item.metricID);
    }
    button.textContent = details.join(' · ');
  });
}

async function refresh(id) {
  if (busy || (!id && document.hidden)) return;
  busy = true;
  clearTimeout(timer);
  retry.hidden = true;
  try {
    let note = '';
    if (id) {
      const result = await chrome.runtime.sendMessage({ action: 'attempt_unlock', type: id, targetUrl: target });
      if (!result?.ok) throw Error(result?.error || 'Unable to unlock.');
      if (result.status === 'unlock_granted') return;
      if (result.status === 'too_early') note = 'Early entry restarted the wait. ';
    }
    const reply = await chrome.runtime.sendMessage({ action: 'get_unlock_state' });
    if (!reply?.ok) throw Error(reply?.error || 'Unable to read settings.');
    const state = reply.unlockState;
    const waiting = state.items.some(item => item.remainingSeconds !== null);
    const counting = waiting || state.items.some(item => item.cooldownSeconds);
    statusEl.textContent = note + (waiting ? 'Select again when ready. Early entry restarts the wait. Claim within 5 minutes.' : '');
    render(state);
    if (counting && !state.active) timer = setTimeout(() => refresh(), 1000);
  } catch (error) {
    options.replaceChildren();
    statusEl.textContent = error.message;
    retry.hidden = false;
  } finally {
    busy = false;
  }
}

retry.addEventListener('click', () => refresh());
document.addEventListener('visibilitychange', () => refresh());
refresh();
