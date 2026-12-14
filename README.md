# OmaPS4 artifact mirror

This public repository is the large-artifact mirror for **OmaPS4**.

The main OmaPS4 site and one-click boot portal live at:
https://girnarholdings.github.io/OmaPS4/

## Root filesystem archive

`rootfs/omarchy-ps4-rootfs.tar.xz` is split into 12 parts (64 MiB each, last part 54,882,764 bytes) because the single archive is 793,080,268 bytes. The OmaPS4 portal streams these parts in order as the first stage of the one-click installer.

Reassemble manually:
```sh
cd rootfs
cat omarchy-ps4-rootfs.tar.xz.part-* > /tmp/omarchy-ps4-rootfs.tar.xz
sha256sum /tmp/omarchy-ps4-rootfs.tar.xz
# expected: 1d8d7ed2b3d0ff84096f621d72796a2276bc73b2d586f71a529c7460d43d7199
```

`rootfs/MANIFEST.json` lists every part with offset, size and SHA-256.

The portal uses `https://raw.githubusercontent.com/girnarholdings/OmaPS4-mirror/main/rootfs/...` because GitHub Pages is too small for 793 MB and GitHub Release asset downloads do not send the CORS headers the browser streaming flow needs.

For a manual single-file download, use the [rootfs-2026-12-14 release](https://github.com/girnarholdings/OmaPS4-mirror/releases/tag/rootfs-2026-12-14) (the archive is attached there as well).

## Credits and licenses

OmaPS4-authored code and artwork are MIT-licensed. The root filesystem is built from Arch Linux and Omarchy packages; those components retain their own licenses and copyrights. See `THIRD_PARTY_NOTICES.md` for the OmaPS4 license/credit table. The archive contains the corresponding package metadata and license files where upstream packages provide them.

This repository is an artifact mirror, not a copy of the OmaPS4 application source.
