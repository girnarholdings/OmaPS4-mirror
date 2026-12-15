#!/usr/bin/env python3
"""OmaPS4 v3 portal mock receiver (omaps4-http/1 + /state).

Implements the loader v0.2 contract for local Playwright dry runs:
  GET  /health   -> JSON (version 0.2, statePath /state)
  GET  /state    -> JSON image/rootfs/boot state (configurable via POST /_config)
  GET  /_state   -> JSON test introspection (uploads, upload_log, boot calls, config)
  POST /_config  -> configure image/rootfs state for a test
  POST /upload?path=&offset=&total=&sha256=&id=&filename=  raw text/plain body
  POST /boot     -> JSON {"ok":true,"action":"return-to-wobkot","next":...}
Writes received files under --root mirroring the console absolute path.
"""
import argparse
import hashlib
import json
import os
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

ALLOW = {
    "/data/linux/boot/bzImage",
    "/data/linux/boot/initramfs.cpio.gz",
    "/data/linux/boot/bootargs.txt",
    "/user/home/omarchy-ps4-rootfs.tar.xz",
    "/user/home/ps4-mesa.tar.xz",
}
IMAGE_PATH = "/user/home/omarchy-ps4.img"
ROOTFS_PATH = "/user/home/omarchy-ps4-rootfs.tar.xz"
MIN_VALID_BYTES = 1024 * 1024 * 1024

STATE = {
    "uploads": {},
    "upload_log": [],
    "boot_calls": [],
    "boot_body": None,
    "boot_snapshot": None,
    "health_calls": 0,
    "state_calls": 0,
    "state_enabled": True,
    "image": {
        "path": IMAGE_PATH,
        "exists": False,
        "size": 0,
        "ext4": False,
        "label": "",
        "valid": False,
        "state": "missing",
    },
    "rootfs": {
        "path": ROOTFS_PATH,
        "exists": False,
        "size": 0,
        "expectedSize": 793080268,
        "complete": False,
        "verified": False,
        "sha256": "",
    },
}
LOCK = threading.Lock()
ROOT = ""


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def normalize_image(cfg):
    base = {
        "path": IMAGE_PATH,
        "exists": False,
        "size": 0,
        "ext4": False,
        "label": "",
        "valid": False,
        "state": "missing",
    }
    base.update(cfg or {})
    exists = bool(base.get("exists"))
    size = int(base.get("size") or 0)
    ext4 = bool(base.get("ext4"))
    if "valid" not in (cfg or {}):
        base["valid"] = exists and size >= MIN_VALID_BYTES and ext4
    if not base.get("state"):
        if not exists:
            base["state"] = "missing"
        elif base["valid"]:
            base["state"] = "installed"
        elif not ext4:
            base["state"] = "unformatted" if size == 0 else "invalid"
        else:
            base["state"] = "too_small"
    return base


def normalize_rootfs(cfg):
    base = {
        "path": ROOTFS_PATH,
        "exists": False,
        "size": 0,
        "expectedSize": 793080268,
        "complete": False,
    }
    base.update(cfg or {})
    if "complete" not in (cfg or {}):
        base["complete"] = bool(base["exists"] and (base.get("verified") is True or int(base["size"] or 0) == int(base["expectedSize"])))
    return base


