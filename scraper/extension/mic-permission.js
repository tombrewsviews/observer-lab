const btn = document.getElementById('enable-btn');
const statusEl = document.getElementById('status');
const hintEl = document.getElementById('hint');
const debugEl = document.getElementById('debug');

function dbg(msg) {
  console.log('[mic-permission]', msg);
  debugEl.textContent += msg + '\n';
}

function showSuccess() {
  statusEl.textContent = 'Microphone enabled! You can close this tab and start recording.';
  statusEl.className = 'status success';
  btn.textContent = 'Enabled';
  btn.className = 'btn btn-success';
  btn.disabled = true;
}

function showError(msg, showHints) {
  statusEl.textContent = msg;
  statusEl.className = 'status error';
  if (showHints) {
    hintEl.innerHTML = 'Try this:<br>1. Click the tune icon (left of the address bar)<br>2. Find "Microphone" and set to "Allow"<br>3. Reload this page and click again';
  }
  btn.textContent = 'Try Again';
  btn.disabled = false;
}

async function checkOnLoad() {
  dbg('Page loaded, checking mic access...');
  dbg('chrome.storage available: ' + (typeof chrome !== 'undefined' && typeof chrome.storage !== 'undefined'));
  dbg('navigator.mediaDevices available: ' + (typeof navigator.mediaDevices !== 'undefined'));

  try {
    const permResult = await navigator.permissions.query({ name: 'microphone' });
    dbg('Permission state: ' + permResult.state);

    if (permResult.state === 'granted') {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach(t => t.stop());
      dbg('getUserMedia succeeded, saving...');
      chrome.storage.local.set({ micPermission: 'granted' }, () => {
        dbg('Saved to chrome.storage');
      });
      showSuccess();
      return;
    }
  } catch (e) {
    dbg('Permission check: ' + e.message);
  }

  dbg('Mic not yet granted, waiting for click');
}

btn.addEventListener('click', async () => {
  dbg('Button clicked');
  btn.disabled = true;
  btn.textContent = 'Requesting...';
  statusEl.className = 'status hidden';
  hintEl.textContent = '';

  try {
    dbg('Calling getUserMedia...');
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    dbg('getUserMedia succeeded!');
    stream.getTracks().forEach(t => t.stop());

    chrome.storage.local.set({ micPermission: 'granted' }, () => {
      dbg('Saved granted to chrome.storage');
    });

    showSuccess();
  } catch (err) {
    dbg('getUserMedia error: ' + err.name + ' — ' + err.message);

    if (err.name === 'NotAllowedError') {
      chrome.storage.local.set({ micPermission: 'denied' });
      showError('Permission denied.', true);
    } else {
      showError('Error: ' + err.message, false);
    }
  }
});

checkOnLoad();
