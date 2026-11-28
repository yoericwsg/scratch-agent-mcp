"""Build a secret-free extension zip and optionally export a companion source tree.

No automatic publishing: a release must pass live acceptance before tagging/pushing.
"""
from pathlib import Path
import argparse
import hashlib
import json
import shutil
import sys
import zipfile

ROOT = Path(__file__).resolve().parents[1]
FILES = ["manifest.json", "service-worker.js", "editor.js", "settings.js", "supervisor.js", "motion.js", "content.js", "popup.html", "popup.js", "options.html", "options.js", "ui.css", "shared/catalog.js", "shared/core.js", "shared/protocol.js"]

def package(output=None, companion=None):
    version = json.loads((ROOT / "package.json").read_text())["version"]
    manifest = json.loads((ROOT / "extension/manifest.json").read_text())
    if manifest.get("version_name") != version:
        raise ValueError("Server/extension versions differ; rebuild before packaging.")
    output = Path(output or ROOT / "dist" / f"scratch-agent-extension-{version}.zip").resolve()
    if companion:
        companion = Path(companion).resolve()
        if companion == ROOT or ROOT in companion.parents:
            raise ValueError("Companion source tree must be outside the public repository.")
        planned = {name: (ROOT / "extension" / name).read_bytes() for name in FILES}
        planned["LICENSE"] = (ROOT / "LICENSE").read_bytes()
        notes = ROOT / "docs/RELEASE.md"
        if notes.exists():
            planned["RELEASE.md"] = notes.read_bytes()
        planned[".gitignore"] = b"*.zip\n.env*\nconfig.json\npairing-token.txt\n"
        planned["README.md"] = f"# Scratch Agent Link {version}\n\nPrivate distribution companion. Local files have no remote privacy setting until pushed to a verified private repository.\n\nLoad this directory unpacked in Chrome/Edge. Never copy local config or tokens here.\n\n(c) reserved vortex studios\n".encode()
        # Preflight the ENTIRE export before changing any existing companion work.
        for name, data in planned.items():
            destination = companion / name
            if not destination.resolve().is_relative_to(companion) or destination.is_symlink():
                raise ValueError(f"Unsafe companion destination: {name}")
            if destination.exists() and destination.read_bytes() != data:
                raise ValueError(f"Companion contains a differing file: {name}. Review changes before exporting again.")
        companion.mkdir(parents=True, exist_ok=True)
        for name, data in planned.items():
            destination = companion / name
            destination.parent.mkdir(parents=True, exist_ok=True)
            destination.write_bytes(data)
    output.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as archive:
        for name in FILES:
            data = (ROOT / "extension" / name).read_bytes()
            # Only allowlisted source files, never entire repo, profiles or local config.
            info = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            archive.writestr(info, data.replace(b"\r\n", b"\n"))
        info = zipfile.ZipInfo("LICENSE", date_time=(2026, 1, 1, 0, 0, 0))
        info.compress_type = zipfile.ZIP_DEFLATED
        info.create_system = 3
        info.external_attr = 0o100644 << 16
        archive.writestr(info, (ROOT / "LICENSE").read_bytes().replace(b"\r\n", b"\n"))
    digest = hashlib.sha256(output.read_bytes()).hexdigest()
    output.with_suffix(output.suffix + ".sha256").write_text(f"{digest}  {output.name}\n", encoding="utf-8")
    print(f"Extension archive: {output}\nSHA-256: {digest}")
    if companion:
        print(f"Companion source: {companion} (remote provisioning/publishing still required)")
    print("(c) reserved vortex studios")

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--companion-dir", type=Path)
    args = parser.parse_args()
    try:
        package(args.output, args.companion_dir)
    except (OSError, ValueError) as exc:
        print(f"PACKAGE_FAILED: {exc}", file=sys.stderr)
        raise SystemExit(1)
