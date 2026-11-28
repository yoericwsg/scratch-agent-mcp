"""GitHub private-repository provisioning and bounded, zip-slip-safe extension downloads."""
from __future__ import annotations
import hashlib
import io
import json
import os
import re
import shutil
import stat
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path, PurePosixPath

class GitHubError(RuntimeError):
    pass

class SafeRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        parsed = urllib.parse.urlsplit(newurl)
        if parsed.scheme != "https" or not any(parsed.hostname == domain or parsed.hostname.endswith("." + domain) for domain in ("github.com", "githubusercontent.com")):
            raise GitHubError("GitHub download redirected outside trusted HTTPS GitHub domains.")
        redirected = super().redirect_request(req, fp, code, msg, headers, newurl)
        if parsed.hostname != "api.github.com":
            redirected.remove_header("Authorization")
        return redirected

def validate_repo(repo):
    if not re.fullmatch(r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})/[A-Za-z0-9_.-]{1,100}", repo) or repo.split("/")[1] in (".", ".."):
        raise GitHubError("Private repo must be owner/name, not a URL or path.")
    return repo

class GitHubClient:
    def __init__(self, token, opener=None):
        if not token:
            raise GitHubError("Set GITHUB_TOKEN with private repository access, or use interactive device flow with GITHUB_CLIENT_ID.")
        self._token = token
        self._opener = opener or urllib.request.build_opener(SafeRedirect())

    def request(self, route, method="GET", data=None, binary=False):
        if not route.startswith("/"):
            raise GitHubError("Only GitHub API routes are accepted.")
        headers = {"Authorization": f"Bearer {self._token}", "Accept": "application/octet-stream" if binary else "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "ScratchAgentMCP/1.10.0-beta"}
        payload = json.dumps(data).encode() if data is not None else None
        if payload:
            headers["Content-Type"] = "application/json"
        request = urllib.request.Request("https://api.github.com" + route, data=payload, headers=headers, method=method)
        try:
            with self._opener.open(request, timeout=30) as response:
                content = response.read(64 * 1024 * 1024 + 1 if binary else 2 * 1024 * 1024 + 1)
                if len(content) > (64 * 1024 * 1024 if binary else 2 * 1024 * 1024):
                    raise GitHubError("GitHub response exceeds the safe download limit.")
                return content if binary else json.loads(content)
        except urllib.error.HTTPError as exc:
            # Never include response bodies, headers, URLs with credentials, or raw tokens in errors.
            if exc.code == 404:
                raise GitHubError("GITHUB_404: Repository/release missing or token lacks access.") from None
            raise GitHubError(f"GitHub HTTP {exc.code}. Check repository permissions, rate limits and network access.") from None
        except (urllib.error.URLError, TimeoutError):
            raise GitHubError("GitHub network request failed. Check connectivity or use the local cache with --skip-github.") from None

    def ensure_private_repo(self, repo):
        validate_repo(repo)
        try:
            found = self.request(f"/repos/{repo}")
        except GitHubError as exc:
            if not str(exc).startswith("GITHUB_404"):
                raise
            owner, name = repo.split("/")
            user = self.request("/user")
            if user.get("login", "").lower() == owner.lower():
                route = "/user/repos"
            else:
                account = self.request(f"/users/{owner}")
                if account.get("type") != "Organization":
                    raise GitHubError("Cannot create a repository under another personal account. Use your own owner/name.")
                route = f"/orgs/{owner}/repos"
            found = self.request(route, "POST", {"name": name, "private": True, "description": "Private Scratch Agent Link extension distribution", "auto_init": False})
        if found.get("private") is not True:
            raise GitHubError("Companion repository is public. Refusing to publish or download as a private companion.")
        return found

    def download_extension(self, repo, tag=None):
        validate_repo(repo)
        if tag:
            try:
                release = self.request(f"/repos/{repo}/releases/tags/{urllib.parse.quote(tag, safe='')}")
            except GitHubError as exc:
                if not str(exc).startswith("GITHUB_404"):
                    raise
                release = None  # An existing Git tag need not have a GitHub Release object.
        else:
            releases = self.request(f"/repos/{repo}/releases?per_page=10")
            release = next((r for r in releases if not r.get("draft")), None)
        if release:
            asset = next((a for a in release.get("assets", []) if a.get("name", "").startswith("scratch-agent-extension-") and a.get("name", "").endswith(".zip")), None)
            if asset:
                content = self.request(f"/repos/{repo}/releases/assets/{int(asset['id'])}", binary=True)
                digest = asset.get("digest")
                if digest and digest != "sha256:" + hashlib.sha256(content).hexdigest():
                    raise GitHubError("Extension release SHA-256 digest does not match.")
                return content
            tag = release.get("tag_name")
        if not tag:
            raise GitHubError("Private repo has no release/tag yet. Publish the extension archive before installing from GitHub.")
        return self.request(f"/repos/{repo}/zipball/{urllib.parse.quote(tag, safe='')}", binary=True)

def device_token(client_id, notify=print, sleep=time.sleep):
    if not client_id:
        raise GitHubError("Interactive login requires an owned GitHub OAuth app client ID via GITHUB_CLIENT_ID; no client secret is needed.")
    def form(route, fields):
        request = urllib.request.Request("https://github.com/login/" + route, data=urllib.parse.urlencode(fields).encode(), headers={"Accept": "application/json", "User-Agent": "ScratchAgentMCP/1.10.0-beta"})
        with urllib.request.urlopen(request, timeout=20) as response:
            return json.loads(response.read(65536))
    code = form("device/code", {"client_id": client_id, "scope": "repo"})
    if "device_code" not in code:
        raise GitHubError("GitHub device flow is not enabled for this OAuth application.")
    notify(f"Open {code['verification_uri']} and enter {code['user_code']}. GitHub access remains in memory only.")
    deadline, interval = time.monotonic() + min(code.get("expires_in", 900), 900), max(5, code.get("interval", 5))
    while time.monotonic() < deadline:
        sleep(interval)
        result = form("oauth/access_token", {"client_id": client_id, "device_code": code["device_code"], "grant_type": "urn:ietf:params:oauth:grant-type:device_code"})
        if result.get("access_token"):
            return result["access_token"]
        if result.get("error") == "slow_down":
            interval += 5
        elif result.get("error") != "authorization_pending":
            raise GitHubError("GitHub device authorization was denied or expired. Retry or use the cached extension.")
    raise GitHubError("GitHub device authorization timed out.")

def valid_extension(path):
    try:
        manifest = json.loads((Path(path) / "manifest.json").read_text(encoding="utf-8"))
        worker = manifest["background"]["service_worker"]
        if not isinstance(worker, str) or "\\" in worker or ":" in worker or PurePosixPath(worker).is_absolute() or ".." in PurePosixPath(worker).parts:
            return False
        return manifest.get("manifest_version") == 3 and (Path(path) / worker).is_file()
    except (OSError, ValueError, KeyError, TypeError):
        return False

def extract_extension(content, destination):
    destination = Path(destination).resolve()
    destination.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    with tempfile.TemporaryDirectory(prefix="scratch-extension-", dir=destination.parent) as staging:
        with zipfile.ZipFile(io.BytesIO(content)) as archive:
            infos = archive.infolist()
            if len(infos) > 1500 or sum(i.file_size for i in infos) > 128 * 1024 * 1024:
                raise GitHubError("Extension archive is too large.")
            names = [info.filename.replace("\\", "/").casefold().rstrip("/") for info in infos]
            if len(set(names)) != len(names):
                raise GitHubError("Extension archive has duplicate/case-colliding paths.")
            for info in infos:
                parts = PurePosixPath(info.filename.replace("\\", "/")).parts
                if not parts or any(p in ("..", ".git") or ":" in p for p in parts) or info.filename.startswith(("/", "\\")) or stat.S_ISLNK(info.external_attr >> 16):
                    raise GitHubError("Unsafe extension archive path or symlink.")
            archive.extractall(staging)
        candidates = [p.parent for p in Path(staging).rglob("manifest.json") if valid_extension(p.parent)]
        if len(candidates) != 1:
            raise GitHubError("Archive must contain exactly one valid Manifest V3 extension.")
        backup = destination.with_name(destination.name + ".previous")
        if backup.exists():
            raise GitHubError("Previous extension backup exists; review it before retrying installation.")
        if destination.exists():
            destination.rename(backup)
        try:
            shutil.copytree(candidates[0], destination)
        except Exception:
            if destination.exists():
                shutil.rmtree(destination)
            if backup.exists():
                backup.rename(destination)
            raise
        if backup.exists():
            shutil.rmtree(backup)
    return destination

def cached_or_bundled(destination, bundled):
    destination, bundled = Path(destination), Path(bundled)
    cached_valid, bundled_valid = valid_extension(destination), valid_extension(bundled)
    def version(path):
        manifest = json.loads((path / "manifest.json").read_text(encoding="utf-8"))
        return manifest.get("version_name") or manifest.get("version")
    # A working prototype cache must not shadow a newer bundled release forever.
    if cached_valid and (not bundled_valid or version(destination) == version(bundled)):
        return "cached"
    if not bundled_valid:
        raise GitHubError("No usable extension cache or bundled development copy. Build or download a release first.")
    # Use the same bounded extraction path, not an unvalidated recursive copy.
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for path in bundled.rglob("*"):
            if path.is_file() and not path.is_symlink():
                archive.write(path, path.relative_to(bundled).as_posix())
    extract_extension(buffer.getvalue(), destination)
    return "bundled development copy"
