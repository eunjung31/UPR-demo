# UPR-demo

Universal phoneme recognition (UPR) demo. Provides:

- A **web app** for recording words, uploading audio, and viewing wav2vec2 phoneme predictions next to an espeak G2P reference.
- A **CLI** (`run_predictions.py`) for batch reference-free phoneme recognition over a folder of WAVs.

## Models

| Key       | HuggingFace repo                                 | Notes                                  |
|-----------|--------------------------------------------------|----------------------------------------|
| `xlsr53`  | `facebook/wav2vec2-xlsr-53-espeak-cv-ft`         | Multilingual                           |
| `lv60`    | `facebook/wav2vec2-lv-60-espeak-cv-ft`           | English (Libri-Light)                  |

Both expect 16 kHz mono audio (the code resamples automatically).

## Install

Linux or macOS:

```bash
git clone https://github.com/eunjung31/UPR-demo.git
cd UPR-demo
bash install.sh
```

`install.sh` installs the system `espeak-ng` library (needed for the web app's
G2P) and runs `pip install -r requirements.txt`. It auto-detects `apt`, `dnf`,
`yum`, `pacman`, `zypper`, `apk`, and `brew`.

**CLI only?** Skip `install.sh` and just run:

```bash
pip install -r requirements.txt
```

`run_predictions.py` does not need `espeak-ng`.

**Windows is not supported.** Use Linux, macOS, or WSL.

## CLI usage

```bash
python3 run_predictions.py <model> <folder>
```

Examples:

```bash
python3 run_predictions.py xlsr53 ./recordings/
python3 run_predictions.py lv60   ./recordings/ --out preds.csv
python3 run_predictions.py xlsr53 ./recordings/ --device cpu --recursive
```

Options:

| Flag          | Default                       | Description                                     |
|---------------|-------------------------------|-------------------------------------------------|
| `--out`       | `predictions_<model>.csv`     | Output CSV path                                 |
| `--device`    | `auto`                        | `auto` / `cuda` / `cpu` (auto falls back to CPU) |
| `--recursive` | off                           | Recurse into subdirectories                     |

Output CSV has two columns: `filename, prediction`. Per-file errors are
recorded as `ERROR: <message>` so a single bad file does not abort the run.

## Web app usage

```bash
python3 app.py
# open http://localhost:5055
```

Set `PORT=8080 python3 app.py` to change the port.

The app has three pages:

- **Record** — speaker enters an ID, records word lists A → B → C (33 words
  each, randomized), and saves WAVs to a folder of their choice via the
  browser File System Access API (Chrome/Edge). Falls back to Downloads in
  Firefox/Safari.
- **Predict** — upload WAVs (or a folder) and get phoneme predictions. Two
  submodes:
  - *Reference (use list)* — infers the target word from the filename
    (`s001-elephant.wav → elephant`) and shows the espeak G2P reference next
    to the prediction.
  - *Reference-free* — only the prediction is shown.
- **Live** — record one word at a time and see predictions immediately.

## Privacy

Audio uploaded to the web app is held in memory only for the duration of each
`/api/predict` request — nothing is written to disk. If you expose the app on a
public URL, put it behind HTTPS (the audio bytes still travel over the
network).

## License

TBD.
