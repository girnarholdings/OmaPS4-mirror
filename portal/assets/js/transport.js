/* OmaPS4 portal — transport
 * MIT License — Copyright (c) 2026 OmaPS4 contributors.
 *
 * Loads the release manifest, fetches boot files from this static site and
 * streams them in chunks to the OmaPS4 loader receiver on localhost. Nothing
 * is persisted on the console by the browser.
 *
 * Receiver protocol (omaps4-http/1) — see DESIGN.md:
 *   GET  <baseUrl>/health                                      -> 2xx JSON
 *   POST <baseUrl>/upload?path=&offset=&total=&sha256=&id=&filename=  (raw bytes, text/plain)
 *   POST <baseUrl>/boot                                        (JSON text body)
 * The receiver must answer with CORS headers (Access-Control-Allow-Origin: *).
 */
(function (global) {
  'use strict';

  var Oma = global.OmaPS4 = global.OmaPS4 || {};

  function makeError(code, message, extra) {
    var err = new Error(message);
    err.code = code;
    if (extra) {
      for (var k in extra) {
        if (Object.prototype.hasOwnProperty.call(extra, k)) err[k] = extra[k];
      }
    }
    return err;
  }

  function resolveUrl(url) {
    try {
      return new URL(url, global.document ? global.document.baseURI : global.location.href).href;
    } catch (e) {
      return url;
    }
  }

  function joinUrl(base, path) {
    base = String(base || '').replace(/\/+$/, '');
    path = String(path || '');
    if (path.charAt(0) !== '/') path = '/' + path;
    return base + path;
  }

  function request(opts) {
    return new Promise(function (resolve, reject) {
      var xhr;
      try { xhr = new XMLHttpRequest(); } catch (e) {
        reject(makeError('xhr-unavailable', 'XMLHttpRequest is not available'));
        return;
      }
      var finished = false;
      function finish(fn, value) {
        if (finished) return;
        finished = true;
        fn(value);
      }

      try {
        xhr.open(opts.method || 'GET', opts.url, true);
        xhr.timeout = opts.timeout || 30000;
        if (opts.responseType) {
          try { xhr.responseType = opts.responseType; } catch (e) {}
        }
        if (opts.headers) {
          for (var name in opts.headers) {
            if (Object.prototype.hasOwnProperty.call(opts.headers, name)) {
              try { xhr.setRequestHeader(name, opts.headers[name]); } catch (e) {}
            }
          }
        }
        xhr.onload = function () {
          finish(resolve, {
            status: xhr.status,
            text: opts.responseType === 'arraybuffer' ? null : xhr.responseText,
            response: xhr.response
          });
        };
        xhr.onerror = function () {
          finish(reject, makeError('network', 'Could not reach ' + opts.url + ' (offline, wrong address, or CORS blocked)'));
        };
        xhr.ontimeout = function () {
          finish(reject, makeError('timeout', 'Timed out waiting for ' + opts.url));
        };
        xhr.onabort = function () {
          finish(reject, makeError('aborted', 'Request aborted'));
        };
        if (opts.onUploadProgress && xhr.upload) {
          xhr.upload.onprogress = opts.onUploadProgress;
        }
        if (opts.onDownloadProgress) {
          xhr.onprogress = opts.onDownloadProgress;
        }
        xhr.send(opts.body === undefined ? null : opts.body);
      } catch (e) {
        finish(reject, makeError('send', String(e && e.message || e)));
      }
    });
  }

  function parseJson(text) {
    if (!text) return null;
    try { return JSON.parse(text); } catch (e) { return null; }
  }

  function loadManifest(manifestUrl) {
    var url = resolveUrl(manifestUrl || 'config/manifest.json');
    return request({ method: 'GET', url: url, timeout: 15000, headers: { 'Accept': 'application/json' } })
      .then(function (res) {
        if (res.status < 200 || res.status >= 300) {
          throw makeError('manifest-http', 'Manifest request failed (HTTP ' + res.status + ')');
        }
        var manifest = parseJson(res.text);
        if (!manifest) throw makeError('manifest-json', 'Manifest is not valid JSON');
        if (manifest.schema !== 'omaps4-portal-manifest/1') {
          throw makeError('manifest-schema', 'Unsupported manifest schema: ' + manifest.schema);
        }
        if (!manifest.target || !manifest.files || !manifest.files.length) {
          throw makeError('manifest-shape', 'Manifest is missing target or files');
        }
        manifest._manifestUrl = url;
        return manifest;
      });
  }

  function fileUrl(file) {
    if (!file || !file.url) return '';
    return resolveUrl(file.url);
  }

  function probeReceiver(receiver, timeoutMs) {
    if (!receiver || !receiver.baseUrl) {
      return Promise.resolve({ ok: false, error: 'not-configured', message: 'No receiver configured' });
    }
    var url = joinUrl(receiver.baseUrl, receiver.healthPath || '/health');
    return request({ method: 'GET', url: url, timeout: timeoutMs || 2500 })
      .then(function (res) {
        if (res.status < 200 || res.status >= 300) {
          return { ok: false, status: res.status, error: 'http-' + res.status, url: url };
        }
        var info = parseJson(res.text);
        if (info && info.ok === false) {
          return { ok: false, status: res.status, info: info, error: 'unhealthy', url: url };
        }
        return { ok: true, status: res.status, info: info, url: url };
      })
      .catch(function (err) {
        return { ok: false, status: 0, error: err.code || 'unreachable', message: err.message, url: url };
      });
  }


  // GET /state — the receiver reports whether /user/home/omarchy-ps4.img is
  // already a valid installed image and whether the rootfs archive is present.
  // Unknown/unsupported state => callers keep rootfs-first (safe default).
  function normalizeStateResult(info, url) {
    info = info || {};
    var raw = info.image || {};
    var known = !!(info.image || info.rootfs || info.files);
    var exists = raw.exists === true;
    var size = Number(raw.size !== undefined ? raw.size : (raw.sizeBytes !== undefined ? raw.sizeBytes : 0));
    if (!isFinite(size) || size < 0) size = 0;
    var minBytes = Number(raw.minValidBytes || 1073741824);
    var ext4 = raw.ext4 === true;
    var valid;
    if (raw.valid !== undefined) valid = !!raw.valid;
    else valid = exists && (ext4 || size >= minBytes);
    var state = raw.state || (exists ? (valid ? 'installed' : (ext4 ? 'too_small' : 'unformatted')) : 'missing');
    var rf = info.rootfs || {};
    var rootfsComplete = rf.complete === true || rf.verified === true ||
      (rf.exists === true && rf.sizeMatches === true) ||
      (rf.exists === true && Number(rf.size || 0) > 0 && Number(rf.size || 0) >= Number(rf.expectedSize || 793080268));
    var rootfsNeeded = typeof info.rootfsNeeded === 'boolean' ? info.rootfsNeeded : (!valid && !rootfsComplete);
    var installNeeded = typeof info.installNeeded === 'boolean' ? info.installNeeded : !valid;
    return {
      ok: true,
      status: 200,
      url: url,
      info: info,
      source: 'state',
      image: {
        known: known,
        path: raw.path || '/user/home/omarchy-ps4.img',
        exists: exists,
        size: size,
        sizeBytes: size,
        ext4: ext4,
        label: raw.label || '',
        state: state,
        valid: valid,
        minValidBytes: minBytes
      },
      rootfs: {
        complete: rootfsComplete,
        verified: rf.verified === true,
        sha256: rf.sha256 || null,
        exists: rf.exists === true,
        size: Number(rf.size || 0),
        expectedSize: Number(rf.expectedSize || 0)
      },
      rootfsNeeded: rootfsNeeded,
      installNeeded: installNeeded,
      booted: info.booted === true
    };
  }

  function getState(receiver, timeoutMs) {
    var base = { ok: false, status: 0, source: 'unavailable', image: { known: false, exists: false, valid: false, state: 'unknown' }, rootfs: { complete: false }, rootfsNeeded: null };
    if (!receiver || !receiver.baseUrl) return Promise.resolve(base);
    var url = joinUrl(receiver.baseUrl, receiver.statePath || '/state');
    base.url = url;
    return request({ method: 'GET', url: url, timeout: timeoutMs || 4000 })
      .then(function (res) {
        if (res.status < 200 || res.status >= 300) {
          return Object.assign({}, base, { status: res.status, error: 'http-' + res.status });
        }
        var info = parseJson(res.text);
        if (!info || info.ok === false) {
          return Object.assign({}, base, { status: res.status, error: 'bad-state-json', info: info });
        }
        return normalizeStateResult(info, url);
      })
      .catch(function (err) {
        return Object.assign({}, base, { error: err.code || 'unreachable', message: err.message });
      });
  }

  function toHex(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i++) {
      var h = bytes[i].toString(16);
      out += h.length === 1 ? '0' + h : h;
    }
    return out;
  }

  function sha256Hex(bytes) {
    return new Promise(function (resolve) {
      var subtle = global.crypto && global.crypto.subtle;
      if (!subtle || !subtle.digest) { resolve(null); return; }
      try {
        var buf;
        if (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength) {
          buf = bytes.buffer;
        } else {
          var copy = new Uint8Array(bytes.length);
          copy.set(bytes);
          buf = copy.buffer;
        }
        subtle.digest('SHA-256', buf).then(function (digest) {
          resolve(toHex(new Uint8Array(digest)));
        }, function () { resolve(null); });
      } catch (e) { resolve(null); }
    });
  }

  // Fetch one URL as bytes. Used for single files and for each rootfs mirror
  // part. Only one part (64 MiB) is ever held in memory at a time; the full
  // 575 MB image is never buffered in the browser.
  function fetchUrlBytes(url, label, expectedSize, onProgress, timeoutMs) {
    return new Promise(function (resolve, reject) {
      if (!url) { reject(makeError('file-url', 'No URL for ' + label)); return; }
      var xhr;
      try { xhr = new XMLHttpRequest(); } catch (e) {
        reject(makeError('xhr-unavailable', 'XMLHttpRequest is not available'));
        return;
      }
      var finished = false;
      function finish(fn, value) { if (finished) return; finished = true; fn(value); }
      try {
        xhr.open('GET', url, true);
        xhr.responseType = 'arraybuffer';
        xhr.timeout = timeoutMs || 300000;
        xhr.onprogress = function (ev) {
          if (onProgress) {
            onProgress({
              loaded: ev.loaded,
              total: ev.lengthComputable ? ev.total : (expectedSize || 0)
            });
          }
        };
        xhr.onload = function () {
          if (xhr.status < 200 || xhr.status >= 300) {
            finish(reject, makeError('file-http', 'Could not fetch ' + label + ' (HTTP ' + xhr.status + ')', { status: xhr.status }));
            return;
          }
          if (!xhr.response) {
            finish(reject, makeError('file-empty', label + ' came back empty'));
            return;
          }
          finish(resolve, new Uint8Array(xhr.response));
        };
        xhr.onerror = function () {
          finish(reject, makeError('file-network', 'Could not fetch ' + label + ' (offline, wrong URL, or CORS blocked)'));
        };
        xhr.ontimeout = function () {
          finish(reject, makeError('file-timeout', 'Timed out fetching ' + label));
        };
        xhr.onabort = function () {
          finish(reject, makeError('file-aborted', 'Fetch of ' + label + ' was aborted'));
        };
        xhr.send();
      } catch (e) {
        finish(reject, makeError('file-send', String(e && e.message || e)));
      }
    });
  }

  function fetchFileBytes(file, onProgress) {
    return fetchUrlBytes(fileUrl(file), (file && file.filename) || 'file', file && file.size, onProgress, 300000).catch(function (err) {
      if (err && !err.file) err.file = file;
      throw err;
    });
  }

  function fileParts(file) {
    if (!file || !file.multipart || !file.parts || !file.parts.length) return null;
    var out = [];
    var running = 0;
    for (var i = 0; i < file.parts.length; i++) {
      var raw = file.parts[i];
      var offset = (raw.offset !== null && raw.offset !== undefined) ? Number(raw.offset) : running;
      var size = (raw.size !== null && raw.size !== undefined) ? Number(raw.size) : null;
      out.push({
        index: i,
        name: raw.name || ((file.filename || 'file') + '.part-' + (i < 10 ? '0' + i : i)),
        url: resolveUrl(raw.url),
        offset: offset,
        size: size,
        sha256: raw.sha256 || null
      });
      running = offset + (size || 0);
    }
    return out;
  }

  function fetchPartBytes(file, part, onProgress, labelOverride) {
    var defaultLabel = (file && file.filename ? file.filename + ' ' : '') + (part.name || ('part ' + (part.index + 1)));
    var label = labelOverride ? ((file && file.filename ? file.filename + ' ' : '') + labelOverride) : defaultLabel;
    return fetchUrlBytes(resolveUrl(part.url), label, part.size, onProgress, 600000).catch(function (err) {
      if (err) { err.file = file; err.part = part; }
      throw err;
    });
  }

  // Return a zero-copy view over the fetched part. Older code copied each
  // chunk byte-by-byte (602 MB of JS loop + 1 MB allocations on a full rootfs),
  // which stalled the PS4 main thread and churned GC. XHR.send() accepts a
  // Uint8Array view and transmits exactly its byte range.
  function chunkView(bytes, offset, length) {
    return bytes.subarray(offset, offset + length);
  }

  // XHR.send(Uint8Array) makes Chromium copy the bytes on the page's main
  // thread (measured ~20 ms/MB, 80 ms long tasks at 4 MB, on the PS4-class
  // path); sending a Blob instead hands the transfer to the browser/network
  // process, costing ~1 ms to build and no long tasks. Fall back to the raw
  // view when Blob is unavailable.
  function uploadBody(chunk) {
    try {
      if (typeof Blob === 'function') return new Blob([chunk]);
    } catch (e) {}
    return chunk;
  }

  function uploadChunk(receiver, file, chunkBuffer, offset, total, sha256) {
    var query = [
      'path=' + encodeURIComponent(file.targetPath || file.filename),
      'offset=' + offset,
      'total=' + total,
      'id=' + encodeURIComponent(file.id || ''),
      'filename=' + encodeURIComponent(file.filename || '')
    ];
    if (sha256) query.push('sha256=' + encodeURIComponent(sha256));
    var url = joinUrl(receiver.baseUrl, receiver.uploadPath || '/upload') + '?' + query.join('&');
    return request({
      method: 'POST',
      url: url,
      // text/plain keeps this a CORS "simple request": no OPTIONS preflight.
      headers: { 'Content-Type': 'text/plain' },
      body: chunkBuffer,
      timeout: receiver.requestTimeoutMs || 45000
    }).then(function (res) {
      if (res.status < 200 || res.status >= 300) {
        throw makeError('upload-http', 'Receiver rejected chunk at ' + offset + ' (HTTP ' + res.status + ')', { status: res.status, file: file });
      }
      var info = parseJson(res.text);
      if (info && info.ok === false) {
        throw makeError('upload-rejected', 'Receiver refused ' + file.filename + ': ' + (info.error || 'unknown reason'), { info: info, file: file });
      }
      return info || { ok: true };
    });
  }

  function uploadChunkWithRetry(receiver, file, chunkBuffer, offset, total, sha256) {
    var attempt = 0;
    function run() {
      return uploadChunk(receiver, file, chunkBuffer, offset, total, sha256).catch(function (err) {
        if (attempt >= 1 || err.code === 'upload-http' || err.code === 'upload-rejected') throw err;
        attempt += 1;
        return new Promise(function (resolve) { setTimeout(resolve, 450); }).then(run);
      });
    }
    return run();
  }

  function bootReceiver(receiver, summary) {
    if (!receiver || receiver.boot === false) {
      return Promise.resolve({ ok: true, skipped: true });
    }
    var url = joinUrl(receiver.baseUrl, receiver.bootPath || '/boot');
    var body = JSON.stringify({
      protocol: 'omaps4-http/1',
      files: summary.files.map(function (f) {
        return { id: f.id, path: f.targetPath, bytes: f.bytes, sha256: f.sha256 || null, hashVerified: f.hashVerified };
      }),
      totalBytes: summary.totalBytes
    });
    return request({
      method: 'POST',
      url: url,
      headers: { 'Content-Type': 'text/plain' },
      body: body,
      timeout: receiver.requestTimeoutMs || 45000
    }).then(function (res) {
      if (res.status < 200 || res.status >= 300) {
        throw makeError('boot-http', 'Loader refused the boot request (HTTP ' + res.status + ')', { status: res.status });
      }
      return { ok: true, status: res.status, info: parseJson(res.text) };
    });
  }

  function isCancelled(token) {
    return !!(token && token.cancelled);
  }

  function cancelError() {
    return makeError('cancelled', 'Boot handoff was cancelled');
  }

  function deliverAll(manifest, hooks, token) {
    hooks = hooks || {};
    var receiver = manifest.receiver || {};
    var allFiles = manifest.files || [];
    var files = [];
    for (var fi = 0; fi < allFiles.length; fi++) {
      if (!allFiles[fi].external) files.push(allFiles[fi]);
    }
    var totalBytes = 0;
    for (var i = 0; i < files.length; i++) totalBytes += Number(files[i].size || 0);
    var chunkSize = Number(receiver.chunkSizeBytes || 1048576);
    if (!(chunkSize > 0)) chunkSize = 1048576;

    var summary = {
      files: [],
      totalBytes: totalBytes,
      uploadedBytes: 0,
      booted: false,
      bootSkipped: false,
      bootResponse: null,
      rootfs: null
    };

    // Upload bytes (one file or one mirror part) at global offset baseOffset.
    function uploadChunkRange(file, bytes, baseOffset, state, partIndex, partCount, totalFileBytes) {
      var total = Number(totalFileBytes || bytes.length);
      var inner = 0;
      function next() {
        if (isCancelled(token)) return Promise.reject(cancelError());
        if (inner >= bytes.length) return Promise.resolve();
        var len = Math.min(chunkSize, bytes.length - inner);
        var chunk = chunkView(bytes, inner, len);
        var globalOffset = baseOffset + inner;
        return uploadChunkWithRetry(receiver, file, uploadBody(chunk), globalOffset, total, file.sha256 || null).then(function () {
          inner += len;
          state.uploadedHere += len;
          summary.uploadedBytes += len;
          if (hooks.onUploadProgress) {
            hooks.onUploadProgress(file, {
              uploaded: state.uploadedHere,
              total: total,
              totalUploaded: summary.uploadedBytes,
              totalBytes: totalBytes,
              offset: globalOffset,
              length: len,
              partIndex: partIndex,
              partCount: partCount,
              partUploaded: inner,
              partTotal: bytes.length
            });
          }
          return next();
        });
      }
      return next();
    }

    // Multi-part file (rootfs image): fetch one mirror part at a time, verify the
    // part's size + SHA-256, stream it at its global offset, then release it before
    // fetching the next part. The whole-file SHA-256 is sent with every chunk and
    // enforced by the receiver before it atomically renames the .part file.
    function deliverMultipart(file, parts) {
      var state = { uploadedHere: 0 };
      var offset = 0;
      var partHashesVerified = 0;
      var partHashUnverified = 0;
      var chain = Promise.resolve();
      for (var pi = 0; pi < parts.length; pi++) {
        (function (part, partIndex) {
          chain = chain.then(function () {
            if (isCancelled(token)) throw cancelError();
            if (part.offset !== offset) {
              throw makeError('part-offset', 'Part ' + (partIndex + 1) + ' of ' + file.filename + ' starts at ' + part.offset + ', expected ' + offset, { file: file, part: part });
            }
            if (hooks.onPartStart) hooks.onPartStart(file, part, partIndex, parts.length);
            return fetchPartBytes(file, part, function (p) {
              if (hooks.onFetchProgress) {
                hooks.onFetchProgress(file, { loaded: p.loaded, total: p.total, partIndex: partIndex, partCount: parts.length, part: part });
              }
            }, 'part ' + (partIndex + 1) + '/' + parts.length).then(function (bytes) {
              if (isCancelled(token)) throw cancelError();
              if (part.size !== null && part.size !== undefined && bytes.length !== part.size) {
                throw makeError('part-size', file.filename + ' part ' + (partIndex + 1) + '/' + parts.length + ' is ' + bytes.length + ' bytes, expected ' + part.size, { file: file, part: part });
              }
              return sha256Hex(bytes).then(function (actualHash) {
                var verified = null;
                if (part.sha256) {
                  if (actualHash === null) {
                    verified = null;
                    partHashUnverified += 1;
                  } else {
                    if (actualHash.toLowerCase() !== String(part.sha256).toLowerCase()) {
                      throw makeError('part-hash', 'Root filesystem image part ' + (partIndex + 1) + '/' + parts.length + ' failed its SHA-256 check', { file: file, part: part, expected: part.sha256, actual: actualHash });
                    }
                    verified = true;
                    partHashesVerified += 1;
                  }
                }
                if (hooks.onPartFetched) hooks.onPartFetched(file, part, partIndex, parts.length, { bytes: bytes.length, hashVerified: verified });
                return bytes;
              });
            }).then(function (bytes) {
              return uploadChunkRange(file, bytes, offset, state, partIndex, parts.length, file.size).then(function () {
                offset += bytes.length;
                if (hooks.onPartDone) hooks.onPartDone(file, part, partIndex, parts.length, { uploaded: state.uploadedHere, total: Number(file.size || offset) });
              });
            });
          });
        })(parts[pi], pi);
      }
      return chain.then(function () {
        if (isCancelled(token)) throw cancelError();
        if (file.size !== null && file.size !== undefined && offset !== file.size) {
          throw makeError('file-size', file.filename + ' parts total ' + offset + ' bytes, expected ' + file.size, { file: file });
        }
        var wholeSent = !!file.sha256;
        var hashStatus = null;
        if (wholeSent) hashStatus = (partHashesVerified === parts.length && parts.length > 0) ? 'parts+receiver' : 'receiver';
        return {
          id: file.id,
          filename: file.filename,
          targetPath: file.targetPath,
          bytes: offset,
          sha256: file.sha256 || null,
          hashVerified: hashStatus,
          partHashesVerified: partHashesVerified,
          partHashUnverified: partHashUnverified,
          multipart: true,
          parts: parts.length,
          wholeHashVerifiedByReceiver: wholeSent,
          source: file.source || 'mirror'
        };
      });
    }

    function deliverSingle(file) {
      var state = { uploadedHere: 0 };
      if (hooks.onFileStart) hooks.onFileStart(file);
      return fetchFileBytes(file, function (p) {
        if (hooks.onFetchProgress) hooks.onFetchProgress(file, p);
      }).then(function (bytes) {
        if (isCancelled(token)) throw cancelError();
        if (file.size !== null && file.size !== undefined && bytes.length !== file.size) {
          throw makeError('file-size', file.filename + ' is ' + bytes.length + ' bytes, expected ' + file.size, { file: file });
        }
        return sha256Hex(bytes).then(function (actualHash) {
          var hashVerified = null;
          if (file.sha256) {
            if (actualHash === null) {
              hashVerified = null;
            } else {
              if (actualHash.toLowerCase() !== String(file.sha256).toLowerCase()) {
                throw makeError('file-hash', file.filename + ' failed its SHA-256 check', { file: file, expected: file.sha256, actual: actualHash });
              }
              hashVerified = true;
            }
          }
          if (hooks.onFileFetched) hooks.onFileFetched(file, { bytes: bytes.length, hash: actualHash, hashVerified: hashVerified });
          return { bytes: bytes, hash: actualHash, hashVerified: hashVerified };
        });
      }).then(function (loaded) {
        return uploadChunkRange(file, loaded.bytes, 0, state, 0, 1, file.size).then(function () {
          return {
            id: file.id,
            filename: file.filename,
            targetPath: file.targetPath,
            bytes: loaded.bytes.length,
            sha256: loaded.hash,
            hashVerified: loaded.hashVerified
          };
        });
      });
    }

    function nextFile(index) {
      if (index >= files.length) return Promise.resolve();
      if (isCancelled(token)) return Promise.reject(cancelError());
      var file = files[index];
      var parts = fileParts(file);
      var resultPromise;
      if (parts) {
        if (hooks.onFileStart) hooks.onFileStart(file, { multipart: true, parts: parts.length });
        resultPromise = deliverMultipart(file, parts);
      } else {
        resultPromise = deliverSingle(file);
      }
      return resultPromise.then(function (result) {
        if (isCancelled(token)) throw cancelError();
        summary.files.push(result);
        if (result.id === 'rootfs' || result.multipart) summary.rootfs = result;
        if (hooks.onFileDone) hooks.onFileDone(file, result);
        return nextFile(index + 1);
      });
    }

    return Promise.resolve().then(function () {
      if (isCancelled(token)) throw cancelError();
      return nextFile(0);
    }).then(function () {
      if (isCancelled(token)) throw cancelError();
      if (hooks.onBootStart) hooks.onBootStart();
      return bootReceiver(receiver, summary).then(function (res) {
        summary.booted = !res.skipped;
        summary.bootSkipped = !!res.skipped;
        summary.bootResponse = res;
        if (hooks.onBootDone) hooks.onBootDone(res);
        return summary;
      });
    });
  }

  function formatBytes(n, digits) {
    n = Number(n || 0);
    if (!isFinite(n) || n < 0) n = 0;
    var units = ['B', 'KB', 'MB', 'GB'];
    var i = 0;
    while (n >= 1024 && i < units.length - 1) { n = n / 1024; i += 1; }
    var places = digits === undefined ? (i === 0 ? 0 : 1) : digits;
    return n.toFixed(places).replace(/\.0$/, '') + ' ' + units[i];
  }

  Oma.transport = {
    resolveUrl: resolveUrl,
    loadManifest: loadManifest,
    fileUrl: fileUrl,
    fetchFileBytes: fetchFileBytes,
    fetchPartBytes: fetchPartBytes,
    fileParts: fileParts,
    probeReceiver: probeReceiver,
    getState: getState,
    normalizeStateResult: normalizeStateResult,
    sha256Hex: sha256Hex,
    deliverAll: deliverAll,
    bootReceiver: bootReceiver,
    formatBytes: formatBytes,
    makeError: makeError
  };
})(window);