def state_payload():
    with LOCK:
        img = dict(STATE["image"])
        rf = dict(STATE["rootfs"])
        boot_files = []
        for fid, fname in [("kernel", "bzImage"), ("initramfs", "initramfs.cpio.gz"), ("bootargs", "bootargs.txt")]:
            fp = os.path.join(ROOT, "data/linux/boot", fname)
            boot_files.append({
                "id": fid,
                "path": "/data/linux/boot/" + fname,
                "exists": os.path.exists(fp),
                "size": os.path.getsize(fp) if os.path.exists(fp) else 0,
            })
        boot_ready = all(f["exists"] and f["size"] > 0 for f in boot_files)
        valid = bool(img.get("valid"))
        complete = bool(rf.get("complete"))
        size_matches = int(rf.get("size") or 0) == int(rf.get("expectedSize") or 0)
        flat = [
            {"id": "image", "path": IMAGE_PATH, "exists": bool(img.get("exists")), "size": int(img.get("size") or 0)},
            {"id": "rootfs", "path": ROOTFS_PATH, "exists": bool(rf.get("exists")), "size": int(rf.get("size") or 0)},
        ] + [{"id": f["id"], "path": f["path"], "exists": f["exists"], "size": f["size"]} for f in boot_files]
        return {
            "ok": True,
            "service": "omaps4-loader",
            "protocol": "omaps4-http/1",
            "version": "0.2-mock",
            "firmware": "14.02",
            "ready": True,
            "image": {
                "path": img.get("path", IMAGE_PATH),
                "exists": bool(img.get("exists")),
                "size": int(img.get("size") or 0),
                "sizeBytes": int(img.get("size") or 0),
                "ext4": bool(img.get("ext4")),
                "label": img.get("label", ""),
                "minValidBytes": MIN_VALID_BYTES,
                "valid": valid,
                "state": img.get("state", "missing"),
            },
            "rootfs": {
                "path": rf.get("path", ROOTFS_PATH),
                "exists": bool(rf.get("exists")),
                "size": int(rf.get("size") or 0),
                "expectedSize": int(rf.get("expectedSize") or 0),
                "sizeMatches": size_matches,
                "complete": complete,
                "verified": bool(rf.get("verified")),
                "sha256": rf.get("sha256", ""),
            },
            "boot": {"dir": "/data/linux/boot", "ready": boot_ready, "files": boot_files},
            "files": flat,
            "partials": {
                "image": {"path": IMAGE_PATH + ".part", "exists": False, "size": 0},
                "rootfs": {"path": ROOTFS_PATH + ".part", "exists": False, "size": 0},
            },
            "installNeeded": not valid,
            "rootfsNeeded": (not valid) and (not complete),
            "bootFilesReady": boot_ready,
            "booted": False,
        }


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        pass

    def cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def send_json(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.cors()
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self.cors()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/health":
            with LOCK:
                STATE["health_calls"] += 1
            self.send_json(200, {
                "ok": True, "service": "omaps4-loader", "protocol": "omaps4-http/1",
                "version": "0.2-mock", "firmware": "14.02", "ready": True, "statePath": "/state",
            })
        elif path == "/state":
            with LOCK:
                STATE["state_calls"] += 1
                enabled = STATE["state_enabled"]
            if not enabled:
                self.send_json(404, {"ok": False, "error": "state_disabled"})
                return
            self.send_json(200, state_payload())
        elif path == "/_state":
            with LOCK:
                self.send_json(200, STATE)
        else:
            self.send_json(404, {"ok": False, "error": "not found"})

    def do_POST(self):
        u = urlparse(self.path)
        q = parse_qs(u.query)
        length = int(self.headers.get("Content-Length") or "0")
        body = self.rfile.read(length) if length else b""
        if u.path == "/_config":
            try:
                cfg = json.loads(body.decode() or "{}")
            except Exception:
                self.send_json(400, {"ok": False, "error": "bad json"})
                return
            with LOCK:
                if "image" in cfg:
                    STATE["image"] = normalize_image(cfg["image"])
                if "rootfs" in cfg:
                    STATE["rootfs"] = normalize_rootfs(cfg["rootfs"])
                if "state_enabled" in cfg:
                    STATE["state_enabled"] = bool(cfg["state_enabled"])
                out = {"ok": True, "image": STATE["image"], "rootfs": STATE["rootfs"], "state_enabled": STATE["state_enabled"]}
            self.send_json(200, out)
        elif u.path == "/upload":
            target = (q.get("path") or [""])[0]
            if target not in ALLOW:
                self.send_json(400, {"ok": False, "error": "path not allowlisted: " + target})
                return
            try:
                offset = int((q.get("offset") or ["0"])[0])
                total = int((q.get("total") or ["0"])[0])
            except ValueError:
                self.send_json(400, {"ok": False, "error": "bad offset/total"})
                return
            expected = (q.get("sha256") or [None])[0]
            final = os.path.join(ROOT, target.lstrip("/"))
            part = final + ".part"
            os.makedirs(os.path.dirname(final), exist_ok=True)
            if offset == 0:
                open(part, "wb").close()
            if not os.path.exists(part):
                self.send_json(409, {"ok": False, "error": "gap: no partial file for offset %d" % offset})
                return
            cur = os.path.getsize(part)
            if offset != cur:
                self.send_json(409, {"ok": False, "error": "gap: expected offset %d, got %d" % (cur, offset)})
                return
            with open(part, "r+b") as f:
                f.seek(offset)
                f.write(body)
            done = offset + len(body) == total
            with LOCK:
                STATE["upload_log"].append({"path": target, "offset": offset, "length": len(body), "done": done})
            if done:
                actual = sha256_file(part)
                if expected and actual.lower() != expected.lower():
                    self.send_json(400, {"ok": False, "error": "sha256 mismatch: expected %s got %s" % (expected, actual)})
                    return
                os.replace(part, final)
                with LOCK:
                    STATE["uploads"][target] = {"bytes": total, "sha256": actual, "done": True}
                    if target == ROOTFS_PATH:
                        STATE["rootfs"]["exists"] = True
                        STATE["rootfs"]["size"] = total
                        STATE["rootfs"]["expectedSize"] = total
                        STATE["rootfs"]["complete"] = True
                        STATE["rootfs"]["verified"] = True
                        STATE["rootfs"]["sha256"] = actual
            self.send_json(200, {"ok": True, "path": target, "offset": offset + len(body), "total": total, "done": done})
        elif u.path == "/boot":
            with LOCK:
                STATE["boot_calls"].append(True)
                STATE["boot_body"] = body.decode("utf-8", "replace")
                log = STATE["upload_log"]
                STATE["boot_snapshot"] = {
                    "upload_log_len": len(log),
                    "paths": sorted(set(e["path"] for e in log)),
                    "rootfs_uploads": sum(1 for e in log if e["path"] == ROOTFS_PATH),
                    "rootfs_done": any(e["path"] == ROOTFS_PATH and e["done"] for e in log),
                    "last_upload_done": log[-1]["done"] if log else False,
                    "state_calls": STATE["state_calls"],
                }
            self.send_json(200, {"ok": True, "action": "return-to-wobkot", "next": "payloads/linux-2048mb-14.02.bin"})
        else:
            self.send_json(404, {"ok": False, "error": "not found"})


def main():
    global ROOT
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=9022)
    ap.add_argument("--root", default="/tmp/omaps4-received")
    ap.add_argument("--image-exists", action="store_true")
    args = ap.parse_args()
    ROOT = os.path.abspath(args.root)
    os.makedirs(ROOT, exist_ok=True)
    if args.image_exists:
        STATE["image"] = normalize_image({"exists": True, "size": 68719476736, "ext4": True, "label": "OMARCHY-PS4", "valid": True, "state": "installed"})
    srv = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print("mock receiver on http://127.0.0.1:%d root=%s" % (args.port, ROOT), flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
