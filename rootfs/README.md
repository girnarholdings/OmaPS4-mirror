# Rootfs parts

- Archive: `omarchy-ps4-rootfs.tar.xz`
- Version: `v3-2026-12-15.2` (build `omaps4-v3-2026-12-15.2`, source `66cdfd7`)
- Size: 603,297,100 bytes
- SHA-256: `c34d75bd35ba427d2730fb6d099961dfacbc0b33e4a128bbaa0b2b185daff8d2`
- Parts: 144 × 4 MiB (last 3,511,628 bytes) in `rootfs/` on `main`; 4 MiB parts for low-memory PS4 browser streaming.
- Fully rebranded `omaps4-*` userspace (no internal girnar names), new OmaPS4 Shell Home (Spotlight), performance cpufreq rules, release marker `/etc/omaps4-release`.
- Rollback: `rootfs-2026-12-15.1` (602,715,552 B, `f41afaac…`) and earlier releases remain published.

Use `MANIFEST.json` for per-part offsets and hashes.
