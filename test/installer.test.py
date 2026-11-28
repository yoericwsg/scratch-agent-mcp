import importlib.util
import io
import json
import os
from pathlib import Path
import stat
import subprocess
import sys
import urllib.error
import zipfile
import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from installer.paths import config_directory, pairing_config
from installer.client_configs import merge_config, write_snippets, detect_clients
from installer.github_client import GitHubClient, GitHubError, SafeRedirect, extract_extension, valid_extension, cached_or_bundled, validate_repo, device_token

def extension_zip(extra=None):
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w") as archive:
        archive.writestr("release/manifest.json", json.dumps({"manifest_version": 3, "background": {"service_worker": "worker.js"}}))
        archive.writestr("release/worker.js", "// local worker")
        if extra:
            archive.writestr(*extra)
    return stream.getvalue()

def test_platform_paths():
    assert config_directory({}, "/home/test") == Path("/home/test/.config/ScratchAgentMCP")
    assert config_directory({"LOCALAPPDATA": "X:/local"}) == Path("X:/local/ScratchAgentMCP")
    assert config_directory({"SCRATCH_AGENT_CONFIG_DIR": "X:/private"}) == Path("X:/private")

def test_pairing_dry_run_persistence_and_rotation(tmp_path):
    directory = tmp_path / "device"
    plan = pairing_config(directory, dry_run=True)
    assert len(plan["token"]) == 64 and not directory.exists()
    original = pairing_config(directory)
    assert pairing_config(directory) == original
    rotated = pairing_config(directory, rotate=True)
    assert rotated["token"] != original["token"]
    assert rotated["clientId"] == original["clientId"]
    assert (directory / "pairing-token.txt").read_text() == rotated["token"]
    if os.name != "nt":
        assert stat.S_IMODE((directory / "config.json").stat().st_mode) == 0o600

def test_corrupt_config_is_not_overwritten(tmp_path):
    (tmp_path / "config.json").write_text("{bad", encoding="utf-8")
    with pytest.raises(ValueError):
        pairing_config(tmp_path)
    assert (tmp_path / "config.json").read_text() == "{bad"

def test_client_merge_preserves_unrelated_config_and_no_secret(tmp_path):
    original = {"theme": "dark", "mcpServers": {"other": {"command": "other"}}}
    merged = merge_config(original, "claude", "node", tmp_path / "server.mjs")
    assert merged["theme"] == "dark" and merged["mcpServers"]["other"]["command"] == "other"
    assert "scratch-agent" not in original["mcpServers"]
    modern = merge_config({"mcp": {"other": {}}}, "opencode", "node", tmp_path / "server.mjs")
    assert modern["mcp"]["servers"]["scratch-agent"]["type"] == "local"
    assert modern["mcp"]["other"] == {}
    legacy = merge_config({"mcp": {"servers": {"other": {}}}}, "opencode", "node", tmp_path / "server.mjs")
    assert legacy["mcp"]["servers"]["scratch-agent"]["protocol"] == "legacy"
    assert legacy["mcp"]["servers"]["other"] == {}
    paths = write_snippets(["codex", "opencode", "claude", "cursor"], tmp_path / "snippets", "node", ROOT / "src/server.mjs")
    for path in paths:
        assert "token" not in path.read_text().lower()

def test_new_opencode_snippet_uses_v2_servers_and_skips_protocol_probe(tmp_path):
    path, = write_snippets(["opencode"], tmp_path, "node", ROOT / "src/server.mjs")
    config = json.loads(path.read_text())
    assert config["$schema"] == "https://opencode.ai/config.json"
    assert set(config["mcp"]) == {"servers"}
    entry = config["mcp"]["servers"]["scratch-agent"]
    assert entry["protocol"] == "legacy"
    assert "enabled" not in entry and "disabled" not in entry
    assert "environment" not in entry

def test_client_detection_and_snippet_dry_run(tmp_path):
    assert detect_clients(tmp_path, lambda name: "node" if name == "codex" else None) == ["codex"]
    write_snippets(["generic"], tmp_path / "not-created", "node", ROOT / "src/server.mjs", True)
    assert not (tmp_path / "not-created").exists()

