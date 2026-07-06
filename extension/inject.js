// inject.js
// Runs in the MAIN world (Netflix's own JS context) so it can patch
// fetch/XHR and see subtitle files as Netflix downloads them. Talks back
// to content.js purely via window.postMessage, since MAIN and ISOLATED
// worlds don't share JS objects even though they share the DOM.

(function () {
    let lastCues = null;

    function vttTimeToSeconds(t) {
        const parts = t.split(":");
        const s = parseFloat(parts[parts.length - 1].replace(",", "."));
        const m = parseInt(parts[parts.length - 2], 10) || 0;
        const h = parts.length > 2 ? parseInt(parts[parts.length - 3], 10) || 0 : 0;
        return h * 3600 + m * 60 + s;
    }

    function parseWebVTT(text) {
        if (!/^\s*WEBVTT/.test(text)) return null;
        const cues = [];
        const blocks = text.split(/\r?\n\r?\n/);
        const timeRe = /(\d{2}:\d{2}:\d{2}[.,]\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}[.,]\d{3})/;
        for (const block of blocks) {
            const lines = block.split(/\r?\n/).filter(Boolean);
            const idx = lines.findIndex((l) => timeRe.test(l));
            if (idx === -1) continue;
            const m = lines[idx].match(timeRe);
            const start = vttTimeToSeconds(m[1]);
            const end = vttTimeToSeconds(m[2]);
            const text = lines.slice(idx + 1).join(" ").replace(/<[^>]+>/g, "").trim();
            if (text) cues.push({ start, end, text });
        }
        return cues.length ? cues : null;
    }

    function parseTTMLTime(t, tickRate) {
        if (!t) return null;
        t = t.trim();
        if (t.endsWith("t")) return parseFloat(t.slice(0, -1)) / tickRate;
        if (t.endsWith("s")) return parseFloat(t.slice(0, -1));
        const parts = t.split(":");
        if (parts.length === 3) {
            const s = parseFloat(parts[2].replace(",", "."));
            return parseInt(parts[0], 10) * 3600 + parseInt(parts[1], 10) * 60 + s;
        }
        if (parts.length === 4) {
            return (
                parseInt(parts[0], 10) * 3600 +
                parseInt(parts[1], 10) * 60 +
                parseInt(parts[2], 10) +
                parseInt(parts[3], 10) / 25
            );
        }
        return null;
    }

    function getTickRate(doc) {
        const root = doc.documentElement;
        const val = (root && (root.getAttribute("ttp:tickRate") || root.getAttribute("tickRate"))) || null;
        const n = val ? parseFloat(val) : NaN;
        return !isNaN(n) && n > 0 ? n : 10000000;
    }

    function ancestorOffset(el, tickRate) {
        let offset = 0;
        let node = el.parentElement;
        while (node) {
            const b = node.getAttribute && node.getAttribute("begin");
            if (b) {
                const t = parseTTMLTime(b, tickRate);
                if (t != null) offset += t;
            }
            node = node.parentElement;
        }
        return offset;
    }

    function parseTTML(xmlText) {
        try {
            const doc = new DOMParser().parseFromString(xmlText, "text/xml");
            if (doc.querySelector("parsererror")) return null;
            const ps = Array.from(doc.getElementsByTagName("p"));
            if (!ps.length) return null;
            const tickRate = getTickRate(doc);
            const cues = ps
                .map((p) => {
                    const offset = ancestorOffset(p, tickRate);
                    const ownBegin = parseTTMLTime(p.getAttribute("begin"), tickRate);
                    const ownEnd = parseTTMLTime(p.getAttribute("end"), tickRate);
                    if (ownBegin == null || ownEnd == null) return null;
                    return {
                        start: offset + ownBegin,
                        end: offset + ownEnd,
                        text: (p.textContent || "").trim().replace(/\s+/g, " "),
                    };
                })
                .filter((c) => c && c.text);
            return cues.length ? cues : null;
        } catch (e) {
            return null;
        }
    }

    function tryParse(text) {
        if (!text || text.length < 20) return null;
        const trimmed = text.trimStart();
        if (trimmed.startsWith("WEBVTT")) return parseWebVTT(text);
        if (trimmed.includes("<tt ") || trimmed.includes("ttml")) return parseTTML(text);
        return null;
    }

    function broadcastCues(cues, sourceUrl) {
        cues.sort((a, b) => a.start - b.start);
        lastCues = cues;
        window.postMessage({ __dualSubs: true, type: "CUES_CAPTURED", cues, sourceUrl }, "*");
    }

    // --- Debug instrumentation (new) ---
    window.__dualSubsDebugLog = window.__dualSubsDebugLog || [];
    window.__dualSubsDebugRaw = null;

    function looksSubtitleish(text) {
        if (!text) return false;
        const t = text.trimStart();
        return (
            t.startsWith("WEBVTT") ||
            t.includes("<tt ") ||
            t.includes("ttml") ||
            t.includes("-->") ||
            /begin\s*=/.test(t)
        );
    }

    function handleBody(url, text) {
        if (!looksSubtitleish(text)) return;

        window.__dualSubsDebugRaw = text;

        const cues = tryParse(text);
        const entry = {
            url: String(url),
            length: text.length,
            parsedCueCount: cues ? cues.length : 0,
            snippet: text.slice(0, 300),
        };
        window.__dualSubsDebugLog.push(entry);
        if (window.__dualSubsDebugLog.length > 20) window.__dualSubsDebugLog.shift();

        if (cues) {
            console.log("[DualSubs] Parsed " + cues.length + " cues from " + entry.url);
            broadcastCues(cues, String(url));
        } else {
            console.warn(
                "[DualSubs] Looked like a subtitle payload but FAILED to parse. " +
                "Run copy(window.__dualSubsDebugRaw) and share it. URL: " + entry.url
            );
        }
    }

    const origFetch = window.fetch;
    window.fetch = function (...args) {
        return origFetch.apply(this, args).then((response) => {
            try {
                response.clone().text().then((text) => handleBody(args[0], text)).catch(() => { });
            } catch (e) { }
            return response;
        });
    };

    const origOpen = XMLHttpRequest.prototype.open;
    const origSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url, ...rest) {
        this.__dualSubsUrl = url;
        return origOpen.call(this, method, url, ...rest);
    };
    XMLHttpRequest.prototype.send = function (...args) {
        this.addEventListener("load", () => {
            try { handleBody(this.__dualSubsUrl, this.responseText); } catch (e) { }
        });
        return origSend.apply(this, args);
    };

    window.addEventListener("message", (event) => {
        if (event.source !== window) return;
        if (event.data && event.data.__dualSubs && event.data.type === "REQUEST_CUES") {
            if (lastCues) broadcastCues(lastCues.slice(), "replay");
        }
    });
})();