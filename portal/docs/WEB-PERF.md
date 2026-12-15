# OmaPS4 portal — low-level web performance audit (task-16, 2026-12-15)

Scope: the one-click path on the finalized v3 portal (`docs/portal`): 602,258,820 B rootfs
streamed as 9 mirror parts → browser SHA-256 → 1 MiB `/upload` chunks to the v0.3 receiver
on `127.0.0.1:9022` → boot files → `/boot`, plus image check (`GET /state`), Wobkot host
loading and UI rendering. No hosting/console changes; all figures are from a working copy.

Method: Playwright Chromium against a local copy of the real 9 mirror parts
(`/tmp/OmaPS4-mirror/rootfs`), the real host build of the receiver source, and a fresh
receiver root each run. The receiver source rebuilds byte-identically to the pinned
`payloads/omaps4-handoff.bin` (11,608 B, sha256 `15bc6ef7…f08d`), so the measured
`/upload` protocol is the shipped one (MAX_BODY 64 MiB, 50 ms accept-poll sleep, 64 KiB
pwrite blocks, whole-file SHA-256 on the final chunk). `docs/portal` tests: **74/74**.

## What the measurements showed

| Hot path | Finding | Change |
| --- | --- | --- |
| 602 MB chunk assembly | `copyChunk()` copied every byte through a JS loop and allocated a fresh 1 MiB `Uint8Array` per /upload (~632 M iterations, ~632 MB allocation churn). 46.5 ms per 64 MiB part on desktop; much worse on the no-JIT PS4 interpreter. | `chunkView()` returns `bytes.subarray(...)`; upload sends the view. Zero copy, zero per-chunk allocation. |
| XHR request body | `xhr.send(Uint8Array)` copied large bodies on the page main thread: 4 MiB = ~90–100 ms total with ~80 ms long tasks, 16 MiB = ~350 ms. | `uploadBody()` wraps the view in a `Blob`; the browser/network process transfers it. 4 MiB = ~50 ms, 16 MiB = ~52 ms, **no long tasks**. Falls back to the raw view if `Blob` is unavailable. |
| Receiver chunk count | Receiver `accept()` polls with a 50 ms `nanosleep`; a 1 MiB chunk takes ~51 ms even on loopback, so 606 uploads cost ~30 s of pure poll sleep. | Manifest `receiver.chunkSizeBytes` 1,048,576 → **16,777,216** (16 MiB; 1/4 of the receiver's 64 MiB MAX_BODY, ~1/4 of a 64 MiB mirror part). 606 → 40 `/upload` requests. `requestTimeoutMs` 45 s → 120 s so the final 16 MiB chunk has headroom for the receiver's whole-file SHA-256 on slower PS4 storage/CPU. |
| Fetch progress UI | XHR `onprogress` could rewrite a dozen DOM nodes per tick; with 4x CPU throttling and a 50 MB/s mirror it produced 274 `#rootfs-note` DOM mutations and 25 long tasks. | `coalesceProgress()` keeps the latest payload and paints at most every 120 ms; cancelled on part/file transitions so stale fetch text never overwrites "Sending part". 274 → **155** mutations (-43%), long tasks 25 → 17. |
| SHA-256 | Browser part hashes use `crypto.subtle.digest` on the full part buffer (no copy when offset 0/full). On a non-secure context (plain HTTP) `crypto.subtle` is absent and part hashes are skipped; the receiver's whole-image SHA-256 still gates the atomic rename. | Unchanged semantics; receiver whole-image hash measures ~220 MB/s standalone on host (`-Oz`), i.e. ~1.8–3.0 s for 602 MB in end-to-end runs. |
| Page load / render | 125 KB unminified `portal.js` + 26 KB `transport.js`; preloads already warm Wobkot. Desktop DOMContentLoaded/load ~160 ms; 6x CPU-throttled ~640 ms. | No change; minification was not worth a build step or duplicate artifacts. |

## Before / after (same host, local mirror, real receiver source)

Baseline = unchanged `docs/portal` (1 MiB chunks, `copyChunk` byte loop, no Blob).
After = zero-copy view + Blob body + 120 ms progress coalescing + 16 MiB manifest chunk.

| Metric | Baseline (3 runs) | After (3 runs) |
| --- | ---: | ---: |
| Click → preview complete | 35.03 / 34.92 / 37.68 s (median **35.03 s**) | 6.36 / 6.63 / 6.33 s (median **6.36 s**) |
| `/upload` requests (632,541,819 B incl. boot files) | 606 | 40 |
| XHR upload time sum | 38.2–42.8 s | 3.90–4.09 s |
| Final-chunk receiver SHA-256 (included in upload max) | 1.81–1.83 s | 1.78–1.85 s |
| Long tasks (rootfs delivery) | 9–13 (0.70–1.10 s) | 9 (0.63–0.69 s) |
| Progress events / rootfs-note mutations | ~633 / ~616 | 67–68 / 68 |
| Disk whole-image SHA-256 match | yes | yes |

**35.03 s → 6.36 s on the host (~5.5x faster, −82% wall time)**, with identical bytes and
hashes on disk. The remaining local time is dominated by fetching the 9 local parts
(~1.0 s), WebCrypto part hashing (~0.45 s), the receiver's final whole-image SHA-256
(~1.8–3.0 s) and the 1.3 s preview stage simulation; on the console, the 602 MB public-mirror
download will still dominate wall-clock time.

### Chunk-size sweep (final code, warm host)

| `chunkSizeBytes` | Requests | Click → complete | Notes |
| ---: | ---: | ---: | --- |
| 4 MiB | 154 | 12.26 s | |
| 8 MiB | 78 | 8.02 s | |
| **16 MiB** | **40** | **6.36 s** | chosen: safe memory/retry cost on PS4 |
| 32 MiB | 21 | 5.28 s | ~1.1 s faster, +16 MiB peak and 2x retry cost |

The PS4 guidelines (v11.00, 2023) explicitly note the browser has "less available memory
than typical desktop browsers", so the portal keeps the one-64-MiB-part invariant and adds
only one 16 MiB Blob (peak ≈ 80 MiB of part + chunk) instead of 32/64 MiB chunks.

## WebAssembly vs JS vs WebCrypto

Measured on the 65,387,908 B part-08 (Node 24 / Chromium, plus pure-JS under
`--jitless` to approximate a no-JIT interpreter):

| SHA-256 implementation | Throughput | 602 MB projection |
| --- | ---: | ---: |
| WebCrypto `crypto.subtle.digest` (native) | ~2.3 GB/s (Node native) / ~1.4 GB/s (Chromium page, 632 MB in 0.45 s) | 0.26–0.45 s |
| WASM (clang `wasm32`, 1 MiB staging copy) | 322 MB/s | ~1.9 s |
| JS (V8 JIT, typed-array blocks) | 296 MB/s | ~2.0 s |
| JS under `--jitless` (no JIT) | 2.2 MB/s | **~274 s** |

**WASM is not shipped.** Sony's *Web Content Guidelines for PlayStation 4* (v11.00, 2023)
list **Web Assembly** under features that "cannot currently be used" (the PS4 browser is
WebKit based on Safari 15.4 and its JIT is disabled; community notes confirm `WebAssembly`
constructors throw). On capable desktop Chromium, WASM does not beat the existing
WebCrypto path and only ties JIT JavaScript; on the target it cannot run at all. A pure-JS
fallback is likewise unusable on the no-JIT PS4 (~4.5 minutes for the rootfs) and would
add CPU/RSS for no security gain beyond the receiver's mandatory whole-image SHA-256. The
portal therefore keeps its feature-detected WebCrypto fast path (available over HTTPS /
modern browsers) and falls back to the receiver's whole-image check when `crypto.subtle`
is absent, exactly as before.

## Not changed / recommended follow-ups

- **Receiver-side (loader task, payload pinned):** the 50 ms accept-loop sleep is what
  made 1 MiB chunking cost ~30 s; a blocking/short-poll accept would remove the ceiling
  entirely. Incremental SHA-256 during `/upload` (instead of a final 602 MB re-read) would
  save another ~2–3 s host / more on PS4. Both require rebuilding `omaps4-handoff.bin`,
  so they are out of scope for this portal-only patch.
- **Parallel part prefetch** was considered and rejected: overlapping fetch/upload would
  double the in-memory part count (128 MiB) and race the 50 ms poll; the one-part memory
  invariant is safer on PS4.
- **Minification / worker offload** were rejected: page load is already ~160 ms desktop
  (~0.6 s at 6x CPU throttle), `crypto.subtle` is already off-main-thread, and PS4 has no
  WASM/JIT to justify a worker SHA-256.
- Dry-run/real Wobkot execution, receiver payload, boot files and manifest pins are
  unchanged. `tests/test_portal.py` remains **74/74**; the only test edit makes the portal
  directory overridable via `OMAPS4_PORTAL_DIR` (default unchanged) for isolated runs.
