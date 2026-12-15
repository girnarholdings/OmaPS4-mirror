# OmaPS4 Portal — Design

## 1-Screen Design Contract

**Surface Mode:** Operate (one-click console boot screen).

**User + job:** A PS4 owner on firmware 14.02 (Baikal, CUH-1216A) opens the portal in the OrbisOS browser and wants one click to move from OrbisOS to the OmaPS4 installer, without HEN, FTP, or staged files.

**First-read object:** The OmaPS4 wordmark and the single amber **Boot OmaPS4** button, with a quiet "Console check" panel beside it that states PS4 14.02 / Baikal and whether the page is ready.

**Primary action:** **Boot OmaPS4** — starts Wobkot (MIT) and hands off to the OmaPS4 loader payload. On desktop (or with `?dryrun=1`) the same button runs a labelled dry-run of the stages and file handoff.

**Stack & runtime choice:** Pure HTML + CSS + vanilla ES2015-compatible JavaScript, no framework, no build step, static-host friendly. PS4 14.02's WebKit is old: avoid optional chaining, nullish coalescing, `<dialog>`, :has(), and CSS dvh-only sizing; use a custom accessible modal overlay and progressive CSS.

**Density & layout model:** Balanced single-screen hero on 1280×720 / 1920×1080 TV and 1440×900 desktop, collapsing to one column at 390×844. Left: promise + one CTA. Right: console check list (not KPI cards). Below fold: the file handoff table. Boot progress lives in a full-viewport dialog.

**Responsive priority:** Above the fold at 390×844: wordmark, headline, Boot button, console status chip. The console-check list collapses under the CTA; file table becomes stacked rows; the boot overlay keeps the stage rail and primary status visible.

**Forbidden defaults:** No AI purple, no gradient glow spam, no decorative eyebrow/kicker above headings, no nested cards, no fake/unlabeled progress bars, no emoji icons, no placeholder-as-label, no hidden focus.

**Finish evidence:** 1440×900 and 390×844 screenshots (dark locked brand theme); home, boot-in-progress, dry-run delivery, error, engine drawer and privacy modal states; 0 px horizontal overflow; tap targets ≥44 px; AA contrast; prefers-reduced-motion path.

## Visual world

- **Locked theme:** obsidian `#0b0b0f` / raised `#121219` / hairline `#262631`, warm off-white text `#ece9e2`, muted `#b8b3aa`, amber primary `#f5b544`, pixel-green success `#a9ce79`, soft red error `#f07a6a`. The PS4 browser is a dark TV surface and the brand board is dark; a light theme would fight both. This is an intentional locked-theme waiver.
- **Type:** self-hosted Barlow (OFL) 400/500/600/800 for UI and display; system monospace for paths and logs. Display tracking −0.03em, body at 0; tabular numerals on sizes, bytes and percentages.
- **Motion:** 150–200 ms `cubic-bezier(0.23, 1, 0.32, 1)` state feedback, overlay enter 220 ms / exit 160 ms, press `scale(0.97)`, progress bars animate `transform: scaleX()` only. Reduced-motion removes transforms/transitions.
- **Materials:** solid surfaces + one elevated panel shadow; no decorative backdrop blur. One amber primary per view; green/red carry semantic meaning only.

## Architecture (files)

| Path | Role |
| --- | --- |
| `index.html` | Single static host page: home, boot overlay, engine drawer, privacy modal. |
| `assets/css/portal.css` | OmaPS4 design system and all states. |
| `assets/js/preflight.js` | PS4/firmware detection and Wobkot globals (`storage`, `EXPLOIT_CHAINS`, `exploitChain`, `window.version`, `sessionStorage.payload_path`). |
| `assets/js/wobkot-bridge.js` | Host callbacks Wobkot's `ps4/impl.js` expects (`isPayloadElf`, `probeElfLoader`, `Loadpayloadlocal`, `getPayloadName`, `jailbreakSuccess`). |
| `assets/js/transport.js` | Manifest load, file fetch, localhost receiver health/upload/boot. |
| `assets/js/portal.js` | UI state machine: readiness, boot stages, log observation, file delivery, dry run, error recovery, engine/privacy. |
| `src/wobkot/` | Wobkot MIT modules vendored verbatim with `LICENSE.txt` and upstream `README.md`. |
| `config/manifest.json` | Target, handoff payload, receiver endpoint, boot files and hashes. |
| `config/manifest.demo.json` | Tiny fixtures for Playwright / desktop dry runs. |
| `payloads/` | Destination for the loader-built raw `.bin` handoff payload. |
| `files/` | Boot artifacts packaged for the static host. |
| `tests/` | Playwright tests, mock receiver, screenshots. |

