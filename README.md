# OmaPS4 artifact mirror

This public repository is the large-artifact mirror for **OmaPS4**.

The main OmaPS4 site and one-click boot portal live at:
https://girnarholdings.github.io/OmaPS4/

## Root filesystem archive

`rootfs/omarchy-ps4-rootfs.tar.xz` is the OmaPS4 v3.1 root filesystem (build `v3-2026-12-15.1`): the btver2 asm/PGO-ready Rust userspace (shell, input, status, remote, tube, warm-cache), OmaPS4 branding/icons, fixed greetd/input, and zram/system tuning. It is split into 9 parts (64 MiB each, last part 65,844,640 bytes) because the single archive is 602,715,552 bytes. The OmaPS4 portal streams these parts in order as the first stage of the one-click installer.

Reassemble manually:
```sh
cd rootfs
cat omarchy-ps4-rootfs.tar.xz.part-* > /tmp/omarchy-ps4-rootfs.tar.xz
sha256sum /tmp/omarchy-ps4-rootfs.tar.xz
# expected: f41afaace13cdab8a21c9e4263e34b22141f73bcc9df6dbd34a2bf7f75ec1a5e
```

`rootfs/MANIFEST.json` lists every part with offset, size and SHA-256, plus the version and build metadata (`v3-2026-12-15.1`).

The portal uses `https://raw.githubusercontent.com/girnarholdings/OmaPS4-mirror/main/rootfs/...` because GitHub Pages is too small for the archive and GitHub Release asset downloads do not send the CORS headers the browser streaming flow needs.

For a manual single-file download, use the [rootfs-2026-12-15.1 release](https://github.com/girnarholdings/OmaPS4-mirror/releases/tag/rootfs-2026-12-15.1) (the archive is attached there as well). The previous [rootfs-2026-12-15 release](https://github.com/girnarholdings/OmaPS4-mirror/releases/tag/rootfs-2026-12-15) (602,258,820 bytes, sha256 `cf5927662512128a643efaa0e2e537b5051d71cd7d0b609dcd5ebe14a6c678a0`) is kept for rollback.

## Version and upgrade note

- Current archive: **OmaPS4 v3.1, build `v3-2026-12-15.1`** (source `1ab36b7`). This is the latest OmaPS4 Head rootfs with the Rust shell (`girnar-shell-rs.service`), the asm/PGO-ready AMD Jaguar (`btver2`) optimized userspace, OmaPS4 icons and branding, fixed greetd/input, and zram/system tuning.
- Optimized binaries in this archive: `girnar-shell` `fb6872f3`, `girnar-input` `175e2eff`, `girnar-status` `a203300b`, `girnar-remote` `128f37ae`, `girnar-tube` `9a50cae8`, `girnar-warm-cache` `b9c475f5`, `girnar-airplay-recv` `101ce30e` (full SHA-256 in `rootfs/MANIFEST.json` and the release notes).
- The archive carries `/etc/omaps4-release` (`OMA_RELEASE=v3-2026-12-15.1`, `OMA_BUILD_ID=omaps4-v3-2026-12-15.1`, `OMA_GIT_COMMIT=1ab36b7`).
- Previous build `v3-2026-12-15` (`rootfs-2026-12-15` release, 602,258,820 bytes, `cf592766…) is retained for rollback; it carries the pre-asm userspace. The old Nov-29 image/rootfs has **no** `/etc/omaps4-release`; check that file (or have the portal deliver with the `rootfs-first` policy) to tell an upgraded v3 installation from the old image.
- Note on `girnar-remote`: the clean rebuild from `1ab36b7` is `128f37ae` (shipped here). The earlier asm candidate `c1b73aba` (carried by the current live console) predates the final `input-rs/src/core.rs` change and is stale.

## Credits and licenses

OmaPS4-authored code and artwork are MIT-licensed. The root filesystem is built from Arch Linux and Omarchy packages; those components retain their own licenses and copyrights. See `THIRD_PARTY_NOTICES.md` for the OmaPS4 license/credit table. The archive contains the corresponding package metadata and license files where upstream packages provide them.

This repository is an artifact mirror, not a copy of the OmaPS4 application source.

## OmaPS4 portal (no Actions needed)

The current OmaPS4 Wobkot one-click portal is served straight from this public repo by jsDelivr:

- https://cdn.jsdelivr.net/gh/girnarholdings/OmaPS4-mirror@main/portal/index.html

The portal itself is in `portal/` here; it is a static site (no build), and it reads the verified rootfs mirror from `rootfs/` in this same repo. No GitHub Actions workflow is used for the mirror or the portal.
