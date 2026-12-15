# OmaPS4 v3 Portal (MIT, one-click Wobkot)

One-click OmaPS4 boot portal for PS4 fat **CUH-1216A (Baikal), firmware 14.02**.
**Wobkot (MIT) only** — no nexHEN, no GoldHEN, no WebKitty UI, no dual-boot menu.
Click **Boot OmaPS4** and the page does the rest:

```
click -> auto Wobkot Afterglow (MIT, no HEN)
      -> receiver v0.3 on 127.0.0.1:9022, GET /state checks /user/home/omarchy-ps4.img
           valid installed image?  -> SKIP rootfs (normal boot)
           missing / invalid?      -> download v3-2026-12-15.1 rootfs FIRST (144 mirror parts)
           policy=rootfs-first     -> download rootfs unless verified sha/size matches manifest
      -> boot task-12 files: kernel c820e78e (known-good), initramfs 7b9c56e1, bootargs 08ef65c7
      -> POST /boot -> receiver exits (~350 ms) -> Wobkot jailbreakSuccess()
      -> portal bridge calls global load_bin("payloads/linux-2048mb-14.02.bin") -> auto boot
```

Status: portal/transport/UI tested in Chromium/Playwright (76/76); Wobkot exploit, AIO loader
and Linux boot remain PS4-only. No push, no console touch.

## Quick start

```bash
cd /tmp/omaps4-v3/repo/docs/portal
python3 -m http.server 8781 --bind 127.0.0.1      # any free port
# desktop dry run: http://127.0.0.1:8781/?manifest=config/manifest.demo.json
# PS4 latest-Head deploy: http://<host>:8781/?policy=rootfs-first
python3 tests/test_portal.py                      # 74 checks; screenshots in tests/screenshots/
```

| Query | Effect |
| --- | --- |
| `?manifest=config/manifest.demo.json` | Tiny fixtures (3-part rootfs, 4 KB chunks) for dry runs/tests. |
| `?dryrun=1` | Safe PS4 UI dry run: stages + file handoff (if a receiver is up), no Wobkot loaded. |
| `?policy=rootfs-first` | Deploy/upgrade override: download the current rootfs unless the verified sidecar sha/size matches the manifest (even if an image is valid). |
| `?policy=skip-rootfs` | Never download the rootfs. |

Mock receiver for local testing: `python3 tests/mock_receiver.py --port 9022 --root /tmp/omaps4-received`
(implements `/health`, `/state`, `/upload`, `/boot`, plus `POST /_config` to toggle image states).

## Installed-image check (`GET /state`), freshness gate and rootfs policy

The loader receiver (v0.3, MIT) reports O(1) state on startup; the portal queries it after
`/health` and **before any upload**:

- `image`: `/user/home/omarchy-ps4.img` — `exists`, `size`, `ext4` (magic 0x53ef at offset 1080),
  `label`, `valid` (`exists && size >= 1 GiB && ext4`), `state` = `installed|unformatted|too_small|invalid|missing`.
- `rootfs`: `/user/home/omarchy-ps4-rootfs.tar.xz` — `exists`, `size`, `expectedSize`, `sizeMatches`,
  `verified` (sidecar marker `.omaps4`), `sha256`, `complete`.
- `rootfsNeeded` / `installNeeded` / `bootFilesReady` / `booted`.

Portal decision (`assets/js/portal.js → applyImageDecision / localRootfsCurrent`):

| Condition | What the portal does |
| --- | --- |
| `image.valid = true` (and policy `auto`) | **Skip rootfs** (saves 602 MB); send boot task-12 files; `/boot`. UI: **Image found**. |
| `image.valid = false` (missing / unformatted / too_small / invalid) | **Rootfs first** (144 mirror parts, v3-2026-12-15.1; part hashes verified, whole hash enforced by receiver), then boot files, then `/boot`. UI: **Image missing** / **Image not valid**. |
| `rootfsNeeded = false` and local rootfs current | Skip rootfs download. UI: **Rootfs already here**. |
| `/state` missing/404/error (old receiver) | Safe fallback: rootfs first. UI: **State unavailable**. |
| policy `rootfs-first` (manifest `imageCheck.policy` or `?policy=rootfs-first`) | Always rootfs first unless `state.rootfs.verified && state.rootfs.sha256 == manifest.rootfs.sha256 && state.rootfs.size == manifest.rootfs.size` (legacy size-only never satisfies deploy). UI: **Deploy latest** / **Rootfs stale**. |