## Boot sequence (PS4)

1. **Preflight:** parse `PlayStation 4 14.02` UA, require firmware 14.02 (target config), verify handoff payload exists (HEAD), install globals, set `sessionStorage.payload_path` and `exploitChain = WOBKOT_AFTERGLOW (11)`.
2. **Jailbreak:** load `assets/js/wobkot-bridge.js` then `src/wobkot/main.js`. Wobkot runs userland + kernel (Afterglow) and patches credentials.
3. **Loader handoff:** Wobkot's own `load_bin()` fetches `payload_path` and runs it on a pthread. Log line `Created bin thread` marks the loader running; the UI starts probing `127.0.0.1:9022/health`.
4. **Installer:** when the receiver is healthy, the page fetches each manifest file from this origin, verifies size (and SHA-256 when `crypto.subtle` exists), uploads it in chunks to the receiver, then calls `POST /boot`. Nothing is written to console storage by the browser.

**PS4-only stages:** kernel exploit (Wobkot Afterglow), `kexec`/patching, raw `.bin` pthread execution, receiver HTTP endpoints, and actual installer boot. Everything else — UI, preflight, globals, manifest/file fetch, chunked upload protocol, error recovery — is exercised in Chromium/Playwright.

## Integration point (single handoff seam)

`config/manifest.json → handoff` and `receiver` are the only wiring points to the loader task:

- **Payload:** `handoff.mode = "bin"` + `handoff.payloadPath` (raw `.bin`, executed by Wobkot `load_bin`). No nexHEN, no GoldHEN, no `elfldr` on the default route. For direct ELF handoff, set `handoff.mode = "elf"` and implement `OmaPS4.integration.sendElfPayload()` / `probeElfReceiver()` in `wobkot-bridge.js`; the portal deliberately does not ship the GPLv3 `elfldr.bin`.
- **File receiver:** `receiver.baseUrl`, `healthPath`, `uploadPath`, `bootPath`, `chunkSizeBytes`. Default protocol is `omaps4-http/1`:
  - `GET /health` → 2xx JSON `{ "ok": true, ... }` with CORS `Access-Control-Allow-Origin: *`.
  - `POST /upload?path=<target>&offset=<n>&total=<bytes>&sha256=<hex>&id=<id>&filename=<name>` with raw chunk bytes as `Content-Type: text/plain` (simple CORS request); 2xx JSON `{ "ok": true, "offset": <n+len> }`.
  - `POST /boot` (empty or JSON text body) → 2xx starts the installer.
  To match the loader's final `/tmp/omaps4-v2/loader/DESIGN.md`, change `transport.js` only; UI and Wobkot path stay untouched.

## Privacy and escape

- No analytics, accounts, cookies or telemetry. The only requests are: this static site (manifest + files), and after Boot the localhost receiver.
- **Privacy** opens a plain-English modal. **Engine** opens a drawer with the raw Wobkot log, UA, payload path, chain and receiver state. **Back** minimizes the overlay during an active boot (a "Boot running — view" button returns); after error/completion it closes. Error state offers Reload, Show engine, and Back.

## Dry-run procedure

1. `python3 -m http.server 8080 --directory /tmp/omaps4-v2/portal`
2. Start the mock receiver: `python3 tests/mock_receiver.py --port 9022 --root /tmp/omaps4-received`.
3. Desktop: open `http://127.0.0.1:8080/?manifest=config/manifest.demo.json`, click **Preview boot flow** — watch stages, chunked upload, and `/boot`; verify files in `/tmp/omaps4-received`.
4. PS4 UA: Playwright test sends the PS4 14.02 UA, clicks Boot, confirms preflight globals and that Wobkot starts (desktop Chromium fails at the kernel stage, and the portal shows its recoverable error state).
5. Real console (PS4 only): package `payloads/omaps4-handoff.bin` from the loader task, serve the portal over HTTPS or local static server, open on the PS4 browser, click **Boot OmaPS4**. Verify jailbreak → loader → installer stages, file hashes on the receiver side, and the installer boot. Keep a recovery path (console power cycle; no nexHEN/GoldHEN is started by this portal).


