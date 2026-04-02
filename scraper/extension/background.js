// Background script for Web Curator Chrome Extension
// Relays messages between popup <-> content script and popup <-> Electron

function log(message) {
  console.log('[Web Curator Background]', message);
}

// Relay messages from popup to content script
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Content script relay
  if (msg.target === 'content-script') {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0] && tabs[0].id) {
        chrome.tabs.sendMessage(tabs[0].id, msg.data, (response) => {
          if (chrome.runtime.lastError) {
            log('Content script not available: ' + chrome.runtime.lastError.message);
            sendResponse({ error: 'Content script not loaded on this page' });
          } else {
            sendResponse(response);
          }
        });
      } else {
        sendResponse({ error: 'No active tab' });
      }
    });
    return true;
  }
});

// Check if the app is running (tries both ports)
async function checkAppStatus() {
  for (const port of [8765, 8766]) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/command`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'get_status' })
      });
      if (response.ok) return true;
    } catch { continue; }
  }
  return false;
}

log('Web Curator background script loaded');
