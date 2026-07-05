#!/usr/bin/env bash
# ── Arabic OCR Studio — stop the server (Linux / macOS) ──────────────────
cd "$(dirname "$0")"

# Port: OCR_PORT from .env, overridden by an OCR_PORT env var
PORT=$(grep -E '^OCR_PORT=' .env 2>/dev/null | tail -1 | cut -d= -f2)
PORT="${OCR_PORT:-${PORT:-41720}}"

# Find the process listening on the port
PIDS=""
if command -v lsof >/dev/null 2>&1; then
    PIDS=$(lsof -ti tcp:"$PORT" -s tcp:LISTEN 2>/dev/null)
elif command -v fuser >/dev/null 2>&1; then
    PIDS=$(fuser "$PORT"/tcp 2>/dev/null)
fi

if [ -z "$PIDS" ]; then
    echo "Nothing is listening on port ${PORT} — server is not running."
    exit 0
fi

echo "Stopping Arabic OCR Studio (PID ${PIDS// /, }, port ${PORT})..."
kill $PIDS 2>/dev/null

# Give it a few seconds to shut down cleanly, then force-kill if needed
for _ in 1 2 3 4 5; do
    sleep 1
    if ! kill -0 $PIDS 2>/dev/null; then
        echo "Server stopped."
        exit 0
    fi
done
kill -9 $PIDS 2>/dev/null
echo "Server stopped (forced)."