## Loader alignment update (2026-12-14, after loader DESIGN.md)

- **Confirmed protocol:** receiver `http://127.0.0.1:9022`, `GET /health`, `POST /upload` (raw `text/plain`, 1 MiB chunks, `.part` + atomic rename), `POST /boot` → `{"ok":true,"action":"return-to-wobkot","next":"payloads/linux-2048mb-14.02.bin"}`; CORS `*`.
- **Second-stage Linux loader:** after `/boot`, the receiver exits (~350 ms); Wobkot joins it and calls global `jailbreakSuccess()`. `assets/js/wobkot-bridge.js` forwards that to `portal.js → bootAioLoader()`, which calls Wobkot's global `load_bin(manifest.loader.path)` with `payloads/linux-2048mb-14.02.bin` (538,048 B, `f34b8269…0cdb`, third-party AIO raw loader). `sessionStorage.payload_path` stays the receiver; the loader path is passed as an argument and is verified by preflight HEAD. UI shows "Booting Linux…" and waits for the receiver to return.
- **Kernel profiles:** `manifest.profiles` + profile switch in the file section. Default **First install** sends `files/bzImage-ufswrite` (UFS-write, `3411141c…e0e3`) to `/data/linux/boot/bzImage`; **Already installed** sends `files/bzImage-hardened` (`dbcaf45d…56e8`). Both profiles send `files/initramfs-omaps4.cpio.gz` (`a0080389…076a`) and `files/bootargs.txt` (`ad2e99ab…e3ce`) from the boot task's `dist/`.
- **Rootfs seam:** `manifest.rootfs` + external `files[]` row: `omarchy-ps4-rootfs.tar.xz` (793,080,268 B) → `/user/home/omarchy-ps4-rootfs.tar.xz`, marked "External release", not fetched from Pages. The installer/release asset acquires it; the receiver allowlist accepts it if a source is added.
- **Direct-write fallback (Fallback A):** if `/health` fails while Wobkot is running (e.g. HTTPS → HTTP loopback blocked), the portal fetches the active files same-origin, verifies SHA-256, and writes them with `fn.open(path, 0x601, 0644)` / `fn.write(fd, addr, len)` / `fn.close` (1 MiB chunks, handling partial writes), relying on the receiver's startup `mkdir -p` and 20 s no-contact idle timeout. When the receiver exits, `jailbreakSuccess()` starts the Linux loader; if the receiver returned before direct write started, the fallback runs after return and then starts the loader. Fallback B is serving the portal over plain HTTP.
- **Tests:** `tests/test_portal.py` 32/32 passed; screenshots in `tests/screenshots/`; mock receiver `tests/mock_receiver.py`. PS4-only stages and dry-run sequence are in README.md.


## Design guard notes (waivers, documented)

`girnar-design check .` reports P0 heuristics that are intentional for this PS4 surface:
- `100vh` fallbacks immediately followed by `100dvh` overrides: PS4 14.02 WebKit needs the `vh` fallback; `dvh` is progressive.
- `scaleX(0)` on progress fills: these are progress meters, not entry transforms; `transform-origin: left` with `scaleX(0..1)` avoids layout-property animation.
- Amber glow on the single primary CTA and the brand background grid: intentional OmaPS4 identity from the brand board, not AI-purple/glow spam.
- 11–11.5 px metadata labels: desktop/console metadata only; primary body, controls and status copy are ≥12.5 px (mobile body ≥15.5 px, labels ≥12 px).
- Link-hover contrast heuristic: the flagged `#ffe1a6` hover is for links on dark surfaces; anchors are never placed on amber buttons.


## Rootfs-first update (task-7, 2026-12-14)

This section supersedes the earlier rootfs “external seam” note: the portal now downloads the rootfs image itself, first, from the public mirror.

