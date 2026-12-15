/* OmaPS4 portal — preflight
 * MIT License — Copyright (c) 2026 OmaPS4 contributors.
 *
 * Detects the PS4 browser/firmware and installs the globals Wobkot (MIT)
 * expects before its main.js is loaded: storage, EXPLOIT_CHAINS, exploitChain,
 * window.version and sessionStorage.payload_path.
 */
(function (global) {
  'use strict';

  var Oma = global.OmaPS4 = global.OmaPS4 || {};

  var CHAINS = {
    WOBKOT_LAPSE: 10,
    WOBKOT_AFTERGLOW: 11
  };

  function parseUserAgent(ua) {
    ua = String(ua || '');
    var out = {
      raw: ua,
      isPS4: false,
      isPS5: false,
      platform: 'Desktop',
      firmware: null,
      major: null,
      minor: null
    };

    if (/PlayStation\s+5/i.test(ua)) {
      out.isPS5 = true;
      out.platform = 'PlayStation 5';
    }

    var m = /PlayStation\s+4(?:[/ ](\d+)(?:\.(\d+))?)?/i.exec(ua);
    if (m) {
      out.isPS4 = true;
      out.platform = 'PlayStation 4';
      if (m[1]) {
        out.major = parseInt(m[1], 10);
      }
      if (m[2] !== undefined) {
        out.minor = m[2];
        out.firmware = m[1] + '.' + m[2];
      } else {
        var fw = /PlayStation 4\/([0-9]+\.[0-9]+)/i.exec(ua);
        if (fw) {
          out.firmware = fw[1];
          out.major = parseInt(fw[1].split('.')[0], 10);
          out.minor = fw[1].split('.')[1];
        }
      }
    }

    if (!out.isPS4 && !out.isPS5) {
      if (/Android/i.test(ua)) out.platform = 'Android';
      else if (/iPhone|iPad|iPod/i.test(ua)) out.platform = 'iOS';
      else if (/Macintosh/i.test(ua)) out.platform = 'macOS';
      else if (/Windows/i.test(ua)) out.platform = 'Windows';
      else if (/Linux/i.test(ua)) out.platform = 'Linux';
    }

    return out;
  }

  function safeGet(store, key) {
    try { return store.getItem(key); } catch (e) { return null; }
  }

  function createStorage() {
    function make(store) {
      return {
        getString: function (key, fallback) {
          var v = safeGet(store, key);
          return (v === null || v === undefined || v === '') ? fallback : String(v);
        },
        getBoolean: function (key, fallback) {
          var v = safeGet(store, key);
          if (v === null || v === undefined || v === '') return fallback;
          if (v === 'true' || v === '1' || v === 1) return true;
          if (v === 'false' || v === '0' || v === 0) return false;
          return fallback;
        },
        getNumber: function (key, fallback) {
          var v = safeGet(store, key);
          if (v === null || v === undefined || v === '') return fallback;
          var n = Number(v);
          return isNaN(n) ? fallback : n;
        },
        set: function (key, value) {
          try {
            if (value === null || value === undefined) store.removeItem(key);
            else if (typeof value === 'object') store.setItem(key, JSON.stringify(value));
            else store.setItem(key, String(value));
            return true;
          } catch (e) { return false; }
        },
        remove: function (key) {
          try { store.removeItem(key); return true; } catch (e) { return false; }
        }
      };
    }

    var api = make(global.localStorage);
    api.session = make(global.sessionStorage);
    return api;
  }

  function installGlobals(manifest) {
    var target = (manifest && manifest.target) || {};
    var handoff = (manifest && manifest.handoff) || {};
    var storage = createStorage();
    var parsed = parseUserAgent(global.navigator && global.navigator.userAgent);

    var chainName = target.exploitChain || 'WOBKOT_AFTERGLOW';
    var chainId = typeof target.chainId === 'number' ? target.chainId : (CHAINS[chainName] || CHAINS.WOBKOT_AFTERGLOW);

    global.storage = storage;
    global.EXPLOIT_CHAINS = Object.assign(global.EXPLOIT_CHAINS || {}, CHAINS);
    global.exploitChain = chainId;

    storage.set('exploitChain', chainId);
    storage.set('jailbreakFlavor', 'wobkot');
    storage.set('ps4Fw', target.firmware || '14.02');

    // Wobkot's misc.js declares its own lexical `version`; a configurable
    // window.version property is shadowed cleanly by that declaration and gives
    // the host a preflight view of the same data.
    var ver = {
      console: 4,
      major: parsed.major || 14,
      minor: parsed.minor ? parseInt(parsed.minor, 16) : 2,
      firmware: parsed.firmware || target.firmware || '14.02',
      init: function () {
        var p = parseUserAgent(global.navigator && global.navigator.userAgent);
        this.console = 4;
        if (p.major) this.major = p.major;
        if (p.minor) this.minor = parseInt(p.minor, 16);
        if (p.firmware) this.firmware = p.firmware;
      },
      toString: function () { return this.firmware; }
    };
    global.version = ver;

    var payloadPath = handoff.payloadPath || '';
    storage.session.set('payload_path', payloadPath);
    try { global.sessionStorage.setItem('payload_path', payloadPath); } catch (e) {}

    return {
      storage: storage,
      chainId: chainId,
      chainName: chainName,
      version: ver,
      payloadPath: payloadPath,
      userAgent: parsed.raw
    };
  }

  // GET (not HEAD) so the measured size is the decoded file length. GitHub
  // Pages serves `.bin` payloads with gzip, where HEAD's Content-Length is the
  // compressed wire size (e.g. 7.2 KB for an 11.3 KB payload) and would falsely
  // fail the manifest size gate on the live site. The browser decompresses a
  // GET, so arrayBuffer().byteLength is the true file size.
  function sizeRequest(url, timeoutMs) {
    return new Promise(function (resolve) {
      var xhr;
      try { xhr = new XMLHttpRequest(); } catch (e) {
        resolve({ ok: false, status: 0, error: 'xhr-unavailable' });
        return;
      }
      var done = false;
      function finish(result) {
        if (done) return;
        done = true;
        resolve(result);
      }
      try {
        xhr.open('GET', url, true);
        xhr.responseType = 'arraybuffer';
        xhr.timeout = timeoutMs || 8000;
        xhr.onload = function () {
          var len = null;
          try { len = xhr.response ? xhr.response.byteLength : null; } catch (e) {}
          finish({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, size: len });
        };
        xhr.onerror = function () { finish({ ok: false, status: 0, error: 'network' }); };
        xhr.ontimeout = function () { finish({ ok: false, status: 0, error: 'timeout' }); };
        xhr.onabort = function () { finish({ ok: false, status: 0, error: 'aborted' }); };
        xhr.send();
      } catch (e) {
        finish({ ok: false, status: 0, error: String(e && e.message || e) });
      }
    });
  }

  function verifyAsset(path, expectedSize, timeoutMs) {
    if (!path) {
      return Promise.resolve({ ok: false, status: 0, reason: 'missing-path' });
    }
    return sizeRequest(path, timeoutMs || 8000).then(function (res) {
      if (!res.ok) {
        res.reason = res.status === 404 ? 'missing' : (res.error || 'http-' + res.status);
        return res;
      }
      if (expectedSize !== null && expectedSize !== undefined && res.size !== null && res.size !== expectedSize) {
        return { ok: false, status: res.status, size: res.size, reason: 'size-mismatch' };
      }
      return res;
    });
  }

  function verifyPayload(manifest) {
    var handoff = (manifest && manifest.handoff) || {};
    return verifyAsset(handoff.payloadPath, handoff.size, 8000);
  }

  Oma.preflight = {
    CHAINS: CHAINS,
    parseUserAgent: parseUserAgent,
    installGlobals: installGlobals,
    verifyPayload: verifyPayload,
    verifyAsset: verifyAsset,
    createStorage: createStorage
  };
})(window);
