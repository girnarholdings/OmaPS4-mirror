# OmaPS4 artifact mirror

This public repository is the large-artifact mirror for **OmaPS4**.

The main OmaPS4 site and one-click boot portal live at:
https://girnarholdings.github.io/OmaPS4/

## Root filesystem archive

`rootfs/omarchy-ps4-rootfs.tar.xz` is the OmaPS4 v3 root filesystem (Rust shell, OmaPS4 branding/icons, fixed greetd/input, zram and system tuning). It is split into 9 parts (64 MiB each, last part 65,387,908 bytes) because the single archive is 602,258,820 bytes. The OmaPS4 portal streams these parts in order as the first stage of the one-click installer.

Reassemble manually:
```sh
cd rootfs
cat omarchy-ps4-rootfs.tar.xz.part-* > /tmp/omarchy-ps4-rootfs.tar.xz
sha256sum /tmp/omarchy-ps4-rootfs.tar.xz
# expected: cf5927662512128a643efaa0e2e537b5051d71cd7d0b609dcd5ebe14a6c678a0
```

`rootfs/MANIFEST.json` lists every part with offset, size and SHA-256, plus the version and build metadata (`v3-2026-12-15`).

The portal uses `https://raw.githubusercontent.com/girnarholdings/OmaPS4-mirror/main/rootfs/...` because GitHub Pages is too small for the archive and GitHub Release asset downloads do not send the CORS headers the browser streaming flow needs.

For a manual single-file download, use the [rootfs-2026-12-15 release](https://github.com/girnarholdings/OmaPS4-mirror/releases/tag/rootfs-2026-12-15) (the archive is attached there as well).

## Version and upgrade note

- Current archive: **OmaPS4 v3, build `v3-2026-12-15`** (source `cb7a370+v3-wt-65c66777`). This is the latest OmaPS4 Head build with the Rust shell (`girnar-shell-rs.service`), OmaPS4 icons and branding, fixed greetd/input, and zram/system tuning.
- The archive carries `/etc/omaps4-release` (`OMA_RELEASE=v3-2026-12-15`, `OMA_BUILD_ID=omaps4-v3-2026-12-15`, `OMA_GIT_COMMIT=cb7a370+v3-wt-65c66777`).
- The previous Nov-29 image/rootfs has **no** `/etc/omaps4-release`; check that file (or have the portal deliver with the `rootfs-first` policy) to tell an upgraded v3 installation from the old image.

## Credits and licenses

OmaPS4-authored code and artwork are MIT-licensed. The root filesystem is built from Arch Linux and Omarchy packages; those components retain their own licenses and copyrights. See `THIRD_PARTY_NOTICES.md` for the OmaPS4 license/credit table. The archive contains the corresponding package metadata and license files where upstream packages provide them.

This repository is an artifact mirror, not a copy of the OmaPS4 application source.

## OmaPS4 portal (no Actions needed)

The current OmaPS4 Wobkot one-click portal is served straight from this public repo by jsDelivr:

- https://cdn.jsdelivr.net/gh/girnarholdings/OmaPS4-mirror@main/portal/index.html

The portal itself is in `portal/` here; it is a static site (no build), and it reads the verified rootfs mirror from `rootfs/` in this same repo. No GitHub Actions workflow is used for the mirror or the portal.