- **Delivery order (First install — default):** rootfs mirror parts → kernel → initramfs → bootargs → `/boot`. The transport walks `transferableFiles()` in manifest/profile order and only calls `/boot` after every file completes. **Already installed** profile: `kernel-normal → initramfs → bootargs → /boot`; rootfs is not listed, fetched, or shown.
- **Mirror:** `omarchy-ps4-rootfs.tar.xz` = 793,080,268 B, SHA-256 `1d8d7ed2…d7199`, 12 raw parts (11 × 67,108,864 B + 54,882,764 B) at `https://raw.githubusercontent.com/girnarholdings/OmaPS4-mirror/main/rootfs/omarchy-ps4-rootfs.tar.xz.part-00..11`. Part sizes/offsets/SHA-256/URLs are pinned in `config/manifest.json` (`files[0]` + `rootfs`) and `docs/rootfs-parts.json`; `docs/rootfs-mirror-MANIFEST.json` is the mirror manifest snapshot. Local mirror `/tmp/OmaPS4-mirror/rootfs` was hash-verified against all 12 parts; public raw URLs were still 404 while the repo was being pushed (`tools/check_mirror.py` checks HEAD / `--verify` downloads and hashes / `--local` checks a local mirror).
- **Multi-part transport (`assets/js/transport.js`):** `fileParts()` normalises parts; `fetchPartBytes()` fetches one part at a time (XHR arraybuffer, 600 s timeout, CORS); `deliverMultipart()` checks part offset contiguity, part size, and part SHA-256 (via `crypto.subtle` when available), then streams the part in 1 MiB chunks at global offsets. Only **one 4 MiB part** is in memory at once; the full 575 MB is never buffered. The whole-image SHA-256 is sent with every `/upload` chunk; the receiver verifies it over `.part` on the final chunk and atomically renames only on match. Result marks `hashVerified: "parts+receiver"` (or `"receiver"` if browser hashing unavailable). `summary.rootfs` records the result.
- **UI:** dedicated **Root filesystem image** panel in the boot overlay (`#rootfs-panel`): big percentage, part badge (`Fetching part 3/12` → `Sending part 5/12`), bytes/offset note, and a green **Image ready** state with `N/N part hashes verified; whole-image SHA-256 verified by the loader before rename`. Home/file row status becomes `Image ready`; delivery list lists rootfs first; titles move through “Delivering root filesystem first” → “Image ready — sending boot files” → “Starting installer”.
- **Failure/retry:** any rootfs part error produces “Root filesystem image failed” (part N/M), marks the rootfs panel Failed, and **never calls `/boot`**; **Retry file handoff** re-sends from offset 0 without re-running Wobkot (loader still running).
- **Direct-write fallback:** streams rootfs parts one at a time through Wobkot `fn.open/write/close` (fd kept open across parts, 1 MiB writes, part SHA-256 checked before writing, one 4 MiB part in memory); writes boot files after; waits for receiver idle exit then starts the Linux loader. Untested on PS4 for 575 MB.
- **Tests:** `tests/test_portal.py` expanded to **66/66 passing**: static manifest/part/mirror checks; demo 3-part fixture (4 KiB + 4 KiB + 1 KiB); rootfs chunks first at offsets 0/4096/8192; rootfs done before first `bzImage`; `/boot` snapshot only after all 9 uploads; disk whole-file SHA; UI **Image ready**; abort part-01 → no `/boot`, retry → rootfs first again, `/boot` once, hash match; normal profile skips rootfs; PS4 UA + dry run still pass. Screenshots include `rootfs-failed.png` and `preview-retry-complete.png`.
- **Known console-only risk:** 12 × 4 MiB from raw.githubusercontent.com over the PS4 network before the first boot file is a long download (now 4 MiB per part, so far less browser memory); CORS and availability on PS4 WebKit are still unverified; browser part hashing may be unavailable on old WebKit (receiver whole-hash check remains).


## v3 update — one-click Wobkot, /state image check, icons (task-10, 2026-12-15)

Supersedes the v2 profile/rootfs notes above where they conflict.

