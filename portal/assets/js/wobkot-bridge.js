/* OmaPS4 portal — Wobkot bridge
 * MIT License — Copyright (c) 2026 OmaPS4 contributors.
 *
 * Wobkot's ps4/impl.js calls four host helpers from its load_payload() path
 * (isPayloadElf, probeElfLoader, Loadpayloadlocal, getPayloadName) and an
 * optional jailbreakSuccess() when kernel_main() finishes. This file supplies
 * only those seams so Wobkot stays vendored verbatim.
 *
 * Default handoff: raw .bin payload -> Wobkot's own load_bin() path.
 *   isPayloadElf() returns false, load_payload() calls load_bin(), which fetches
 *   sessionStorage.payload_path and runs it on a pthread.
 * ELF handoff is intentionally NOT wired to the GPLv3 elfldr.bin. Switching
 * manifest.handoff.mode to "elf" requires the loader task's own ELF receiver;
 * wire it in OmaPS4.integration below (see DESIGN.md).
 */
(function (global) {
  'use strict';

  var Oma = global.OmaPS4 = global.OmaPS4 || {};

  function basename(url) {
    var clean = String(url || '').split('?')[0].split('#')[0];
    var parts = clean.split('/');
    return parts[parts.length - 1] || 'payload.bin';
  }

  var integration = {
    handoff: function () {
      return (Oma.state && Oma.state.manifest && Oma.state.manifest.handoff) || {};
    },
    receiver: function () {
      return (Oma.state && Oma.state.manifest && Oma.state.manifest.receiver) || {};
    },
    isElfPath: function (path) {
      return /\.elf(?:$|[?#])/i.test(String(path || ''));
    },
    isElfPayload: function (path) {
      return this.handoff().mode === 'elf' && this.isElfPath(path);
    },
    elfReceiverWired: function () {
      // The portal does not ship elfldr. A future loader-provided ELF receiver
      // would be wired here and advertised by this flag.
      return false;
    },
    probeElfReceiver: function () {
      if (!this.elfReceiverWired()) return Promise.resolve(false);
      return Oma.transport.probeReceiver(this.receiver(), 2500).then(function (r) { return !!r.ok; });
    },
    sendElfPayload: function (path, name) {
      if (!this.elfReceiverWired()) {
        return Promise.reject(new Error('ELF handoff is not wired; use a raw .bin payload (handoff.mode = "bin").'));
      }
      // Future loader integration point: POST the ELF bytes to the receiver.
      return Promise.reject(new Error('ELF receiver adapter is not implemented in this build.'));
    }
  };
  Oma.integration = integration;

  global.isPayloadElf = function (payloadPath) {
    return integration.isElfPayload(payloadPath);
  };

  global.probeElfLoader = function () {
    return integration.probeElfReceiver();
  };

  global.Loadpayloadlocal = function (payloadPath, payloadName) {
    if (!integration.isElfPayload(payloadPath)) {
      throw new Error('ELF handoff is disabled; this portal uses the Wobkot raw .bin route.');
    }
    return integration.sendElfPayload(payloadPath, payloadName || basename(payloadPath), 'jailbreak');
  };

  global.getPayloadName = function (url) {
    return basename(url);
  };

  // Wobkot's kernel_main() calls this after its load_bin() payload (the
  // OmaPS4 file receiver) returns. The portal then starts the second-stage
  // Linux loader with the global load_bin() the portal hands back to Wobkot.
  global.jailbreakSuccess = function () {
    if (Oma.onJailbreakSuccess) Oma.onJailbreakSuccess();
  };
})(window);
