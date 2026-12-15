# OmaPS4 receiver payload (MIT)

`omaps4_receiver.c` + `sha256.c` + `start.S` compile to a freestanding x86-64 flat `.bin` that Wobkot `load_bin()` runs in a pthread on firmware 14.02. It binds `127.0.0.1:9022` only, serves `/health`, `/state`, `/upload` and `/boot`, writes boot files atomically, and exits on `/boot` or idle timeout. No HEN is involved.

## Build

```bash
cd /tmp/omaps4-v3/repo/boot/loader/receiver
./build.sh                     # PS4 flat payload -> ../dist/omaps4-handoff.bin + host test binary
python3 test_receiver.py       # host-side protocol + /state tests
```

Current artifact: `../dist/omaps4-handoff.bin` — **11,608 bytes**, sha256 `15bc6ef76ba9f05ebc7689fd5b06dec7c21a8178757282dc44245f7efff3f08d`.

No PS4 SDK, libc, GPL or AGPL code is linked: only raw OrbisOS syscalls (numbers from OpenOrbis `bits/syscall.h` and WebKitty/Wobkot’s table) and an independent FIPS 180-4 SHA-256. LTO (`-flto`) + section GC keep the flat payload small (v2 7,992 B without `/state`; v3 10,904 B with `/state`; v3.1 11,608 B with `/state` + verified rootfs marker).

## Protocol (`omaps4-http/1`)

All responses carry CORS `Access-Control-Allow-Origin: *`, `Access-Control-Allow-Methods: GET, POST, OPTIONS`, `Access-Control-Allow-Headers: Content-Type`, `Cache-Control: no-store`, `Connection: close`.

- `GET /health` -> 200 `{"ok":true,"service":"omaps4-loader","protocol":"omaps4-http/1","version":"0.2","firmware":"14.02","ready":true,"statePath":"/state"}`
- `OPTIONS *` -> 200 `{"ok":true,"options":true}` with CORS headers
- `GET /state` -> 200 JSON boot state; see below. Fixed paths only, no query/path input, O(1) (no 64 GiB scan, no hashing).
- `POST /upload?path=<abs target>&offset=<n>&total=<m>&sha256=<hex>&id=<id>&filename=<name>` raw `text/plain` body -> 200 `{"ok":true,"path":...,"offset":<end>,"total":<m>,"done":<bool>}`. Writes `<target>.part` with `pwrite`, verifies whole-file SHA-256 and size on the final chunk, then `rename()`s to `<target>`. Errors: 400 `missing_params|bad_total|bad_length|bad_query|short_body|size_mismatch|sha256_mismatch|bad_sha256`, 403 `path_not_allowed`, 409 `/boot` `missing_files`, 500 `open_failed|write_failed|rename_failed`.
- `POST /boot` -> verifies `/data/linux/boot/{bzImage,initramfs.cpio.gz,bootargs.txt}` exist and are non-empty; 200 `{"ok":true,"action":"return-to-wobkot","next":"payloads/linux-2048mb-14.02.bin"}`; receiver exits ~350 ms later so Wobkot calls `jailbreakSuccess()` -> bridge `load_bin(loader)`.

Allowlist: `/data/linux/boot/bzImage`, `/data/linux/boot/initramfs.cpio.gz`, `/data/linux/boot/bootargs.txt`, `/user/home/omarchy-ps4-rootfs.tar.xz`, `/user/home/ps4-mesa.tar.xz`.

Idle timeouts (compile-time `OMAPS4_IDLE_BEFORE_MS=20000`, `OMAPS4_IDLE_AFTER_MS=45000`): if the browser cannot reach 9022 (mixed-content block), the receiver exits after 20 s without contact, unblocking `jailbreakSuccess()` for the direct-write fallback. On startup (before listening) it creates `/data/linux/boot` and `/user/home`, so the direct-write fallback can rely on those directories.

## `GET /state` — image / rootfs / boot state

Used by the v3 portal to decide whether the 793 MB rootfs download can be skipped. Fixed paths only; never accepts a file path and never reads arbitrary files. No hashing of the 64 GiB image: `lseek` size + 2 bytes at file offset 1080 (ext4 magic `0x53ef`) + 16 bytes at 1144 (label); the first 4 KiB is sampled only for non-ext4 images to tell an all-zero pre-created image from garbage. Response is ~1.4 KB.

