"""Entry point: `python -m backend` starts the server on the configured host/port."""
import uvicorn

from . import config

if __name__ == "__main__":
    uvicorn.run("backend.app:app", host=config.HOST, port=config.PORT)
