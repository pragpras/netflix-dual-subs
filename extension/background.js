// background.js
const SERVER_BASE = "http://127.0.0.1:5000";
const cache = new Map();

function cacheKey(text, source, target) {
  return `${source}|${target}|${text}`;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === "BATCH_TRANSLATE") {
    const { texts, source, target } = message;
    fetch(`${SERVER_BASE}/translate_batch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ texts, source, target }),
    })
      .then((r) => r.json())
      .then((data) => {
        const translations = data.translations || [];
        texts.forEach((text, i) => {
          cache.set(cacheKey(text, source, target), translations[i]);
        });
        sendResponse({ translations });
      })
      .catch((err) => {
        sendResponse({ translations: [], error: String(err) });
      });
    return true;
  }

  if (message.type === "TRANSLATE") {
    const { text, source, target } = message;
    const key = cacheKey(text, source, target);
    if (cache.has(key)) {
      sendResponse({ translated: cache.get(key) });
      return true;
    }
    fetch(`${SERVER_BASE}/translate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, source, target }),
    })
      .then((r) => r.json())
      .then((data) => {
        cache.set(key, data.translated || "");
        sendResponse({ translated: data.translated || "" });
      })
      .catch((err) => {
        sendResponse({ translated: "", error: String(err) });
      });
    return true;
  }

  return false;
});