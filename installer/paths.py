"""Shared device-local paths and atomic, owner-only writes."""
from __future__ import annotations
import json
import os
import secrets
import tempfile
import uuid
from pathlib import Path

def config_directory(env=None, home=None):
    env = os.environ if env is None else env
    return Path(env.get("SCRATCH_AGENT_CONFIG_DIR") or Path(env.get("LOCALAPPDATA") or (Path(home or Path.home()) / ".config")) / "ScratchAgentMCP")

def atomic_write(path: Path, content: str):
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    fd, temp = tempfile.mkstemp(prefix=".scratch-agent-", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as stream:
            stream.write(content)
        os.chmod(temp, 0o600)
        os.replace(temp, path)
    finally:
        if os.path.exists(temp):
            os.unlink(temp)

def pairing_config(directory: Path, rotate=False, dry_run=False):
    path = directory / "config.json"
    config = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    if not isinstance(config, dict):
        raise ValueError("Local config must be an object; restore its backup before retrying.")
    token = config.get("token")
    if token and (not isinstance(token, str) or not 32 <= len(token) <= 256 or not all(c.isascii() and (c.isalnum() or c in "_-") for c in token)):
        raise ValueError("Invalid local pairing token. Repair config before setup; it will not be silently overwritten.")
    if rotate or not token:
        config["token"] = secrets.token_hex(32)
    if "clientId" not in config:
        config["clientId"] = str(uuid.uuid4())
    uuid.UUID(config["clientId"])
    config.setdefault("port", 4317)
    if type(config["port"]) is not int or not 1024 <= config["port"] <= 65535:
        raise ValueError("Local bridge port must be an integer from 1024 to 65535.")
    if not dry_run:
        atomic_write(path, json.dumps(config, indent=2) + "\n")
        atomic_write(directory / "pairing-token.txt", config["token"])
    return config
