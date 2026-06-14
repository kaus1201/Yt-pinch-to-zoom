// ─── Background Service Worker ──────────────────────────────────────────────
// Handles install/update events and sets default settings.

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') {
    // Set default settings on first install
    chrome.storage.sync.set({
      zoomSensitivity: 0.006,
      maxZoom: 5,
      showHints: true,
      zoomCount: 0,
    });
    console.log('[YT Pinch Zoom] Extension installed, defaults set.');
  }

  if (details.reason === 'update') {
    console.log('[YT Pinch Zoom] Extension updated to', chrome.runtime.getManifest().version);
  }
});