**Freshness gate (deploy/rootfs-first):** a local rootfs archive only counts as current when the
receiver reports `rootfs.verified = true` and `rootfs.sha256` equals the manifest rootfs sha256 and
`rootfs.size` equals the manifest size. An old complete archive + old `.omaps4` sidecar is treated
as **stale**: `rootfs-first` (and `auto` when the image is invalid) downloads the new archive first,
even though `/state rootfs.complete` is true. Legacy size-only completeness (`verified=false`) is
accepted only by `auto` with an invalid/missing image, when the archive size equals both the
manifest size and the receiver's compiled `expectedSize`. After a new upload the receiver rewrites
the archive + sidecar with the new sha/size, so the next poll matches.

`/boot` is only called after every required file completes; a rootfs part failure shows
**Root filesystem image failed** (part N/M), never calls `/boot`, and **Retry file handoff**
re-sends rootfs first.

### v3-2026-12-15.1 rootfs vs installed old image; deploy/upgrade path

The mirror/manifest rootfs is now the rebuilt **v3-2026-12-15.1 archive**: **602,715,552 B**, SHA-256
`f41afaace13cdab8a21c9e4263e34b22141f73bcc9df6dbd34a2bf7f75ec1a5e`, **144 parts** (143 × 4 MiB + last
2,930,080 B), version `v3-2026-12-15.1` / build `omaps4-v3-2026-12-15.1` (source
`1ab36b7`; Rust shell + OmaPS4 branding/icons, Quickshell/Qt6 removed). **This is the asm-optimized
build**: clean rebuild from main `1ab36b7` with `-C target-cpu=btver2` and the assembly-path patches —
`girnar-shell` `fb6872f3…` (1,953,520 B), `girnar-input` `175e2eff…`, `girnar-status` `a203300b…`,
`girnar-remote` `128f37ae…` (clean build; stale candidate `c1b73aba` is not shipped),
`girnar-tube` `9a50cae8…`, `girnar-warm-cache` `b9c475f5…`, `girnar-airplay-recv` `101ce30e…`.
The previous `rootfs-2026-12-15` release (`cf5927…`, pre-asm userspace) is retained for rollback.

An existing installed `/user/home/omarchy-ps4.img` and its archive/sidecar may predate this build.
`/state` cannot inspect ext4 contents, so `image.valid` is not proof of freshness: use
`?policy=rootfs-first` to force the upgrade to `v3-2026-12-15.1`.

**Raw mirror publish status: LIVE and verified.** Remote main is `3136ecb` with tag
`rootfs-2026-12-15.1`; public `raw.githubusercontent.com` now serves the new `MANIFEST.json`
(`v3-2026-12-15.1`, 602,715,552 B, 144 parts, part-143 2,930,080 B). `python3 tools/check_mirror.py`
(HEAD) and `--verify` both passed: all 144 raw parts downloaded and matched their SHA-256
(`local mirror` in `/tmp/OmaPS4-mirror/rootfs/` also hash-verified). The clean-binary remote note:
the live console's stale `c1b73aba` remote has been replaced with the clean `128f37ae` build.

### Single-file file.io mirror

The same archive is also offered as a **manual single-file mirror** from the hero button “Download
image mirror”: **https://limewire.com/d/uffEY#3mWlwad800** (`file.io` / LimeWire, 602,715,552 B,
SHA-256 `f41afaac…678a0`, expires **2026-12-18 13:10 UTC**; keep the `#3mWlwad800` fragment — it is
the E2E key). This is a convenience mirror only:
**Boot OmaPS4 still downloads the 144 raw mirror parts and tracks that download in the boot progress
bar**, then sends the boot files and calls `/boot`; the file.io button does not intercept or alter
the installer path. The file.io link is E2E-encrypted and time-limited — keep the `#fragment`, and
use the raw mirror for a durable/scripted download. The exact link and expiry are pinned in
`index.html` (`#mirror-btn`, `#mirror-note`) and asserted by `tests/test_portal.py`.

