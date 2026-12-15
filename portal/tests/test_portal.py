#!/usr/bin/env python3
"""OmaPS4 v3 portal Playwright test: Wobkot one-click, /state image check, rootfs-first conditional."""
import hashlib
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

PORTAL = Path(os.environ.get("OMAPS4_PORTAL_DIR", "/tmp/omaps4-v3/repo/docs/portal"))


def _free_port():
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


PORT = _free_port()
RECV_PORT = _free_port()
while RECV_PORT == PORT:
    RECV_PORT = _free_port()
BASE = f"http://127.0.0.1:{PORT}"
RECV_Q = f"http://127.0.0.1:{RECV_PORT}"
PS4_UA = "Mozilla/5.0 (PlayStation 4 14.02) AppleWebKit/605.1.15 (KHTML, like Gecko)"
RAW_MIRROR = "https://raw.githubusercontent.com/girnarholdings/OmaPS4-mirror/main/rootfs/"
ROOTFS_SHA = "f41afaace13cdab8a21c9e4263e34b22141f73bcc9df6dbd34a2bf7f75ec1a5e"
ROOTFS_SIZE = 602715552
ROOTFS_TARGET = "/user/home/omarchy-ps4-rootfs.tar.xz"
IMAGE_PATH = "/user/home/omarchy-ps4.img"
DEMO_ROOTFS_SHA = "8c674fd7902490fa5e0a88dd012605ba19091590f62fc0eebd24905ee2033e43"
DEMO_ROOTFS_SIZE = 9192
KNOWN_GOOD = {
    "kernel": ("bzImage", 17445888, "c820e78ecf171c4a4c8740f2c5c0540b4b8024e183ffa3655560ecda922ee2e8", "/data/linux/boot/bzImage"),
    "initramfs": ("initramfs.cpio.gz", 12836900, "7b9c56e158d2c2b57cd402984b8bdfd0bf29f7d2e9be8a380baae96d4e1c2c6c", "/data/linux/boot/initramfs.cpio.gz"),
    "bootargs": ("bootargs.txt", 254, "08ef65c7751195ea0e410562ef5257ac563d51443bf720ea36c60021309e7b8a", "/data/linux/boot/bootargs.txt"),
}
SHOTS = PORTAL / "tests" / "screenshots"
SHOTS.mkdir(parents=True, exist_ok=True)
results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(("PASS " if ok else "FAIL ") + name + ((" — " + str(detail)) if detail else ""), flush=True)


def wait_http(url, timeout=10):
    end = time.time() + timeout
    while time.time() < end:
        try:
            with urllib.request.urlopen(url, timeout=1) as r:
                if r.status == 200:
                    return True
        except Exception:
            time.sleep(0.15)
    return False


def recv_state():
    with urllib.request.urlopen(f"http://127.0.0.1:{RECV_PORT}/_state", timeout=3) as r:
        return json.loads(r.read().decode())


def mock_config(payload):
    req = urllib.request.Request(
        f"http://127.0.0.1:{RECV_PORT}/_config",
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=3) as r:
        return json.loads(r.read().decode())


