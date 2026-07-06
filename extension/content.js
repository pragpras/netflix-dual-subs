// content.js — key changes: mergeCues() adds new cues into the running
// set instead of replacing it, keyed by start-time+text so repeats from
// re-fetches are silently ignored. Only brand-new lines get translated.
// getWatchId()/resetForNewTitle() clear state cleanly when you move to a
// different episode, instead of carrying over the previous one's cues.

(function () {
  let settings = { source: "auto", target: "en", enabled: true };
  let currentCues = [];
  let translationMap = new Map();
  let lastCueIndex = 0;
  let overlayEl = null;
  let lineOriginalEl = null;
  let lineTranslatedEl = null;
  let nativeHideStyleEl = null;
  let currentWatchId = null;

  function loadSettings(cb) {
    chrome.storage.sync.get({ source: "auto", target: "en", enabled: true }, (items) => {
      settings = items;
      if (cb) cb();
    });
  }

  chrome.storage.onChanged.addListener((changes) => {
    for (const key in changes) settings[key] = changes[key].newValue;
  });

  function ensureOverlay() {
    if (overlayEl && document.body.contains(overlayEl)) return overlayEl;
    overlayEl = document.createElement("div");
    overlayEl.id = "dual-subs-overlay";
    lineOriginalEl = document.createElement("div");
    lineOriginalEl.className = "dual-subs-line dual-subs-line-original";
    lineTranslatedEl = document.createElement("div");
    lineTranslatedEl.className = "dual-subs-line dual-subs-line-translated";
    overlayEl.appendChild(lineOriginalEl);
    overlayEl.appendChild(lineTranslatedEl);
    document.body.appendChild(overlayEl);
    return overlayEl;
  }

  function setNativeCaptionsHidden(hidden) {
    if (!nativeHideStyleEl) {
      nativeHideStyleEl = document.createElement("style");
      nativeHideStyleEl.id = "dual-subs-hide-native";
      document.documentElement.appendChild(nativeHideStyleEl);
    }
    nativeHideStyleEl.textContent = hidden ? ".player-timedtext { opacity: 0 !important; }" : "";
  }

  function findVideoEl() {
    return document.querySelector("video");
  }

  function positionOverlay() {
    const video = findVideoEl();
    const el = ensureOverlay();
    if (!video) return;
    const rect = video.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    el.style.left = rect.left + "px";
    el.style.width = rect.width + "px";
    el.style.top = rect.top + "px";
    el.style.height = rect.height + "px";
    const fontSize = Math.max(14, rect.height * 0.042);
    lineOriginalEl.style.fontSize = fontSize + "px";
    lineTranslatedEl.style.fontSize = fontSize + "px";
  }

  function findCueAt(t) {
    const n = currentCues.length;
    if (n === 0) return null;
    if (lastCueIndex < n && currentCues[lastCueIndex].start <= t && t <= currentCues[lastCueIndex].end) {
      return currentCues[lastCueIndex];
    }
    let lo = 0, hi = n - 1, ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (currentCues[mid].start <= t) { ans = mid; lo = mid + 1; }
      else hi = mid - 1;
    }
    if (ans === -1) return null;
    lastCueIndex = ans;
    const cue = currentCues[ans];
    return t >= cue.start && t <= cue.end ? cue : null;
  }

  function renderLoop() {
    const video = findVideoEl();
    if (video && currentCues.length && settings.enabled) {
      const cue = findCueAt(video.currentTime);
      ensureOverlay();
      if (cue) {
        lineOriginalEl.textContent = cue.text;
        lineTranslatedEl.textContent = translationMap.get(cue.text) || "";
      } else {
        lineOriginalEl.textContent = "";
        lineTranslatedEl.textContent = "";
      }
      positionOverlay();
    } else if (overlayEl) {
      lineOriginalEl.textContent = "";
      lineTranslatedEl.textContent = "";
    }
    requestAnimationFrame(renderLoop);
  }

  function requestBatchTranslation(texts) {
    const CHUNK = 40;
    for (let i = 0; i < texts.length; i += CHUNK) {
      const chunk = texts.slice(i, i + CHUNK);
      chrome.runtime.sendMessage(
        { type: "BATCH_TRANSLATE", texts: chunk, source: settings.source, target: settings.target },
        (res) => {
          if (chrome.runtime.lastError || !res) return;
          const translations = res.translations || [];
          chunk.forEach((text, idx) => translationMap.set(text, translations[idx] || ""));
        }
      );
    }
  }

  function cueKey(c) {
    return c.start.toFixed(2) + "|" + c.text;
  }

  function mergeCues(incoming) {
    const existingKeys = new Set(currentCues.map(cueKey));
    const brandNewTexts = [];
    let addedAny = false;
    for (const c of incoming) {
      const key = cueKey(c);
      if (!existingKeys.has(key)) {
        currentCues.push(c);
        existingKeys.add(key);
        addedAny = true;
        if (!translationMap.has(c.text)) brandNewTexts.push(c.text);
      }
    }
    if (addedAny) currentCues.sort((a, b) => a.start - b.start);
    if (brandNewTexts.length) requestBatchTranslation(Array.from(new Set(brandNewTexts)));
    return addedAny;
  }

  function getWatchId() {
    const m = location.pathname.match(/\/watch\/(\d+)/);
    return m ? m[1] : location.pathname;
  }

  function resetForNewTitle() {
    currentCues = [];
    translationMap = new Map();
    lastCueIndex = 0;
    setNativeCaptionsHidden(false);
  }

  function onCuesCaptured(cues) {
    if (!Array.isArray(cues) || !cues.length) return;
    const watchId = getWatchId();
    if (watchId !== currentWatchId) {
      currentWatchId = watchId;
      resetForNewTitle();
    }
    const gotNew = mergeCues(cues);
    if (gotNew) setNativeCaptionsHidden(true);
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || !data.__dualSubs) return;
    if (data.type === "CUES_CAPTURED") onCuesCaptured(data.cues);
  });

  function watchForTitleChange() {
    setInterval(() => {
      const watchId = getWatchId();
      if (watchId !== currentWatchId) {
        currentWatchId = watchId;
        resetForNewTitle();
      }
    }, 1500);
  }

  function start() {
    currentWatchId = getWatchId();
    window.postMessage({ __dualSubs: true, type: "REQUEST_CUES" }, "*");
    requestAnimationFrame(renderLoop);
    window.addEventListener("resize", positionOverlay);
    watchForTitleChange();
  }

  loadSettings(start);
})();