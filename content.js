(() => {
  'use strict';

  // ─── Settings (overridden by chrome.storage.sync) ─────────────────────────
  let ZOOM_SENSITIVITY = 0.006;
  let MAX_SCALE = 5;
  let SHOW_HINTS = true;
  const MIN_SCALE = 1;
  const PAN_THRESHOLD = 5;

  // ─── State ────────────────────────────────────────────────────────────────
  let scale = 1;
  let translateX = 0;
  let translateY = 0;
  let isPanning = false;
  let didPan = false;
  let mouseIsDown = false;
  let panStartX = 0;
  let panStartY = 0;
  let panStartTX = 0;
  let panStartTY = 0;
  let isZoomed = false;
  let cursorHideTimer = null;
  const CURSOR_HIDE_DELAY = 2000; // ms before cursor auto-hides

  // Touch pinch state
  let initialPinchDistance = null;
  let initialPinchScale = 1;
  let pinchCenterX = 0;
  let pinchCenterY = 0;

  // DOM references
  let playerEl = null;
  let videoEl = null;
  let hintEl = null;
  let hintTimeout = null;
  let resetBtnEl = null;

  // Listener references for cleanup
  const boundListeners = [];

  // ─── Logging ──────────────────────────────────────────────────────────────
  function log(...args) {
    console.log('[YT Pinch Zoom]', ...args);
  }

  // ─── Load settings ────────────────────────────────────────────────────────
  function loadSettings() {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) {
      chrome.storage.sync.get(
        { zoomSensitivity: 0.006, maxZoom: 5, showHints: true },
        (s) => {
          ZOOM_SENSITIVITY = s.zoomSensitivity;
          MAX_SCALE = s.maxZoom;
          SHOW_HINTS = s.showHints;
          log('Settings loaded:', s);
        }
      );
    }
  }

  // ─── DOM finders ──────────────────────────────────────────────────────────
  function getPlayerEl() {
    return document.querySelector('#movie_player');
  }

  function getVideoEl() {
    return (
      document.querySelector('video.html5-main-video') ||
      document.querySelector('video')
    );
  }

  function isYouTubeShort() {
    return location.pathname.startsWith('/shorts');
  }

  // ─── Apply transform to <video> ──────────────────────────────────────────
  function applyTransform() {
    if (!videoEl) return;
    videoEl.style.transform = `scale(${scale}) translate(${translateX}px, ${translateY}px)`;
    videoEl.style.transformOrigin = 'center center';
  }

  // ─── Clamp translation ───────────────────────────────────────────────────
  function clampTranslation() {
    if (!videoEl) return;
    const w = videoEl.offsetWidth || videoEl.clientWidth;
    const h = videoEl.offsetHeight || videoEl.clientHeight;
    const maxTX = (w * (scale - 1)) / (2 * scale);
    const maxTY = (h * (scale - 1)) / (2 * scale);
    translateX = Math.max(-maxTX, Math.min(maxTX, translateX));
    translateY = Math.max(-maxTY, Math.min(maxTY, translateY));
  }

  // ─── Reset zoom ───────────────────────────────────────────────────────────
  function resetZoom() {
    scale = 1;
    translateX = 0;
    translateY = 0;
    isZoomed = false;
    if (videoEl) {
      videoEl.style.transform = '';
      videoEl.style.objectFit = '';
    }
    hideCursor();
    if (resetBtnEl) resetBtnEl.style.opacity = '0';
    showHint('Zoom reset');
    log('Zoom reset');
  }

  // ─── Cursor auto-hide (match YouTube's native behavior) ──────────────────
  function showCursorTemporarily() {
    if (!playerEl) return;
    playerEl.classList.add('yptz-cursor-grab');
    clearTimeout(cursorHideTimer);
    cursorHideTimer = setTimeout(() => {
      if (!isPanning && !mouseIsDown) {
        playerEl.classList.remove('yptz-cursor-grab');
      }
    }, CURSOR_HIDE_DELAY);
  }

  function hideCursor() {
    if (!playerEl) return;
    clearTimeout(cursorHideTimer);
    playerEl.classList.remove('yptz-cursor-grab');
    playerEl.classList.remove('yptz-cursor-grabbing');
    playerEl.style.cursor = '';
  }

  // ─── Hint toast ───────────────────────────────────────────────────────────
  function showHint(msg) {
    if (!hintEl || !SHOW_HINTS) return;
    hintEl.textContent = msg;
    hintEl.style.opacity = '1';
    clearTimeout(hintTimeout);
    hintTimeout = setTimeout(() => {
      hintEl.style.opacity = '0';
    }, 1200);
  }

  // ─── Apply zoom state ────────────────────────────────────────────────────
  function applyZoomState() {
    clampTranslation();
    applyTransform();

    if (scale > 1.02) {
      if (!isZoomed) {
        videoEl.style.objectFit = 'cover';
      }
      isZoomed = true;
      showCursorTemporarily();
      if (resetBtnEl) resetBtnEl.style.opacity = '1';
      showHint(`${Math.round(scale * 100)}%`);
    } else {
      scale = 1;
      translateX = 0;
      translateY = 0;
      isZoomed = false;
      if (videoEl) videoEl.style.objectFit = '';
      hideCursor();
      applyTransform();
      if (resetBtnEl) resetBtnEl.style.opacity = '0';
    }
  }

  // ─── Create SVG (CSP-safe) ────────────────────────────────────────────────
  function createResetSVG() {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.5');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');

    const p1 = document.createElementNS(ns, 'path');
    p1.setAttribute('d', 'M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8');
    svg.appendChild(p1);

    const p2 = document.createElementNS(ns, 'path');
    p2.setAttribute('d', 'M3 3v5h5');
    svg.appendChild(p2);

    return svg;
  }

  // ─── Inject UI ────────────────────────────────────────────────────────────
  function injectUI(container) {
    try {
      hintEl = document.createElement('div');
      hintEl.className = 'yptz-hint';
      container.appendChild(hintEl);

      resetBtnEl = document.createElement('button');
      resetBtnEl.className = 'yptz-reset-btn';
      resetBtnEl.appendChild(createResetSVG());
      resetBtnEl.appendChild(document.createTextNode(' Reset Zoom'));
      resetBtnEl.style.opacity = '0';
      resetBtnEl.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        resetZoom();
      });
      container.appendChild(resetBtnEl);
      log('UI injected');
    } catch (err) {
      log('Error injecting UI:', err);
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // TRACKPAD PINCH (wheel + ctrlKey)
  // ═══════════════════════════════════════════════════════════════════════════
  function handleWheelZoom(e) {
    if (!playerEl || !videoEl) return;

    const rect = playerEl.getBoundingClientRect();
    const offsetX = e.clientX - rect.left - rect.width / 2;
    const offsetY = e.clientY - rect.top - rect.height / 2;

    const prevScale = scale;
    const zoomDelta = -e.deltaY * ZOOM_SENSITIVITY;
    scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale * (1 + zoomDelta)));

    if (scale !== prevScale && prevScale > 0) {
      const ratio = 1 - scale / prevScale;
      translateX += (offsetX / prevScale) * ratio;
      translateY += (offsetY / prevScale) * ratio;
    }

    applyZoomState();
  }

  function onGlobalWheel(e) {
    if (!e.ctrlKey) return;
    if (!playerEl) return;

    const rect = playerEl.getBoundingClientRect();
    const over =
      e.clientX >= rect.left &&
      e.clientX <= rect.right &&
      e.clientY >= rect.top &&
      e.clientY <= rect.bottom;

    if (over) {
      e.preventDefault();
      e.stopImmediatePropagation();
      handleWheelZoom(e);
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // TOUCH SCREEN PINCH (two-finger touch)
  // ═══════════════════════════════════════════════════════════════════════════
  function getTouchDistance(t1, t2) {
    const dx = t1.clientX - t2.clientX;
    const dy = t1.clientY - t2.clientY;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function getTouchCenter(t1, t2) {
    return {
      x: (t1.clientX + t2.clientX) / 2,
      y: (t1.clientY + t2.clientY) / 2,
    };
  }

  function onTouchStart(e) {
    if (e.touches.length === 2) {
      initialPinchDistance = getTouchDistance(e.touches[0], e.touches[1]);
      initialPinchScale = scale;
      const center = getTouchCenter(e.touches[0], e.touches[1]);
      pinchCenterX = center.x;
      pinchCenterY = center.y;
      e.preventDefault();
    }
  }

  function onTouchMove(e) {
    if (e.touches.length === 2 && initialPinchDistance !== null) {
      const currentDist = getTouchDistance(e.touches[0], e.touches[1]);
      const prevScale = scale;
      scale = Math.min(
        MAX_SCALE,
        Math.max(MIN_SCALE, initialPinchScale * (currentDist / initialPinchDistance))
      );

      // Zoom toward pinch center
      if (playerEl && scale !== prevScale) {
        const rect = playerEl.getBoundingClientRect();
        const offsetX = pinchCenterX - rect.left - rect.width / 2;
        const offsetY = pinchCenterY - rect.top - rect.height / 2;
        const ratio = 1 - scale / prevScale;
        translateX += (offsetX / prevScale) * ratio;
        translateY += (offsetY / prevScale) * ratio;
      }

      applyZoomState();
      e.preventDefault();
    } else if (e.touches.length === 1 && isZoomed && !initialPinchDistance) {
      // Single-finger pan when zoomed
      if (!mouseIsDown) {
        mouseIsDown = true;
        panStartX = e.touches[0].clientX;
        panStartY = e.touches[0].clientY;
        panStartTX = translateX;
        panStartTY = translateY;
      } else {
        const dx = e.touches[0].clientX - panStartX;
        const dy = e.touches[0].clientY - panStartY;
        translateX = panStartTX + dx / scale;
        translateY = panStartTY + dy / scale;
        clampTranslation();
        applyTransform();
        e.preventDefault();
      }
    }
  }

  function onTouchEnd(e) {
    if (e.touches.length < 2) {
      initialPinchDistance = null;
    }
    if (e.touches.length === 0) {
      mouseIsDown = false;
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // MOUSE PAN (click-drag, with click-vs-drag detection)
  // ═══════════════════════════════════════════════════════════════════════════
  function onMouseDown(e) {
    if (!isZoomed) return;
    if (e.button !== 0) return;
    mouseIsDown = true;
    didPan = false;
    panStartX = e.clientX;
    panStartY = e.clientY;
    panStartTX = translateX;
    panStartTY = translateY;
  }

  function onMouseMove(e) {
    // Show grab cursor whenever mouse moves while zoomed (auto-hides after inactivity)
    if (isZoomed && !isPanning) {
      showCursorTemporarily();
    }

    if (!mouseIsDown || !isZoomed) return;
    const dx = e.clientX - panStartX;
    const dy = e.clientY - panStartY;
    const distance = Math.sqrt(dx * dx + dy * dy);

    if (!isPanning && distance > PAN_THRESHOLD) {
      isPanning = true;
      didPan = true;
      if (playerEl) {
        playerEl.classList.remove('yptz-cursor-grab');
        playerEl.classList.add('yptz-cursor-grabbing');
      }
    }

    if (isPanning) {
      translateX = panStartTX + dx / scale;
      translateY = panStartTY + dy / scale;
      clampTranslation();
      applyTransform();
    }
  }

  function onMouseUp(e) {
    if (!mouseIsDown) return;
    if (didPan) {
      e.preventDefault();
      e.stopPropagation();
    }
    mouseIsDown = false;
    isPanning = false;
    didPan = false;
    if (playerEl) {
      playerEl.classList.remove('yptz-cursor-grabbing');
      if (isZoomed) {
        showCursorTemporarily();
      } else {
        hideCursor();
      }
    }
  }

  function onClickCapture(e) {
    if (didPan) {
      e.stopImmediatePropagation();
      e.preventDefault();
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // KEYBOARD SHORTCUTS & MISC
  // ═══════════════════════════════════════════════════════════════════════════
  function onDblClick(e) {
    if (!isZoomed) return;
    resetZoom();
    e.preventDefault();
    e.stopPropagation();
  }

  function onKeyDown(e) {
    // Only act when the player is focused (not typing in comments/search)
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || document.activeElement?.isContentEditable) return;

    if (e.key === 'Escape' && isZoomed) {
      resetZoom();
    }
  }

  function onFullscreenChange() {
    // Re-acquire references after fullscreen toggle
    const newPlayer = getPlayerEl();
    const newVideo = getVideoEl();
    if (newPlayer && newVideo) {
      playerEl = newPlayer;
      videoEl = newVideo;
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // LISTENER MANAGEMENT (with proper cleanup)
  // ═══════════════════════════════════════════════════════════════════════════
  function addListener(target, event, handler, options) {
    target.addEventListener(event, handler, options);
    boundListeners.push({ target, event, handler, options });
  }

  function removeAllListeners() {
    for (const { target, event, handler, options } of boundListeners) {
      target.removeEventListener(event, handler, options);
    }
    boundListeners.length = 0;
  }

  function attachListeners() {
    // Trackpad pinch
    addListener(document, 'wheel', onGlobalWheel, { passive: false, capture: true });

    // Touch pinch
    addListener(playerEl, 'touchstart', onTouchStart, { passive: false });
    addListener(playerEl, 'touchmove', onTouchMove, { passive: false });
    addListener(playerEl, 'touchend', onTouchEnd, { passive: true });

    // Mouse pan
    addListener(playerEl, 'mousedown', onMouseDown, { capture: true });
    addListener(window, 'mousemove', onMouseMove, false);
    addListener(window, 'mouseup', onMouseUp, false);
    addListener(playerEl, 'click', onClickCapture, { capture: true });

    // Double-click reset
    addListener(playerEl, 'dblclick', onDblClick, { capture: true });

    // Keyboard
    addListener(document, 'keydown', onKeyDown, false);

    // Fullscreen
    addListener(document, 'fullscreenchange', onFullscreenChange, false);
    addListener(document, 'webkitfullscreenchange', onFullscreenChange, false);

    log('All event listeners attached');
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // INIT
  // ═══════════════════════════════════════════════════════════════════════════
  function cleanup() {
    removeAllListeners();
    clearTimeout(cursorHideTimer);
    if (videoEl) {
      videoEl.style.transform = '';
      videoEl.style.objectFit = '';
      videoEl.style.willChange = '';
      videoEl.style.transition = '';
    }
    hintEl?.remove();
    resetBtnEl?.remove();
    if (playerEl) {
      playerEl.classList.remove('yptz-cursor-grab');
      playerEl.classList.remove('yptz-cursor-grabbing');
      playerEl.style.cursor = '';
      delete playerEl.dataset.yptzInit;
    }
    playerEl = null;
    videoEl = null;
    hintEl = null;
    resetBtnEl = null;
    scale = 1;
    translateX = 0;
    translateY = 0;
    isZoomed = false;
    isPanning = false;
    mouseIsDown = false;
    didPan = false;
    initialPinchDistance = null;
    cursorHideTimer = null;
    log('Cleaned up');
  }

  function init() {
    // Skip YouTube Shorts
    if (isYouTubeShort()) {
      log('On Shorts page, skipping');
      return false;
    }

    playerEl = getPlayerEl();
    videoEl = getVideoEl();

    if (!playerEl || !videoEl) {
      log('Waiting for player...', { player: !!playerEl, video: !!videoEl });
      return false;
    }

    if (playerEl.dataset.yptzInit) {
      return true;
    }
    playerEl.dataset.yptzInit = 'true';

    // Clip container
    playerEl.style.overflow = 'hidden';

    // Prepare video for GPU transforms
    videoEl.style.willChange = 'transform';
    videoEl.style.transition = 'transform 0.06s ease-out';

    injectUI(playerEl);
    attachListeners();

    showHint('Pinch to zoom · Drag to pan · Double-click to reset');
    log('Initialized on', playerEl.id);
    return true;
  }

  function waitForPlayer() {
    if (init()) return;
    let attempts = 0;
    const maxAttempts = 30;
    const pollInterval = setInterval(() => {
      attempts++;
      if (init() || attempts >= maxAttempts) {
        clearInterval(pollInterval);
        if (attempts >= maxAttempts) {
          log('Polling exhausted, using MutationObserver');
          const observer = new MutationObserver(() => {
            if (init()) observer.disconnect();
          });
          observer.observe(document.body, { childList: true, subtree: true });
        }
      }
    }, 500);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // SPA NAVIGATION HANDLING
  // ═══════════════════════════════════════════════════════════════════════════
  let lastUrl = location.href;
  const navObserver = new MutationObserver(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      log('Navigation detected, re-initializing...');
      cleanup();
      setTimeout(waitForPlayer, 1500);
    }
  });
  navObserver.observe(document.body, { childList: true, subtree: true });

  // ═══════════════════════════════════════════════════════════════════════════
  // BOOT
  // ═══════════════════════════════════════════════════════════════════════════
  loadSettings();
  waitForPlayer();
  log('Extension loaded — v' + (typeof chrome !== 'undefined' && chrome.runtime
    ? chrome.runtime.getManifest().version
    : '?'));
})();