- **No dual-boot / no menu:** manifest `profiles`, the profile switch, `?profile=` and all profile UI/JS are removed. Single auto flow: click → Wobkot Afterglow → receiver `/state` → conditional rootfs → known-good boot files → `/boot` → auto `load_bin(AIO)`.
- **Image check:** receiver v0.3 `GET /state` on 127.0.0.1:9022 (same CORS) reports `image` (path, exists, size, ext4, label, valid, state), `rootfs` (exists, size, expectedSize, sizeMatches, verified, sha256, complete), `boot`, `files`, `partials`, `installNeeded`, `rootfsNeeded`, `bootFilesReady`. `transport.getState/normalizeStateResult` consumes it; `portal.applyImageDecision` decides.
- **Policy:** `imageCheck.policy` (manifest) or `?policy=` override: `auto` (default; image.valid → skip rootfs, else rootfs first), `rootfs-first` (deploy/upgrade: rootfs first even when image valid, unless rootfs archive verified/complete), `skip-rootfs`. `/state` unavailable/404 → rootfs-first safe fallback. A `rootfs` part failure never calls `/boot`; Retry re-sends rootfs first.
- **Known-good boot set:** `files/bzImage` c820e78e (17,445,888 B), `files/initramfs.cpio.gz` cd2711f7 (12,507,801 B), `files/bootargs.txt` a70febc9 (286 B) from /tmp/omaps4-rollback-kit. Failed Stage B/C files (3411141c/dbcaf45d/a0080389) are not shipped.
- **Old rootfs vs latest Head:** mirror + installed image are old Nov-29 (Quickshell/Python; no rs/shell). `/state` cannot inspect ext4 contents; `auto` will skip the old mirror and boot the old image. `rootfs-first` is the deploy seam, but boot/init must reinstall/overwrite a valid image for it to update the OS (flagged to lead/boot). Portal does not recreate the OS shell.
- **Receiver v0.3:** `payloads/omaps4-handoff.bin` 11,608 B, sha256 `15bc6ef7…f08d`; writes `/user/home/omarchy-ps4-rootfs.tar.xz.omaps4` marker after whole-file SHA-256 + atomic rename; backward-compatible `/health` v0.2, `/upload`, `/boot`.
- **Wobkot optimization:** Afterglow-only vendored subset (lapse.js/thread.js/worker.js omitted), `rel="preload"` for all Wobkot/bridge modules, incremental MutationObserver log consumption with line buffering and throttled engine-meta rebuilds, single auto flow. Wobkot stays MIT with LICENSE/README.
- **Branding/icons:** canonical v3 OmaPS4 icons copied to `assets/brand/icons/`; `site.webmanifest` (192/512/maskable/SVG); inline OmaPS4 icon sprite used across nav, CTA, checklist, 3-step flow, boot steps and image/rootfs panels; no old G mark, no dual-boot UI.
- **Direct-write fallback:** probes `/user/home/omarchy-ps4.img` via Wobkot `fn.open/fn.read` ext4 magic (0x53EF at 1080) to decide rootfs-needed; streams rootfs parts one at a time when needed.
- **Tests:** `tests/test_portal.py` 67/67 (see README): image present skip, missing rootfs-first, unformatted rootfs-first, policy=rootfs-first deploy, rootfs part failure/retry, /state unavailable fallback, rootfs complete, verified sidecar new-size skip, production pins, PS4 UA real/dryrun, responsive/a11y.


## v3.1 update — freshness gate + boot task-12 set (2026-12-15)

- **Boot files:** `files/initramfs.cpio.gz` 7b9c56e1 (12,836,900 B) and `files/bootargs.txt` 08ef65c7 (254 B) from boot task-12 (QEMU 43/43; sidecar-driven install/upgrade + OmaPS4 numeric UI; **credit-free OmaPS4 boot UI** — legacy `PS4 Multiboot` title and on-screen `Credits: blue0x1` removed, upstream attribution retained in source/NOTICE); kernel remains known-good c820e78e (17,445,888 B). Snapshot: `docs/boot-MANIFEST.sha256`.
- **Freshness gate (`localRootfsCurrent`):** a local rootfs archive counts as current only when `state.rootfs.verified === true && state.rootfs.sha256 === manifest.rootfs.sha256 && state.rootfs.size === manifest.rootfs.size`. Legacy size-only completeness (`verified=false`) is accepted only for `auto` with an invalid/missing image, when archive size == receiver `expectedSize` == manifest size. `rootfs-first` never accepts legacy or stale sidecars.
- **Decision matrix:** `rootfs-first` → rootfs needed unless current verified; stale old complete archive + sidecar => **Rootfs stale**, downloads new archive; `auto` → image.valid skips rootfs (per user requirement), image invalid => rootfs needed unless current verified/legacy-compatible; `/state` unavailable => rootfs needed. `skip-rootfs` never downloads.
- **UI:** badges **Deploy latest**, **Rootfs stale**, **Rootfs already here**, **Image found**, **Image missing**, **Image not valid**, **State unavailable**; rootfs row `Queued — stale rootfs`; tests verify receiver marker rewritten to new sha after upload.
- **Upgrade flow confirmed by boot task-12:** `.omaps4` sidecar format `<sha256>\n<size>\n`; init upgrades a valid image when sidecar matches delivered rootfs, records `/etc/omaps4-installed-rootfs`, idempotent on later boots. Portal `?policy=rootfs-first` + new manifest sha/size + freshness gate is the deploy path once release rebuilds/re-mirrors the latest-Head rootfs.
- **Tests:** `tests/test_portal.py` **72/72**: added rootfs-first stale-sidecar download, rootfs-first current-verified skip, auto stale-verified download, verified-current skip, legacy auto skip, boot task-12 pins.


