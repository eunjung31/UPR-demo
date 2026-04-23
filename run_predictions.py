"""
run_predictions.py — reference-free phoneme recognition over a folder of WAVs.

Usage:
    python3 run_predictions.py <upr-name> <folder>
    python3 run_predictions.py xlsr53 ./recordings/
    python3 run_predictions.py lv60   ./recordings/ --out preds.csv
    python3 run_predictions.py xlsr53 ./recordings/ --device cpu --recursive

If `--device auto` (default), CUDA is used when available and falls back to CPU
otherwise. `--device cuda` with no GPU prints a warning and still runs on CPU.
"""
import argparse
import csv
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
import torch
from tqdm import tqdm
from transformers import AutoProcessor, AutoModelForCTC

MODELS = {
    "xlsr53": "facebook/wav2vec2-xlsr-53-espeak-cv-ft",
    "lv60":   "facebook/wav2vec2-lv-60-espeak-cv-ft",
}
SAMPLE_RATE = 16000


def pick_device(requested: str) -> str:
    if requested == "cpu":
        return "cpu"
    gpu = torch.cuda.is_available()
    if requested == "cuda" and not gpu:
        print("[warn] --device cuda but no GPU available; falling back to CPU.",
              file=sys.stderr)
        return "cpu"
    return "cuda" if gpu else "cpu"


def read_wav_mono16k(path: Path) -> np.ndarray:
    data, sr = sf.read(str(path), dtype="float32", always_2d=False)
    if data.ndim > 1:
        data = data.mean(axis=1)
    if sr != SAMPLE_RATE:
        import torchaudio.functional as AF
        data = AF.resample(
            torch.from_numpy(data), orig_freq=sr, new_freq=SAMPLE_RATE
        ).numpy()
    return data.astype(np.float32)


def find_wavs(folder: Path, recursive: bool) -> list[Path]:
    pat = "**/*" if recursive else "*"
    return sorted(p for p in folder.glob(pat) if p.is_file() and p.suffix.lower() == ".wav")


def main():
    ap = argparse.ArgumentParser(
        description="Reference-free phoneme recognition over a folder of WAVs.",
    )
    ap.add_argument("upr_name", choices=sorted(MODELS),
                    help="model key (see MODELS in app.py)")
    ap.add_argument("folder", help="directory of .wav files")
    ap.add_argument("--out",
                    help="output CSV path (default: predictions_<upr>.csv)")
    ap.add_argument("--device", choices=["auto", "cuda", "cpu"], default="auto",
                    help="compute device (default: auto — GPU if available, else CPU)")
    ap.add_argument("--recursive", action="store_true",
                    help="recurse into subdirectories")
    args = ap.parse_args()

    folder = Path(args.folder)
    if not folder.is_dir():
        sys.exit(f"error: {folder} is not a directory")

    files = find_wavs(folder, args.recursive)
    if not files:
        sys.exit(f"error: no .wav files found in {folder}"
                 + (" (try --recursive)" if not args.recursive else ""))

    device = pick_device(args.device)
    repo   = MODELS[args.upr_name]
    print(f"[info] device={device}  model={repo}  files={len(files)}")

    processor = AutoProcessor.from_pretrained(repo)
    model     = AutoModelForCTC.from_pretrained(repo).to(device).eval()

    out_path = Path(args.out) if args.out else Path(f"predictions_{args.upr_name}.csv")

    with out_path.open("w", newline="", encoding="utf-8") as fcsv:
        writer = csv.writer(fcsv)
        writer.writerow(["filename", "prediction"])
        for p in tqdm(files, desc="Predicting", unit="file"):
            rel = str(p.relative_to(folder))
            try:
                audio  = read_wav_mono16k(p)
                inputs = processor(audio, sampling_rate=SAMPLE_RATE,
                                   return_tensors="pt", padding=True)
                input_values = inputs.input_values.to(device)
                attn = inputs.attention_mask.to(device) if "attention_mask" in inputs else None
                with torch.no_grad():
                    logits = model(input_values, attention_mask=attn).logits
                pred_ids = torch.argmax(logits, dim=-1)
                phones   = processor.batch_decode(pred_ids)[0].strip()
                writer.writerow([rel, phones])
            except Exception as e:
                writer.writerow([rel, f"ERROR: {e}"])
                tqdm.write(f"[error] {rel}: {e}", file=sys.stderr)

    print(f"[info] wrote {out_path}")


if __name__ == "__main__":
    main()
