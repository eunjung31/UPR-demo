#!/usr/bin/env bash
# install.sh — set up UPR-demo on Linux or macOS.
#
# Windows is not supported. Use Linux, macOS, or WSL.
#
# What this does:
#   1. Verifies python3 + pip are present.
#   2. Installs espeak-ng (system dep, only needed for the web app's G2P).
#      If your package manager isn't auto-detected, you can install it manually
#      and re-run; the script will skip step 2 if espeak-ng is already present.
#   3. Installs Python deps from requirements.txt.

set -euo pipefail

# ---- 0. Reject Windows-y environments ----
case "${OS:-}${OSTYPE:-}$(uname -s 2>/dev/null || echo unknown)" in
    *Windows_NT*|*MINGW*|*MSYS*|*CYGWIN*)
        echo "error: Windows is not supported. Use Linux, macOS, or WSL." >&2
        exit 1
        ;;
esac

OS_KIND="$(uname -s)"
if [[ "$OS_KIND" != "Linux" && "$OS_KIND" != "Darwin" ]]; then
    echo "error: unsupported OS '$OS_KIND'. This script supports Linux and macOS." >&2
    exit 1
fi

# ---- 1. Python sanity check ----
if ! command -v python3 >/dev/null 2>&1; then
    echo "error: python3 not found. Install Python 3.10+ first." >&2
    exit 1
fi
if ! python3 -m pip --version >/dev/null 2>&1; then
    echo "error: pip not found. Install pip (e.g. 'python3 -m ensurepip --upgrade')." >&2
    exit 1
fi

# ---- 2. espeak-ng (web app only — CLI works without it) ----
install_espeak() {
    if command -v espeak-ng >/dev/null 2>&1; then
        echo "[ok] espeak-ng already installed."
        return 0
    fi
    echo "[info] installing espeak-ng..."
    case "$OS_KIND" in
        Darwin)
            if command -v brew >/dev/null 2>&1; then
                brew install espeak-ng
            else
                echo "[warn] Homebrew not found. Install brew (https://brew.sh) and rerun," \
                     "or skip espeak-ng if you only need the CLI." >&2
                return 1
            fi
            ;;
        Linux)
            if   command -v apt-get >/dev/null 2>&1; then
                sudo apt-get update && sudo apt-get install -y espeak-ng libespeak-ng1
            elif command -v dnf     >/dev/null 2>&1; then sudo dnf    install -y espeak-ng
            elif command -v yum     >/dev/null 2>&1; then sudo yum    install -y espeak-ng
            elif command -v pacman  >/dev/null 2>&1; then sudo pacman -S --noconfirm espeak-ng
            elif command -v zypper  >/dev/null 2>&1; then sudo zypper install -y espeak-ng
            elif command -v apk     >/dev/null 2>&1; then sudo apk    add espeak-ng
            else
                echo "[warn] could not detect a supported package manager." \
                     "Install espeak-ng manually for the web app's G2P." >&2
                return 1
            fi
            ;;
    esac
}

if ! install_espeak; then
    echo "[warn] espeak-ng was not installed. The CLI (run_predictions.py) will still work;" \
         "the web app's G2P column will be unavailable until you install it." >&2
fi

# ---- 3. Python dependencies ----
echo "[info] installing Python packages from requirements.txt"
python3 -m pip install --upgrade pip
python3 -m pip install -r requirements.txt

echo
echo "[done] Setup complete."
echo "  CLI:     python3 run_predictions.py xlsr53 ./recordings/"
echo "  Web app: python3 app.py     # then open http://localhost:5055"
