#!/usr/bin/env python3
"""Scratch Agent MCP installer, not a setuptools package. Python 3.11+."""
from __future__ import annotations
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

def main(argv=None):
    if sys.version_info < (3, 11):
        print("PYTHON_TOO_OLD: Install Python 3.11 or newer.", file=sys.stderr)
        return 1
    from installer.paths import config_directory, pairing_config
    from installer.github_client import GitHubClient, GitHubError, cached_or_bundled, device_token, extract_extension, validate_repo
    from installer.client_configs import CLIENTS, detect_clients, write_snippets
    parser = argparse.ArgumentParser(description="Local-first Scratch Agent MCP v1.10.0-beta setup. (c) reserved vortex studios")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--rotate-token", action="store_true")
    parser.add_argument("--private-repo", default="yoericwsg/scratch-agent-extension-private")
    parser.add_argument("--extension-dir", type=Path)
    parser.add_argument("--skip-github", action="store_true")
    parser.add_argument("--client", help="Comma-separated clients: " + ",".join(CLIENTS))
    parser.add_argument("--tag", default="v1.10.0-beta", help="Private release tag (default: v1.10.0-beta; never silently upgrade)")
    parser.add_argument("--github-client-id", default=os.environ.get("GITHUB_CLIENT_ID"))
    args = parser.parse_args(argv)
    try:
        validate_repo(args.private_repo)
        clients = args.client.split(",") if args.client else detect_clients()
        if any(c not in CLIENTS for c in clients):
            raise ValueError("Unknown --client. Use " + ",".join(CLIENTS))
        node, git = shutil.which("node"), shutil.which("git")
        if not node or not git:
            raise ValueError("Install Node.js 20+ and Git, then reopen the terminal.")
        version = subprocess.run([node, "--version"], capture_output=True, text=True, timeout=10, check=True).stdout.strip()
        match = re.fullmatch(r"v(\d+)\.\d+\.\d+.*", version)
        if not match or int(match[1]) < 20:
            raise ValueError("Node.js 20 or later is required.")
        subprocess.run([git, "--version"], capture_output=True, text=True, timeout=10, check=True)
        directory = config_directory()
        extension = (args.extension_dir or directory / "extension").expanduser().resolve()
        root = Path(__file__).resolve().parent
        if extension == root or root in extension.parents:
            raise ValueError("Extension installation must be outside the source repository to protect source and local config.")
        config = pairing_config(directory, rotate=args.rotate_token, dry_run=True)
        identity_persisted = (directory / "config.json").exists() and bool(json.loads((directory / "config.json").read_text(encoding="utf-8")).get("clientId"))
        print("Scratch Agent MCP 1.10.0-beta — " + ("DRY RUN: no writes, network calls or launches" if args.dry_run else "setup"))
        print(f"Prerequisites OK: Python {sys.version.split()[0]}, Node {version}, Git")
        fallback = False
        if args.dry_run:
            print(f"Would verify/create PRIVATE repo {args.private_repo}, download {args.tag} and install extension." if not args.skip_github else "Would use the cached/bundled extension; GitHub skipped.")
        else:
            if not args.skip_github:
                try:
                    token = os.environ.get("GITHUB_TOKEN")
                    if not token and sys.stdin.isatty() and args.github_client_id:
                        token = device_token(args.github_client_id)
                    github = GitHubClient(token)
                    github.ensure_private_repo(args.private_repo)
                    content = github.download_extension(args.private_repo, args.tag)
                    extract_extension(content, extension)
                    del github, token
                    print("Private extension release installed.")
                except (GitHubError, OSError, ValueError, zipfile.BadZipFile) as exc:
                    print(f"GITHUB_UNAVAILABLE: {exc}", file=sys.stderr)
                    fallback = True
            if args.skip_github or fallback:
                source = cached_or_bundled(extension, root / "extension")
                print(f"FALLBACK: Using {source}; this does not verify private GitHub distribution.")
            config = pairing_config(directory, rotate=args.rotate_token)
        snippets = write_snippets(clients, directory / "integrations", node, root / "src/server.mjs", args.dry_run)
        print("SUCCESS: " + ("Setup plan validated (not installed)." if args.dry_run else "Local setup ready" + (" with fallback." if fallback or args.skip_github else ".")))
        print(f"Client ID: {config['clientId']}" + (" (planned; not persisted)" if args.dry_run and not identity_persisted else ""))
        print(f"Bridge: http://127.0.0.1:{config['port']}")
        print(f"Extension load path: {extension}")
        for path in snippets:
            print(f"{'Would write' if args.dry_run else 'Review snippet'}: {path}")
        print(f"Read pairing token locally: {directory / 'pairing-token.txt'} (never paste it into an MCP client config).")
        print("Chrome/Edge: open chrome://extensions or edge://extensions, enable Developer mode, Load unpacked, select extension path.")
        print("Open extension Settings, paste local token, test connection, then open Scratch/TurboWarp Code and call scratch_status.")
        print("(c) reserved vortex studios")
        return 0
    except (GitHubError, ValueError, OSError, subprocess.SubprocessError) as exc:
        print(f"SETUP_FAILED: {exc}. Fix the prerequisite/config and retry.", file=sys.stderr)
        print("(c) reserved vortex studios")
        return 1

if __name__ == "__main__":
    raise SystemExit(main())
