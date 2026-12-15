# Staged boot artifacts (v3; boot task-12 set)

Kernel is the known-good old c820e78e; initramfs/bootargs are boot task-12 (QEMU 43/43; sidecar-driven
install/upgrade). Failed Stage B/C set is not shipped. See ../THIRD_PARTY_NOTICES.md.

| File | Target on console | Source | SHA-256 / size |
| --- | --- | --- | --- |
| bzImage | /data/linux/boot/bzImage | /tmp/omaps4-rollback-kit (known-good old kernel, GPL-2.0) | c820e78ecf171c4a4c8740f2c5c0540b4b8024e183ffa3655560ecda922ee2e8 / 17,445,888 B |
| initramfs.cpio.gz | /data/linux/boot/initramfs.cpio.gz | /tmp/omaps4-v3/repo/boot/dist/initramfs-omaps4.cpio.gz (boot task-12 + credit-free OmaPS4 boot UI) | 7b9c56e158d2c2b57cd402984b8bdfd0bf29f7d2e9be8a380baae96d4e1c2c6c / 12,836,900 B |
| bootargs.txt | /data/linux/boot/bootargs.txt | /tmp/omaps4-v3/repo/boot/dist/bootargs.txt (boot task-12) | 08ef65c7751195ea0e410562ef5257ac563d51443bf720ea36c60021309e7b8a / 254 B |

The 602 MB rootfs archive (v3-2026-12-15.1, 144 × 4 MiB parts) is not staged here: the portal downloads it
only when receiver /state says the installed image is missing/invalid or the local archive/sidecar is stale
vs the manifest, from the public mirror.
