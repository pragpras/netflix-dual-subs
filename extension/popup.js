const LANGUAGES = [
  ["auto", "Auto-detect"],
  ["en", "English"],
  ["es", "Spanish"],
  ["fr", "French"],
  ["de", "German"],
  ["it", "Italian"],
  ["pt", "Portuguese"],
  ["ja", "Japanese"],
  ["ko", "Korean"],
  ["zh-CN", "Chinese (Simplified)"],
  ["hi", "Hindi"],
  ["ar", "Arabic"],
  ["ru", "Russian"],
  ["nl", "Dutch"],
  ["tr", "Turkish"],
  ["kn", "Kannada"],
  ["ta", "Tamil"],
  ["te", "Telugu"],
];

function populateSelect(selectEl, includeAuto) {
  for (const [code, label] of LANGUAGES) {
    if (code === "auto" && !includeAuto) continue;
    const opt = document.createElement("option");
    opt.value = code;
    opt.textContent = label;
    selectEl.appendChild(opt);
  }
}

const sourceEl = document.getElementById("source");
const targetEl = document.getElementById("target");
const enabledEl = document.getElementById("enabled");
const statusEl = document.getElementById("status");

populateSelect(sourceEl, true);
populateSelect(targetEl, false);

chrome.storage.sync.get(
  { source: "auto", target: "en", enabled: true },
  (items) => {
    sourceEl.value = items.source;
    targetEl.value = items.target;
    enabledEl.checked = items.enabled;
  }
);

function save() {
  chrome.storage.sync.set({
    source: sourceEl.value,
    target: targetEl.value,
    enabled: enabledEl.checked,
  });
}

sourceEl.addEventListener("change", save);
targetEl.addEventListener("change", save);
enabledEl.addEventListener("change", save);

fetch("http://127.0.0.1:5000/health")
  .then((r) => (r.ok ? r.json() : Promise.reject()))
  .then(() => {
    statusEl.textContent = "✅ Local server connected";
    statusEl.style.color = "green";
  })
  .catch(() => {
    statusEl.textContent = "⚠️ Local server not reachable. Run server.py first.";
    statusEl.style.color = "#b00";
  });