```json
{
  "ok": true, "service": "omaps4-loader", "protocol": "omaps4-http/1", "version": "0.2",
  "image": {
    "path": "/user/home/omarchy-ps4.img", "exists": true,
    "size": 68719476736, "sizeBytes": 68719476736,
    "ext4": true, "label": "OMARCHY-PS4", "minValidBytes": 1073741824,
    "valid": true, "state": "installed"
  },
  "rootfs": {
    "path": "/user/home/omarchy-ps4-rootfs.tar.xz", "exists": false, "size": 0,
    "expectedSize": 793080268, "sizeMatches": false, "verified": false, "sha256": "", "complete": false
  },
  "boot": { "dir": "/data/linux/boot", "ready": true, "files": [
    {"id":"kernel","path":"/data/linux/boot/bzImage","exists":true,"size":17445888},
    {"id":"initramfs","path":"/data/linux/boot/initramfs.cpio.gz","exists":true,"size":12507801},
    {"id":"bootargs","path":"/data/linux/boot/bootargs.txt","exists":true,"size":286} ] },
  "files": [ /* flat summary: image, rootfs, kernel, initramfs, bootargs */ ],
  "partials": { "image": {"id":"image","path":"/user/home/omarchy-ps4.img.part","exists":false,"size":0},
                "rootfs": {"id":"rootfs","path":"/user/home/omarchy-ps4-rootfs.tar.xz.part","exists":false,"size":0} },
  "installNeeded": false, "rootfsNeeded": false, "bootFilesReady": true, "booted": false
}
```

- `image.valid` = `exists && size >= minValidBytes (1 GiB) && ext4 magic 0x53ef at 1080`. Label is reported but not required.
- `image.state`: `installed` | `unformatted` (all-zero pre-created image) | `too_small` | `invalid` (non-empty non-ext4) | `missing`.
- `rootfs.complete` is true when a verified sidecar marker `/user/home/omarchy-ps4-rootfs.tar.xz.omaps4` matches the archive’s size (`verified=true`, `sha256` set), or when the archive size equals the compiled `expectedSize` (default 793,080,268; `verified=false`). The marker (`<64-hex-sha256>\n<decimal-size>\n`) is written only after the receiver’s whole-file SHA-256 check + atomic rename on the final `/upload` chunk, so a rebuilt rootfs with a new size/hash reports complete without rebuilding the receiver. `sizeMatches` compares against `expectedSize`; no 793 MB hash is computed in `/state`.
- `installNeeded = !image.valid`; `rootfsNeeded = !image.valid && !rootfs.complete`; `bootFilesReady` mirrors `/boot`; `booted` is always false while `/state` is reachable.
- Portal policy: `/health` -> `/state` -> with `imageCheck.policy="auto"`, if `image.valid` skip rootfs, send boot files, `/boot`; else rootfs-first from the public mirror, then boot files, `/boot`; if `/state` errors/404, default rootfs-first. For deploying latest Head over the old Nov-29 image, portal `imageCheck.policy="rootfs-first"` forces rootfs delivery even when `image.valid`; boot/init must then support reinstall/overwrite (task-12).

## Host tests

`test_receiver.py` runs the same receiver logic compiled with `-DHOST_TEST` (libc syscall shims + temp roots). Current result: **10/10 PASS**: `/state` initial (missing), installed ext4 -> valid/rootfsNeeded=false, all-zero -> unformatted, garbage -> invalid, rootfs size match -> complete (unverified), verified marker for a new rootfs size + stale/mismatched marker rejected, ext4 below min -> too_small, boot readiness, full upload/chunk/atomic/allowlist/SHA/`/boot`/exit path, and idle-timeout fallback exit + startup directories.

## Untested on console

The PS4 flat binary has not been executed on the PS4 (hard constraint: do not touch the console). Next session must verify: Wobkot `load_bin` runs it (log `Created bin thread ... bin returned 0`), socket/bind works from a Wobkot pthread, file writes to `/data/linux/boot` and `/user/home` succeed as root, `/state` reports the real 64 GiB image as `valid`/`installed` with ext4 magic/label, the rootfs marker is written after a real upload, and HTTPS->127.0.0.1 requests are not blocked by PS4 WebKit mixed-content policy.

**Stale rootfs / latest Head:** the installed 64 GiB image and the mirrored 793 MB archive are the old Nov-29 build (Quickshell + Python `girnar-input`; no `rs/shell`). Latest Head in `/tmp/omaps4-v3/repo` uses the Rust shell (`rs/shell`, `girnar-shell-rs.service`, `shell/art`) and the 67-file branding patch `/tmp/omaps4-v3/local-brand-uncommitted.patch` must be preserved/applied when rebuilding. `image.valid` means bootable ext4, **not** latest Head; `/state` cannot inspect ext4 contents. Use portal `imageCheck.policy="rootfs-first"` for the upgrade run once the rootfs is rebuilt from latest Head + patch and boot/init can reinstall over a valid old image.