**Boot task-12 supports upgrade/overwrite**: when a verified sidecar
(`/user/home/omarchy-ps4-rootfs.tar.xz.omaps4`, format `<sha256>` + newline + `<size>` + newline)
matches the delivered rootfs, the init formats/unpacks over a valid image, records
`/etc/omaps4-installed-rootfs`, and is idempotent on later boots (QEMU 43/43 with kernel c820e78e).
The portal boot files carry that initramfs (7b9c56e1) + bootargs (08ef65c7). The
`7b9c56e1` build also removes the legacy **PS4 Multiboot** screen and its on-screen
`Credits: blue0x1` footer from the OmaPS4 boot UI: the boot screen is OmaPS4-branded
only (`OmaPS4 | Omarchy for PlayStation 4 | open-source licences in NOTICE`), while
upstream GPL-2.0 copyright/licence/credit attribution remains in source headers,
`boot/NOTICE.md`, `boot/ui/NOTICE.md`, `LICENSES.md` and `THIRD_PARTY_NOTICES`.

Deploy latest Head on the current console:
- `?policy=rootfs-first` (or `imageCheck.policy = "rootfs-first"`): the freshness gate sees the old
  console archive/sidecar as stale vs the new manifest sha/size and downloads the 144-part v3 archive
  first; boot task-12 init upgrades the valid old image and records the new rootfs sha/size.
- After that, rootfs-first sees `state.rootfs.verified && sha256 == manifest.sha256 && size ==
  manifest.size` and skips the download; `auto` boots the current image.
- `auto` with a valid old image still skips the rootfs (user requirement “skip if image exists”)
  until the image is upgraded; then it boots the upgraded image.
Portal work does not recreate the OS shell; it ships the latest Head artifacts once packaged.

## Compact landing (2026-12-15)

The portal home is a compact speed/remote/casting landing: OmaPS4 wordmark -> **Boot OmaPS4** -> live Home + paired phone remote visual, a six-item console-check strip, a measured speed band (126 GB/s GDDR5, 2.8 TFLOPS, 0.38 s warm Home, 569 ns input p50, 6.4 s 602 MB stream), **AirPlay 2** and **phone remote** feature cards with real console screenshots, a three-move boot flow and the compact file handoff. Boot overlay, receiver/transport, file.io mirror button and `/state` logic are unchanged. Tests now assert the showcase and that the WebP screenshots load: **76/76**.

## Boot files (boot task-12; kernel known-good)

Per direction, the portal does **not** ship the failed Stage B/C boot set blind. `files/` now carry
the boot task-12 set (QEMU 43/43): known-good kernel c820e78e + OmaPS4 one-target initramfs
(sidecar-driven install/upgrade, numeric progress) + OmaPS4 bootargs. Snapshot of the boot manifest:
`docs/boot-MANIFEST.sha256`.

| File | Target | Size | SHA-256 | Provenance |
| --- | --- | ---: | --- | --- |
| `files/bzImage` | `/data/linux/boot/bzImage` | 17,445,888 | `c820e78ecf171c4a4c8740f2c5c0540b4b8024e183ffa3655560ecda922ee2e8` | /tmp/omaps4-rollback-kit (known-good old kernel; UFS-write built in, GPL-2.0) |
| `files/initramfs.cpio.gz` | `/data/linux/boot/initramfs.cpio.gz` | 12,836,900 | `7b9c56e158d2c2b57cd402984b8bdfd0bf29f7d2e9be8a380baae96d4e1c2c6c` | boot task-12 `dist/initramfs-omaps4.cpio.gz` (QEMU 43/43; OmaPS4 UI + upgrade/overwrite + sidecar) |
| `files/bootargs.txt` | `/data/linux/boot/bootargs.txt` | 254 | `08ef65c7751195ea0e410562ef5257ac563d51443bf720ea36c60021309e7b8a` | boot task-12 `dist/bootargs.txt` (known-good kernel params + OmaPS4 options) |

Update `config/manifest.json`, `files/`, `files/MANIFEST.sha256` and the pins in
`tests/test_portal.py` if boot/kernel tasks ship a newer set.

## Rootfs mirror (v3-2026-12-15.1, 144 parts)