def test_safe_archive_extraction_and_cache_fallback(tmp_path):
    destination = tmp_path / "extension"
    extract_extension(extension_zip(), destination)
    assert valid_extension(destination)
    assert cached_or_bundled(destination, tmp_path / "missing") == "cached"
    assert cached_or_bundled(tmp_path / "second", destination) == "bundled development copy"

def test_older_cache_does_not_shadow_current_bundled_release(tmp_path):
    cached, bundled = tmp_path / "cached", tmp_path / "bundled"
    extract_extension(extension_zip(), cached)
    extract_extension(extension_zip(), bundled)
    for path, version in [(cached, "0.2.0"), (bundled, "1.10.0")]:
        manifest_path = path / "manifest.json"
        manifest = json.loads(manifest_path.read_text())
        manifest["version"] = version
        manifest_path.write_text(json.dumps(manifest))
    assert cached_or_bundled(cached, bundled) == "bundled development copy"
    assert json.loads((cached / "manifest.json").read_text())["version"] == "1.10.0"

@pytest.mark.parametrize("name", ["../escape", "/absolute", "C:/escape", "release/../../escape", "release\\..\\escape", "release/.git/config"])
def test_archive_rejects_path_escape(tmp_path, name):
    with pytest.raises(GitHubError):
        extract_extension(extension_zip((name, "unsafe")), tmp_path / "extension")
    assert not (tmp_path / "extension").exists()

def test_archive_failure_preserves_current_install(tmp_path):
    destination = tmp_path / "extension"
    extract_extension(extension_zip(), destination)
    with pytest.raises(zipfile.BadZipFile):
        extract_extension(b"not a zip", destination)
    assert valid_extension(destination)

def test_github_requires_token_and_valid_repo_name():
    with pytest.raises(GitHubError, match="GITHUB_TOKEN"):
        GitHubClient(None)
    for name in ["https://github.com/a/b", "../repo", "owner/repo/extra", "owner/.."]:
        with pytest.raises(GitHubError):
            validate_repo(name)

def test_private_repo_guard_and_creation():
    client = GitHubClient("test-only-not-real")
    client.request = lambda *args: {"private": False}
    with pytest.raises(GitHubError, match="public"):
        client.ensure_private_repo("owner/extension")
    calls = []
    def request(route, method="GET", data=None):
        calls.append((route, method, data))
        if route.startswith("/repos/"):
            raise GitHubError("GITHUB_404: no repository")
        if route == "/user":
            return {"login": "owner"}
        return {"private": True}
    client.request = request
    assert client.ensure_private_repo("owner/extension")["private"] is True
    assert calls[-1][2]["private"] is True

def test_private_release_includes_prereleases_and_uses_asset_api():
    client = GitHubClient("test-only-not-real")
    calls = []
    def request(route, **kwargs):
        calls.append(route)
        if route.endswith("?per_page=10"):
            return [{"draft": False, "prerelease": True, "tag_name": "v1.10.0-beta", "assets": [{"id": 12, "name": "scratch-agent-extension-1.10.0-beta.zip"}]}]
        return b"zip-bytes"
    client.request = request
    assert client.download_extension("owner/extension") == b"zip-bytes"
    assert calls[-1].endswith("/releases/assets/12")

def test_tagged_source_download_does_not_require_a_release_object():
    client = GitHubClient("test-only-not-real")
    calls = []
    def request(route, **kwargs):
        calls.append(route)
        if "/releases/tags/" in route:
            raise GitHubError("GITHUB_404: no release object")
        return b"tagged-source-archive"
    client.request = request
    assert client.download_extension("owner/extension", "v1.10.0-beta") == b"tagged-source-archive"
    assert calls[-1].endswith("/zipball/v1.10.0-beta")

def test_github_http_errors_do_not_leak_token():
    class Failed:
        def open(self, request, timeout):
            raise urllib.error.HTTPError(request.full_url, 401, "secret-token", {}, None)
    with pytest.raises(GitHubError) as caught:
        GitHubClient("secret-token", opener=Failed()).request("/user")
    assert "secret-token" not in str(caught.value)

def test_device_flow_needs_owned_client_id():
    with pytest.raises(GitHubError, match="OAuth"):
        device_token(None)