def file_sha(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def wait_ready(page, timeout=10000):
    page.wait_for_function(
        "() => document.querySelector('#file-tbody tr') && !document.querySelector('#file-tbody').textContent.includes('Loading file manifest')",
        timeout=timeout,
    )


def wait_preview_complete(page, timeout=25000):
    page.wait_for_function("() => document.querySelector('#boot-title').textContent.includes('Preview complete')", timeout=timeout)


def upload_delta(before, after):
    return after["upload_log"][len(before["upload_log"]):]


def static_checks():
    prod = json.loads((PORTAL / "config/manifest.json").read_text())
    demo = json.loads((PORTAL / "config/manifest.demo.json").read_text())
    parts_doc = json.loads((PORTAL / "docs/rootfs-parts.json").read_text())
    check("manifest: no dual-boot profiles", "profiles" not in prod and "defaultProfile" not in prod and "profiles" not in demo)
    check("manifest: file order rootfs -> kernel -> initramfs -> bootargs", [f["id"] for f in prod["files"]] == ["rootfs", "kernel", "initramfs", "bootargs"], [f["id"] for f in prod["files"]])
    rfs = prod["files"][0]
    check("manifest: rootfs 144 parts, mirror URLs, whole sha/size, v3-2026-12-15.1", rfs["multipart"] and len(rfs["parts"]) == 144 and rfs["sha256"] == ROOTFS_SHA and rfs["size"] == ROOTFS_SIZE and all(p["url"] == RAW_MIRROR + p["name"] for p in rfs["parts"]) and rfs.get("version") == "v3-2026-12-15.1" and rfs.get("releaseTag") == "rootfs-2026-12-15.1", f"parts={len(rfs['parts'])} size={rfs['size']} ver={rfs.get('version')}")
    check("manifest: rootfs part sizes 143 x 4 MiB + 2,930,080 B, offsets contiguous", [p["size"] for p in rfs["parts"][:143]] == [4194304] * 143 and rfs["parts"][143]["size"] == 2930080 and [p["offset"] for p in rfs["parts"]] == [i * 4194304 for i in range(144)] and rfs["partSizeBytes"] == 4194304 and rfs["partCount"] == 144)
    check("manifest: rootfs part hashes match docs/rootfs-parts.json + docs/rootfs-mirror-MANIFEST.json", [p["sha256"] for p in rfs["parts"]] == [p["sha256"] for p in parts_doc["parts"]] and [p["sha256"] for p in rfs["parts"]] == [p["sha256"] for p in json.loads((PORTAL / "docs/rootfs-mirror-MANIFEST.json").read_text())["parts"]])
    mirror_manifest = Path("/tmp/OmaPS4-mirror/rootfs/MANIFEST.json")
    if mirror_manifest.exists():
        mm = json.loads(mirror_manifest.read_text())
        check("local mirror MANIFEST.json matches manifest pins (144 parts, new sha/size)", len(mm["parts"]) == 144 and mm["size"] == ROOTFS_SIZE and mm["sha256"] == ROOTFS_SHA and [p["sha256"] for p in mm["parts"]] == [p["sha256"] for p in rfs["parts"]])
    check("manifest: image-check config uses /user/home/omarchy-ps4.img via /state", prod["imageCheck"]["path"] == IMAGE_PATH and prod["receiver"]["statePath"] == "/state" and prod.get("receiver", {}).get("statePath") == "/state", prod.get("imageCheck"))
    ok_kg = True
    for fid, (fname, size, sha, target) in KNOWN_GOOD.items():
        f = next((x for x in prod["files"] if x["id"] == fid), None)
        if not f or f["filename"] != fname or f["size"] != size or f["sha256"] != sha or f["targetPath"] != target:
            ok_kg = False
        fp = PORTAL / "files" / fname
        if not fp.exists() or hashlib.sha256(fp.read_bytes()).hexdigest() != sha or fp.stat().st_size != size:
            ok_kg = False
    check("manifest + files/: boot task-12 set (kernel c820e78e, initramfs 7b9c56e1, bootargs 08ef65c7)", ok_kg)
    staged = sorted(p.name for p in (PORTAL / "files").iterdir() if p.is_file())
    check("files/: no failed Stage B/C boot files shipped", staged == sorted(["bzImage", "initramfs.cpio.gz", "bootargs.txt", "MANIFEST.sha256", "README.md"]) and not any(p.startswith("bzImage-") for p in staged), staged)
    h = prod["handoff"]
    hb = (PORTAL / "payloads/omaps4-handoff.bin").read_bytes()
    check("handoff: v0.3 /state receiver pinned (11608 B, 15bc6ef7…)", h["size"] == 11608 and h["sha256"] == "15bc6ef76ba9f05ebc7689fd5b06dec7c21a8178757282dc44245f7efff3f08d" and len(hb) == 11608 and hashlib.sha256(hb).hexdigest() == h["sha256"], f"{len(hb)} {hashlib.sha256(hb).hexdigest()[:16]}")
    ld = prod["loader"]
    lb = (PORTAL / "payloads/linux-2048mb-14.02.bin").read_bytes()
    check("loader: AIO 14.02 pinned (538048 B, f34b8269…)", ld["size"] == 538048 and ld["sha256"] == "f34b82691e6fa04f68af95e8be9d8b891109f054f0e85c1f8e7d579b6bcc0cdb" and len(lb) == 538048 and hashlib.sha256(lb).hexdigest() == ld["sha256"])
    wob = sorted(str(p.relative_to(PORTAL / "src/wobkot")) for p in (PORTAL / "src/wobkot").rglob("*") if p.is_file())
    check("Wobkot: afterglow-only subset vendored (no lapse/thread/worker), MIT LICENSE kept", wob == sorted(["LICENSE.txt", "README.md", "main.js", "misc.js", "kernel.js", "userland.js", "ps4/impl.js", "ps4/afterglow.js"]), wob)
    html = (PORTAL / "index.html").read_text()
    check("UI: dual-boot/profile switch removed", "profile-switch" not in html and "data-profile" not in html and "First install" not in html and "Already installed" not in html)
    check("UI: OmaPS4 icon sprite, /state image panel and PWA manifest references present", 'id="i-boot"' in html and 'id="image-state"' in html and 'rel="manifest" href="site.webmanifest"' in html and "assets/brand/icons/omaps4-192.png" in html)
    wm = json.loads((PORTAL / "site.webmanifest").read_text())
    check("PWA manifest: OmaPS4 icons exist and are referenced", all((PORTAL / i["src"]).exists() for i in wm["icons"]) and any(i["sizes"] == "192x192" for i in wm["icons"]) and any("maskable" in i.get("purpose", "") for i in wm["icons"]), [(i["src"], i["sizes"], i.get("purpose")) for i in wm["icons"]])
    demo_rfs = demo["files"][0]
    ok_fx = all((PORTAL / p["url"]).exists() and hashlib.sha256((PORTAL / p["url"]).read_bytes()).hexdigest() == p["sha256"] and (PORTAL / p["url"]).stat().st_size == p["size"] for p in demo_rfs["parts"])
    check("demo: 3-part rootfs fixture pins match files", demo_rfs["id"] == "rootfs" and len(demo_rfs["parts"]) == 3 and demo_rfs["size"] == DEMO_ROOTFS_SIZE and demo_rfs["sha256"] == DEMO_ROOTFS_SHA and ok_fx)


def set_image_missing():
    mock_config({"state_enabled": True, "image": {"exists": False, "size": 0, "ext4": False, "valid": False, "state": "missing"}, "rootfs": {"exists": False, "size": 0, "expectedSize": DEMO_ROOTFS_SIZE, "complete": False}})


def set_image_valid():
    mock_config({"state_enabled": True, "image": {"exists": True, "size": 68719476736, "ext4": True, "label": "OMARCHY-PS4", "valid": True, "state": "installed"}, "rootfs": {"exists": False, "size": 0, "expectedSize": DEMO_ROOTFS_SIZE, "complete": False}})


def set_image_unformatted():
    mock_config({"state_enabled": True, "image": {"exists": True, "size": 0, "ext4": False, "valid": False, "state": "unformatted"}, "rootfs": {"exists": False, "size": 0, "expectedSize": DEMO_ROOTFS_SIZE, "complete": False}})


def set_rootfs_complete():
    mock_config({"state_enabled": True, "image": {"exists": False, "size": 0, "ext4": False, "valid": False, "state": "missing"}, "rootfs": {"exists": True, "size": DEMO_ROOTFS_SIZE, "expectedSize": DEMO_ROOTFS_SIZE, "complete": True}})


def main():
    recv_root = tempfile.mkdtemp(prefix="omaps4-received-")
    procs = []
    recv = subprocess.Popen([sys.executable, str(PORTAL / "tests/mock_receiver.py"), "--port", str(RECV_PORT), "--root", recv_root], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    procs.append(recv)
    srv = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "--bind", "127.0.0.1", "--directory", str(PORTAL)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    procs.append(srv)
    try:
        assert wait_http(f"http://127.0.0.1:{RECV_PORT}/health"), f"mock receiver did not start on {RECV_PORT}"
        assert wait_http(f"{BASE}/index.html"), f"portal static server did not start on {PORT}"
        static_checks()

        with sync_playwright() as p:
            browser = p.chromium.launch()
            # 1) Desktop demo home (image missing defaults) + responsive
            ctx = browser.new_context(viewport={"width": 1440, "height": 900})
            page = ctx.new_page()
            console_errors = []
            page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
            page.goto(f"{BASE}/?manifest=config/manifest.demo.json&receiver={RECV_Q}", wait_until="load")
            wait_ready(page)
            page.wait_for_function("() => document.querySelector('[data-check=payload]').classList.contains('is-pass')", timeout=8000)
            rows = page.locator("#file-tbody tr").count()
            first_id = page.locator("#file-tbody tr").nth(0).get_attribute("data-file-id")
            check("home: 4 rows with rootfs first, no profile switch", rows == 4 and first_id == "rootfs" and page.locator(".profile-switch").count() == 0, f"rows={rows} first={first_id}")
            check("home: image check pending until Boot", page.locator("[data-check=image]").get_attribute("class").find("is-pending") >= 0 and "loader /state" in page.locator("[data-check=image] .check-detail").inner_text())
            check("home: files check explains conditional rootfs", "rootfs only if the image is missing" in page.locator("[data-check=files] .check-detail").inner_text(), page.locator("[data-check=files] .check-detail").inner_text())
            check("home: CTA label", page.locator("#boot-btn-label").inner_text() == "Preview boot flow")
            check("home: OmaPS4 icon sprite renders", page.evaluate("() => Array.from(document.querySelectorAll('use')).length > 5 && !!document.getElementById('i-boot')"))
            overflow = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
            check("desktop 1440x900 no horizontal overflow", overflow <= 0, f"overflow={overflow}px")
            heights = page.evaluate("() => Array.from(document.querySelectorAll('button, .btn, .top-action')).filter(e => e.offsetParent !== null).map(e => e.getBoundingClientRect().height)")
            check("desktop tap targets >= 44px", all(h >= 44 for h in heights), f"min={min(heights):.1f}")
            page.screenshot(path=str(SHOTS / "home-desktop.png"), full_page=True)
            page.set_viewport_size({"width": 390, "height": 844})
            page.wait_for_timeout(250)
            overflow_m = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
            check("mobile 390x844 no horizontal overflow", overflow_m <= 0, f"overflow={overflow_m}px")
            heights_m = page.evaluate("() => Array.from(document.querySelectorAll('button, .btn, .top-action')).filter(e => e.offsetParent !== null).map(e => e.getBoundingClientRect().height)")
            check("mobile tap targets >= 44px", all(h >= 44 for h in heights_m), f"min={min(heights_m):.1f}")
            page.screenshot(path=str(SHOTS / "home-mobile.png"), full_page=True)
            page.set_viewport_size({"width": 1440, "height": 900})

            # 2) Image PRESENT -> rootfs skipped, boot files only, auto /boot
            set_image_valid()
            before = recv_state()
            page.locator("#boot-btn").click()
            page.wait_for_selector("#boot-overlay:not([hidden])", timeout=5000)
            wait_preview_complete(page)
            page.wait_for_timeout(250)
            state = recv_state()
            log = upload_delta(before, state)
            paths = [e["path"] for e in log]
            check("image present: rootfs NOT uploaded (575 MB skipped)", ROOTFS_TARGET not in paths and len(log) == 6, paths)
            check("image present: boot files first (bzImage -> initramfs -> bootargs)", paths[0] == "/data/linux/boot/bzImage" and paths[-1] == "/data/linux/boot/bootargs.txt", paths)
            snap = state.get("boot_snapshot") or {}
            check("image present: /state queried before uploads and /boot after all files", state["state_calls"] >= before["state_calls"] + 1 and snap.get("upload_log_len") == len(state["upload_log"]) and snap.get("state_calls") == state["state_calls"] and not snap.get("rootfs_done"), snap)
            check("image present: /boot called once", len(state["boot_calls"]) == len(before["boot_calls"]) + 1)
            check("image present: UI image panel says Image found", page.locator("#image-state").is_visible() and page.locator("#image-badge").inner_text() == "Image found" and "Existing OmaPS4 image found" in page.locator("#image-state-title").inner_text(), page.locator("#image-badge").inner_text() + " / " + page.locator("#image-state-title").inner_text())
            check("image present: rootfs progress panel hidden", page.locator("#rootfs-panel").is_hidden())
            check("image present: home rootfs row says Skipped — image found", page.locator('#file-tbody tr[data-file-id="rootfs"] .file-status').inner_text() == "Skipped — image found", page.locator('#file-tbody tr[data-file-id="rootfs"] .file-status').inner_text())
            delivery_txt = page.locator("#boot-delivery").inner_text()
            check("image present: delivery list has only boot files", "demo-bzImage" in delivery_txt and "omarchy-ps4-rootfs" not in delivery_txt, delivery_txt.replace("\n", " | ")[:140])
            check("image present: no page errors", len(console_errors) == 0, console_errors[:2])
            page.wait_for_timeout(350)
            page.screenshot(path=str(SHOTS / "preview-image-found.png"))
            page.locator("#boot-back").click()
            page.wait_for_selector("#boot-overlay", state="hidden")
            ctx.close()

            # 2b) Upgrade/deploy policy (?policy=rootfs-first) forces rootfs first even when image valid
            ctx = browser.new_context(viewport={"width": 1440, "height": 900})
            page = ctx.new_page()
            page.goto(f"{BASE}/?manifest=config/manifest.demo.json&policy=rootfs-first&receiver={RECV_Q}", wait_until="load")
            wait_ready(page)
            set_image_valid()
            before = recv_state()
            page.locator("#boot-btn").click()
            page.wait_for_selector("#boot-overlay:not([hidden])", timeout=5000)
            wait_preview_complete(page)
            page.wait_for_timeout(200)
            state = recv_state()
            log = upload_delta(before, state)
            paths = [e["path"] for e in log]
            check("policy=rootfs-first: rootfs delivered even though image valid", paths[:3] == [ROOTFS_TARGET] * 3 and paths[3] == "/data/linux/boot/bzImage" and len(state["boot_calls"]) == len(before["boot_calls"]) + 1, paths[:4])
            check("policy=rootfs-first: UI shows Deploy latest + rootfs Image ready", page.locator("#image-badge").inner_text() == "Deploy latest" and page.locator("#rootfs-badge").inner_text() == "Image ready", page.locator("#image-badge").inner_text())
            ctx.close()

            # 2c) rootfs-first + old verified sidecar (stale sha/size) -> MUST download current rootfs
            ctx = browser.new_context(viewport={"width": 1440, "height": 900})
            page = ctx.new_page()
            page.goto(f"{BASE}/?manifest=config/manifest.demo.json&policy=rootfs-first&receiver={RECV_Q}", wait_until="load")
            wait_ready(page)
            mock_config({"state_enabled": True, "image": {"exists": True, "size": 68719476736, "ext4": True, "label": "OMARCHY-PS4", "valid": True, "state": "installed"}, "rootfs": {"exists": True, "size": 12345, "expectedSize": 12345, "verified": True, "sha256": "b" * 64, "complete": True}})
            before = recv_state()
            page.locator("#boot-btn").click()
            page.wait_for_selector("#boot-overlay:not([hidden])", timeout=5000)
            wait_preview_complete(page)
            page.wait_for_timeout(200)
            state = recv_state()
            log = upload_delta(before, state)
            paths = [e["path"] for e in log]
            check("rootfs-first stale sidecar: old complete archive does NOT satisfy deploy -> rootfs downloaded first", paths[:3] == [ROOTFS_TARGET] * 3 and paths[3] == "/data/linux/boot/bzImage" and len(state["boot_calls"]) == len(before["boot_calls"]) + 1, paths[:4])
            check("rootfs-first stale sidecar: UI Rootfs stale + receiver marker updated to new sha", page.locator("#image-badge").inner_text() == "Rootfs stale" and state["rootfs"].get("verified") is True and state["rootfs"].get("sha256") == DEMO_ROOTFS_SHA, f"badge={page.locator('#image-badge').inner_text()} verified={state['rootfs'].get('verified')} sha={str(state['rootfs'].get('sha256'))[:12]}")
            ctx.close()

            # 2d) rootfs-first + verified CURRENT sidecar (matching sha/size) -> skip rootfs
            ctx = browser.new_context(viewport={"width": 1440, "height": 900})
            page = ctx.new_page()
            page.goto(f"{BASE}/?manifest=config/manifest.demo.json&policy=rootfs-first&receiver={RECV_Q}", wait_until="load")
            wait_ready(page)
            mock_config({"state_enabled": True, "image": {"exists": True, "size": 68719476736, "ext4": True, "label": "OMARCHY-PS4", "valid": True, "state": "installed"}, "rootfs": {"exists": True, "size": DEMO_ROOTFS_SIZE, "expectedSize": DEMO_ROOTFS_SIZE, "verified": True, "sha256": DEMO_ROOTFS_SHA, "complete": True}})
            before = recv_state()
            page.locator("#boot-btn").click()
            page.wait_for_selector("#boot-overlay:not([hidden])", timeout=5000)
            wait_preview_complete(page)
            page.wait_for_timeout(200)
            state = recv_state()
            log = upload_delta(before, state)
            check("rootfs-first current verified sidecar: rootfs skipped, boot files only, UI Rootfs already here", not any(e["path"] == ROOTFS_TARGET for e in log) and len(log) == 6 and page.locator("#image-badge").inner_text() == "Rootfs already here" and len(state["boot_calls"]) == len(before["boot_calls"]) + 1, [e["path"] for e in log])
            ctx.close()

            # 3) Image MISSING -> rootfs first, then boot files, then /boot
            ctx = browser.new_context(viewport={"width": 1440, "height": 900})
            page = ctx.new_page()
            page.goto(f"{BASE}/?manifest=config/manifest.demo.json&receiver={RECV_Q}", wait_until="load")
            wait_ready(page)
            set_image_missing()
            before = recv_state()
            page.locator("#boot-btn").click()
            page.wait_for_selector("#boot-overlay:not([hidden])", timeout=5000)
            wait_preview_complete(page)
            page.wait_for_timeout(250)
            state = recv_state()
            log = upload_delta(before, state)
            root_entries = [e for e in log if e["path"] == ROOTFS_TARGET]
            paths = [e["path"] for e in log]
            check("image missing: rootfs chunks forwarded FIRST (offsets 0,4096,8192)", [e["offset"] for e in root_entries] == [0, 4096, 8192], [(e["offset"], e["length"]) for e in root_entries])
            check("image missing: rootfs done before first boot file", paths[:3] == [ROOTFS_TARGET] * 3 and paths[3] == "/data/linux/boot/bzImage" and root_entries[-1]["done"], paths[:4])
            check("image missing: 9 upload chunks (3 rootfs + 6 boot)", len(log) == 9, len(log))
            snap = state.get("boot_snapshot") or {}
            check("image missing: /boot only after rootfs + boot files", snap.get("upload_log_len") == len(state["upload_log"]) and snap.get("rootfs_done") and snap.get("last_upload_done") and state["state_calls"] >= before["state_calls"] + 1, snap)
            check("image missing: /boot called once", len(state["boot_calls"]) == len(before["boot_calls"]) + 1)
            on_disk = os.path.join(recv_root, ROOTFS_TARGET.lstrip("/"))
            check("image missing: assembled rootfs on disk matches whole SHA-256", os.path.exists(on_disk) and os.path.getsize(on_disk) == DEMO_ROOTFS_SIZE and file_sha(on_disk) == DEMO_ROOTFS_SHA)
            check("image missing: UI image panel says Image missing", page.locator("#image-badge").inner_text() == "Image missing" and "No installed OmaPS4 image found" in page.locator("#image-state-title").inner_text(), page.locator("#image-badge").inner_text())
            check("image missing: UI rootfs panel shows Image ready / 100%", page.locator("#rootfs-panel").is_visible() and page.locator("#rootfs-badge").inner_text() == "Image ready" and page.locator("#rootfs-pct").inner_text() == "100%")
            check("image missing: 3/3 part hashes + receiver whole-image verify shown", "3/3 part hashes verified" in page.locator("#rootfs-note").inner_text() and "whole-image SHA-256 verified" in page.locator("#rootfs-note").inner_text(), page.locator("#rootfs-note").inner_text())
            check("image missing: home rootfs row shows Image ready", page.locator('#file-tbody tr[data-file-id="rootfs"] .file-status').inner_text() == "Image ready")
            page.wait_for_timeout(350)
            page.screenshot(path=str(SHOTS / "preview-rootfs-first.png"))
            page.locator("#boot-back").click()
            page.wait_for_selector("#boot-overlay", state="hidden")
            ctx.close()

            # 4) Image exists but UNFORMATTED -> rootfs first
            ctx = browser.new_context(viewport={"width": 1440, "height": 900})
            page = ctx.new_page()
            page.goto(f"{BASE}/?manifest=config/manifest.demo.json&receiver={RECV_Q}", wait_until="load")
            wait_ready(page)
            set_image_unformatted()
            before = recv_state()
            page.locator("#boot-btn").click()
            page.wait_for_selector("#boot-overlay:not([hidden])", timeout=5000)
            wait_preview_complete(page)
            page.wait_for_timeout(200)
            state = recv_state()
            log = upload_delta(before, state)
            check("unformatted image: rootfs first (not skipped)", any(e["path"] == ROOTFS_TARGET for e in log[:3]) and any(e["path"] == "/data/linux/boot/bzImage" for e in log), [e["path"] for e in log[:4]])
            check("unformatted image: UI says Image not valid (unformatted) + rootfs Image ready", page.locator("#image-badge").inner_text() == "Image not valid" and "unformatted" in page.locator("#image-state-detail").inner_text() and page.locator("#rootfs-badge").inner_text() == "Image ready", page.locator("#image-badge").inner_text())
            ctx.close()

            # 5) Rootfs part failure blocks /boot; retry resumes rootfs first
            ctx = browser.new_context(viewport={"width": 1440, "height": 900})
            page = ctx.new_page()
            page.route("**/demo-rootfs.part-01", lambda route: route.abort())
            page.goto(f"{BASE}/?manifest=config/manifest.demo.json&receiver={RECV_Q}", wait_until="load")
            wait_ready(page)
            set_image_missing()
            before_fail = recv_state()
            page.locator("#boot-btn").click()
            page.wait_for_selector("#boot-overlay:not([hidden])", timeout=5000)
            page.wait_for_function("() => window.OmaPS4 && window.OmaPS4.state && window.OmaPS4.state.boot && window.OmaPS4.state.boot.failed", timeout=15000)
            page.wait_for_timeout(250)
            state_fail = recv_state()
            check("rootfs failure: /boot NOT called", len(state_fail["boot_calls"]) == len(before_fail["boot_calls"]))
            check("rootfs failure: error title names rootfs", "Root filesystem image failed" in page.locator("#boot-error-title").inner_text(), page.locator("#boot-error-title").inner_text())
            check("rootfs failure: reason names part 2/3", "part 2/3" in page.locator("#boot-error-reason").inner_text(), page.locator("#boot-error-reason").inner_text())
            check("rootfs failure: rootfs panel Failed, only part 1 sent", page.locator("#rootfs-badge").inner_text() == "Failed" and len(upload_delta(before_fail, state_fail)) == 1)
            page.wait_for_timeout(350)
            page.screenshot(path=str(SHOTS / "rootfs-failed.png"))
            page.unroute("**/demo-rootfs.part-01")
            before_retry = recv_state()
            page.locator("#boot-primary-action").click()
            wait_preview_complete(page)
            page.wait_for_timeout(250)
            state_retry = recv_state()
            retry_log = upload_delta(before_retry, state_retry)
            check("rootfs retry: rootfs first again then boot files", [e["path"] for e in retry_log[:4]] == [ROOTFS_TARGET, ROOTFS_TARGET, ROOTFS_TARGET, "/data/linux/boot/bzImage"], [e["path"] for e in retry_log[:4]])
            check("rootfs retry: /boot increments once and hash matches", len(state_retry["boot_calls"]) == len(before_retry["boot_calls"]) + 1 and file_sha(os.path.join(recv_root, ROOTFS_TARGET.lstrip("/"))) == DEMO_ROOTFS_SHA)
            page.wait_for_timeout(300)
            page.screenshot(path=str(SHOTS / "preview-retry-complete.png"))
            ctx.close()

            # 6) /state unsupported -> safe fallback rootfs-first
            ctx = browser.new_context(viewport={"width": 1440, "height": 900})
            page = ctx.new_page()
            page.goto(f"{BASE}/?manifest=config/manifest.demo.json&receiver={RECV_Q}", wait_until="load")
            wait_ready(page)
            mock_config({"state_enabled": False, "image": {"exists": False, "size": 0, "ext4": False, "valid": False, "state": "missing"}, "rootfs": {"exists": False, "size": 0, "expectedSize": DEMO_ROOTFS_SIZE, "complete": False}})
            before = recv_state()
            page.locator("#boot-btn").click()
            page.wait_for_selector("#boot-overlay:not([hidden])", timeout=5000)
            wait_preview_complete(page)
            page.wait_for_timeout(200)
            state = recv_state()
            log = upload_delta(before, state)
            check("/state unavailable: falls back to rootfs-first (safe)", [e["path"] for e in log[:3]] == [ROOTFS_TARGET] * 3 and state["boot_calls"] and page.locator("#image-badge").inner_text() == "State unavailable", [e["path"] for e in log[:3]])
            ctx.close()

            # 7) rootfs archive already complete -> skip rootfs download too
            ctx = browser.new_context(viewport={"width": 1440, "height": 900})
            page = ctx.new_page()
            page.goto(f"{BASE}/?manifest=config/manifest.demo.json&receiver={RECV_Q}", wait_until="load")
            wait_ready(page)
            set_rootfs_complete()
            before = recv_state()
            page.locator("#boot-btn").click()
            page.wait_for_selector("#boot-overlay:not([hidden])", timeout=5000)
            wait_preview_complete(page)
            page.wait_for_timeout(200)
            state = recv_state()
            log = upload_delta(before, state)
            check("rootfs already complete: download skipped", not any(e["path"] == ROOTFS_TARGET for e in log) and len(log) == 6, [e["path"] for e in log])
            check("rootfs already complete: UI says Rootfs already here + no rootfs panel", page.locator("#image-badge").inner_text() == "Rootfs already here" and page.locator("#rootfs-panel").is_hidden(), page.locator("#image-badge").inner_text())
            ctx.close()

            # 7b) verified CURRENT rootfs sidecar (matching manifest sha + size) -> complete, skip download
            ctx = browser.new_context(viewport={"width": 1440, "height": 900})
            page = ctx.new_page()
            page.goto(f"{BASE}/?manifest=config/manifest.demo.json&receiver={RECV_Q}", wait_until="load")
            wait_ready(page)
            mock_config({"state_enabled": True, "image": {"exists": False, "size": 0, "ext4": False, "valid": False, "state": "missing"}, "rootfs": {"exists": True, "size": DEMO_ROOTFS_SIZE, "expectedSize": DEMO_ROOTFS_SIZE, "verified": True, "sha256": DEMO_ROOTFS_SHA, "complete": True}})
            before = recv_state()
            page.locator("#boot-btn").click()
            page.wait_for_selector("#boot-overlay:not([hidden])", timeout=5000)
            wait_preview_complete(page)
            page.wait_for_timeout(200)
            state = recv_state()
            log = upload_delta(before, state)
            check("verified current rootfs sidecar (matching sha/size): download skipped", not any(e["path"] == ROOTFS_TARGET for e in log) and len(log) == 6 and page.locator("#image-badge").inner_text() == "Rootfs already here", [e["path"] for e in log])
            ctx.close()

            # 7c) STALE verified rootfs sidecar + image missing -> auto must still download rootfs
            ctx = browser.new_context(viewport={"width": 1440, "height": 900})
            page = ctx.new_page()
            page.goto(f"{BASE}/?manifest=config/manifest.demo.json&receiver={RECV_Q}", wait_until="load")
            wait_ready(page)
            mock_config({"state_enabled": True, "image": {"exists": False, "size": 0, "ext4": False, "valid": False, "state": "missing"}, "rootfs": {"exists": True, "size": 12345, "expectedSize": 12345, "verified": True, "sha256": "c" * 64, "complete": True}})
            before = recv_state()
            page.locator("#boot-btn").click()
            page.wait_for_selector("#boot-overlay:not([hidden])", timeout=5000)
            wait_preview_complete(page)
            page.wait_for_timeout(200)
            state = recv_state()
            log = upload_delta(before, state)
            check("stale verified rootfs (image missing, auto): rootfs downloaded first + UI Rootfs stale", [e["path"] for e in log[:3]] == [ROOTFS_TARGET] * 3 and page.locator("#image-badge").inner_text() == "Rootfs stale", [e["path"] for e in log[:4]])
            check("stale rootfs upload: receiver marker now matches manifest sha", state["rootfs"].get("verified") is True and state["rootfs"].get("sha256") == DEMO_ROOTFS_SHA)
            ctx.close()

            # 8) Production manifest home (known-good boot set, no profiles)
            ctx2 = browser.new_context(viewport={"width": 1440, "height": 900})
            page = ctx2.new_page()
            page.goto(f"{BASE}/?receiver={RECV_Q}", wait_until="load")
            wait_ready(page)
            page.wait_for_function("() => document.querySelector('[data-check=payload]').classList.contains('is-pass')", timeout=8000)
            rows = page.locator("#file-tbody tr").count()
            first_id = page.locator("#file-tbody tr").nth(0).get_attribute("data-file-id")
            roles = [page.locator("#file-tbody tr").nth(i).locator(".file-role").inner_text() for i in range(rows)]
            check("production home: 4 rows, rootfs first, known-good boot files, no profiles", rows == 4 and first_id == "rootfs" and any("Known-good Linux kernel" in r for r in roles) and page.locator(".profile-switch").count() == 0, roles)
            payload_detail = page.locator("[data-check=payload] .check-detail").inner_text()
            check("production preflight: v0.3 receiver + AIO loader packaged", "Linux loader packaged" in payload_detail, payload_detail)
            files_detail = page.locator("[data-check=files] .check-detail").inner_text()
            check("production home: files check names known-good boot set + conditional rootfs (144 parts)", "known-good boot files" in files_detail and "rootfs only if the image is missing" in files_detail and "144 parts" in files_detail, files_detail)
            mirror_href = page.locator("#mirror-btn").get_attribute("href") or ""
            mirror_text = page.locator("#mirror-btn").inner_text() + " " + page.locator("#mirror-note").inner_text()
            check("production home: file.io single-file mirror button (Boot still uses the 144 raw parts)", mirror_href.startswith("https://limewire.com/d/") and "#" in mirror_href and "file.io" in mirror_text and "expires" in mirror_text, f"href={mirror_href} text={mirror_text!r}")
            showcase = page.locator("#speed-title").inner_text() + " " + page.locator(".feature-cast").inner_text() + " " + page.locator(".feature-remote").inner_text()
            shots_ok = page.evaluate("() => Array.from(document.querySelectorAll('.hero-stage img, .feature-shot img')).every(i => i.complete && i.naturalWidth > 0)")
            check("production home: compact speed/remote/casting showcase + screenshots loaded", "Fast where it counts" in showcase and "Cast from iPhone or Mac" in showcase and "Your phone is the remote" in showcase and shots_ok, f"shots_ok={shots_ok}")
            check("production home: no horizontal overflow", page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth") <= 0)
            page.screenshot(path=str(SHOTS / "home-production.png"), full_page=True)
            ctx2.close()

            # 9) PS4 UA real boot: auto Wobkot, fails cleanly on desktop Chromium
            ctx3 = browser.new_context(viewport={"width": 1440, "height": 900}, user_agent=PS4_UA)
            page = ctx3.new_page()
            page.goto(f"{BASE}/?receiver={RECV_Q}", wait_until="load")
            wait_ready(page)
            page.wait_for_function("() => document.querySelector('[data-check=payload]').classList.contains('is-pass')", timeout=8000)
            check("PS4 UA detected", "PS4 14.02" in page.locator("#device-chip-text").inner_text() and page.locator("#boot-btn-label").inner_text() == "Boot OmaPS4")
            check("PS4 readiness: firmware + image check pending", "14.02 matches" in page.locator("[data-check=firmware] .check-detail").inner_text() and "loader /state" in page.locator("[data-check=image] .check-detail").inner_text())
            page.screenshot(path=str(SHOTS / "ps4-home.png"), full_page=True)
            page.locator("#boot-btn").click()
            page.wait_for_selector("#boot-overlay:not([hidden])", timeout=5000)
            page.wait_for_function("() => window.OmaPS4 && window.OmaPS4.state && window.OmaPS4.state.boot && (window.OmaPS4.state.boot.failed || window.OmaPS4.state.boot.completed)", timeout=25000)
            g = page.evaluate("""() => ({
                chains: window.EXPLOIT_CHAINS && window.EXPLOIT_CHAINS.WOBKOT_AFTERGLOW,
                exploitChain: window.exploitChain,
                payloadPath: sessionStorage.getItem('payload_path'),
                version: window.version && window.version.firmware,
                bootFailed: window.OmaPS4.state.boot.failed,
                bootMode: window.OmaPS4.state.boot.mode,
                errorTitle: document.getElementById('boot-error-title').textContent,
                errorReason: document.getElementById('boot-error-reason').textContent,
                engineLog: (document.getElementById('console').textContent || '').length
            })""")
            check("PS4 preflight: Wobkot Afterglow globals + receiver payload path", g["chains"] == 11 and g["exploitChain"] == 11 and g["payloadPath"] == "payloads/omaps4-handoff.bin" and g["version"] == "14.02", g)
            check("Wobkot loaded and failed cleanly on desktop", g["bootFailed"] is True and g["bootMode"] == "real" and g["engineLog"] > 40, f"failed={g['bootFailed']} title={g['errorTitle']!r} reason={g['errorReason']!r} log={g['engineLog']}")
            page.wait_for_timeout(450)
            page.screenshot(path=str(SHOTS / "ps4-error.png"))
            page.locator("#boot-engine-toggle").click()
            page.wait_for_selector("#engine-drawer:not([hidden])", timeout=3000)
            page.wait_for_timeout(400)
            logtext = page.locator("#console").inner_text()
            check("engine drawer shows Wobkot raw log", len(logtext) > 40 and "Agent:" in logtext, logtext[:80].replace("\n", " | "))
            page.screenshot(path=str(SHOTS / "ps4-engine.png"))
            page.locator("#close-engine").click()
            page.wait_for_selector("#engine-drawer", state="hidden")
            ctx3.close()

            # 10) PS4 dry-run with valid image -> skip rootfs
            ctx4 = browser.new_context(viewport={"width": 1440, "height": 900}, user_agent=PS4_UA)
            page = ctx4.new_page()
            page.goto(f"{BASE}/?manifest=config/manifest.demo.json&dryrun=1&receiver={RECV_Q}", wait_until="load")
            wait_ready(page)
            set_image_valid()
            check("PS4 dry-run CTA label", page.locator("#boot-btn-label").inner_text() == "Dry-run boot")
            after = recv_state()
            page.locator("#boot-btn").click()
            wait_preview_complete(page)
            page.wait_for_timeout(250)
            state = recv_state()
            log = upload_delta(after, state)
            check("PS4 dry run: image found -> no rootfs, no Wobkot, auto boot", not any(e["path"] == ROOTFS_TARGET for e in log) and page.locator("#image-badge").inner_text() == "Image found" and not state.get("failed"), [e["path"] for e in log])
            page.wait_for_timeout(300)
            page.screenshot(path=str(SHOTS / "ps4-dryrun-complete.png"))
            ctx4.close()
            browser.close()

        failed = [r for r in results if not r[1]]
        print(f"\nSUMMARY: {len(results) - len(failed)}/{len(results)} passed")
        if failed:
            for name, _, detail in failed:
                print("  FAILED:", name, detail)
            return 1
        return 0
    finally:
        for pr in procs:
            pr.terminate()
            try:
                pr.wait(timeout=3)
            except Exception:
                pr.kill()
        shutil.rmtree(recv_root, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