`omarchy-ps4-rootfs.tar.xz` = **602,715,552 B**, SHA-256
`f41afaace13cdab8a21c9e4263e34b22141f73bcc9df6dbd34a2bf7f75ec1a5e`, version `v3-2026-12-15.1`
(build `omaps4-v3-2026-12-15.1`, source `1ab36b7`, built `2026-12-15T13:08:45Z`),
mirrored as **144 raw chunks** (143 × 4,194,304 B + 2,930,080 B) at
`https://raw.githubusercontent.com/girnarholdings/OmaPS4-mirror/main/rootfs/omarchy-ps4-rootfs.tar.xz.part-00..08`,
release tag `rootfs-2026-12-15.1`, release asset
`https://github.com/girnarholdings/OmaPS4-mirror/releases/download/rootfs-2026-12-15.1/omarchy-ps4-rootfs.tar.xz`.
Part hashes/offsets/URLs are pinned in `config/manifest.json` (`files[0]` + `rootfs`, including
`version`/`buildId`/`sourceCommit`/`builtAt`/`releaseTag`/`releaseAsset`), `docs/rootfs-parts.json`,
and `docs/rootfs-mirror-MANIFEST.json` (mirror snapshot; `docs/release-manifest.json` is the full
release manifest). `tools/check_mirror.py` checks HEAD, `--verify` downloads+hashes, `--local`
checks local chunks. Local mirror + public raw mirror verified: HEAD OK and `--verify` OK for all
144 parts (release main `3136ecb`, tag `rootfs-2026-12-15.1`).

- Only **one 4 MiB part** is in memory at a time; the full 602 MB is never buffered. Each
  part is uploaded in **16 MiB** chunks (was 1 MiB): zero-copy `subarray` views, sent as a
  `Blob` body so Chromium/WebKit does not copy 16 MiB on the page main thread, with fetch
  progress coalesced to 120 ms. See `docs/WEB-PERF.md` for the measured 35.0 s → 6.4 s
  (606 → 40 requests) host benchmark.
- Each part's size + SHA-256 are verified in the browser when `crypto.subtle` is available
  (HTTPS/modern WebKit; PS4 over plain HTTP skips it); the whole-image SHA-256 is sent on
  every `/upload` chunk and enforced by the receiver before atomic rename.
- Direct-write fallback (when localhost HTTP is blocked): checks the image via Wobkot
  `fn.open/fn.read` ext4 magic, then streams rootfs parts one at a time (never full image) or
  boot files with `fn.open/write/close`, then starts the Linux loader after receiver idle exit.

## Wobkot optimization (host)

Wobkot stays MIT and is the only exploit stage. Host-side optimizations:

- **Afterglow-only vendored subset**: `src/wobkot/` keeps `main.js`, `misc.js`, `ps4/impl.js`,
  `userland.js`, `kernel.js`, `ps4/afterglow.js` + `LICENSE.txt` + upstream README. The unused
  Lapse chain (`lapse.js`, `thread.js`, `worker.js`) is omitted to shrink the shipped portal;
  the portal always sets `EXPLOIT_CHAINS.WOBKOT_AFTERGLOW = 11`.
- **Preloaded modules**: the seven Wobkot/bridge scripts are `rel="preload"` in `<head>` so
  the sequential Wobkot loader hits cache instead of network latency.
- **Incremental log observer**: only added DOM nodes/characters are consumed (no full
  `#console` re-read per mutation), with line buffering and throttled engine-meta rebuilds.
- **Single auto flow**: no profile/menu decisions; one click, automatic image check and boot.
- **Fast skip**: image check via `/state` avoids the 602 MB transfer on normal boots.
- **Low-level web path (task-16, 2026-12-15)**: rootfs/boot files upload in 16 MiB chunks
  (receiver `MAX_BODY` 64 MiB) instead of 1 MiB; chunk views are zero-copy and sent as
  `Blob` bodies (no main-thread XHR copy); fetch-progress DOM writes are coalesced to
  120 ms; `requestTimeoutMs` is 120 s for the final-chunk whole-image SHA-256. Host
  benchmark (local mirror, real receiver source): **35.03 s → 6.36 s** for the full
  602 MB rootfs + boot files, **606 → 40** `/upload` requests, disk SHA-256 match.
  WebAssembly is deliberately **not** shipped: Sony's PS4 Web Content Guidelines (v11.00)
  list Web Assembly as unavailable, and a WASM SHA-256 (322 MB/s) loses to the existing
  WebCrypto path (~1.4–2.3 GB/s) and only ties JIT JavaScript (~296 MB/s); pure JS without
  JIT measured 2.2 MB/s. Details: `docs/WEB-PERF.md`.
- `sessionStorage.payload_path` stays the receiver; the second-stage loader is passed to
  global `load_bin()` after `jailbreakSuccess()`, preserving the Wobkot handoff contract.