## v3.2 update — rebuilt v3-2026-12-15.1 rootfs (144 parts) (2026-12-15)

Supersedes the v3/v3.1 rootfs numbers (old 793,080,268 B / 12 parts / `1d8d7ed2…`): current pins below.

- **Rootfs pins updated** from old Nov-29 12-part archive to release-built **v3-2026-12-15.1**: size **602,715,552 B**, SHA-256 `f41afaace13cdab8a21c9e4263e34b22141f73bcc9df6dbd34a2bf7f75ec1a5e`, **144 parts** (143 × 4,194,304 B + 2,930,080 B), offsets 0…599,785,472, URLs `…/rootfs/omarchy-ps4-rootfs.tar.xz.part-000..143`, release tag `rootfs-2026-12-15.1`, asset URL, version `v3-2026-12-15.1`, build `omaps4-v3-2026-12-15.1`, source `1ab36b7`, built `2026-12-15T13:08:45Z`. Updated `config/manifest.json` (`files[0]` + `rootfs` + top-level version metadata), `docs/rootfs-parts.json`, `docs/rootfs-mirror-MANIFEST.json`, `docs/release-manifest.json`, UI copy (144-part/575 MB), test pins.
- **Freshness gate unchanged and essential:** old console archive/sidecar is stale vs new manifest sha/size; `rootfs-first` downloads the 144-part v3 archive first, boot task-12 init upgrades the valid old image and records `/etc/omaps4-installed-rootfs`; after that verified sidecar matches → skip. `auto` with valid old image still skips until upgraded.
- **Optimized userspace baked in:** the v3-2026-12-15.1 archive is rebuilt from main `1ab36b7` with the btver2 asm patches (`girnar-shell` `fb6872f3…`, `girnar-input` `175e2eff…`, `girnar-status` `a203300b…`, `girnar-remote` clean `128f37ae…`, `girnar-tube` `9a50cae8…`, `girnar-warm-cache` `b9c475f5…`, `girnar-airplay-recv` `101ce30e…`). The stale asm candidate remote `c1b73aba` is not shipped; the live console was updated to clean `128f37ae` too. Previous release `rootfs-2026-12-15` (`cf5927…`, pre-asm) kept for rollback.
- **Mirror publish:** LIVE + verified. Remote main `3136ecb`, tag `rootfs-2026-12-15.1`; public raw.githubusercontent.com now serves new MANIFEST (v3-2026-12-15.1, 602,715,552 B, 144 parts, part-143 2,930,080 B). `tools/check_mirror.py` HEAD OK and `--verify` OK for all 144 raw parts (SHA-256 match); local `/tmp/OmaPS4-mirror/rootfs/` also verified.
- **Tests:** `tests/test_portal.py` **76/76** (144-part manifest/offset/size/hash/version pins, docs + local mirror MANIFEST match, freshness gate, file.io mirror button and credit-free boot pins all pass).

### Single-file file.io mirror (manual, not the boot path)

The hero has a secondary **Download image mirror** button pointing at the file.io / LimeWire
single-file upload of this exact v3 rootfs (`602,715,552` B, SHA-256 `f41afaac…678a0`, 3-day expiry,
keep the `#fragment`). It is a manual convenience mirror only: Boot still streams the 144 raw
`raw.githubusercontent.com` parts with tracked progress and then `/boot`. No file.io fetch, CORS
proxy, download interception or service worker is involved, so the installer path stays offline-
independent and testable.


## v3.3 update — low-level web path optimization (task-16, 2026-12-15)

Full audit, measurements and rejected options: `docs/WEB-PERF.md`.

