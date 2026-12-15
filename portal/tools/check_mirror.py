#!/usr/bin/env python3
"""Check the public rootfs mirror against docs/rootfs-parts.json.

Modes:
  python3 tools/check_mirror.py                 # HEAD every part URL, check HTTP + Content-Length
  python3 tools/check_mirror.py --local [DIR]   # verify local mirror chunks (default /tmp/OmaPS4-mirror/rootfs)
  python3 tools/check_mirror.py --verify        # download every part and verify sizes + SHA-256
Exit 0 only when every checked part matches. No files are modified.
"""
import argparse
import hashlib
import json
import os
import sys
import urllib.request
from pathlib import Path

PORTAL = Path(__file__).resolve().parent.parent
PARTS = json.loads((PORTAL / "docs/rootfs-parts.json").read_text())
RAW = PARTS.get("mirrorBaseUrl", "https://raw.githubusercontent.com/girnarholdings/OmaPS4-mirror/main/rootfs/")


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def check_local(root):
    root = Path(root)
    ok = True
    for p in PARTS["parts"]:
        fp = root / p["name"]
        if not fp.exists():
            print("MISSING", p["name"])
            ok = False
            continue
        size = fp.stat().st_size
        digest = sha256_file(fp)
        good = size == p["size"] and digest == p["sha256"]
        print(("OK   " if good else "BAD  ") + p["name"] + f" size={size} sha={digest[:16]}")
        ok = ok and good
    print("local mirror:", "OK" if ok else "FAILED")
    return 0 if ok else 1


def check_head():
    ok = True
    for p in PARTS["parts"]:
        url = p["url"]
        try:
            req = urllib.request.Request(url, method="HEAD")
            with urllib.request.urlopen(req, timeout=15) as r:
                length = int(r.headers.get("Content-Length") or -1)
                good = r.status == 200 and length == p["size"]
                print(("OK   " if good else "BAD  ") + p["name"] + f" http={r.status} length={length}")
                ok = ok and good
        except Exception as e:
            print("FAIL " + p["name"] + " " + str(e))
            ok = False
    print("public mirror HEAD:", "OK" if ok else "FAILED (repo not public/hosted yet?)")
    return 0 if ok else 1


def check_verify():
    ok = True
    for p in PARTS["parts"]:
        url = p["url"]
        try:
            h = hashlib.sha256()
            n = 0
            with urllib.request.urlopen(url, timeout=120) as r:
                while True:
                    b = r.read(1024 * 1024)
                    if not b:
                        break
                    h.update(b)
                    n += len(b)
            digest = h.hexdigest()
            good = n == p["size"] and digest == p["sha256"]
            print(("OK   " if good else "BAD  ") + p["name"] + f" size={n} sha={digest[:16]}")
            ok = ok and good
        except Exception as e:
            print("FAIL " + p["name"] + " " + str(e))
            ok = False
    print("public mirror verify:", "OK" if ok else "FAILED")
    return 0 if ok else 1


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--local", nargs="?", const="/tmp/OmaPS4-mirror/rootfs", default=None, help="verify local mirror dir")
    ap.add_argument("--verify", action="store_true", help="download every public part and hash it")
    args = ap.parse_args()
    if args.local is not None:
        return check_local(args.local)
    if args.verify:
        return check_verify()
    return check_head()


if __name__ == "__main__":
    sys.exit(main())
