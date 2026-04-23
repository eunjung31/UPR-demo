"""
UPR-demo Flask server.

Routes:
  GET  /                 landing page
  GET  /record           recording mode (client-side, auto-advance A->B->C)
  GET  /predict          UPR prediction mode
  POST /api/predict      run phoneme recognition + espeak G2P
  GET  /api/g2p?word=    G2P for a single word
  GET  /api/healthz

Two models are selectable:
  - facebook/wav2vec2-xlsr-53-espeak-cv-ft  (multilingual)
  - facebook/wav2vec2-lv-60-espeak-cv-ft    (English, Libri-Light)
"""

import io
import os
import re
import logging
from functools import lru_cache

# Point phonemizer at the system libespeak-ng before it is imported.
# `apt`-installed `libespeak-ng1` provides this .so; no `espeak-ng` binary needed.
_ESPEAK_LIB = os.environ.get(
    "PHONEMIZER_ESPEAK_LIBRARY",
    "/usr/lib/x86_64-linux-gnu/libespeak-ng.so.1",
)
if os.path.exists(_ESPEAK_LIB):
    os.environ["PHONEMIZER_ESPEAK_LIBRARY"] = _ESPEAK_LIB

import numpy as np
import soundfile as sf
import torch
from flask import Flask, jsonify, render_template, request
from phonemizer import phonemize
from phonemizer.separator import Separator
from transformers import AutoProcessor, AutoModelForCTC

from words import LISTS, LIST_ORDER

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("upr-demo")

MODELS = {
    "xlsr53": "facebook/wav2vec2-xlsr-53-espeak-cv-ft",
    "lv60":   "facebook/wav2vec2-lv-60-espeak-cv-ft",
}
DEFAULT_MODEL = "xlsr53"
SAMPLE_RATE = 16000
DEVICE = "cuda" if torch.cuda.is_available() else "cpu"

app = Flask(__name__, static_folder="static", template_folder="templates")
app.config["MAX_CONTENT_LENGTH"] = 32 * 1024 * 1024  # 32 MB per request


# ---------- model + G2P caches ----------
@lru_cache(maxsize=2)
def load_model(key: str):
    if key not in MODELS:
        raise ValueError(f"unknown model key: {key}")
    repo = MODELS[key]
    log.info("Loading %s on %s ...", repo, DEVICE)
    processor = AutoProcessor.from_pretrained(repo)
    model = AutoModelForCTC.from_pretrained(repo).to(DEVICE).eval()
    return processor, model


@lru_cache(maxsize=512)
def g2p_word(word: str) -> str:
    """Return an espeak phoneme string for a single English word."""
    word = word.strip().lower()
    if not word:
        return ""
    try:
        out = phonemize(
            word,
            language="en-us",
            backend="espeak",
            strip=True,
            preserve_punctuation=False,
            with_stress=False,
            separator=Separator(phone=" ", word=" | ", syllable=""),
        )
    except Exception as e:
        log.warning("phonemize failed for %r: %s", word, e)
        return ""
    return " ".join(out.split())


# ---------- audio helpers ----------
def read_wav_mono16k(file_bytes: bytes) -> np.ndarray:
    data, sr = sf.read(io.BytesIO(file_bytes), dtype="float32", always_2d=False)
    if data.ndim > 1:
        data = data.mean(axis=1)
    if sr != SAMPLE_RATE:
        # light-weight linear resample; audio is short so this is fine
        import torchaudio.functional as AF
        data = AF.resample(
            torch.from_numpy(data), orig_freq=sr, new_freq=SAMPLE_RATE
        ).numpy()
    return data.astype(np.float32)


def run_model(key: str, audio: np.ndarray) -> str:
    processor, model = load_model(key)
    inputs = processor(audio, sampling_rate=SAMPLE_RATE, return_tensors="pt", padding=True)
    input_values = inputs.input_values.to(DEVICE)
    attn = inputs.attention_mask.to(DEVICE) if "attention_mask" in inputs else None
    with torch.no_grad():
        logits = model(input_values, attention_mask=attn).logits
    pred_ids = torch.argmax(logits, dim=-1)
    phones = processor.batch_decode(pred_ids)[0]
    return phones.strip()


# ---------- filename → word ----------
_WORD_RE = re.compile(r"[a-z]+")


def word_from_filename(fname: str) -> str:
    """Best-effort: take the last alphabetic token of the base filename."""
    base = os.path.splitext(os.path.basename(fname))[0].lower()
    toks = _WORD_RE.findall(base)
    return toks[-1] if toks else ""


# ---------- routes ----------
@app.get("/")
def index():
    return render_template("index.html")


@app.get("/record")
def record_page():
    return render_template("record.html")


@app.get("/predict")
def predict_page():
    return render_template(
        "predict.html",
        models=[{"key": k, "repo": v} for k, v in MODELS.items()],
    )


@app.get("/live")
def live_page():
    return render_template(
        "live.html",
        models=[{"key": k, "repo": v} for k, v in MODELS.items()],
    )


@app.get("/api/healthz")
def healthz():
    return jsonify(ok=True, device=DEVICE, models=list(MODELS))


@app.get("/api/g2p")
def api_g2p():
    word = request.args.get("word", "")
    return jsonify(word=word, g2p=g2p_word(word))


@app.post("/api/predict")
def api_predict():
    """
    multipart/form-data:
      model: "xlsr53" | "lv60"
      mode:  "reference" (default) | "reference-free"
      files[]: one or more .wav files
      word_<filename>: (optional) override word for a given uploaded filename
    Returns: {results: [{filename, word, g2p, prediction}, ...]}
    In "reference-free" mode, `word` and `g2p` are returned as empty strings.
    """
    model_key = request.form.get("model", DEFAULT_MODEL)
    if model_key not in MODELS:
        return jsonify(error=f"unknown model {model_key}"), 400

    mode = request.form.get("mode", "reference")
    if mode not in ("reference", "reference-free"):
        return jsonify(error=f"unknown mode {mode}"), 400
    ref_mode = mode == "reference"

    files = request.files.getlist("files")
    if not files:
        return jsonify(error="no files uploaded"), 400

    results = []
    for f in files:
        fname = f.filename or "audio.wav"
        if ref_mode:
            override = request.form.get(f"word_{fname}")
            word = (override or word_from_filename(fname)).lower()
        else:
            word = ""
        try:
            raw = f.read()
            audio = read_wav_mono16k(raw)
            prediction = run_model(model_key, audio)
        except Exception as e:
            log.exception("predict failed for %s", fname)
            results.append({
                "filename": fname, "word": word,
                "g2p": g2p_word(word) if word else "",
                "prediction": "", "error": str(e),
            })
            continue
        results.append({
            "filename": fname,
            "word": word,
            "g2p": g2p_word(word) if word else "",
            "prediction": prediction,
        })

    return jsonify(model=model_key, mode=mode, results=results)


@app.get("/api/lists")
def api_lists():
    return jsonify(order=LIST_ORDER, lists=LISTS)


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", 5055)), debug=False)
