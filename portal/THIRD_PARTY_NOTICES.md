# OmaPS4 v3 Portal — Third-Party Notices

OmaPS4-authored portal code/tests/docs are **MIT** (see LICENSE). Third-party components keep
their own licenses and are **not** relicensed as MIT. Repository-level notices:
`../THIRD_PARTY_NOTICES.html` / `../THIRD_PARTY_NOTICES.md`.

## Vendored code and assets

| Component | Location | Upstream | License | Notes |
| --- | --- | --- | --- | --- |
| **Wobkot** | `src/wobkot/` (Afterglow-only subset) | [ufm42/wobkot](https://github.com/ufm42/wobkot) | **MIT** | `LICENSE.txt`, Copyright (c) 2026 ufm42; upstream README kept. Vendored files are unmodified; unused Lapse-chain modules (lapse.js/thread.js/worker.js) are omitted to shrink the shipped portal. |
| **OmaPS4 brand + icons** | `assets/brand/`, `assets/brand/icons/` | OmaPS4 project (v3 canonical set) | **MIT** (project assets) | Pixel-OMA mark (green #E0F1CA→#A9CE79→#4E7030), amber #F5B544; 16–1024 px PNGs, maskable, .ico, SVG. PlayStation/PS4 are Sony trademarks. |
| **Barlow** | `assets/fonts/barlow-*.woff2` | [jpt/barlow](https://github.com/jpt/barlow) | **SIL OFL 1.1** | `assets/fonts/OFL-Barlow.txt`. |
| **WebKitty** | not vendored | [ArabPixel/WebKitty](https://github.com/ArabPixel/WebKitty) at `4d707c6` | **AGPL-3.0-or-later** | Reference only. No WebKitty HTML/CSS/JS or HEN/elfldr binaries are shipped. License text kept at `docs/WebKitty-AGPL-3.0.txt` for reference. |

## Boot artifacts and payloads

| File | Role | Provenance | License | SHA-256 / size |
| --- | --- | --- | --- | --- |
| `files/bzImage` | Known-good kernel (`/data/linux/boot/bzImage`) | /tmp/omaps4-rollback-kit (old known-good console kernel) | **GPL-2.0** (Linux, third-party) | c820e78e…e2e8 / 17,445,888 B |
| `files/initramfs.cpio.gz` | OmaPS4 installer/upgrade initramfs (boot task-12 + credit-free OmaPS4 boot UI, QEMU 43/43) | `boot/dist/initramfs-omaps4.cpio.gz` | GPL-2.0 runtime components + OmaPS4 MIT additions (ps4-multiboot lineage) | 7b9c56e1…c2c6 / 12,836,900 B |
| `files/bootargs.txt` | OmaPS4 bootargs (boot task-12) | `boot/dist/bootargs.txt` | OmaPS4 config | 08ef65c7…e7b8a / 254 B |
| `payloads/omaps4-handoff.bin` | Raw .bin receiver v0.3 | OmaPS4 loader task (`boot/loader/dist/`) | **MIT** (OmaPS4 loader) | 15bc6ef7…f08d / 11,608 B |
| `payloads/linux-2048mb-14.02.bin` | Second-stage Linux kexec loader | PS4 Multiboot v1.5.0-beta.10 raw .bin wrapping “PS4 Linux Payloads AIO” (WebKitty distribution; kexec blobs fail0verflow/ps4-kexec BSD-2) | Third-party binary: wrapper **GPL-2.0** (blue0x1/ps4-multiboot); AIO upstream license unconfirmed / AGPL-3.0-distributed; **not MIT** | f34b8269…0cdb / 538,048 B |
| rootfs mirror (not in this dir) | `/user/home/omarchy-ps4-rootfs.tar.xz` | **v3-2026-12-15.1** Omarchy/Arch archive (main `1ab36b7`, btver2 asm-optimized userspace + branding/icons; Quickshell/Qt6 removed): 602,715,552 B, sha `f41afaac…678a0`; 144 × 4 MiB raw chunks (last 2,930,080 B) at `girnarholdings/OmaPS4-mirror/rootfs/`; release tag `rootfs-2026-12-15.1` | Distro/package licenses (GPL/LGPL/MIT/etc.); mirroring does not relicense | Fetched first when /state says image missing/invalid or local archive/sidecar is stale vs manifest (or policy rootfs-first); use rootfs-first to upgrade an existing image |
| `rootfs.tar.xz.omaps4` marker | Receiver sidecar marker | OmaPS4 loader v0.3 | MIT | Written after whole-file SHA-256 + atomic rename |

Credits: **ufm42** (Wobkot, MIT), **blue0x1 / ps4-multiboot** (GPL-2.0 wrapper/initramfs lineage; upstream attribution retained in source/NOTICE, removed from the on-screen OmaPS4 boot UI in `7b9c56e1`),
**ArabPixel / WebKitty** (AIO loader distribution, AGPL-3.0), **fail0verflow / ps4-kexec** (BSD-2
kexec blobs), **PS4 Linux Payloads AIO** authors, **Scene-Collective / ps4-payload-sdk** lineage.
Full evidence: `/tmp/omaps4-v3/repo/boot/loader/{DESIGN.md,NOTICE.md,LICENSES/}`.

Boot set status: `bzImage` c820e78e is the known-good old kernel; `initramfs.cpio.gz` 7b9c56e1 and
`bootargs.txt` 08ef65c7 are boot task-12 (QEMU 43/43: sidecar-driven install/upgrade, numeric UI,
idempotent via /etc/omaps4-installed-rootfs). The failed Stage B/C set is intentionally not shipped.
The mirror/manifest rootfs is now the rebuilt **v3-2026-12-15.1** archive (btver2 asm-optimized Rust
userspace + branding/icons, 602,715,552 B, 144 parts, `f41afaac…`). Portal rootfs-first enforces a sha256/size freshness gate against the manifest
before reusing a local archive/sidecar. Public raw mirror verified live (main `2291e3e`, tag
`rootfs-2026-12-15.1`): `tools/check_mirror.py` HEAD + `--verify` passed for all 144 parts.

PlayStation, PS4 and DualShock are trademarks of Sony Interactive Entertainment Inc. OmaPS4 is an
independent community project, not affiliated with or endorsed by Sony.
