"""Runtime configuration, read from environment variables or command-line flags."""
from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlparse


@dataclass
class Settings:
    printer: str = ""                 # optional: address of the first printer (more can be added in the app)
    moonraker_url: str = ""           # e.g. http://192.168.1.50:7125
    web_url: str = ""                 # e.g. http://192.168.1.50 (camera and web UI)
    host: str = "0.0.0.0"
    port: int = 8080
    data_dir: Path = Path("data")
    poll_idle: float = 5.0            # seconds between live polls when not printing
    poll_printing: float = 2.0        # seconds between live polls while printing
    sync_idle: float = 60.0           # seconds between history syncs
    sync_printing: float = 20.0
    read_only: bool = True            # this version never sends commands to the printer
    auth_enabled: bool = True         # require a login (set PRINT3DASH_AUTH=off to disable)
    auth_username: str = ""           # optional: create/overwrite the account from the environment
    auth_password: str = ""

    @property
    def db_path(self) -> Path:
        return self.data_dir / "print3dash.sqlite3"


def normalise_printer(value: str) -> tuple[str, str]:
    """Turn 'host', 'host:port' or a URL into (moonraker_url, web_url)."""
    value = value.strip()
    if not value:
        raise ValueError("No printer address given. Set PRINT3DASH_PRINTER or pass --printer.")
    if "://" not in value:
        value = "http://" + value
    parsed = urlparse(value)
    host = parsed.hostname or ""
    if not host:
        raise ValueError(f"Cannot read a host name from {value!r}")
    scheme = parsed.scheme or "http"
    moon_port = parsed.port or 7125
    moonraker = f"{scheme}://{host}:{moon_port}"
    web = f"{scheme}://{host}"
    return moonraker, web


def from_env(**overrides) -> Settings:
    env = os.environ
    s = Settings(
        printer=overrides.get("printer") or env.get("PRINT3DASH_PRINTER", ""),
        host=overrides.get("host") or env.get("PRINT3DASH_HOST", "0.0.0.0"),
        port=int(overrides.get("port") or env.get("PRINT3DASH_PORT", 8080)),
        data_dir=Path(overrides.get("data_dir") or env.get("PRINT3DASH_DATA_DIR", "data")),
        auth_enabled=not (overrides.get("no_auth") or env.get("PRINT3DASH_AUTH", "on").strip().lower() in ("off", "false", "0", "no")),
        auth_username=env.get("PRINT3DASH_USERNAME", "").strip(),
        auth_password=env.get("PRINT3DASH_PASSWORD", ""),
    )
    if s.printer.strip():
        s.moonraker_url, s.web_url = normalise_printer(s.printer)  # validates the address
    return s