def test_setup_dry_run_does_not_write_or_request_github(tmp_path):
    env = {**os.environ, "SCRATCH_AGENT_CONFIG_DIR": str(tmp_path / "device"), "GITHUB_TOKEN": "not-a-real-token"}
    result = subprocess.run([sys.executable, str(ROOT / "setup.py"), "--dry-run", "--client", "codex,cursor"], env=env, capture_output=True, text=True, timeout=30)
    assert result.returncode == 0, result.stderr
    assert "Client ID:" in result.stdout and "Extension load path:" in result.stdout
    assert "download v1.10.0-beta" in result.stdout
    assert "(c) reserved vortex studios" in result.stdout
    assert "not-a-real-token" not in result.stdout + result.stderr
    assert not (tmp_path / "device").exists()

def test_setup_skip_github_installs_bundled_extension_and_persistent_identity(tmp_path):
    env = {**os.environ, "SCRATCH_AGENT_CONFIG_DIR": str(tmp_path / "device")}
    command = [sys.executable, str(ROOT / "setup.py"), "--skip-github", "--client", "generic"]
    result = subprocess.run(command, env=env, capture_output=True, text=True, timeout=30)
    assert result.returncode == 0, result.stderr
    assert "FALLBACK" in result.stdout
    assert valid_extension(tmp_path / "device/extension")
    before = json.loads((tmp_path / "device/config.json").read_text())
    second = subprocess.run(command + ["--rotate-token"], env=env, capture_output=True, text=True, timeout=30)
    assert second.returncode == 0, second.stderr
    after = json.loads((tmp_path / "device/config.json").read_text())
    assert before["clientId"] == after["clientId"] and before["token"] != after["token"]
    assert before["token"] not in result.stdout + result.stderr

def test_setup_github_failure_is_visible_and_uses_fallback(tmp_path):
    env = {**os.environ, "SCRATCH_AGENT_CONFIG_DIR": str(tmp_path / "device")}
    env.pop("GITHUB_TOKEN", None)
    result = subprocess.run([sys.executable, str(ROOT / "setup.py"), "--client", "generic"], env=env, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=30)
    assert result.returncode == 0, result.stderr
    assert "GITHUB_UNAVAILABLE" in result.stderr and "fallback" in result.stdout

def test_legacy_dry_run_marks_unpersisted_identity_and_does_not_migrate(tmp_path):
    directory = tmp_path / "device"
    directory.mkdir()
    legacy = {"token": "a" * 64, "port": 4317}
    (directory / "config.json").write_text(json.dumps(legacy))
    result = subprocess.run([sys.executable, str(ROOT / "setup.py"), "--dry-run", "--skip-github", "--client", "generic"], env={**os.environ, "SCRATCH_AGENT_CONFIG_DIR": str(directory)}, capture_output=True, text=True, timeout=30)
    assert result.returncode == 0, result.stderr
    assert "planned; not persisted" in result.stdout
    assert json.loads((directory / "config.json").read_text()) == legacy

def test_archive_rejects_duplicate_case_colliding_paths(tmp_path):
    with pytest.raises(GitHubError, match="colliding"):
        extract_extension(extension_zip(("release/WORKER.js", "// collision")), tmp_path / "extension")

def test_invalid_repo_cli_fails_structurally_without_traceback(tmp_path):
    result = subprocess.run([sys.executable, str(ROOT / "setup.py"), "--dry-run", "--private-repo", "../bad"], env={**os.environ, "SCRATCH_AGENT_CONFIG_DIR": str(tmp_path / "device")}, capture_output=True, text=True, timeout=30)
    assert result.returncode == 1 and "SETUP_FAILED" in result.stderr
    assert "Traceback" not in result.stderr

def test_release_archive_is_reproducible_allowlisted_and_companion_export_is_fail_closed(tmp_path):
    spec = importlib.util.spec_from_file_location("scratch_package", ROOT / "scripts/package_extension.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    first, second = tmp_path / "first.zip", tmp_path / "second.zip"
    companion = tmp_path / "companion"
    module.package(first, companion)
    module.package(second)
    assert first.read_bytes() == second.read_bytes()
    with zipfile.ZipFile(first) as archive:
        assert set(archive.namelist()) == set(module.FILES) | {"LICENSE"}
        assert "config.json" not in archive.namelist()
    (companion / "README.md").write_text("User-owned changes. Do not replace.")
    with pytest.raises(ValueError, match="differing"):
        module.package(first, companion)
    assert (companion / "README.md").read_text() == "User-owned changes. Do not replace."
