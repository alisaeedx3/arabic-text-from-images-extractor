#!/usr/bin/env bash
# ── Arabic OCR Studio — start the server (Linux / macOS) ─────────────────
set -e
cd "$(dirname "$0")"

# Pick a Python (3.10–3.13 work; 3.12 preferred)
PY=""
for candidate in python3.12 python3.13 python3.11 python3.10 python3; do
    if command -v "$candidate" >/dev/null 2>&1; then PY="$candidate"; break; fi
done
if [ -z "$PY" ]; then
    echo "Python 3 not found. Install Python 3.12 (e.g. 'sudo apt install python3.12-venv')."
    exit 1
fi

if [ ! -d .venv ]; then
    echo "First run: creating Python environment..."
    "$PY" -m venv .venv
    if command -v nvidia-smi >/dev/null 2>&1; then
        echo "NVIDIA GPU detected — installing CUDA PyTorch..."
        .venv/bin/python -m pip install torch torchvision --index-url https://download.pytorch.org/whl/cu126
    else
        echo "No NVIDIA GPU detected — installing CPU-only PyTorch."
        echo "The app still works, just slower; EasyOCR is the fastest model on CPU."
        .venv/bin/python -m pip install torch torchvision
    fi
fi

# Install / refresh dependencies whenever requirements.txt changes
if ! cmp -s backend/requirements.txt .venv/installed-requirements.txt; then
    echo "Installing dependencies..."
    .venv/bin/python -m pip install -r backend/requirements.txt
    cp backend/requirements.txt .venv/installed-requirements.txt
fi

# Port for the banner: OCR_PORT from .env, overridden by an OCR_PORT env var
PORT=$(grep -E '^OCR_PORT=' .env 2>/dev/null | tail -1 | cut -d= -f2)
PORT="${OCR_PORT:-${PORT:-41720}}"

echo
echo "  Arabic OCR Studio"
echo "  On this computer:   http://localhost:${PORT}"
echo "  Share on internet:  ngrok http ${PORT}"
echo

exec .venv/bin/python -m backend
