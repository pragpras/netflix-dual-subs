"""
Local translation server for the Netflix Dual Subtitles extension.
"""

from concurrent.futures import ThreadPoolExecutor
from flask import Flask, request, jsonify
import requests

app = Flask(__name__)

_cache = {}
_MAX_CACHE_ENTRIES = 20000
GOOGLE_ENDPOINT = "https://translate.googleapis.com/translate_a/single"


@app.after_request
def add_cors_headers(resp):
    resp.headers["Access-Control-Allow-Origin"] = "*"
    resp.headers["Access-Control-Allow-Headers"] = "Content-Type"
    resp.headers["Access-Control-Allow-Methods"] = "POST, GET, OPTIONS"
    return resp


@app.route("/health", methods=["GET"])
def health():
    return jsonify({"status": "ok"})


def _translate_one(text, source, target):
    key = (text, source, target)
    if key in _cache:
        return _cache[key]
    try:
        resp = requests.get(
            GOOGLE_ENDPOINT,
            params={"client": "gtx", "sl": source, "tl": target, "dt": "t", "q": text},
            timeout=8,
        )
        resp.raise_for_status()
        payload = resp.json()
        translated = "".join(chunk[0] for chunk in payload[0] if chunk[0])
    except Exception:
        translated = ""
    _cache[key] = translated
    if len(_cache) > _MAX_CACHE_ENTRIES:
        _cache.pop(next(iter(_cache)))
    return translated


@app.route("/translate", methods=["POST", "OPTIONS"])
def translate():
    if request.method == "OPTIONS":
        return "", 204
    data = request.get_json(force=True, silent=True) or {}
    text = (data.get("text") or "").strip()
    source = data.get("source") or "auto"
    target = data.get("target") or "en"
    if not text:
        return jsonify({"translated": ""})
    return jsonify({"translated": _translate_one(text, source, target)})


@app.route("/translate_batch", methods=["POST", "OPTIONS"])
def translate_batch():
    if request.method == "OPTIONS":
        return "", 204
    data = request.get_json(force=True, silent=True) or {}
    texts = data.get("texts") or []
    source = data.get("source") or "auto"
    target = data.get("target") or "en"

    results = [""] * len(texts)

    def worker(i, text):
        results[i] = _translate_one(text.strip(), source, target) if text.strip() else ""

    with ThreadPoolExecutor(max_workers=6) as pool:
        futures = [pool.submit(worker, i, t) for i, t in enumerate(texts)]
        for f in futures:
            f.result()

    return jsonify({"translations": results})


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000)