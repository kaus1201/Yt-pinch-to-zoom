// ─── Popup Script ───────────────────────────────────────────────────────────
// Handles settings UI and persistence via chrome.storage.sync.

document.addEventListener('DOMContentLoaded', () => {
  const sensitivityEl = document.getElementById('sensitivity');
  const maxZoomEl = document.getElementById('maxZoom');
  const showHintsEl = document.getElementById('showHints');
  const versionEl = document.getElementById('version');

  // Show version
  const manifest = chrome.runtime.getManifest();
  versionEl.textContent = `v${manifest.version}`;

  // Load saved settings
  chrome.storage.sync.get(
    { zoomSensitivity: 0.006, maxZoom: 5, showHints: true },
    (settings) => {
      // Convert stored sensitivity (0.002–0.012) to slider range (2–12)
      sensitivityEl.value = Math.round(settings.zoomSensitivity * 1000);
      maxZoomEl.value = String(settings.maxZoom);
      showHintsEl.checked = settings.showHints;
    }
  );

  // Save on change
  sensitivityEl.addEventListener('input', () => {
    const val = parseInt(sensitivityEl.value, 10) / 1000;
    chrome.storage.sync.set({ zoomSensitivity: val });
  });

  maxZoomEl.addEventListener('change', () => {
    chrome.storage.sync.set({ maxZoom: parseInt(maxZoomEl.value, 10) });
  });

  showHintsEl.addEventListener('change', () => {
    chrome.storage.sync.set({ showHints: showHintsEl.checked });
  });
});
