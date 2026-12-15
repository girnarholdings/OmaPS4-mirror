# Handoff payloads (v3)

- `omaps4-handoff.bin`: 11,608 B, sha256 `15bc6ef76ba9f05ebc7689fd5b06dec7c21a8178757282dc44245f7efff3f08d` — MIT receiver v0.3 from the loader task (Wobkot load_bin). Exposes /health, /state (image + rootfs verified marker/sha256 + boot readiness), /upload, /boot on 127.0.0.1:9022.
- `linux-2048mb-14.02.bin`: 538,048 B, sha256 `f34b82691e6fa04f68af95e8be9d8b891109f054f0e85c1f8e7d579b6bcc0cdb` — third-party 14.02 AIO raw Linux loader started via global load_bin after jailbreakSuccess().

Both pinned in ../config/manifest.json; third-party license notes in ../THIRD_PARTY_NOTICES.md.
