# Third-Party Notices

OmaPS4-authored source code and documentation are licensed under the **MIT License**
(see [`LICENSE`](LICENSE)). This repository also contains, or the OmaPS4 boot chain
depends on, third-party components that keep their own licenses. **No GPL, AGPL or
other third-party code is relicensed as MIT.**

Scope: the MIT license in `LICENSE` applies to OmaPS4-authored material only. If you
redistribute this repository or a build made from it, you must also comply with the
licenses of the third-party components listed below.

---

## Vendored in this repository

| Component | Location | Upstream | License | Notes / evidence |
|:--|:--|:--|:--|:--|
| **OmaPS4 portal host (v2)** | `docs/portal/` (`index.html`, `assets/css/`, `assets/js/`, `config/`) | OmaPS4 | **MIT** | Portal host, preflight and boot screen are OmaPS4-authored. Portal-local notices are kept at `docs/portal/THIRD_PARTY_NOTICES.md`; the portal bundles MIT Wobkot and SIL OFL 1.1 Barlow fonts. |
| **Wobkot** | `docs/portal/src/wobkot/` | [ufm42/wobkot](https://github.com/ufm42/wobkot) | **MIT** | `LICENSE.txt`, Copyright (c) 2026 ufm42; upstream README kept. Wobkot came from the WebKitty tree but is MIT on its own; the legacy WebKitty pages are not part of the v2 portal. |
| **OmaPS4 portal boot artifacts** | `docs/portal/files/`, `docs/portal/payloads/` | OmaPS4 + upstream | **Mixed — not MIT as a bundle** | `omaps4-handoff.bin` (OmaPS4 loader, MIT), `bootargs.txt` (OmaPS4 config); `bzImage-ufswrite`, `bzImage-hardened` (Linux kernel, GPL-2.0-only); `initramfs-omaps4.cpio.gz` (OmaPS4 MIT additions + GPL-2.0 runtime: BusyBox, e2fsprogs, cryptsetup); `linux-2048mb-14.02.bin` (ps4-multiboot GPL-2.0 wrapper around PS4 Linux Payloads AIO; not MIT). Exact provenance and SHA-256: `docs/portal/THIRD_PARTY_NOTICES.md`. |
| **Barlow** | `design/fonts-ttf/Barlow-*.ttf`, `docs/assets/fonts/barlow-*.woff2`, `docs/portal/assets/fonts/barlow-*.woff2` | [jpt/barlow](https://github.com/jpt/barlow) | **SIL OFL 1.1** | `docs/assets/fonts/OFL-Barlow.txt`; the v2 portal also keeps `assets/fonts/OFL-Barlow.txt`. |
| **JetBrains Mono** | `design/fonts-ttf/JetBrainsMono-*.ttf`, `docs/assets/fonts/jetbrains-mono-*.woff2` | [JetBrains](https://www.jetbrains.com/lp/mono/) | **SIL OFL 1.1** | `docs/assets/fonts/OFL-JetBrainsMono.txt`. |
| **BoltCast** | `rs/boltcast/` (git submodule) | [girnarholdings/boltcast](https://github.com/girnarholdings/boltcast) | **MIT** | Declared MIT-licensed in `README.md`; licensed by its upstream repository. |

## Legacy components — not shipped in the v2 portal

The earlier public tree vendored WebKitty and its payload/exploit assets under the legacy
portal's webkitty directory. The v2 portal is clean-room MIT (OmaPS4 host + Wobkot) and ships
none of that UI; the old directory is removed from the public tree and remains in git history.
Their licenses and credits are retained:

| Legacy component | Upstream | License | Notes |
|:--|:--|:--|:--|
| **WebKitty** | [ArabPixel/WebKitty](https://github.com/ArabPixel/WebKitty) at commit `4d707c6` | **AGPL-3.0-or-later** | Reference only; no WebKitty HTML/CSS/JS is shipped in v2. License text retained at `docs/portal/docs/WebKitty-AGPL-3.0.txt`. |
| **nexHEN** (build 76) | nexHEN upstream | **GPL-3.0** | Legacy console chain / old portal payload; not shipped in the v2 portal. |
| **GoldHEN** (2.4b18.x) | [GoldHEN/GoldHEN](https://github.com/GoldHEN/GoldHEN) | **GPL-3.0** | Legacy HEN/recovery payload; not shipped in the v2 portal. |
| **elfldr** | [ps4-payload-dev/elfldr](https://github.com/ps4-payload-dev/elfldr) | **GPL-3.0-or-later** | Per upstream source headers; not shipped in the v2 portal. |
| **psfree-lapse fonts** | Google / Red Hat (Arimo, Tinos, Cousine, Liberation) | **SIL OFL 1.1** | Were under the legacy WebKitty tree; not shipped in v2. |

## Boot chain and runtime components (external — not in this repository)

The public repository documents and installs these from upstream; they are not
vendored OmaPS4 code and are not covered by `LICENSE`.

| Component | Where it comes from | License | Notes |
|:--|:--|:--|:--|
| **ps4-multiboot** (kernel/initramfs build) | [blue0x1/ps4-multiboot](https://github.com/blue0x1/ps4-multiboot) releases | **GPL-2.0-only** | Upstream `LICENSE` is GPL-2.0. The legacy OmaPS4 boot init (`boot-init`) is a fork of the ps4-multiboot implementation; its header states `GPL-2.0-only` and copyright (C) 2026 Chokri Hammedi (blue0x1). It remains GPL-2.0-only and is **not** relicensed as MIT. The v2 clean-room boot/installer init is separate OmaPS4 MIT code and does not copy it. |
| **Linux kernel** (PS4 Strawberry build) | `ps4-multiboot` releases / upstream kernel | **GPL-2.0-only** | The kernel and its in-tree components retain their licenses; see the kernel source tree. |
| **PS4 Mesa / RADV** | `ps4-multiboot` releases (`ps4-mesa.tar.xz`) | **Mesa MIT-style license and third-party licenses** | External binary; see the Mesa source tree and its `LICENSES/` directory. |
| **Omarchy** | [omarchy.org](https://omarchy.org) | **MIT** | Design/stack upstream; Copyright (c) David Heinemeier Hansson. OmaPS4 is built on its ideas and Hyprland config conventions, not a vendored copy. |
| **Arch Linux packages** | Arch repositories | **Each package's own license** | Installed separately: e.g. Hyprland (BSD-3-Clause), RetroArch (GPL-3.0), RetroArch cores (each core's upstream license), mpv (GPL-2.0-or-later / LGPL-2.1+), yt-dlp (Unlicense), curl (curl license), PipeWire (MIT), WirePlumber (MIT), foot (MIT), Firefox (MPL-2.0), BlueZ (GPL-2.0), systemd (LGPL-2.1-or-later), Mesa (MIT-style + third-party). Package metadata on the console is authoritative. |
| **Tailscale** | External | **BSD-3-Clause** | Optional remote-access tool; installed separately. |
| **Runtime GPL/AGPL tools in the legacy chain** | `WebKitty` (AGPL-3.0-or-later) → `nexHEN` (GPL-3.0) → AIO Linux loader → `ps4-multiboot` initramfs (GPL-2.0-only) | **AGPL-3.0-or-later / GPL-3.0 / GPL-2.0-only** | The existing console chain is kept working during the v2 rebuild. It is not MIT, and the v2 clean-room portal/loader/boot/ui code does not copy it. |

## What is OmaPS4 MIT code

- Portal host, loader/receiver, boot and installer init scripts, framebuffer UI, docs
  site, brand assets, and OmaPS4-authored Rust services in this repository, except the
  third-party items listed above.
- The v2 clean-room rebuild (MIT portal with Wobkot, MIT loader/receiver, MIT boot and
  installer, MIT framebuffer UI) is OmaPS4-authored code under MIT. Wobkot stays MIT
  and keeps its `LICENSE.txt`; the old WebKitty, nexHEN, GoldHEN, elfldr and
  ps4-multiboot components are not relicensed and are not copied into it.

## Trademarks

PlayStation, PS4 and DualShock are trademarks of Sony Interactive Entertainment Inc.
OmaPS4 is an independent community project and is not affiliated with, sponsored by or
endorsed by Sony Interactive Entertainment. Omarchy, Arch Linux, Hyprland, RetroArch,
WebKitty, Wobkot and other names are trademarks or project names of their respective
owners.

## Reporting a notice gap

If you believe a third-party component is missing from this notice or mis-attributed,
open an issue on the repository before redistributing. Exact upstream license texts
are kept alongside vendored files wherever they were supplied by upstream.
