"""Detect clients and write reviewable NON-SECRET snippets, never overwrite client settings."""
from __future__ import annotations
import copy
import json
import shutil
from pathlib import Path
from .paths import atomic_write

CLIENTS = ("codex", "opencode", "claude", "claude-code", "cursor", "antigravity", "generic")

def detect_clients(home=None, which=shutil.which):
    home = Path(home or Path.home())
    folders = {"codex": home / ".codex", "opencode": home / ".config/opencode", "claude": home / ".claude", "cursor": home / ".cursor", "antigravity": home / ".gemini/antigravity"}
    return [name for name, folder in folders.items() if which(name) or folder.exists()]

def server_entry(node: str, server: Path):
    return {"command": str(node), "args": [str(server.resolve())]}

def merge_config(existing: dict, name: str, node: str, server: Path):
    if not isinstance(existing, dict):
        raise ValueError("Client config must be an object.")
    result = copy.deepcopy(existing)
    if name == "opencode":
        entry = {"type": "local", "command": [str(node), str(server.resolve())], "protocol": "legacy"}
        mcp = result.setdefault("mcp", {})
        mcp.setdefault("servers", {})["scratch-agent"] = entry
        result.setdefault("$schema", "https://opencode.ai/config.json")
    else:
        result.setdefault("mcpServers", {})["scratch-agent"] = server_entry(node, server)
    return result

def write_snippets(names, directory: Path, node: str, server: Path, dry_run=False):
    paths = []
    for name in names or ["generic"]:
        if name not in CLIENTS:
            raise ValueError(f"Unsupported MCP client: {name}")
        if name == "codex":
            path = directory / "codex-mcp.toml"
            content = f'[mcp_servers.scratch-agent]\ncommand = {json.dumps(str(node))}\nargs = [{json.dumps(str(server.resolve()))}]\n'
        else:
            path = directory / f"{name}-mcp.json"
            content = json.dumps(merge_config({}, name, node, server), indent=2) + "\n"
        if not dry_run:
            atomic_write(path, content)
        paths.append(path)
    return paths
