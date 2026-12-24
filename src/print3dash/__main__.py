"""Command line entry point: `print3dash --printer 192.168.1.50`."""
from __future__ import annotations

import argparse
import logging
import sys

import uvicorn

from . import __version__
from .api import create_app
from .config import from_env


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="print3dash", description="Dashboard for Klipper/Moonraker 3D printers (read only).")
    p.add_argument("--printer", help="Optional: address of your first printer (host, host:port or URL). You can also add printers in the browser. Env: PRINT3DASH_PRINTER")
    p.add_argument("--host", help="Interface to listen on (default 0.0.0.0)")
    p.add_argument("--port", type=int, help="Port to listen on (default 8080)")
    p.add_argument("--data-dir", help="Where the database is kept (default ./data)")
    p.add_argument("--no-auth", action="store_true", help="Turn the login off (only on a network you fully trust)")
    p.add_argument("--version", action="version", version=f"print3dash {__version__}")
    args = p.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    try:
        settings = from_env(printer=args.printer, host=args.host, port=args.port, data_dir=args.data_dir, no_auth=args.no_auth)
    except ValueError as exc:
        print(f"print3dash: {exc}", file=sys.stderr)
        return 2
    app = create_app(settings)
    logging.getLogger("print3dash").info("Dashboard on http://%s:%s%s", settings.host, settings.port,
                                         f" · first printer {settings.printer}" if settings.printer else " · add your first printer in the browser")
    uvicorn.run(app, host=settings.host, port=settings.port, log_level="info")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
