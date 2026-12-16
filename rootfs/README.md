# Rootfs parts

- Archive: `omarchy-ps4-rootfs.tar.xz`
- Version: `v3-2026-12-15.3` (build `omaps4-v3-2026-12-15.3`, source `567384a`)
- Size: 603,391,756 bytes
- SHA-256: `380bd21f5a9a7247f675efc6fe122dfec2db32c0da224313349e8ffe8d7f0255`
- Parts: 144 × 4 MiB (last 3,471,596 bytes) in `rootfs/` on `main`.
- Fixes: fresh-install no longer auto-opens the debug terminal; foot prompt padded below the shell strip; boot report + micro-tune (sshd ordering, tmp.mount) included.
- Rollback: `rootfs-2026-12-15.2` (603,297,100 B, `c34d75bd…`) and earlier releases remain published.

Use `MANIFEST.json` for per-part offsets and hashes.