## OmaPS4 branding and icons

- New pixel-OMA brand kit in `assets/brand/` (mark, wordmark, favicons, social card, banner,
  license badge) plus the canonical v3 icon set in `assets/brand/icons/` (16→1024 px, maskable,
  `.ico`, SVG); `site.webmanifest` uses 192/512/maskable/SVG icons.
- Inline OmaPS4 UI icon sprite in `index.html` (boot, unlock, chip, install, image, files,
  shield, terminal, receiver, warning) used in the top bar, CTA, 3-step flow and boot overlay.
- No old circle+bar “G” mark, no dual-boot screen/menu, no HEN/WebKitty UI.

## Tests and evidence

`python3 tests/test_portal.py` — **76/76 passed** (Chromium via Playwright, 2026-12-15):

- Static pins: no profiles; rootfs first + **144 mirror parts/hashes** (v3-2026-12-15.1: 143 × 4 MiB +
  2,930,080 B, contiguous offsets, version/release metadata, docs + local mirror MANIFEST match);
  boot task-12 set (kernel c820e78e, initramfs 7b9c56e1, bootargs 08ef65c7) and no failed Stage B/C
  files; receiver v0.3 `11,608 B / 15bc6ef7…`; AIO loader `538048 B / f34b8269…`; Wobkot
  Afterglow-only subset; HTML no profile switch + icon sprite/image panel/PWA manifest; brand icons.
- Home: 4 rows rootfs first; image check pending; conditional-rootfs copy; CTA; icon sprite;
  0 px overflow at 1440×900 and 390×844; tap targets ≥ 44 px; screenshots.
- **Image present**: no rootfs upload (6 boot chunks only), `/state` called before uploads,
  `/boot` after all files, UI **Image found**, rootfs panel hidden, row **Skipped — image found**,
  delivery list only boot files.
- **`policy=rootfs-first`**: image valid → rootfs delivered first, UI **Deploy latest** + Image ready.
- **Freshness gate (stale sidecar)**: rootfs-first + old verified sidecar (wrong sha/size) while an
  image is valid → old complete archive is NOT reused; current rootfs downloaded first, UI
  **Rootfs stale**, receiver marker rewritten to the new sha. Rootfs-first + verified current
  sidecar (matching manifest sha + size) → rootfs skipped, UI **Rootfs already here**.
- **Stale sidecar (auto, image missing)**: stale verified rootfs → rootfs downloaded first, UI
  **Rootfs stale**; after upload receiver marker matches manifest sha. Verified current sidecar
  (matching sha/size) → download skipped, UI **Rootfs already here**. Legacy size-only complete
  (unverified, size == expectedSize == manifest size) → skipped under auto when image missing.
- **Image missing**: rootfs chunks first at offsets 0/4096/8192, rootfs complete before first
  `bzImage`, 9 uploads, `/boot` after all, disk whole SHA matches; UI **Image missing**,
  **Image ready / 100%**, 3/3 part hashes + whole-image verify note, row Image ready.
- **Unformatted image**: rootfs first, UI **Image not valid (unformatted)** + Image ready.
- **Rootfs part failure**: abort part 2/3 → **Root filesystem image failed**, no `/boot`,
  only part 1 sent, panel Failed; retry → rootfs first again, `/boot` once, hash matches.
- **`/state` unavailable**: safe rootfs-first fallback, UI **State unavailable**.
- **Rootfs already complete**: rootfs download skipped, UI **Rootfs already here**.
- PS4 14.02 UA: readiness image check pending; Wobkot preflight globals; auto Wobkot load and
  clean off-console failure; engine log + drawer; PS4 `?dryrun=1` with valid image skips rootfs.
- Screenshots: `tests/screenshots/{home-desktop,home-mobile,home-production,preview-image-found,preview-rootfs-first,preview-retry-complete,rootfs-failed,ps4-home,ps4-error,ps4-engine,ps4-dryrun-complete}.png`.

## PS4-only steps / dry-run sequence

**Verified off-console:** UI, icons/PWA manifest, preflight/Wobkot load + error recovery,
`/state` image decision, freshness gate, rootfs-first/missing/invalid/unavailable/complete/policy
paths, chunked upload, whole-hash reception, boot-after-files, retry, v3 rootfs + boot task-12 pins,
local mirror hash verification, public raw mirror HEAD + `--verify` (all 144 parts, new MANIFEST).