- **Upload chunks: 1 MiB → 16 MiB** (`config/manifest.json → receiver.chunkSizeBytes = 16777216`).
  The receiver's accept loop polls with a 50 ms `nanosleep`, so every `/upload` has a ~51 ms
  floor; 606 requests (602 MB rootfs + boot files at 1 MiB) cost ~30 s of poll sleep alone.
  16 MiB chunks cut this to 40 requests while staying well inside the receiver's 64 MiB
  `MAX_BODY` and the one-4-MiB mirror-part memory invariant (peak ≈ 4 MiB part + 16 MiB
  Blob). Source rebuilds byte-identically to the pinned `omaps4-handoff.bin` (`15bc6ef7…`).
- **Zero-copy chunks + Blob XHR bodies** (`assets/js/transport.js`): `chunkView()` returns
  `bytes.subarray()` (no byte loop, no per-chunk allocation); `uploadBody()` wraps the view
  in a `Blob` so the browser/network process transfers it instead of the page main thread
  copying 16 MiB (`Uint8Array` XHR bodies produced ~80 ms long tasks at 4 MiB; Blob bodies
  produce none and run at the receiver's ~50 ms/request floor). Falls back to the raw view
  if `Blob` is unavailable.
- **Coalesced fetch progress** (`assets/js/portal.js`): `coalesceProgress()` keeps only the
  latest progress payload and repaints at most every 120 ms, cancelled on part/file
  transitions. Under a 50 MB/s mirror + 4x CPU throttle: `#rootfs-note` DOM mutations
  274 → 155 (-43%), long tasks 25 → 17.
- **Receiver final-chunk timeout**: `requestTimeoutMs` 45 s → 120 s to give the whole-file
  SHA-256 (the final chunk triggers it) headroom on PS4 CPU/disk.
- **Measured before/after (host, local mirror, real receiver source, 3 runs each)**:
  click → preview complete **35.03 s → 6.36 s** (~5.5x, −82%), `/upload` requests
  **606 → 40**, part/whole SHA-256 disk match, tests **76/76**.
- **No WebAssembly shipped**: Sony PS4 Web Content Guidelines v11.00 list Web Assembly as
  unavailable (PS4 browser is Safari 15.4-era WebKit with JIT disabled); on desktop a
  clang-built WASM SHA-256 (322 MB/s) loses to WebCrypto (~1.4–2.3 GB/s) and only ties JIT
  JS (296 MB/s); no-JIT JS is 2.2 MB/s (~274 s for 602 MB). The existing WebCrypto fast
  path is kept; on non-secure contexts the receiver's whole-image SHA-256 remains the check.
- **Not changed**: receiver payload, boot files, manifest SHA/size pins, Wobkot vendored
  modules, boot flow, UI. Test only gains `OMAPS4_PORTAL_DIR` override (default unchanged).


## v3.4 landing redesign — compact speed / remote / casting (2026-12-15)

**Surface Mode:** Persuade/Experience with an embedded Operate action (Boot OmaPS4).
**User + job:** PS4 owner on a couch or desktop wants to see why OmaPS4 is fast, what the phone remote and AirPlay casting do, and start the one-click boot.
**First-read object:** the headline “The PS4, rebuilt for the couch.” beside the live Home-on-TV + paired-phone visual; **Boot OmaPS4** is the dominant action.
**Primary action:** Boot OmaPS4 (second: Handoff details; mirror download stays manual).
**Stack & runtime choice:** existing static HTML/CSS/vanilla JS; no framework, no new fetch path. Three WebP screenshots total ~57 KB (Home 19 KB, remote 15 KB, AirPlay 23 KB), lazy-loaded except the hero TV.
**Density & layout model:** compact editorial + asymmetric bento: hero → preflight strip → speed band (one dominant 126 GB/s cell + four cells) → AirPlay/remote bento cards → four-item couch strip → three-move flow → file handoff. No equal-weight KPI grid, no decorative eyebrow, no purple/AI glow.
**Responsive priority:** 1440×900 shows hero + preflight + speed + feature row above the fold; 390×844 stacks hero visual, checks (1 col), speed, cards, and keeps 0 px horizontal overflow and ≥44 px controls.
**Forbidden defaults:** framework bloat, decorative kickers/eyebrows, mystery bars, auto-playing video, 1 MiB chunks.
**Finish evidence:** `tests/test_portal.py` **76/76** including showcase text and image-load checks; screenshots `home-desktop.png`, `home-production.png`, `home-mobile.png`; live at `/OmaPS4/portal/`.