**PS4-only / unverified:**

1. Wobkot Afterglow userland+kernel exploit on 14.02/Baikal (expected to fail in desktop Chromium).
2. Receiver binding/filesystem writes as root; AIO loader kexec; Linux boot.
3. HTTPS → `http://127.0.0.1:9022` (mixed content; fallback direct-write or HTTP-served portal).
4. PS4 part download/CORS/timing over the public raw mirror (raw parts + MANIFEST verified from host).
5. v3 rootfs-first upgrade over the valid old Nov-29 image via boot task-12 (QEMU-verified, not
   console-tested).

Dry-run order on console:

1. Serve the portal; open on PS4; confirm firmware 14.02, receiver+loader, boot task-12 set.
2. `?manifest=config/manifest.demo.json&dryrun=1` → **Dry-run boot** (no Wobkot).
3. `python3 tools/check_mirror.py` (HEAD) and `--verify` (all 144 parts) once release says raw is live;
   `--local` already passes against `/tmp/OmaPS4-mirror/rootfs`.
4. Normal boot on the current console: expect **Image found** → rootfs skipped → boot task-12
   files → auto boot (old image unless upgraded).
5. For latest-Head deploy: open `/?policy=rootfs-first`. Expect **Rootfs stale** → 144-part v3
   archive first → boot files → `/boot` → boot task-12 init upgrades the valid old image and
   records `/etc/omaps4-installed-rootfs`. Re-run rootfs-first to confirm **Rootfs already here**
   (verified sidecar sha/size match) and skip; verify Rust shell.
6. Missing-image test (new/blank console or after removing the image): expect **Image missing** →
   rootfs parts first → **Image ready** → boot files → auto boot.

## Handoff / integration seam

| Where | What |
| --- | --- |
| `config/manifest.json → handoff` | `payloads/omaps4-handoff.bin`, 11,608 B, `15bc6ef7…` (receiver v0.3, MIT, /state + rootfs verified marker). |
| `config/manifest.json → loader` | `payloads/linux-2048mb-14.02.bin`, 538,048 B, `f34b8269…` (third-party AIO raw loader). |
| `config/manifest.json → receiver` | `http://127.0.0.1:9022`, `statePath: "/state"`, `stateTimeoutMs: 4000`, 16 MiB chunks (`chunkSizeBytes: 16777216`), `requestTimeoutMs: 120000`. |
| `config/manifest.json → imageCheck` | `path: /user/home/omarchy-ps4.img`, `policy: auto`, min/expected sizes. |
| `config/manifest.json → rootfs` / `files[0]` | v3-2026-12-15.1 rootfs: 602,715,552 B, `f41afaac…`, 144 parts, version/build/source/release metadata; `docs/rootfs-parts.json` + `docs/rootfs-mirror-MANIFEST.json`. |
| `assets/js/transport.js` | `getState`/`normalizeStateResult`, multipart rootfs, chunk upload, `/boot`. |
| `assets/js/portal.js` | `applyImageDecision`/`localRootfsCurrent`, image UI, rootfs panel, direct-write image probe, log optimization. |
| `assets/js/wobkot-bridge.js` | Wobkot globals + `jailbreakSuccess` → second-stage `load_bin`. |

## Licences and credits

Portal code/tests/docs: **MIT** (`LICENSE`). Wobkot: **MIT** (ufm42; afterglow-only subset,
`LICENSE.txt`). Barlow: **SIL OFL 1.1**. OmaPS4 brand/icons: OmaPS4 project. Boot binaries:
known-good kernel c820e78e from rollback kit (GPL-2.0 Linux); boot task-12 initramfs 7b9c56e1
(OmaPS4 MIT additions + GPL-2.0 runtime / ps4-multiboot lineage) and bootargs 08ef65c7; AIO loader
third-party (GPL-2/AGPL-bundled, not MIT), receiver MIT (OmaPS4 loader task v0.3), rootfs
v3-2026-12-15.1 Omarchy/Arch archive built from latest Head + branding patch (distro licenses);
existing installed images can be upgraded with `?policy=rootfs-first`. WebKitty: AGPL-3.0 reference only, no
UI/code shipped. See `THIRD_PARTY_NOTICES.md` and `../THIRD_PARTY_NOTICES.html`.
