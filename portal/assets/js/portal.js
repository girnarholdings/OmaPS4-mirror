/* OmaPS4 portal — host controller
 * MIT License — Copyright (c) 2026 OmaPS4 contributors.
 *
 * One-click boot UI, Wobkot lifecycle observation, progress stages, file
 * handoff, engine log, privacy modal and dry-run preview.
 */
(function (global) {
  'use strict';

  var Oma = global.OmaPS4 = global.OmaPS4 || {};
  var T = Oma.transport;

  var TARGET_DEFAULT_FW = '14.02';

  var state = {
    manifestUrl: 'config/manifest.json',
    manifest: null,
    manifestError: null,
    detected: null,
    forceDryrun: false,
    checks: { payload: null, receiver: null, loader: null, image: null },
    fileRows: {},
    boot: null,
    bootReturnFocus: null,
    privacyReturnFocus: null,
    engineReturnFocus: null,
    dialogMode: null
  };
  Oma.state = state;

  var dom = {};

  function $(id) { return document.getElementById(id); }
  function qs(sel) { return document.querySelector(sel); }
  function qsa(sel) { return document.querySelectorAll(sel); }

  function cacheDom() {
    dom = {
      deviceChip: $('device-chip'),
      deviceChipText: $('device-chip-text'),
      bootBtn: $('boot-btn'),
      bootBtnLabel: $('boot-btn-label'),
      viewFilesBtn: $('view-files-btn'),
      heroNote: $('hero-note'),
      openFiles: $('open-files'),
      openPrivacy: $('open-privacy'),
      openEngine: $('open-engine'),
      checks: {
        console: qs('[data-check="console"]'),
        firmware: qs('[data-check="firmware"]'),
        payload: qs('[data-check="payload"]'),
        files: qs('[data-check="files"]'),
        image: qs('[data-check="image"]'),
        receiver: qs('[data-check="receiver"]')
      },
      checkChain: $('check-chain'),
      checkFw: $('check-fw'),
      filesSection: $('files'),
      filesTitle: $('files-title'),
      filesError: $('files-error'),
      filesErrorText: $('files-error-text'),
      retryManifest: $('retry-manifest'),
      retryFiles: $('retry-files-btn'),
      fileTbody: $('file-tbody'),
      deliverySummary: $('delivery-summary'),
      footerPrivacy: $('footer-privacy'),
      toast: $('toast'),

      bootOverlay: $('boot-overlay'),
      bootPanel: $('boot-panel'),
      bootTitle: $('boot-title'),
      bootSub: $('boot-sub'),
      bootModeChip: $('boot-mode-chip'),
      bootElapsed: $('boot-elapsed'),
      bootSteps: $('boot-steps'),
      bootProgress: $('boot-progress'),
      bootProgressFill: $('boot-progress-fill'),
      bootProgressLabel: $('boot-progress-label'),
      bootProgressPct: $('boot-progress-pct'),
      bootProgressNote: $('boot-progress-note'),
      bootDelivery: $('boot-delivery'),
      imageState: $('image-state'),
      imageBadge: $('image-badge'),
      imageStateTitle: $('image-state-title'),
      imageStateDetail: $('image-state-detail'),
      rootfsPanel: $('rootfs-panel'),
      rootfsBadge: $('rootfs-badge'),
      rootfsPct: $('rootfs-pct'),
      rootfsFill: $('rootfs-fill'),
      rootfsNote: $('rootfs-note'),
      deliveryBytes: $('delivery-bytes'),
      deliveryList: $('delivery-list'),
      bootError: $('boot-error'),
      bootErrorTitle: $('boot-error-title'),
      bootErrorReason: $('boot-error-reason'),
      bootErrorNote: $('boot-error-note'),
      bootPrimaryAction: $('boot-primary-action'),
      bootEngineToggle: $('boot-engine-toggle'),
      bootBack: $('boot-back'),
      bootPrivacy: $('boot-privacy'),
      bootResume: $('boot-resume'),
      bootResumeText: $('boot-resume-text'),

      engineBackdrop: $('engine-backdrop'),
      engineDrawer: $('engine-drawer'),
      closeEngine: $('close-engine'),
      engineMeta: $('engine-meta'),
      console: $('console'),
      engineEmpty: $('engine-empty'),

      privacyOverlay: $('privacy-overlay'),
      privacyClose: $('privacy-close'),
      privacyDone: $('privacy-done')
    };
  }

  // ---------------------------------------------------------------------------
  // Small utilities
  // ---------------------------------------------------------------------------
  function queryParam(name) {
    var search = global.location.search || '';
    if (search.charAt(0) === '?') search = search.slice(1);
    var parts = search.split('&');
    for (var i = 0; i < parts.length; i++) {
      if (!parts[i]) continue;
      var eq = parts[i].indexOf('=');
      var key = eq === -1 ? parts[i] : parts[i].slice(0, eq);
      if (decodeURIComponent(key.replace(/\+/g, ' ')) === name) {
        return eq === -1 ? '' : decodeURIComponent(parts[i].slice(eq + 1).replace(/\+/g, ' '));
      }
    }
    return null;
  }

  function fmtBytes(n) {
    return T ? T.formatBytes(n) : String(n || 0);
  }

  function pad2(n) { return n < 10 ? '0' + n : String(n); }

  function mmss(ms) {
    var total = Math.max(0, Math.floor(ms / 1000));
    return Math.floor(total / 60) + ':' + pad2(total % 60);
  }

  function setText(el, text) { if (el) el.textContent = text; }

  // Coalesce high-frequency progress callbacks: an XHR onprogress can fire
  // many times per second while a 64 MiB mirror part downloads, and each tick
  // rewrites a dozen DOM nodes. On the no-JIT PS4 browser that is wasted
  // main-thread work; keep only the latest payload and paint at most once per
  // `ms`. Callers cancel() on phase transitions so stale fetch text can never
  // overwrite a newer "Sending part" state.
  function coalesceProgress(fn, ms) {
    var timer = null;
    var last = 0;
    var pending = null;
    function flush() {
      timer = null;
      if (!pending) return;
      var args = pending;
      pending = null;
      last = Date.now();
      fn(args[0], args[1]);
    }
    function wrapped(a, b) {
      pending = [a, b];
      if (timer) return;
      var wait = ms - (Date.now() - last);
      if (wait <= 0) flush();
      else timer = setTimeout(flush, wait);
    }
    wrapped.cancel = function () {
      if (timer) { clearTimeout(timer); timer = null; }
      pending = null;
    };
    return wrapped;
  }

  function show(el, visible) {
    if (!el) return;
    if (visible) el.hidden = false;
    else el.hidden = true;
  }

  function hasClass(el, cls) { return !!(el && el.classList && el.classList.contains(cls)); }
  function addClass(el, cls) { if (el && el.classList) el.classList.add(cls); }
  function removeClass(el, cls) { if (el && el.classList) el.classList.remove(cls); }

  function isVisible(el) {
    if (!el || el.hidden) return false;
    try { return el.getClientRects().length > 0; } catch (e) { return !el.hidden; }
  }

  function receiverConfig() {
    var r = (state.manifest && state.manifest.receiver) || {};
    var out = {};
    for (var k in r) {
      if (Object.prototype.hasOwnProperty.call(r, k)) out[k] = r[k];
    }
    var q = queryParam('receiver');
    if (q) {
      q = String(q).replace(/\/+$/, '');
      if (!/^https?:\/\//i.test(q)) q = 'http://' + q;
      out.baseUrl = q;
    }
    return out;
  }

  function receiverBase() {
    return receiverConfig().baseUrl || '127.0.0.1:9022';
  }

  function target() {
    return (state.manifest && state.manifest.target) || {};
  }

  function transferableFiles() {
    var m = state.manifest;
    var all = (m && m.files) || [];
    var out = [];
    for (var i = 0; i < all.length; i++) {
      if (!all[i].external) out.push(all[i]);
    }
    return out;
  }

  function visibleFiles() {
    var m = state.manifest;
    if (!m) return [];
    var out = transferableFiles();
    var all = m.files || [];
    for (var j = 0; j < all.length; j++) {
      if (all[j].external && out.indexOf(all[j]) === -1) out.push(all[j]);
    }
    return out;
  }

  function isRootfsFile(file) {
    return !!(file && (file.id === 'rootfs' || file.multipart));
  }

  function activeRootfsFile() {
    var files = transferableFiles();
    for (var i = 0; i < files.length; i++) {
      if (isRootfsFile(files[i])) return files[i];
    }
    return null;
  }

  function rootfsEntry() {
    return activeRootfsFile() || (state.manifest && state.manifest.rootfs) || null;
  }

  function imageCheckConfig() {
    return (state.manifest && state.manifest.imageCheck) || {};
  }

  // Files that the current boot attempt will actually deliver. Before /state
  // is read this is all transferable files; once the receiver reports a valid
  // installed image, the rootfs is removed from this list.
  function bootDeliveryFiles() {
    if (state.boot && state.boot.deliveryFiles) return state.boot.deliveryFiles;
    return transferableFiles();
  }

  function bootRootfsFile() {
    var files = bootDeliveryFiles();
    for (var i = 0; i < files.length; i++) {
      if (isRootfsFile(files[i])) return files[i];
    }
    return null;
  }

  function bootIsPreview() {
    return !!(state.boot && state.boot.mode === 'preview');
  }

  function announce(message) {
    if (!dom.toast) return;
    dom.toast.textContent = message;
    dom.toast.hidden = false;
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () { dom.toast.hidden = true; }, 3200);
  }

  // ---------------------------------------------------------------------------
  // Readiness / home
  // ---------------------------------------------------------------------------
  function setCheck(name, status, detail) {
    var li = dom.checks[name];
    if (!li) return;
    removeClass(li, 'is-pass');
    removeClass(li, 'is-warn');
    removeClass(li, 'is-fail');
    removeClass(li, 'is-pending');
    addClass(li, 'is-' + status);
    var detailEl = li.querySelector('.check-detail');
    if (detailEl) detailEl.textContent = detail;
  }

  function updateDeviceChip() {
    var d = state.detected;
    var chip = dom.deviceChip;
    if (!chip) return;
    removeClass(chip, 'is-ready');
    removeClass(chip, 'is-preview');
    removeClass(chip, 'is-warn');
    if (!d || !d.isPS4) {
      addClass(chip, 'is-preview');
      setText(dom.deviceChipText, d && d.isPS5 ? 'PlayStation 5 · not supported' : 'Desktop preview');
      return;
    }
    var fw = d.firmware || 'unknown';
    if (state.forceDryrun) {
      addClass(chip, 'is-preview');
      setText(dom.deviceChipText, 'PS4 ' + fw + ' · dry run');
    } else if (fw === (target().firmware || TARGET_DEFAULT_FW)) {
      addClass(chip, 'is-ready');
      setText(dom.deviceChipText, 'PS4 ' + fw + ' · Baikal');
    } else {
      addClass(chip, 'is-warn');
      setText(dom.deviceChipText, 'PS4 ' + fw + ' · needs ' + (target().firmware || TARGET_DEFAULT_FW));
    }
  }

  function updateHomeCta() {
    var d = state.detected;
    var preview = !d.isPS4 || state.forceDryrun;
    if (!dom.bootBtn) return;
    if (preview) {
      if (d.isPS4) {
        setText(dom.bootBtnLabel, 'Dry-run boot');
        setText(dom.heroNote, 'Dry run on this PS4: the stages and file handoff run without starting the exploit. Use Boot without ?dryrun=1 to boot for real.');
      } else {
        setText(dom.bootBtnLabel, 'Preview boot flow');
        setText(dom.heroNote, 'Desktop preview: runs the same stages and file handoff locally without exploiting anything. Open this page on your PS4 to boot for real.');
      }
    } else {
      setText(dom.bootBtnLabel, 'Boot OmaPS4');
      setText(dom.heroNote, 'Runs Wobkot (MIT) on this PS4, then hands the installer its files. Keep this page open.');
    }
    dom.bootBtn.disabled = !state.manifest;
  }

  function updateReadiness() {
    var d = state.detected;
    var t = target();
    var fw = t.firmware || TARGET_DEFAULT_FW;
    setText(dom.checkFw, fw);
    setText(dom.checkChain, t.chainLabel || 'Wobkot Afterglow');

    if (!d || !d.isPS4) {
      if (d && d.isPS5) {
        setCheck('console', 'fail', 'PlayStation 5 is not supported');
        setCheck('firmware', 'fail', 'This portal targets PS4 firmware ' + fw);
      } else {
        setCheck('console', 'warn', 'Desktop browser — Boot previews the flow');
        setCheck('firmware', 'pending', 'Target ' + fw + ' on Baikal when opened on PS4');
      }
    } else if (String(d.firmware || '') !== String(fw)) {
      setCheck('console', 'pass', 'PlayStation 4 browser detected');
      setCheck('firmware', 'fail', 'Detected ' + (d.firmware || 'unknown') + ' — this build targets ' + fw);
    } else {
      setCheck('console', 'pass', 'PlayStation 4 browser · ' + (d.firmware || fw));
      setCheck('firmware', 'pass', fw + ' matches this build');
    }

    var loaderInfo = state.manifest && state.manifest.loader;
    var payloadPath = (state.manifest && state.manifest.handoff && state.manifest.handoff.payloadPath) || 'payloads/omaps4-handoff.bin';
    if (state.checks.payload) {
      var p = state.checks.payload;
      if (p.ok) {
        var extra = p.size !== null && p.size !== undefined ? ' (' + fmtBytes(p.size) + ')' : '';
        if (loaderInfo && loaderInfo.path) {
          if (state.checks.loader) {
            var l = state.checks.loader;
            if (l.ok) {
              setCheck('payload', 'pass', 'Receiver payload' + extra + ' + Linux loader packaged');
            } else if (l.reason === 'missing') {
              setCheck('payload', 'fail', 'Linux loader missing at ' + loaderInfo.path);
            } else if (l.reason === 'size-mismatch') {
              setCheck('payload', 'fail', 'Linux loader size mismatch (file ' + fmtBytes(l.size) + ', expected ' + fmtBytes(loaderInfo.size) + ')');
            } else {
              setCheck('payload', 'fail', 'Could not check the Linux loader (' + (l.reason || 'error') + ')');
            }
          } else {
            setCheck('payload', 'pending', 'Checking Linux loader at ' + loaderInfo.path + '…');
          }
        } else {
          setCheck('payload', 'pass', 'Packaged at ' + payloadPath + extra);
        }
      } else if (p.reason === 'missing') {
        setCheck('payload', 'fail', 'Not packaged yet — place the receiver payload at ' + payloadPath);
      } else if (p.reason === 'size-mismatch') {
        setCheck('payload', 'fail', 'Size mismatch: file is ' + fmtBytes(p.size) + ', manifest expects ' + fmtBytes((state.manifest.handoff || {}).size));
      } else {
        setCheck('payload', 'fail', 'Could not check the handoff payload (' + (p.reason || 'error') + ')');
      }
    } else if (state.manifest) {
      setCheck('payload', 'pending', 'Checking handoff payload' + (loaderInfo && loaderInfo.path ? ' and Linux loader…' : '…'));
    } else if (state.manifestError) {
      setCheck('payload', 'fail', 'Waiting for the release manifest');
    } else {
      setCheck('payload', 'pending', 'Reading release manifest…');
    }

    if (state.manifestError) {
      setCheck('files', 'fail', 'Manifest unavailable — see the file list');
    } else if (!state.manifest) {
      setCheck('files', 'pending', 'Loading file manifest…');
    } else {
      var files = transferableFiles();
      var total = 0;
      for (var i = 0; i < files.length; i++) total += Number(files[i].size || 0);
      var rfs = activeRootfsFile();
      var fileDetail = (files.length - 1) + ' known-good boot files + rootfs image (' + fmtBytes(rfs ? rfs.size : 0) + ', ' + (rfs && rfs.parts ? rfs.parts.length : 9) + ' parts) — rootfs only if the image is missing';
      setCheck('files', 'pass', fileDetail);
    }

    if (state.checks.image) {
      setCheck('image', state.checks.image.tone || 'warn', state.checks.image.detail || 'Image state checked at boot');
    } else {
      setCheck('image', 'pending', 'Checked at boot via loader /state — skips the 575 MB rootfs if present/current');
    }

    if (state.checks.receiver) {
      var r = state.checks.receiver;
      if (r.ok) setCheck('receiver', 'pass', 'Ready at ' + receiverBase());
      else setCheck('receiver', 'warn', 'Not answering at ' + receiverBase() + ' — starts with the loader');
    } else {
      setCheck('receiver', 'pending', 'Checked when Boot starts');
    }
  }

  function renderManifestError(message) {
    state.manifestError = message;
    show(dom.filesError, true);
    setText(dom.filesErrorText, message);
    dom.fileTbody.textContent = '';
    var tr = document.createElement('tr');
    tr.className = 'files-empty-row';
    var td = document.createElement('td');
    td.colSpan = 4;
    td.textContent = 'The release manifest could not be loaded. Press Retry to fetch ' + state.manifestUrl + ' again.';
    tr.appendChild(td);
    dom.fileTbody.appendChild(tr);
    setText(dom.deliverySummary, 'File handoff is unavailable until the manifest loads.');
    updateHomeCta();
    updateReadiness();
  }

  function renderFileTable() {
    var files = visibleFiles();
    state.fileRows = {};
    dom.fileTbody.textContent = '';
    for (var i = 0; i < files.length; i++) {
      (function (file) {
        var tr = document.createElement('tr');
        tr.setAttribute('data-file-id', file.id || '');
        if (isRootfsFile(file)) tr.className = 'file-row is-rootfs';

        var tdFile = document.createElement('td');
        tdFile.setAttribute('data-label', 'File');
        var name = document.createElement('span');
        name.className = 'file-name';
        name.textContent = file.filename || file.id || 'file';
        var role = document.createElement('span');
        role.className = 'file-role';
        role.textContent = file.role || '';
        tdFile.appendChild(name);
        if (file.role) tdFile.appendChild(role);

        var tdSize = document.createElement('td');
        tdSize.setAttribute('data-label', 'Size');
        tdSize.className = 'file-size tnum';
        tdSize.textContent = (file.size !== null && file.size !== undefined) ? fmtBytes(file.size) : '—';

        var tdTarget = document.createElement('td');
        tdTarget.setAttribute('data-label', 'Console destination');
        tdTarget.className = 'file-target';
        var code = document.createElement('code');
        code.textContent = file.targetPath || '—';
        tdTarget.appendChild(code);

        var tdStatus = document.createElement('td');
        tdStatus.setAttribute('data-label', 'Status');
        tdStatus.className = 'file-status-cell';
        var badge = document.createElement('span');
        badge.className = 'file-status is-queued';
        badge.textContent = file.external ? 'External release' : (isRootfsFile(file) ? 'Checked at boot' : (file.required === false ? 'Optional' : 'Queued'));
        tdStatus.appendChild(badge);

        tr.appendChild(tdFile);
        tr.appendChild(tdSize);
        tr.appendChild(tdTarget);
        tr.appendChild(tdStatus);
        dom.fileTbody.appendChild(tr);
        state.fileRows[file.id] = { tr: tr, badge: badge };
      })(files[i]);
    }
    updateDeliverySummary();
  }

  function setFileStatus(fileId, text, tone) {
    var ref = state.fileRows[fileId];
    if (ref && ref.badge) {
      ref.badge.textContent = text;
      ref.badge.className = 'file-status is-' + (tone || 'queued');
    }
    if (state.boot && state.boot.deliveryRows && state.boot.deliveryRows[fileId]) {
      var dref = state.boot.deliveryRows[fileId];
      if (dref.status) {
        dref.status.textContent = text;
        dref.status.className = 'delivery-status is-' + (tone || 'queued');
      }
    }
  }

  function resetFileStatuses() {
    var files = visibleFiles();
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      if (f.external) setFileStatus(f.id, 'External release', 'external');
      else if (isRootfsFile(f)) setFileStatus(f.id, 'Checked at boot', 'queued');
      else setFileStatus(f.id, f.required === false ? 'Optional' : 'Queued', 'queued');
    }
  }

  function updateDeliverySummary() {
    if (!dom.deliverySummary) return;
    if (state.manifestError) {
      setText(dom.deliverySummary, 'File handoff is unavailable until the manifest loads.');
      return;
    }
    if (!state.manifest) {
      setText(dom.deliverySummary, 'Loading file manifest…');
      return;
    }
    var receiver = receiverConfig();
    var files = transferableFiles();
    var total = 0;
    for (var i = 0; i < files.length; i++) total += Number(files[i].size || 0);
    var rootfs = activeRootfsFile();
    var rootNote = '';
    if (rootfs) {
      var mirrorHost = 'the public mirror';
      try { if (rootfs.parts && rootfs.parts[0] && rootfs.parts[0].url) mirrorHost = new URL(rootfs.parts[0].url, document.baseURI).host; } catch (e) {}
      rootNote = ' The root filesystem image (' + fmtBytes(rootfs.size) + ', ' + (rootfs.parts ? rootfs.parts.length : 1) + ' parts from ' + mirrorHost + ') is downloaded FIRST only if the loader /state says /user/home/omarchy-ps4.img is missing/not valid or the local archive/sidecar is stale vs the manifest (or policy=rootfs-first with a stale archive); otherwise it is skipped and only the boot files are sent. One part is held in memory at a time.';
    }
    if (receiver.enabled === false || !receiver.baseUrl) {
      setText(dom.deliverySummary, files.length + ' files · ' + fmtBytes(total) + ' total (rootfs conditional) · file handoff is disabled in this manifest.' + rootNote);
      return;
    }
    var line = files.length + ' files · up to ' + fmtBytes(total) + ' (rootfs conditional) · streamed in ' + fmtBytes(receiver.chunkSizeBytes || 1048576) + ' chunks to ' + receiver.baseUrl + ' after Wobkot starts the receiver. Nothing is written to console storage by the browser.' + rootNote;
    var r = state.checks.receiver;
    if (r && r.ok) line = 'Receiver ready at ' + receiver.baseUrl + ' · ' + line;
    else if (r && !r.ok) line = 'Receiver not answering at ' + receiver.baseUrl + ' yet · ' + line;
    if (state.boot && state.boot.completed && state.boot.summary) {
      var s = state.boot.summary;
      if (s.uploadedBytes) line = 'Last handoff delivered ' + fmtBytes(s.uploadedBytes) + (s.booted ? ' and requested the installer boot' : '') + ' · ' + line;
    }
    setText(dom.deliverySummary, line);
  }

  function loadAndRenderManifest() {
    var url = state.manifestUrl;
    state.manifestError = null;
    show(dom.filesError, false);
    if (dom.retryFiles) dom.retryFiles.disabled = true;
    updateReadiness();
    updateHomeCta();
    return T.loadManifest(url).then(function (manifest) {
      if (url !== state.manifestUrl) return null;
      state.manifest = manifest;
      state.checks.payload = null;
      state.checks.receiver = null;
      state.checks.loader = null;
      state.checks.image = null;
      renderFileTable();
      updateReadiness();
      updateHomeCta();
      updateEngineMeta();
      if (dom.retryFiles) dom.retryFiles.disabled = false;
      return Oma.preflight.verifyPayload(manifest).then(function (res) {
        if (state.manifest !== manifest) return;
        state.checks.payload = res;
        updateReadiness();
        if (manifest.loader && manifest.loader.path) {
          return Oma.preflight.verifyAsset(manifest.loader.path, manifest.loader.size, 8000).then(function (lres) {
            if (state.manifest !== manifest) return res;
            state.checks.loader = lres;
            updateReadiness();
            return res;
          });
        }
        state.checks.loader = null;
        return res;
      });
    }).catch(function (err) {
      state.manifest = null;
      state.manifestError = (err && err.message) || 'Unknown error';
      if (dom.retryFiles) dom.retryFiles.disabled = false;
      renderManifestError(state.manifestError);
      throw err;
    });
  }

  // ---------------------------------------------------------------------------
  // Engine log + meta
  // ---------------------------------------------------------------------------
  function appendEngine(text) {
    if (!dom.console) return;
    dom.console.appendChild(document.createTextNode(text));
    dom.console.scrollTop = dom.console.scrollHeight;
    updateEngineMeta();
  }

  function clearEngine() {
    if (!dom.console) return;
    dom.console.textContent = '';
    if (state.boot) { state.boot.lastLogLength = 0; state.boot.logBuffer = ''; }
    updateEngineMeta();
  }

  function imageMetaLabel() {
    var b = state.boot || {};
    var img = b.imageInfo;
    if (img && img.known) {
      if (img.valid) return 'valid' + (img.size ? ' · ' + fmtBytes(img.size) : '') + ' · rootfs skipped';
      return (img.exists ? 'invalid (' + (img.state || 'invalid') + ')' : 'missing') + ' · rootfs first';
    }
    if (b.imageChecked) return 'state unavailable · rootfs first (safe)';
    return 'checked at boot via /state';
  }

  function rootfsMetaLabel() {
    var b = state.boot || {};
    var rfs = activeRootfsFile();
    if (!rfs) return 'none in manifest';
    if (b.imageChecked) return b.rootfsNeeded ? 'downloading first (' + ((rfs.parts || []).length) + ' parts)' : 'skipped — ' + (b.rootfsSkippedReason || 'image found');
    return 'conditional — only if image missing (' + ((rfs.parts || []).length) + ' parts)';
  }

  function updateEngineMeta() {
    if (!dom.engineMeta) return;
    var boot = state.boot || {};
    var installed = boot.installed || null;
    var receiver = receiverConfig();
    var mode = !boot.active ? 'Idle' : (boot.mode === 'preview' ? (state.forceDryrun && state.detected && state.detected.isPS4 ? 'PS4 dry run' : 'Desktop preview') : 'Live PS4 boot');
    var receiverState = 'not checked';
    if (state.checks.receiver) receiverState = state.checks.receiver.ok ? 'ready' : 'not answering';
    else if (boot.receiverHealthy) receiverState = 'ready';
    var logText = dom.console ? dom.console.textContent : '';
    var logLines = logText ? logText.split(/\r?\n/).length - 1 : 0;
    var rows = [
      ['Mode', mode],
      ['Browser', (state.detected && state.detected.raw) || 'unknown'],
      ['Chain', installed ? installed.chainName + ' (' + installed.chainId + ')' : ((target().chainLabel || 'Wobkot Afterglow') + ' (' + (target().chainId || 11) + ')')],
      ['Payload path', installed ? installed.payloadPath : ((state.manifest && state.manifest.handoff && state.manifest.handoff.payloadPath) || '—')],
      ['Handoff mode', (state.manifest && state.manifest.handoff && state.manifest.handoff.mode) || '—'],
      ['Linux loader', (state.manifest && state.manifest.loader && state.manifest.loader.path) || '—'],
      ['Image', imageMetaLabel()],
      ['Rootfs', rootfsMetaLabel()],
      ['Receiver', receiver.baseUrl ? receiver.baseUrl + ' · ' + receiverState : 'disabled'],
      ['Manifest', state.manifest ? (state.manifest.id || state.manifestUrl) : (state.manifestError ? 'error: ' + state.manifestError : 'loading')],
      ['Log lines', String(logLines)]
    ];
    dom.engineMeta.textContent = '';
    for (var i = 0; i < rows.length; i++) {
      var row = document.createElement('div');
      row.className = 'meta-row';
      var k = document.createElement('span');
      k.className = 'meta-key';
      k.textContent = rows[i][0];
      var v = document.createElement('code');
      v.className = 'meta-value';
      v.textContent = rows[i][1];
      row.appendChild(k);
      row.appendChild(v);
      dom.engineMeta.appendChild(row);
    }
    if (dom.engineEmpty) show(dom.engineEmpty, !logText);
    if (dom.console) show(dom.console, !!logText);
  }

  // ---------------------------------------------------------------------------
  // Boot UI helpers
  // ---------------------------------------------------------------------------
  function createBoot() {
    return {
      active: false,
      mode: null,
      currentStep: 'jailbreak',
      loaderStarted: false,
      receiverPollStarted: false,
      receiverHealthy: false,
      bootRequested: false,
      filesDelivered: false,
      bootSkipped: false,
      bootingLinux: false,
      bootNext: null,
      directWrite: false,
      directWriteInProgress: false,
      directWriteDone: false,
      pendingJailbreak: false,
      returnWatchdogTimer: null,
      completed: false,
      failed: false,
      minimized: false,
      startedAt: 0,
      endedAt: 0,
      progress: 0,
      elapsedTimer: null,
      pollTimer: null,
      pendingLogTimer: null,
      timers: [],
      token: null,
      receiver: null,
      summary: null,
      installed: null,
      deliveryRows: {},
      primaryAction: null,
      primaryLabel: null,
      lastLogLength: 0,
      logBuffer: '',
      lastErrorLine: null,
      installedGlobals: false,
      deliveryFiles: null,
      imageInfo: null,
      imageDecision: null,
      imageChecked: false,
      rootfsNeeded: null,
      rootfsComplete: false,
      rootfsSkippedReason: null,
      stateSource: null
    };
  }

  function clearBootTimers() {
    var b = state.boot;
    if (!b) return;
    if (b.elapsedTimer) { clearInterval(b.elapsedTimer); b.elapsedTimer = null; }
    if (b.pollTimer) { clearTimeout(b.pollTimer); b.pollTimer = null; }
    if (b.pendingLogTimer) { clearTimeout(b.pendingLogTimer); b.pendingLogTimer = null; }
    if (b.returnWatchdogTimer) { clearTimeout(b.returnWatchdogTimer); b.returnWatchdogTimer = null; }
    if (b.timers && b.timers.length) {
      for (var i = 0; i < b.timers.length; i++) clearTimeout(b.timers[i]);
      b.timers = [];
    }
  }

  function updateElapsed() {
    var b = state.boot;
    if (!b || !dom.bootElapsed) return;
    if (!b.active) { setText(dom.bootElapsed, ''); return; }
    var end = b.endedAt || Date.now();
    var text = mmss(end - b.startedAt);
    if (b.endedAt) {
      setText(dom.bootElapsed, (b.completed ? 'Finished in ' : 'Stopped after ') + text);
    } else {
      setText(dom.bootElapsed, 'Running for ' + text);
    }
  }

  function startElapsedTimer() {
    if (state.boot.elapsedTimer) clearInterval(state.boot.elapsedTimer);
    updateElapsed();
    state.boot.elapsedTimer = setInterval(updateElapsed, 1000);
  }

  function setStep(step, status) {
    var li = dom.bootSteps ? dom.bootSteps.querySelector('[data-step="' + step + '"]') : null;
    if (!li) return;
    var cls = ['is-queued', 'is-active', 'is-done', 'is-error', 'is-skipped'];
    for (var i = 0; i < cls.length; i++) removeClass(li, cls[i]);
    addClass(li, 'is-' + status);
    var stateEl = li.querySelector('.step-state');
    var labels = { queued: 'Queued', active: 'Running', done: 'Done', error: 'Stopped', skipped: 'Skipped' };
    if (stateEl) stateEl.textContent = labels[status] || status;
    if (status === 'active') li.setAttribute('aria-current', 'step');
    else li.removeAttribute('aria-current');
  }

  function setStepDetail(step, text) {
    var el = $('step-' + step + '-detail');
    if (el) el.textContent = text;
  }

  function setProgress(percent, label, note) {
    var b = state.boot || (state.boot = createBoot());
    var p = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
    b.progress = p;
    if (dom.bootProgressFill) dom.bootProgressFill.style.transform = 'scaleX(' + (p / 100) + ')';
    if (dom.bootProgress) dom.bootProgress.setAttribute('aria-valuenow', String(p));
    if (dom.bootProgressPct) dom.bootProgressPct.textContent = p + '%';
    if (dom.bootProgressLabel && label !== undefined) dom.bootProgressLabel.textContent = label;
    if (dom.bootProgressNote && note !== undefined) dom.bootProgressNote.textContent = note;
  }

  function setBootTitle(title, sub) {
    setText(dom.bootTitle, title);
    if (sub !== undefined) setText(dom.bootSub, sub);
  }

  function setBootModeChip() {
    if (!dom.bootModeChip) return;
    var d = state.detected;
    if (state.boot && state.boot.mode === 'preview') {
      setText(dom.bootModeChip, d && d.isPS4 ? 'PS4 ' + (d.firmware || '14.02') + ' · dry run' : 'Desktop preview · dry run');
    } else {
      setText(dom.bootModeChip, 'PS4 ' + (target().firmware || TARGET_DEFAULT_FW) + ' · Baikal');
    }
  }

  function resetSteps() {
    var steps = ['jailbreak', 'loader', 'installer'];
    for (var i = 0; i < steps.length; i++) setStep(steps[i], 'queued');
    setStepDetail('jailbreak', 'Waiting to start');
    setStepDetail('loader', 'Waiting for jailbreak');
    setStepDetail('installer', 'Waiting for loader');
  }

  function hideBootMessage() {
    show(dom.bootError, false);
    removeClass(dom.bootError, 'is-error');
    removeClass(dom.bootError, 'is-notice');
    state.boot.primaryAction = null;
    state.boot.primaryLabel = null;
    updateBootActions();
  }

  function showBootMessage(opts) {
    show(dom.bootError, true);
    removeClass(dom.bootError, 'is-error');
    removeClass(dom.bootError, 'is-notice');
    addClass(dom.bootError, opts.kind === 'notice' ? 'is-notice' : 'is-error');
    setText(dom.bootErrorTitle, opts.title || '');
    setText(dom.bootErrorReason, opts.reason || '');
    setText(dom.bootErrorNote, opts.note || '');
    show(dom.bootErrorNote, !!opts.note);
    state.boot.primaryAction = opts.primaryAction || 'close';
    state.boot.primaryLabel = opts.primaryLabel || 'Close';
    updateBootActions();
  }

  function updateBootActions() {
    var b = state.boot;
    if (!b) return;
    if (dom.bootPrimaryAction) {
      if (b.primaryAction) {
        dom.bootPrimaryAction.hidden = false;
        setText(dom.bootPrimaryAction, b.primaryLabel || 'Close');
      } else {
        dom.bootPrimaryAction.hidden = true;
      }
    }
    if (dom.bootBack) {
      var label = 'Close';
      if (b.active && !b.completed && !b.failed) {
        label = b.mode === 'preview' ? 'Cancel preview' : 'Minimise';
      }
      setText(dom.bootBack, label);
    }
    if (dom.bootResume) {
      if (b.minimized && b.active) {
        dom.bootResume.hidden = false;
        setText(dom.bootResumeText, b.completed ? 'Handoff complete — view' : (b.failed ? 'Boot stopped — view' : 'Boot running — view'));
      } else {
        dom.bootResume.hidden = true;
      }
    }
  }

  function syncBodyLock() {
    var locked = isVisible(dom.bootOverlay) || isVisible(dom.privacyOverlay) || isVisible(dom.engineDrawer);
    if (locked) addClass(document.body, 'modal-open');
    else removeClass(document.body, 'modal-open');
  }

  function resetRootfsPanel() {
    if (!dom.rootfsPanel) return;
    show(dom.rootfsPanel, false);
    removeClass(dom.rootfsPanel, 'is-ready');
    removeClass(dom.rootfsPanel, 'is-error');
    setText(dom.rootfsBadge, 'Queued');
    setText(dom.rootfsPct, '0%');
    if (dom.rootfsFill) dom.rootfsFill.style.transform = 'scaleX(0)';
    setText(dom.rootfsNote, 'Delivered first so the installer has the image ready before the kernel boots.');
  }

  function updateRootfsPanel(opts) {
    if (!dom.rootfsPanel) return;
    if (!dom.rootfsPanel) return;
    opts = opts || {};
    show(dom.rootfsPanel, true);
    removeClass(dom.rootfsPanel, 'is-ready');
    removeClass(dom.rootfsPanel, 'is-error');
    if (opts.ready) addClass(dom.rootfsPanel, 'is-ready');
    if (opts.error) addClass(dom.rootfsPanel, 'is-error');
    if (opts.badge !== undefined) setText(dom.rootfsBadge, opts.badge);
    if (opts.pct !== undefined) {
      var p = Math.max(0, Math.min(100, Math.round(opts.pct)));
      setText(dom.rootfsPct, p + '%');
      if (dom.rootfsFill) dom.rootfsFill.style.transform = 'scaleX(' + (p / 100) + ')';
    }
    if (opts.note !== undefined) setText(dom.rootfsNote, opts.note);
  }

  function resetImageState() {
    if (!dom.imageState) return;
    show(dom.imageState, false);
    removeClass(dom.imageState, 'is-found');
    removeClass(dom.imageState, 'is-missing');
    removeClass(dom.imageState, 'is-checking');
    removeClass(dom.imageState, 'is-error');
    setText(dom.imageBadge, 'Checking');
    setText(dom.imageStateTitle, 'Checking the installed image');
    setText(dom.imageStateDetail, '');
  }

  function showImageChecking() {
    if (!dom.imageState) return;
    show(dom.imageState, true);
    removeClass(dom.imageState, 'is-found');
    removeClass(dom.imageState, 'is-missing');
    removeClass(dom.imageState, 'is-error');
    addClass(dom.imageState, 'is-checking');
    setText(dom.imageBadge, 'Checking');
    setText(dom.imageStateTitle, 'Checking the installed image');
    var cfg = imageCheckConfig();
    var stPath = receiverConfig().statePath || '/state';
    setText(dom.imageStateDetail, 'Reading GET ' + stPath + ' for ' + (cfg.path || '/user/home/omarchy-ps4.img') + '…');
  }

  function renderImageDecision() {
    var b = state.boot;
    var d = b && b.imageDecision;
    if (!d) { resetImageState(); return; }
    if (!dom.imageState) return;
    show(dom.imageState, true);
    removeClass(dom.imageState, 'is-found');
    removeClass(dom.imageState, 'is-missing');
    removeClass(dom.imageState, 'is-checking');
    removeClass(dom.imageState, 'is-error');
    addClass(dom.imageState, d.tone === 'pass' ? 'is-found' : (d.tone === 'error' ? 'is-error' : 'is-missing'));
    setText(dom.imageBadge, d.badge);
    setText(dom.imageStateTitle, d.title);
    setText(dom.imageStateDetail, d.detail);
  }

  // A local rootfs archive only satisfies a deploy when the receiver's verified
  // sidecar/state matches THIS manifest's rootfs sha256 + size. Legacy size-only
  // completeness is accepted only for auto (image-invalid) where the archive
  // size equals both the manifest size and the receiver's compiled expectedSize.
  function localRootfsCurrent(st, allowLegacy) {
    var rfs = activeRootfsFile();
    var mr = (state.manifest && state.manifest.rootfs) || {};
    var msha = String((rfs && rfs.sha256) || mr.sha256 || '').toLowerCase();
    var msize = Number((rfs && rfs.size) || mr.size || mr.sizeBytes || 0);
    var s = st && st.rootfs;
    if (!s || !s.exists) return false;
    if (msize > 0 && Number(s.size || 0) !== msize) return false;
    if (s.verified === true) {
      if (!msha) return true;
      return String(s.sha256 || '').toLowerCase() === msha;
    }
    if (allowLegacy && s.complete === true && msize > 0 && Number(s.expectedSize || 0) === msize) return true;
    return false;
  }

  function applyImageDecision(st) {
    var b = state.boot;
    if (!b) return;
    var files = transferableFiles();
    var img = (st && st.image) || { known: false };
    var rootfsComplete = !!(st && st.rootfs && st.rootfs.complete);
    var policy = queryParam('policy') || imageCheckConfig().policy || 'auto';
    var imageValid = img.known && img.valid === true;
    var rootfsCurrent = localRootfsCurrent(st, policy !== 'rootfs-first');
    var rootfsNeeded;
    if (policy === 'rootfs-first') rootfsNeeded = !rootfsCurrent;
    else if (policy === 'skip-rootfs') rootfsNeeded = false;
    else if (imageValid) rootfsNeeded = false;
    else if (st && typeof st.rootfsNeeded === 'boolean') rootfsNeeded = st.rootfsNeeded ? true : !rootfsCurrent;
    else rootfsNeeded = true;
    var rfs = activeRootfsFile();
    var rfsSize = rfs ? Number(rfs.size || 0) : 0;
    var rfsParts = rfs && rfs.parts ? rfs.parts.length : 9;
    var rootfsStale = rootfsComplete && rootfsNeeded;
    b.imageInfo = img;
    b.imageChecked = true;
    b.rootfsNeeded = rootfsNeeded;
    b.rootfsComplete = rootfsComplete;
    b.rootfsCurrent = rootfsCurrent;
    b.rootfsStale = rootfsStale;
    b.stateSource = (st && st.source) || 'unavailable';
    b.deliveryFiles = [];
    for (var i = 0; i < files.length; i++) {
      if (!isRootfsFile(files[i]) || rootfsNeeded) b.deliveryFiles.push(files[i]);
    }
    var tone, badge, title, detail, imageFound = false;
    var stateRf = (st && st.rootfs) || {};
    var manifestRfs = rfs || (state.manifest && state.manifest.rootfs) || {};
    var mSha = String(manifestRfs.sha256 || '').slice(0, 12);
    var stateSha = String(stateRf.sha256 || '').slice(0, 12);
    if (policy === 'rootfs-first' && rootfsNeeded) {
      tone = 'warn'; badge = rootfsStale ? 'Rootfs stale' : 'Deploy latest';
      title = rootfsStale ? 'Local rootfs is stale — downloading current image' : 'Deploying the current rootfs image';
      detail = 'Manifest policy is rootfs-first (deploy/upgrade): downloading the ' + fmtBytes(rfsSize) + ' current rootfs image first (' + rfsParts + ' parts)';
      if (rootfsStale) detail += ', because the local archive/sidecar does not match this manifest (manifest sha ' + (mSha || 'n/a') + '…, local ' + (stateSha || 'unverified') + '…)';
      if (imageValid) detail += ', even though an installed image was found';
      detail += ', then the known-good boot files. The boot installer replaces a valid image and records /etc/omaps4-installed-rootfs.';
    } else if (imageValid && policy !== 'rootfs-first') {
      imageFound = true;
      tone = 'pass'; badge = 'Image found';
      title = 'Existing OmaPS4 image found';
      detail = (img.path || (imageCheckConfig().path || '/user/home/omarchy-ps4.img')) + ' is a valid installed image' + (img.size ? ' (' + fmtBytes(img.size) + ')' : '') + ' — skipping the ' + fmtBytes(rfsSize) + ' rootfs download. Sending only the known-good boot files, then auto-booting.';
    } else if (!rootfsNeeded && rootfsComplete) {
      tone = 'pass'; badge = 'Rootfs already here';
      title = 'Rootfs archive already on the console';
      detail = 'The rootfs archive is current for this manifest' + (stateRf.verified ? ' (verified sidecar sha matches)' : ' (legacy size matches)') + ' at ' + (stateRf.path || ((st && st.info && st.info.rootfs) || {}).path || '/user/home/omarchy-ps4-rootfs.tar.xz') + ' — skipping the ' + fmtBytes(rfsSize) + ' download and sending the boot files.';
    } else if (rootfsStale) {
      tone = 'warn'; badge = 'Rootfs stale';
      title = 'Local rootfs is stale — downloading current image';
      detail = 'The rootfs archive/sidecar on the console does not match this manifest (manifest sha ' + (mSha || 'n/a') + '…, local ' + (stateSha || 'unverified') + '…; size ' + fmtBytes(Number(stateRf.size || 0)) + ' vs ' + fmtBytes(rfsSize) + '). Downloading the ' + fmtBytes(rfsSize) + ' current rootfs image first, then the boot files.';
    } else if (img.known && img.exists && !img.valid) {
      tone = 'warn'; badge = 'Image not valid';
      title = 'Existing image is not usable (' + (img.state || 'invalid') + ')';
      detail = 'The receiver found ' + (img.path || '/user/home/omarchy-ps4.img') + ' but it is not a valid ext4 installed image' + (img.state === 'unformatted' ? ' (empty/unformatted image — the installer will format it)' : '') + '. Downloading the ' + fmtBytes(rfsSize) + ' rootfs image first, then the boot files.';
      if (img.state === 'invalid') {
        detail += ' Note: the installer refuses to overwrite a non-empty non-ext4 file; if boot fails, remove /user/home/omarchy-ps4.img and Boot again.';
      }
    } else if (img.known) {
      tone = 'warn'; badge = 'Image missing';
      title = 'No installed OmaPS4 image found';
      detail = 'The receiver did not find a valid image at ' + (img.path || '/user/home/omarchy-ps4.img') + '. Downloading the ' + fmtBytes(rfsSize) + ' rootfs image first (' + rfsParts + ' parts), then the boot files, then auto-booting.';
    } else {
      tone = 'warn'; badge = 'State unavailable';
      title = 'Image state unavailable';
      detail = 'The receiver did not answer GET /state (old receiver or blocked request). Downloading the ' + fmtBytes(rfsSize) + ' rootfs image first to be safe, then the boot files.';
    }
    b.imageDecision = { tone: tone, badge: badge, title: title, detail: detail, imageFound: imageFound };
    state.checks.image = { tone: tone, detail: (badge + ' — ' + (imageFound ? 'rootfs download skipped' : (rootfsNeeded ? 'rootfs first' : 'existing rootfs reused'))) };
    updateReadiness();
    if (rootfsNeeded) {
      setFileStatus('rootfs', rootfsStale ? 'Queued — stale rootfs' : 'Queued — image missing', 'active');
    } else {
      b.rootfsSkippedReason = imageFound ? 'image found' : (stateRf.verified === true && rootfsCurrent ? 'rootfs verified current' : 'rootfs already on console');
      setFileStatus('rootfs', 'Skipped — ' + b.rootfsSkippedReason, 'done');
    }
    renderImageDecision();
    updateEngineMeta();
  }

  function showRootfsPanelForActive() {
    var rfs = bootRootfsFile();
    if (!rfs) { resetRootfsPanel(); return null; }
    var n = rfs.parts ? rfs.parts.length : 1;
    updateRootfsPanel({
      badge: 'Queued',
      pct: 0,
      note: 'Root filesystem image (' + fmtBytes(rfs.size) + ', ' + n + ' parts) — image missing, so it downloads first before the known-good boot files.'
    });
    return rfs;
  }

  function renderDeliveryList() {
    var files = bootDeliveryFiles();
    state.boot.deliveryRows = {};
    dom.deliveryList.textContent = '';
    showRootfsPanelForActive();
    for (var i = 0; i < files.length; i++) {
      (function (file) {
        var li = document.createElement('li');
        li.className = 'delivery-item';
        li.setAttribute('data-file-id', file.id || '');

        var top = document.createElement('div');
        top.className = 'delivery-top';
        var name = document.createElement('span');
        name.className = 'delivery-name';
        name.textContent = file.filename || file.id;
        var status = document.createElement('span');
        status.className = 'delivery-status is-queued';
        status.textContent = 'Queued';
        top.appendChild(name);
        top.appendChild(status);

        var track = document.createElement('div');
        track.className = 'delivery-track';
        var fill = document.createElement('span');
        fill.className = 'delivery-fill';
        fill.style.transform = 'scaleX(0)';
        track.appendChild(fill);

        var meta = document.createElement('div');
        meta.className = 'delivery-meta';
        var bytes = document.createElement('span');
        bytes.className = 'tnum';
        bytes.textContent = '0 B / ' + ((file.size !== null && file.size !== undefined) ? fmtBytes(file.size) : '—');
        var pct = document.createElement('span');
        pct.className = 'tnum delivery-pct';
        pct.textContent = '0%';
        meta.appendChild(bytes);
        meta.appendChild(pct);

        li.appendChild(top);
        li.appendChild(track);
        li.appendChild(meta);
        dom.deliveryList.appendChild(li);
        state.boot.deliveryRows[file.id] = { row: li, status: status, fill: fill, bytes: bytes, pct: pct, total: Number(file.size || 0) };
      })(files[i]);
    }
  }

  function resetBootOverlayDom() {
    hideBootMessage();
    resetSteps();
    setProgress(0, 'Starting', 'Preparing the boot sequence.');
    setBootTitle('Starting OmaPS4', 'Keep this page open while the console moves from OrbisOS to the installer.');
    show(dom.bootDelivery, false);
    dom.deliveryList.textContent = '';
    resetRootfsPanel();
    resetImageState();
    setText(dom.deliveryBytes, '0 B / 0 B');
    setText(dom.bootElapsed, '');
    setBootModeChip();
  }

  function resetBootState(mode) {
    if (state.boot) {
      if (state.boot.token) state.boot.token.cancelled = true;
      clearBootTimers();
    }
    state.boot = createBoot();
    state.boot.active = true;
    state.boot.mode = mode;
    state.boot.startedAt = Date.now();
    state.boot.token = { cancelled: false };
    state.boot.deliveryRows = {};
    clearEngine();
    resetFileStatuses();
    state.checks.image = null;
    resetBootOverlayDom();
    startElapsedTimer();
    updateReadiness();
    updateBootActions();
    updateEngineMeta();
  }

  function openBootOverlay() {
    state.bootReturnFocus = document.activeElement;
    show(dom.bootOverlay, true);
    addClass(document.body, 'modal-open');
    syncBodyLock();
    try { dom.bootPanel.focus(); } catch (e) {}
  }

  function closeBootOverlay() {
    show(dom.bootOverlay, false);
    syncBodyLock();
    if (state.bootReturnFocus && state.bootReturnFocus.focus) {
      try { state.bootReturnFocus.focus(); } catch (e) {}
    }
    state.bootReturnFocus = null;
  }

  function minimizeBootOverlay() {
    if (!state.boot || !state.boot.active) return;
    state.boot.minimized = true;
    show(dom.bootOverlay, false);
    updateBootActions();
    syncBodyLock();
    try { dom.bootResume.focus(); } catch (e) {}
  }

  function restoreBootOverlay() {
    if (!state.boot) return;
    state.boot.minimized = false;
    updateBootActions();
    show(dom.bootOverlay, true);
    syncBodyLock();
    try { dom.bootPanel.focus(); } catch (e) {}
  }

  function closeBoot() {
    if (!state.boot) return;
    state.boot.token && (state.boot.token.cancelled = true);
    clearBootTimers();
    state.boot.active = false;
    state.boot.minimized = false;
    updateBootActions();
    closeBootOverlay();
    updateEngineMeta();
    updateDeliverySummary();
  }

  function handleBootBack() {
    var b = state.boot;
    if (!b || !b.active) { closeBoot(); return; }
    if (b.completed || b.failed) { closeBoot(); return; }
    if (b.mode === 'preview') { closeBoot(); return; }
    minimizeBootOverlay();
  }

  // ---------------------------------------------------------------------------
  // Boot: preflight + dry-run + live flow
  // ---------------------------------------------------------------------------
  function startBoot() {
    if (state.boot && state.boot.active) {
      if (state.boot.minimized) restoreBootOverlay();
      return;
    }
    if (state.manifestError) {
      announce('The release manifest failed to load — retry below.');
      return;
    }
    if (!state.manifest) {
      announce('Still reading the manifest — try again in a moment.');
      return;
    }
    if (!state.detected.isPS4 || state.forceDryrun) runPreview();
    else runReal();
  }

  function validateRealBoot() {
    var m = state.manifest;
    var d = state.detected;
    var t = target();
    var handoff = m.handoff || {};
    if (!d.isPS4) {
      return Promise.reject({ title: 'A PS4 browser is required', reason: 'This page is not running on a PlayStation 4.', note: 'Open this portal on the PS4 browser, or use Preview boot flow on desktop.' });
    }
    if (String(d.firmware || '') !== String(t.firmware || TARGET_DEFAULT_FW)) {
      return Promise.reject({
        title: 'Firmware ' + (t.firmware || TARGET_DEFAULT_FW) + ' is required',
        reason: 'This portal targets PS4 firmware ' + (t.firmware || TARGET_DEFAULT_FW) + ' on ' + (t.console || 'PS4 fat (Baikal)') + '. This browser reports ' + (d.firmware || 'an unknown version') + '.',
        note: 'Use the matching portal build for this console firmware. Nothing was run on the console.'
      });
    }
    if (handoff.mode === 'elf' && !Oma.integration.elfReceiverWired()) {
      return Promise.reject({
        title: 'ELF handoff is not wired',
        reason: 'The manifest asks for an ELF payload, but this build only wires the Wobkot raw .bin route and does not ship elfldr.',
        note: 'Set handoff.mode to "bin" and package the raw .bin payload, or wire the loader ELF receiver in assets/js/wobkot-bridge.js.'
      });
    }
    if (handoff.mode === 'bin' && Oma.integration.isElfPath(handoff.payloadPath)) {
      return Promise.reject({
        title: 'Payload does not match the handoff mode',
        reason: 'handoff.mode is "bin" but payloadPath ends in .elf.',
        note: 'Point handoff.payloadPath at the raw .bin payload for Wobkot load_bin.'
      });
    }
    return Oma.preflight.verifyPayload(m).then(function (res) {
      if (!res.ok) {
        if (res.reason === 'missing') {
          throw {
            title: 'Handoff payload is not packaged',
            reason: 'No payload answered at ' + handoff.payloadPath + '.',
            note: 'The loader task builds the raw .bin handoff payload. Place it at ' + handoff.payloadPath + ' (or update manifest.handoff.payloadPath), reload, and press Boot OmaPS4.'
          };
        }
        if (res.reason === 'size-mismatch') {
          throw {
            title: 'Handoff payload size mismatch',
            reason: 'The file is ' + fmtBytes(res.size) + ' but the manifest expects ' + fmtBytes(handoff.size) + '.',
            note: 'Update manifest.handoff.size and sha256 after replacing the payload, or restore the matching payload.'
          };
        }
        throw {
          title: 'Handoff payload could not be checked',
          reason: 'The preflight request for ' + handoff.payloadPath + ' failed (' + (res.reason || 'network error') + ').',
          note: 'Check that the portal is served over HTTP(S) and the payload is packaged beside index.html.'
        };
      }
      state.checks.payload = res;
      updateReadiness();
      var loader = m.loader || {};
      if (loader.path) {
        return Oma.preflight.verifyAsset(loader.path, loader.size, 8000).then(function (lres) {
          state.checks.loader = lres;
          updateReadiness();
          if (!lres.ok) {
            if (lres.reason === 'missing') {
              throw {
                title: 'Linux loader is not packaged',
                reason: 'No Linux loader answered at ' + loader.path + '.',
                note: 'The loader task builds the second-stage 14.02 Linux loader. Place it at ' + loader.path + ' (or update manifest.loader.path), reload, and press Boot OmaPS4.'
              };
            }
            if (lres.reason === 'size-mismatch') {
              throw {
                title: 'Linux loader size mismatch',
                reason: 'The file is ' + fmtBytes(lres.size) + ' but the manifest expects ' + fmtBytes(loader.size) + '.',
                note: 'Update manifest.loader.size and sha256, or restore the matching loader.'
              };
            }
            throw {
              title: 'Linux loader could not be checked',
              reason: 'The preflight request for ' + loader.path + ' failed (' + (lres.reason || 'network error') + ').',
              note: 'Check that the loader is packaged beside index.html.'
            };
          }
          return res;
        });
      }
      return res;
    });
  }

  function stripLogPrefix(line) {
    return String(line || '').replace(/^\[[^\]]*\]\s*/, '').trim();
  }

  function runReal() {
    resetBootState('real');
    openBootOverlay();
    setStep('jailbreak', 'active');
    setStepDetail('jailbreak', 'Checking console, firmware and handoff payload');
    setProgress(3, 'Checking console', 'Verifying firmware ' + (target().firmware || TARGET_DEFAULT_FW) + ' and the handoff payload.');
    setBootTitle('Starting OmaPS4', 'Checking this console and the handoff payload before anything runs.');

    validateRealBoot().then(function () {
      if (!state.boot.active || state.boot.token.cancelled) return;
      return launchReal();
    }).catch(function (err) {
      if (!state.boot.active || state.boot.token.cancelled) return;
      var title = err && err.title ? err.title : 'Boot stopped before the exploit';
      var reason = err && err.message ? err.message : String((err && err.reason) || err || 'Unknown error');
      failBoot(reason, { title: title, note: err && err.note ? err.note : '' });
    });
  }

  function launchReal() {
    var b = state.boot;
    b.currentStep = 'jailbreak';
    b.installed = Oma.preflight.installGlobals(state.manifest);
    b.installedGlobals = true;
    Oma.state = state;
    if (Oma.onJailbreakSuccess === undefined || typeof Oma.onJailbreakSuccess !== 'function') {
      // defined below; safe check only
    }
    setBootTitle('Starting OmaPS4', 'Keep this page open. The console display may flicker while the exploit runs.');
    setStep('jailbreak', 'active');
    setStepDetail('jailbreak', 'Loading Wobkot');
    setProgress(8, 'Jailbreak', 'Wobkot is starting the WebKit escape.');
    appendEngine('[*] OmaPS4 portal: preflight ok — chain ' + b.installed.chainName + ' (' + b.installed.chainId + '), payload ' + b.installed.payloadPath + '\n');
    updateEngineMeta();

    return loadScriptTag('assets/js/wobkot-bridge.js').then(function () {
      if (!state.boot.active || state.boot.token.cancelled) return null;
      setStepDetail('jailbreak', 'Running Wobkot userland + kernel exploit');
      setProgress(12, 'Jailbreak', 'Wobkot is running. The first attempt can take up to a minute on PS4.');
      return loadScriptTag('src/wobkot/main.js');
    }).then(function () {
      if (!state.boot.active || state.boot.token.cancelled) return;
      setStepDetail('jailbreak', 'Wobkot exploit running');
      setBootTitle('Starting OmaPS4', 'Wobkot is running. Keep this page open while the console escapes OrbisOS.');
    }).catch(function (err) {
      if (!state.boot.active || state.boot.token.cancelled) return;
      failBoot('Could not load the Wobkot modules: ' + ((err && err.message) || err), { title: 'Wobkot did not load' });
    });
  }

  function loadScriptTag(src) {
    return new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = src;
      script.async = false;
      script.onload = function () { resolve(src); };
      script.onerror = function () { reject(new Error('Failed to load script: ' + src)); };
      document.body.appendChild(script);
    });
  }

  function runPreview() {
    resetBootState('preview');
    openBootOverlay();
    var ps4Dry = state.detected.isPS4;
    setStep('jailbreak', 'active');
    setStepDetail('jailbreak', 'Simulating Wobkot…');
    setProgress(6, 'Preview', 'Dry run only — Wobkot is not loaded and nothing is exploited in this browser.');
    setBootTitle('Previewing the OmaPS4 boot', ps4Dry ? 'Dry run on this PS4: no exploit is started. The stages and file handoff are simulated.' : 'Dry run only — the stages and file handoff are simulated without exploiting anything.');
    appendEngine('[*] [dry-run] Preview started — no exploit script is loaded.\n');

    state.boot.timers.push(setTimeout(function () {
      if (!state.boot.active || state.boot.token.cancelled) return;
      setStep('jailbreak', 'done');
      setStepDetail('jailbreak', 'Simulated Wobkot jailbreak');
      setProgress(34, 'Jailbreak', 'Simulated: Wobkot patched the console.');
      appendEngine('[*] [dry-run] Jailbreak stage simulated.\n');
    }, 650));

    state.boot.timers.push(setTimeout(function () {
      if (!state.boot.active || state.boot.token.cancelled) return;
      state.boot.loaderStarted = true;
      setStep('loader', 'active');
      setStepDetail('loader', 'Simulated loader handoff');
      setProgress(48, 'Loader handoff', 'Simulated: loader payload started; looking for its file receiver.');
      appendEngine('[*] [dry-run] Loader handoff stage simulated.\n');
      beginFileHandoff();
    }, 1300));
  }

  // ---------------------------------------------------------------------------
  // Live log observation
  // ---------------------------------------------------------------------------
  // Incremental log observer (Wobkot host optimization): consume only added
  // nodes/characters instead of re-reading the whole #console text on every
  // mutation, buffer partial lines, and throttle engine-meta rebuilds.
  function handleLogMutation(mutations) {
    var b = state.boot;
    if (!b || b.mode !== 'real' || !b.active) return;
    var chunk = '';
    if (mutations && mutations.length) {
      for (var i = 0; i < mutations.length; i++) {
        var m = mutations[i];
        if (m.type === 'characterData') chunk += (m.target && m.target.data) || '';
        else if (m.addedNodes) {
          for (var j = 0; j < m.addedNodes.length; j++) chunk += (m.addedNodes[j].textContent || '');
        }
      }
    } else if (dom.console) {
      chunk = dom.console.textContent || '';
    }
    if (!chunk) return;
    b.logBuffer = (b.logBuffer || '') + chunk;
    var lines = b.logBuffer.split(/\r?\n/);
    b.logBuffer = lines.pop();
    var changed = false;
    for (var k = 0; k < lines.length; k++) {
      if (lines[k] && lines[k].trim()) { handleLogLine(lines[k].trim()); changed = true; }
    }
    if (changed) scheduleEngineMetaUpdate();
  }

  function scheduleEngineMetaUpdate() {
    if (state.engineMetaTimer) return;
    state.engineMetaTimer = setTimeout(function () {
      state.engineMetaTimer = null;
      updateEngineMeta();
    }, 150);
  }

  function clearPendingLogFailure() {
    var b = state.boot;
    if (b && b.pendingLogTimer) { clearTimeout(b.pendingLogTimer); b.pendingLogTimer = null; }
  }

  function scheduleLogFailure(message) {
    var b = state.boot;
    if (!b || b.mode !== 'real' || !b.active || b.failed || b.completed) return;
    clearPendingLogFailure();
    b.pendingLogTimer = setTimeout(function () {
      b.pendingLogTimer = null;
      if (state.boot === b && b.active && b.mode === 'real' && !b.failed && !b.completed && !b.loaderStarted) {
        failBoot(message, { title: 'Wobkot stopped during the exploit' });
      }
    }, 2500);
  }

  function handleLogLine(line) {
    var b = state.boot;
    if (!b || b.mode !== 'real' || !b.active || b.failed || b.completed) return;
    var clean = stripLogPrefix(line);
    if (!clean) return;

    if (/===USERLAND===/.test(clean)) {
      setStepDetail('jailbreak', 'Arming userland primitives');
      if (b.progress < 14) setProgress(14, 'Jailbreak', 'Wobkot userland is arming the exploit primitives.');
      return;
    }
    if (/===KERNEL===/.test(clean)) {
      setStepDetail('jailbreak', 'Running the Wobkot kernel exploit');
      if (b.progress < 26) setProgress(26, 'Jailbreak', 'Wobkot kernel stage is running. This can take up to a minute.');
      return;
    }
    if (/Achieved kernel ARW/i.test(clean)) {
      setStepDetail('jailbreak', 'Kernel read/write achieved');
      if (b.progress < 42) setProgress(42, 'Jailbreak', 'Kernel read/write achieved; patching credentials.');
      return;
    }
    if (/Achieved jailbreak/i.test(clean)) {
      setStepDetail('jailbreak', 'Root credentials patched');
      if (b.progress < 55) setProgress(55, 'Jailbreak', 'Root credentials patched; starting the handoff payload.');
      return;
    }
    if (/Created bin thread/i.test(clean)) {
      onLoaderStarted();
      return;
    }
    if (/bin returned/i.test(clean)) {
      clearPendingLogFailure();
      setStepDetail('loader', 'Loader payload returned control');
      return;
    }
    if (/===END===/.test(clean)) {
      if (!b.loaderStarted && b.currentStep === 'jailbreak') {
        // Kernel stage ended without a loader log: treat as loader start so we
        // can still look for a receiver.
        onLoaderStarted();
      }
      return;
    }
    if (/^\[-\]/.test(line) || /\[-\]/.test(line.slice(0, 4))) {
      if (/Unable to cleanup/i.test(clean)) return; // Wobkot cleanup warning after success
      if (/Unsupported user agent|Unsupported console/i.test(clean)) {
        failBoot(clean, { title: 'This browser cannot run Wobkot', note: 'Wobkot needs the PS4 browser and a supported firmware.' });
        return;
      }
      b.lastErrorLine = clean;
      scheduleLogFailure(clean);
    }
  }

  Oma.onJailbreakSuccess = function () {
    var b = state.boot;
    if (!b || b.mode !== 'real' || !b.active || b.completed || b.failed) return;
    clearPendingLogFailure();
    if (b.directWriteInProgress) {
      b.pendingJailbreak = true;
      return;
    }
    if (b.filesDelivered && (b.bootRequested || b.directWriteDone)) {
      bootAioLoader();
      return;
    }
    if (b.bootSkipped && b.filesDelivered) {
      completeBoot(b.summary || { bootSkipped: true });
      return;
    }
    if ((state.manifest.fallback || {}).enabled !== false && directWriteAvailable()) {
      startDirectWriteFallback(true);
      return;
    }
    if (!b.loaderStarted) {
      onLoaderStarted();
      return;
    }
    if (b.filesDelivered && b.receiverHealthy && b.summary) {
      completeBoot(b.summary);
      return;
    }
    failBoot('The loader payload returned before the file handoff finished, so the Linux loader was not started.', {
      title: 'Loader returned early',
      note: 'Reload the page and press Boot OmaPS4 again. If the receiver exits immediately, check the loader build; the engine log shows the last Wobkot line.'
    });
  };

  function clearReturnWatchdog() {
    var b = state.boot;
    if (b && b.returnWatchdogTimer) {
      clearTimeout(b.returnWatchdogTimer);
      b.returnWatchdogTimer = null;
    }
  }

  function startReturnWatchdog(ms) {
    var b = state.boot;
    clearReturnWatchdog();
    var waitMs = ms || 25000;
    b.returnWatchdogTimer = setTimeout(function () {
      b.returnWatchdogTimer = null;
      if (!state.boot || state.boot !== b || !b.active || b.failed || b.completed || b.bootingLinux) return;
      failBoot('Wobkot did not get control back after the file receiver returned within ' + Math.round(waitMs / 1000) + ' seconds.', {
        title: 'Loader did not return control',
        note: 'The receiver exits after /boot (or after its idle timeout) so Wobkot can call jailbreakSuccess() and start the Linux loader. Check the engine log, then reload and try again.'
      });
    }, waitMs);
  }

  // Fallback image check without localhost HTTP: open the image and read the
  // ext4 superblock magic (0x53EF at offset 1080) with Wobkot fn.open/fn.read.
  function directProbeImage() {
    var cfg = imageCheckConfig();
    var path = cfg.path || '/user/home/omarchy-ps4.img';
    try {
      var fd = fn.open.invoke(path, 0, 0);
      if (!(fd >= 0)) return { known: true, exists: false, valid: false, state: 'missing', path: path, size: 0 };
      var ab = new ArrayBuffer(1082);
      var n = Number(fn.read.invoke(fd, ab.data(), 1082));
      try { fn.close.invoke(fd); } catch (e) {}
      var ext4 = false;
      if (n >= 1082) {
        var u8 = new Uint8Array(ab);
        ext4 = (u8[1080] === 0x53 && u8[1081] === 0xEF);
      }
      return { known: true, exists: true, valid: ext4, ext4: ext4, state: ext4 ? 'installed' : 'invalid', path: path, size: 0 };
    } catch (e) {
      return { known: false, path: path, error: String(e && e.message || e) };
    }
  }

  function directWriteAvailable() {
    try {
      return typeof fn !== 'undefined' && fn && fn.open && fn.write && fn.close &&
        typeof global.load_bin === 'function' &&
        typeof ArrayBuffer.prototype.data === 'function';
    } catch (e) {
      return false;
    }
  }

  function writeArrayBufferDirect(path, ab) {
    var O_WRONLY = 1, O_CREAT = 0x200, O_TRUNC = 0x400;
    var fd = fn.open.invoke(path, O_WRONLY | O_CREAT | O_TRUNC, 420);
    if (!(fd >= 0)) throw new Error('open failed for ' + path + ' (fd ' + fd + ')');
    var base = ab.data();
    try {
      var off = 0;
      while (off < ab.byteLength) {
        var want = Math.min(1048576, ab.byteLength - off);
        var w = Number(fn.write.invoke(fd, base.add(off), want));
        if (!(w > 0)) throw new Error('write failed for ' + path + ' at offset ' + off + ' (wrote ' + w + ')');
        off += w;
      }
    } finally {
      try { fn.close.invoke(fd); } catch (e) {}
    }
    return ab.byteLength;
  }

  // Fallback A from loader DESIGN.md: when HTTPS -> http://127.0.0.1:9022 is
  // blocked (or the receiver is unreachable), fetch the boot files same-origin
  // and write them with Wobkot's own fn.open/write/close syscall wrappers. The
  // receiver creates /data/linux/boot and /user/home before listening, then
  // exits after its idle timeout; jailbreakSuccess() starts the Linux loader.
  function directOpen(path) {
    var O_WRONLY = 1, O_CREAT = 0x200, O_TRUNC = 0x400;
    var fd = fn.open.invoke(path, O_WRONLY | O_CREAT | O_TRUNC, 420);
    if (!(fd >= 0)) throw new Error('open failed for ' + path + ' (fd ' + fd + ')');
    return fd;
  }

  function directWriteBuffer(fd, ab, path) {
    var base = ab.data();
    var off = 0;
    while (off < ab.byteLength) {
      var want = Math.min(1048576, ab.byteLength - off);
      var w = Number(fn.write.invoke(fd, base.add(off), want));
      if (!(w > 0)) throw new Error('write failed for ' + path + ' at offset ' + off + ' (wrote ' + w + ')');
      off += w;
    }
    return off;
  }

  // Fallback A (rootfs-aware): stream the 9 x 64 MiB rootfs parts and the boot
  // files directly with Wobkot fn.open/write/close when 127.0.0.1:9022 is
  // unreachable (e.g. HTTPS -> HTTP loopback blocked). Only one part is held in
  // memory at a time; the full 575 MB image is never buffered.
  function startDirectWriteFallback(afterReturn) {
    var b = state.boot;
    if (!b || !b.active || b.failed || b.completed || b.directWriteInProgress || b.directWriteDone) return;
    if (!directWriteAvailable()) {
      if (afterReturn) failBoot('The direct-write fallback is unavailable because Wobkot syscalls were not found.', { title: 'Direct write fallback unavailable' });
      return;
    }
    b.directWrite = true;
    b.directWriteInProgress = true;
    b.currentStep = 'installer';
    if (b.pollTimer) { clearTimeout(b.pollTimer); b.pollTimer = null; }
    b.receiverPollStarted = false;
    hideBootMessage();
    setStep('jailbreak', 'done');
    setStep('loader', 'done');
    setStepDetail('loader', 'Receiver running · using direct write fallback');
    setStep('installer', 'active');
    setStepDetail('installer', 'Writing root filesystem and boot files directly');
    var probed = directProbeImage();
    applyImageDecision({ source: 'direct-probe', image: probed, rootfsNeeded: !(probed.known && probed.valid === true) });
    var directRfs = bootRootfsFile();
    setProgress(60, 'Direct write', 'Localhost HTTP is unavailable; writing the needed files directly with Wobkot syscalls.');
    setBootTitle(directRfs ? 'Writing root filesystem directly' : 'Writing boot files directly', directRfs ? 'The loader receiver is not reachable over localhost, so the portal is streaming the rootfs image and boot files with Wobkot kernel syscalls — one 64 MiB part in memory at a time.' : 'Existing OmaPS4 image found — skipping the 575 MB rootfs. Writing only the known-good boot files with Wobkot kernel syscalls.');
    appendEngine('[*] OmaPS4 portal: starting direct-write fallback (no localhost HTTP); image ' + (probed.known && probed.valid ? 'found — rootfs skipped' : 'missing/invalid — rootfs first') + '.\n');
    renderDeliveryList();
    show(dom.bootDelivery, true);
    var files = bootDeliveryFiles();
    var totalBytes = 0;
    for (var t = 0; t < files.length; t++) totalBytes += Number(files[t].size || 0);
    setText(dom.deliveryBytes, '0 B / ' + fmtBytes(totalBytes));
    var token = b.token;
    var doneBytes = 0;
    var chain = Promise.resolve();
    files.forEach(function (file) {
      chain = chain.then(function () {
        if (!state.boot || state.boot !== b || token.cancelled) throw new Error('cancelled');
        var ref = b.deliveryRows[file.id];
        var parts = T.fileParts ? T.fileParts(file) : null;
        if (parts) {
          var fd = directOpen(file.targetPath);
          var partDone = 0;
          var partCount = parts.length;
          var verifiedParts = 0;
          setFileStatus(file.id, 'Writing part 1/' + partCount, 'active');
          if (ref) { ref.status.textContent = 'Writing part 1/' + partCount; ref.status.className = 'delivery-status is-active'; }
          setStepDetail('installer', 'Direct-writing root filesystem image — part 1/' + partCount);
          updateRootfsPanel({ badge: 'Writing part 1/' + partCount, note: 'Writing the root filesystem image directly to ' + file.targetPath + ' — part 1 of ' + partCount + '.' });
          var partChain = Promise.resolve();
          parts.forEach(function (part, pi) {
            partChain = partChain.then(function () {
              if (!state.boot || state.boot !== b || token.cancelled) throw new Error('cancelled');
              var n = pi + 1;
              updateRootfsPanel({ badge: 'Fetching part ' + n + '/' + partCount, pct: Math.round((partDone / file.size) * 100), note: 'Fetching part ' + n + ' of ' + partCount + ' from the mirror…' });
              setFileStatus(file.id, 'Fetching part ' + n + '/' + partCount, 'active');
              if (ref) { ref.status.textContent = 'Fetching part ' + n + '/' + partCount; ref.status.className = 'delivery-status is-active'; }
              return T.fetchPartBytes(file, part, function (p) {
                if (!state.boot || state.boot !== b || token.cancelled) return;
                var total = p.total || part.size || 0;
                var pct = total > 0 ? Math.min(100, Math.round((p.loaded / total) * 100)) : 0;
                updateRootfsPanel({ badge: 'Fetching part ' + n + '/' + partCount, pct: Math.round((partDone / file.size) * 100), note: 'Part ' + n + ' of ' + partCount + ' — ' + pct + '% downloaded (' + fmtBytes(p.loaded) + ' / ' + fmtBytes(total) + ').' });
              }).then(function (bytes) {
                if (!state.boot || state.boot !== b || token.cancelled) throw new Error('cancelled');
                if (part.size !== null && part.size !== undefined && bytes.length !== part.size) {
                  throw new Error(file.filename + ' part ' + n + '/' + partCount + ' is ' + bytes.length + ' bytes, expected ' + part.size);
                }
                return T.sha256Hex(bytes).then(function (actual) {
                  if (part.sha256 && actual !== null && actual.toLowerCase() !== String(part.sha256).toLowerCase()) {
                    throw new Error('Root filesystem image part ' + n + '/' + partCount + ' failed its SHA-256 check');
                  }
                  if (part.sha256 && actual === null) appendEngine('[*] OmaPS4 portal: browser SHA-256 unavailable; loader verifies whole rootfs image.\n');
                  if (part.sha256 && actual !== null) verifiedParts += 1;
                  updateRootfsPanel({ badge: 'Writing part ' + n + '/' + partCount, pct: Math.round((partDone / file.size) * 100), note: 'Part ' + n + ' of ' + partCount + ' verified — writing ' + fmtBytes(bytes.length) + ' directly at offset ' + fmtBytes(part.offset) + '.' });
                  setFileStatus(file.id, 'Writing part ' + n + '/' + partCount, 'active');
                  if (ref) { ref.status.textContent = 'Writing part ' + n + '/' + partCount; ref.status.className = 'delivery-status is-active'; }
                  return bytes;
                });
              }).then(function (bytes) {
                if (!state.boot || state.boot !== b || token.cancelled) throw new Error('cancelled');
                directWriteBuffer(fd, bytes.buffer, file.targetPath);
                partDone += bytes.length;
                doneBytes += bytes.length;
                var filePct = file.size > 0 ? Math.min(100, Math.round((partDone / file.size) * 100)) : 100;
                if (ref) {
                  ref.bytes.textContent = fmtBytes(partDone) + ' / ' + fmtBytes(file.size);
                  ref.pct.textContent = filePct + '%';
                  ref.fill.style.transform = 'scaleX(' + (filePct / 100) + ')';
                  ref.status.textContent = 'Writing ' + filePct + '%';
                }
                updateRootfsPanel({ badge: 'Writing ' + filePct + '%', pct: filePct, note: 'Part ' + n + ' of ' + partCount + ' written · ' + fmtBytes(partDone) + ' of ' + fmtBytes(file.size) + ' (' + filePct + '%).' });
                setFileStatus(file.id, 'Writing ' + filePct + '%', 'active');
                setText(dom.deliveryBytes, fmtBytes(doneBytes) + ' / ' + fmtBytes(totalBytes));
                setProgress(60 + Math.round((doneBytes / Math.max(1, totalBytes)) * 35), 'Direct write', 'Wrote ' + fmtBytes(partDone) + ' of the root filesystem image directly.');
                setStepDetail('installer', 'Direct-writing root filesystem image — ' + filePct + '%');
              });
            });
          });
          return partChain.then(function () {
            try { fn.close.invoke(fd); } catch (e) {}
            if (token.cancelled) throw new Error('cancelled');
            if (file.size !== null && file.size !== undefined && partDone !== file.size) throw new Error(file.filename + ' written ' + partDone + ' bytes, expected ' + file.size);
            if (ref) {
              ref.fill.style.transform = 'scaleX(1)';
              ref.pct.textContent = '100%';
              ref.bytes.textContent = fmtBytes(file.size) + ' / ' + fmtBytes(file.size);
              ref.status.textContent = 'Image ready';
              ref.status.className = 'delivery-status is-done';
            }
            setFileStatus(file.id, 'Image ready', 'done');
            updateRootfsPanel({
              badge: 'Image ready',
              pct: 100,
              ready: true,
              note: (verifiedParts === partCount ? partCount + '/' + partCount + ' part hashes verified; ' : '') + fmtBytes(file.size) + ' written directly to ' + file.targetPath + '.'
            });
            setBootTitle('Image ready — writing boot files directly', 'The root filesystem image is in place. Now writing the kernel, initramfs and bootargs directly.');
            setStepDetail('installer', 'Root filesystem image ready → boot files');
            appendEngine('[*] OmaPS4 portal: rootfs image ready via direct write (' + fmtBytes(file.size) + ', ' + partCount + ' parts, ' + verifiedParts + '/' + partCount + ' part hashes verified) -> ' + file.targetPath + '\n');
          }, function (err) {
            try { fn.close.invoke(fd); } catch (e) {}
            throw err;
          });
        }
        setFileStatus(file.id, 'Fetching', 'active');
        if (ref) { ref.status.textContent = 'Fetching'; ref.status.className = 'delivery-status is-active'; }
        setStepDetail('installer', 'Fetching ' + file.filename + ' from this site');
        return T.fetchFileBytes(file, function (p) {
          if (!state.boot || state.boot !== b || token.cancelled) return;
          var total = p.total || file.size || 0;
          var pct = total > 0 ? Math.min(100, Math.round((p.loaded / total) * 100)) : 0;
          setFileStatus(file.id, 'Fetching ' + pct + '%', 'active');
          if (ref) { ref.bytes.textContent = fmtBytes(p.loaded) + ' / ' + fmtBytes(total); ref.pct.textContent = pct + '%'; ref.fill.style.transform = 'scaleX(' + (pct / 100) + ')'; ref.status.textContent = 'Fetching ' + pct + '%'; }
          setStepDetail('installer', 'Fetching ' + file.filename + ' — ' + pct + '%');
        }).then(function (bytes) {
          if (!state.boot || state.boot !== b || token.cancelled) throw new Error('cancelled');
          if (file.size !== null && file.size !== undefined && bytes.length !== file.size) throw new Error(file.filename + ' is ' + bytes.length + ' bytes, expected ' + file.size);
          return T.sha256Hex(bytes).then(function (actual) {
            if (file.sha256 && actual !== null && actual.toLowerCase() !== String(file.sha256).toLowerCase()) throw new Error(file.filename + ' failed its SHA-256 check');
            if (file.sha256 && actual === null) appendEngine('[*] OmaPS4 portal: browser SHA-256 unavailable; loader verifies ' + file.filename + '.\n');
            setFileStatus(file.id, 'Writing', 'active');
            if (ref) { ref.status.textContent = 'Writing'; ref.status.className = 'delivery-status is-active'; ref.bytes.textContent = '0 B / ' + fmtBytes(bytes.length); ref.pct.textContent = '0%'; ref.fill.style.transform = 'scaleX(0)'; }
            var fd = directOpen(file.targetPath);
            try { directWriteBuffer(fd, bytes.buffer, file.targetPath); } finally { try { fn.close.invoke(fd); } catch (e) {} }
            doneBytes += bytes.length;
            if (ref) { ref.fill.style.transform = 'scaleX(1)'; ref.pct.textContent = '100%'; ref.bytes.textContent = fmtBytes(bytes.length) + ' / ' + fmtBytes(bytes.length); ref.status.textContent = 'Written'; ref.status.className = 'delivery-status is-done'; }
            setFileStatus(file.id, 'Written', 'done');
            var overall = totalBytes > 0 ? Math.min(1, doneBytes / totalBytes) : 0;
            setProgress(60 + Math.round(overall * 35), 'Direct write', 'Wrote ' + file.filename + ' directly to ' + file.targetPath + '.');
            setText(dom.deliveryBytes, fmtBytes(doneBytes) + ' / ' + fmtBytes(totalBytes));
            setStepDetail('installer', 'Wrote ' + file.filename + ' directly');
            appendEngine('[*] OmaPS4 portal: direct-wrote ' + file.filename + ' (' + fmtBytes(bytes.length) + ') to ' + file.targetPath + '\n');
          });
        });
      });
    });
    chain.then(function () {
      if (!state.boot || state.boot !== b || token.cancelled) return;
      b.directWriteInProgress = false;
      b.directWriteDone = true;
      b.filesDelivered = true;
      var rfs = activeRootfsFile();
      b.summary = { files: [], totalBytes: totalBytes, uploadedBytes: doneBytes, booted: false, bootSkipped: false, directWrite: true, rootfs: rfs ? { bytes: Number(rfs.size || 0), directWrite: true } : null };
      setStepDetail('installer', 'Files written directly');
      setProgress(95, 'Waiting for the loader', 'Root filesystem image and boot files are on the console. Waiting for the receiver to exit so Wobkot can start the Linux loader.');
      setBootTitle('Waiting for the loader', 'The image and boot files are written directly. The receiver exits after its idle timeout, then Wobkot starts the OmaPS4 Linux loader.');
      if (b.pendingJailbreak || afterReturn) {
        bootAioLoader();
        return;
      }
      b.currentStep = 'loader';
      startReturnWatchdog(35000);
    }).catch(function (err) {
      if (!state.boot || state.boot !== b) return;
      b.directWriteInProgress = false;
      if (token && token.cancelled) return;
      failBoot('Direct write fallback failed: ' + ((err && err.message) || err), {
        title: 'Direct write fallback failed',
        note: 'A partial file may be left on the console. Reload and try again; if localhost HTTP is blocked and direct write also fails, serve the portal over plain HTTP (Fallback B in the loader design).'
      });
    });
  }

  // Second-stage handoff: Wobkot joins the receiver payload, then calls
  // jailbreakSuccess() once it returns. We use Wobkot's own global load_bin()
  // to run the manifest-declared Linux loader (14.02 AIO raw .bin), which
  // reads /data/linux/boot/* and kexecs the kernel. sessionStorage payload_path
  // intentionally stays pointed at the file receiver.
  function bootAioLoader() {
    var b = state.boot;
    if (!b || !b.active || b.failed || b.completed || b.bootingLinux) return;
    clearReturnWatchdog();
    b.bootingLinux = true;
    b.currentStep = 'installer';
    b.bootRequested = true;
    b.filesDelivered = true;
    var loader = (state.manifest && state.manifest.loader) || {};
    var loaderPath = loader.path || b.bootNext || 'payloads/linux-2048mb-14.02.bin';
    var loaderLabel = loader.label || 'PS4 Linux Payloads AIO 14.02';
    setStep('jailbreak', 'done');
    setStep('loader', 'done');
    setStepDetail('loader', 'Receiver returned control');
    setStep('installer', 'active');
    setStepDetail('installer', 'Starting ' + loaderLabel);
    setProgress(98, 'Booting Linux', 'Launching ' + loaderLabel + ' (' + loaderPath + ')…');
    setBootTitle('Booting Linux…', 'The OmaPS4 installer is starting. The console display may switch now.');
    appendEngine('[*] OmaPS4 portal: receiver returned; starting second-stage Linux loader ' + loaderPath + '\n');
    var loadBin = global.load_bin;
    if (typeof loadBin !== 'function') {
      failBoot('Wobkot global load_bin() is not available to start the Linux loader.', { title: 'Linux loader did not start' });
      return;
    }
    var result;
    try {
      result = loadBin(loaderPath);
    } catch (err) {
      failBoot('Could not start the Linux loader: ' + ((err && err.message) || err), { title: 'Linux loader did not start' });
      return;
    }
    Promise.resolve(result).then(function () {
      if (!state.boot || state.boot !== b || b.failed || b.completed) return;
      b.completed = true;
      b.endedAt = Date.now();
      clearBootTimers();
      updateElapsed();
      setStep('installer', 'done');
      setStepDetail('installer', 'Linux loader returned');
      setProgress(100, 'Booting Linux', 'The OmaPS4 Linux loader has run; the console is switching to the installer.');
      setBootTitle('OmaPS4 is taking over', 'The Linux loader ran. The console display may switch to the installer now.');
      showBootMessage({
        kind: 'notice',
        title: 'Handoff complete',
        reason: 'The OmaPS4 Linux loader was started.',
        note: 'You can leave this page open or close it; the console is booting OmaPS4.',
        primaryAction: 'close',
        primaryLabel: 'Close'
      });
      updateEngineMeta();
      updateBootActions();
    }, function (err) {
      if (!state.boot || state.boot !== b || b.failed || b.completed) return;
      failBoot('The Linux loader failed to start: ' + ((err && err.message) || err), { title: 'Linux loader did not start' });
    });
    b.timers.push(setTimeout(function () {
      if (!state.boot || state.boot !== b || b.failed || b.completed) return;
      setProgress(100, 'Booting Linux', 'The OmaPS4 Linux loader is starting; the console is switching to the installer.');
      setStepDetail('installer', 'Linux loader running');
      if (!b.primaryAction) {
        b.primaryAction = 'close';
        b.primaryLabel = 'Close';
        updateBootActions();
      }
    }, 1200));
  }

  // ---------------------------------------------------------------------------
  // Loader / receiver / file delivery
  // ---------------------------------------------------------------------------
  function onLoaderStarted() {
    var b = state.boot;
    if (!b || b.mode !== 'real' || !b.active || b.failed || b.completed) return;
    if (b.loaderStarted && b.receiverPollStarted) return;
    clearPendingLogFailure();
    b.loaderStarted = true;
    b.currentStep = 'loader';
    setStep('jailbreak', 'done');
    setStepDetail('jailbreak', 'Wobkot finished — root credentials patched');
    setProgress(60, 'Loader handoff', 'The OmaPS4 loader payload is running on the PS4.');
    setBootTitle('Starting the loader', 'The jailbreak worked. Waiting for the loader payload to open its file receiver.');
    appendEngine('[*] OmaPS4 portal: loader payload started; waiting for file receiver.\n');
    if (!b.receiverPollStarted) beginFileHandoff();
  }

  function beginFileHandoff() {
    var b = state.boot;
    if (!b || !b.active) return;
    clearPendingLogFailure();
    if (b.pollTimer) { clearTimeout(b.pollTimer); b.pollTimer = null; }
    if (b.token) b.token.cancelled = true;
    b.token = { cancelled: false };
    b.failed = false;
    b.completed = false;
    b.receiverHealthy = false;
    b.receiverPollStarted = false;
    b.bootRequested = false;
    b.filesDelivered = false;
    b.bootSkipped = false;
    b.bootingLinux = false;
    b.bootNext = null;
    b.directWrite = false;
    b.directWriteInProgress = false;
    b.directWriteDone = false;
    b.pendingJailbreak = false;
    b.deliveryFiles = null;
    b.imageInfo = null;
    b.imageDecision = null;
    b.imageChecked = false;
    b.rootfsNeeded = null;
    b.rootfsComplete = false;
    b.rootfsSkippedReason = null;
    b.stateSource = null;
    clearReturnWatchdog();
    resetFileStatuses();
    resetImageState();
    resetRootfsPanel();
    b.currentStep = 'loader';
    hideBootMessage();
    setStep('jailbreak', 'done');
    setStep('loader', 'active');
    setStepDetail('loader', 'Waiting for the loader file receiver');
    setStep('installer', 'queued');
    setStepDetail('installer', 'Waiting for files');
    setProgress(60, 'Loader handoff', 'Probing ' + receiverBase() + ' for the OmaPS4 file receiver.');
    setBootTitle('Loader handoff', 'Jailbreak finished. Waiting for the loader payload to open its file receiver.');
    updateBootActions();
    startReceiverPoll();
  }

  function finishWithoutReceiver() {
    var b = state.boot;
    b.completed = true;
    b.currentStep = 'installer';
    setStep('jailbreak', 'done');
    setStep('loader', 'done');
    setStepDetail('loader', 'Loader running · file handoff disabled');
    setStep('installer', 'skipped');
    setStepDetail('installer', 'File handoff is disabled in this manifest');
    setProgress(100, 'Loader complete', 'File delivery is disabled in this manifest. The loader continues on its own.');
    setBootTitle('Loader handoff complete', 'File delivery is disabled in this manifest, so the portal has nothing more to send.');
    showBootMessage({
      kind: 'notice',
      title: 'File handoff is disabled',
      reason: 'The manifest has receiver.enabled = false, so no files were sent.',
      note: 'Enable the receiver in config/manifest.json once the loader task fixes its localhost endpoint.',
      primaryAction: 'close',
      primaryLabel: 'Close'
    });
    updateDeliverySummary();
    updateEngineMeta();
  }

  function startReceiverPoll() {
    var b = state.boot;
    if (!b || !b.active || b.receiverPollStarted) return;
    var receiver = receiverConfig();
    if (receiver.enabled === false || !receiver.baseUrl) {
      finishWithoutReceiver();
      return;
    }
    b.receiverPollStarted = true;
    var started = Date.now();
    var preview = b.mode === 'preview';
    var maxWait = preview ? Math.min(Number(receiver.readyPollMs) || 4000, 1800) : (Number(receiver.readyPollMs) || 30000);

    function attempt() {
      if (!state.boot || state.boot !== b || !b.active || b.token.cancelled || b.failed || b.completed || b.bootingLinux || b.directWrite || b.directWriteInProgress || b.directWriteDone) return;
      T.probeReceiver(receiver, 2500).then(function (res) {
        if (state.boot !== b || !b.active || b.token.cancelled || b.failed || b.completed || b.bootingLinux || b.directWrite || b.directWriteInProgress || b.directWriteDone) return;
        if (res.ok) {
          state.checks.receiver = res;
          setCheck('receiver', 'pass', 'Ready at ' + receiverBase());
          updateDeliverySummary();
          appendEngine('[*] OmaPS4 portal: receiver ready at ' + receiverBase() + '.\n');
          onReceiverReady(res);
          return;
        }
        state.checks.receiver = res;
        setCheck('receiver', 'warn', 'Not answering at ' + receiverBase() + ' — starts with the loader');
        if (Date.now() - started >= maxWait) {
          onReceiverTimeout(res);
          return;
        }
        b.pollTimer = setTimeout(attempt, 900);
      });
    }
    attempt();
  }

  function onReceiverReady() {
    var b = state.boot;
    b.currentStep = 'installer';
    b.receiverHealthy = true;
    setStep('loader', 'done');
    setStepDetail('loader', 'File receiver ready');
    setStep('installer', 'active');
    setStepDetail('installer', 'Checking the installed image');
    setProgress(65, 'Checking image', 'Receiver ready at ' + receiverBase() + '. Reading GET /state to see whether the installed image is already on the console.');
    setBootTitle(b.mode === 'preview' ? 'Checking the console image (preview)' : 'Checking the console image', 'The receiver reports whether the OmaPS4 image is already installed; if it is valid, the 575 MB rootfs download is skipped automatically.');
    showImageChecking();
    var receiver = receiverConfig();
    var token = b.token;
    T.getState(receiver, receiver.stateTimeoutMs || 4000).then(function (st) {
      if (!state.boot || state.boot !== b || token.cancelled || b.failed || b.completed || b.bootingLinux) return;
      applyImageDecision(st);
      var rfs = bootRootfsFile();
      var bootCount = bootDeliveryFiles().length - (rfs ? 1 : 0);
      var imgFound = !!(b.imageInfo && b.imageInfo.valid);
      if (rfs) {
        var nParts = rfs.parts ? rfs.parts.length : 1;
        setStepDetail('installer', 'Downloading root filesystem first');
        setBootTitle(b.mode === 'preview' ? 'Delivering root filesystem (preview)' : 'Delivering root filesystem first', 'The installed image is missing or not valid, so the rootfs image streams first and then the ' + bootCount + ' known-good boot files. One ' + fmtBytes(rfs.partSizeBytes || (rfs.parts && rfs.parts[0] && rfs.parts[0].size) || 0) + ' part at a time.');
        setProgress(65, 'Root filesystem', 'Receiver ready at ' + receiverBase() + '. Downloading ' + fmtBytes(rfs.size) + ' in ' + nParts + ' parts first, then ' + bootCount + ' boot files.');
        appendEngine('[*] OmaPS4 portal: /state says rootfs is needed — downloading rootfs first, then ' + bootCount + ' boot files.\n');
      } else {
        setStepDetail('installer', imgFound ? 'Image found — sending boot files' : 'Rootfs verified current — sending boot files');
        setBootTitle(b.mode === 'preview' ? 'Sending known-good boot files (preview)' : 'Sending known-good boot files', imgFound ? 'Existing OmaPS4 image found — the 575 MB rootfs download is skipped. Sending the ' + bootCount + ' boot files, then auto-booting.' : 'Rootfs archive is already current for this manifest (verified sha/size) — skipping the download. Sending the ' + bootCount + ' boot files, then auto-booting.');
        setProgress(65, 'Boot files', 'Receiver ready at ' + receiverBase() + '. Rootfs skipped; sending ' + bootCount + ' known-good boot files, then auto-booting.');
        appendEngine('[*] OmaPS4 portal: /state says rootfs is not needed (' + (imgFound ? 'valid installed image found' : 'rootfs archive verified current') + ') — skipping the 575 MB download.\n');
      }
      renderDeliveryList();
      show(dom.bootDelivery, true);
      deliverFiles();
    });
  }

  function onReceiverTimeout(res) {
    var b = state.boot;
    b.receiverPollStarted = false;
    if (b.directWrite || b.directWriteInProgress || b.directWriteDone || b.bootingLinux) return;
    var base = receiverBase();
    if (b.mode === 'preview') {
      b.completed = true;
      setStep('jailbreak', 'done');
      setStep('loader', 'done');
      setStepDetail('loader', 'No receiver answered');
      setStep('installer', 'skipped');
      setStepDetail('installer', 'No receiver to send files to');
      setProgress(100, 'Preview complete', 'No receiver answered at ' + base + '. No files were sent.');
      setBootTitle('Preview complete', 'No loader receiver answered at ' + base + ', so the dry run stopped after the simulated loader stage.');
      showBootMessage({
        kind: 'notice',
        title: 'No receiver answered',
        reason: 'Nothing is listening at ' + base + ' (or the request was blocked).',
        note: 'Start the mock receiver with python3 tests/mock_receiver.py --port 9022, then preview again to exercise the chunked file handoff and boot trigger.',
        primaryAction: 'close',
        primaryLabel: 'Close'
      });
      updateEngineMeta();
      return;
    }
    if ((state.manifest.fallback || {}).enabled !== false && directWriteAvailable()) {
      startDirectWriteFallback(false);
      return;
    }
    b.currentStep = 'loader';
    b.loaderStarted = true;
    setStep('loader', 'active');
    setStepDetail('loader', 'Loader running · receiver silent');
    setStep('installer', 'queued');
    setStepDetail('installer', 'Waiting for the receiver');
    setProgress(62, 'Loader handoff', 'The loader started but no receiver answered at ' + base + '.');
    setBootTitle('Loader running', 'The jailbreak finished, but the loader file receiver has not answered yet.');
    showBootMessage({
      kind: 'notice',
      title: 'The loader is running, but its file receiver is not answering',
      reason: 'No response from ' + base + ' within ' + Math.round((Number((state.manifest.receiver || {}).readyPollMs) || 30000) / 1000) + ' seconds.',
      note: 'The receiver may still be starting. Retry the handoff; the jailbreak does not need to run again. If it keeps failing, check the engine log and confirm the loader accepts localhost HTTP with CORS.',
      primaryAction: 'retry-delivery',
      primaryLabel: 'Retry file handoff'
    });
    updateEngineMeta();
  }

  function deliverFiles() {
    var b = state.boot;
    var files = bootDeliveryFiles();
    var manifest = Object.assign({}, state.manifest, { files: files, receiver: receiverConfig() });
    var token = b.token;
    var totalBytes = 0;
    for (var i = 0; i < files.length; i++) totalBytes += Number(files[i].size || 0);
    setText(dom.deliveryBytes, '0 B / ' + fmtBytes(totalBytes));

    var rootfsFile = bootRootfsFile();
    var fetchProgress = coalesceProgress(function (file, p) {
      if (!state.boot || state.boot !== b || token.cancelled) return;
      var ref = b.deliveryRows[file.id];
      var total = p.total || (p.part && p.part.size) || file.size || 0;
      var pct = total > 0 ? Math.min(100, Math.round((p.loaded / total) * 100)) : 0;
      if (p.partIndex !== undefined) {
        var n = p.partIndex + 1;
        var count = p.partCount;
        if (ref) {
          ref.bytes.textContent = 'Part ' + n + '/' + count + ' · ' + fmtBytes(p.loaded) + ' / ' + fmtBytes(total);
          ref.status.textContent = 'Fetching part ' + n + '/' + count + ' · ' + pct + '%';
        }
        setFileStatus(file.id, 'Part ' + n + '/' + count + ' fetch ' + pct + '%', 'active');
        if (isRootfsFile(file)) {
          updateRootfsPanel({ badge: 'Fetching part ' + n + '/' + count, note: 'Part ' + n + ' of ' + count + ' — ' + pct + '% downloaded from the mirror (' + fmtBytes(p.loaded) + ' / ' + fmtBytes(total) + ').' });
          setStepDetail('installer', 'Root filesystem image — fetching part ' + n + '/' + count + ' (' + pct + '%)');
        }
        return;
      }
      if (ref) {
        ref.bytes.textContent = fmtBytes(p.loaded) + ' / ' + fmtBytes(total);
        ref.pct.textContent = pct + '%';
        ref.fill.style.transform = 'scaleX(' + (pct / 100) + ')';
        ref.status.textContent = 'Fetching ' + pct + '%';
      }
      setFileStatus(file.id, 'Fetching ' + pct + '%', 'active');
      setStepDetail('installer', 'Fetching ' + file.filename + ' — ' + pct + '%');
    }, 120);
    var hooks = {
      onFileStart: function (file, meta) {
        if (!state.boot || state.boot !== b || token.cancelled) return;
        fetchProgress.cancel();
        var multipart = !!(meta && meta.multipart) || isRootfsFile(file);
        var nPart = file.parts ? file.parts.length : 1;
        setFileStatus(file.id, multipart ? 'Fetching part 1/' + nPart : 'Fetching', 'active');
        var ref = b.deliveryRows[file.id];
        if (ref) {
          ref.status.textContent = multipart ? 'Fetching part 1/' + nPart : 'Fetching';
          ref.status.className = 'delivery-status is-active';
        }
        if (isRootfsFile(file)) {
          setBootTitle(b.mode === 'preview' ? 'Delivering root filesystem (preview)' : 'Delivering root filesystem first', 'The root filesystem image streams first so the installer has it ready before the kernel boots.');
          setStepDetail('installer', 'Root filesystem image — fetching part 1/' + nPart);
          updateRootfsPanel({ badge: 'Fetching part 1/' + nPart, note: 'Fetching part 1 of ' + nPart + ' from the public mirror…' });
        } else {
          setStepDetail('installer', 'Fetching ' + file.filename + ' from this site');
        }
      },
      onPartStart: function (file, part, partIndex, partCount) {
        if (!state.boot || state.boot !== b || token.cancelled) return;
        fetchProgress.cancel();
        if (!isRootfsFile(file)) return;
        var n = partIndex + 1;
        updateRootfsPanel({ badge: 'Fetching part ' + n + '/' + partCount, note: 'Fetching part ' + n + ' of ' + partCount + ' (' + fmtBytes(part.size) + ') from the mirror…' });
        setFileStatus(file.id, 'Fetching part ' + n + '/' + partCount, 'active');
        var ref = b.deliveryRows[file.id];
        if (ref) { ref.status.textContent = 'Fetching part ' + n + '/' + partCount; ref.status.className = 'delivery-status is-active'; }
        setStepDetail('installer', 'Root filesystem image — fetching part ' + n + '/' + partCount);
      },
      onFetchProgress: fetchProgress,
      onPartFetched: function (file, part, partIndex, partCount, meta) {
        if (!state.boot || state.boot !== b || token.cancelled) return;
        fetchProgress.cancel();
        if (!isRootfsFile(file)) return;
        var n = partIndex + 1;
        var hashNote = meta && meta.hashVerified === true ? 'part SHA-256 verified' : 'part SHA-256 unavailable in this browser; receiver verifies whole image';
        updateRootfsPanel({ badge: 'Sending part ' + n + '/' + partCount, note: 'Part ' + n + '/' + partCount + ' fetched (' + hashNote + ') — sending at offset ' + fmtBytes(part.offset) + '.' });
        setFileStatus(file.id, 'Sending part ' + n + '/' + partCount, 'active');
        var ref = b.deliveryRows[file.id];
        if (ref) { ref.status.textContent = 'Sending part ' + n + '/' + partCount; ref.status.className = 'delivery-status is-active'; }
        setStepDetail('installer', 'Root filesystem image — sending part ' + n + '/' + partCount);
      },
      onFileFetched: function (file) {
        if (!state.boot || state.boot !== b || token.cancelled) return;
        fetchProgress.cancel();
        var ref = b.deliveryRows[file.id];
        if (ref) {
          ref.status.textContent = 'Sending';
          ref.status.className = 'delivery-status is-active';
          ref.bytes.textContent = '0 B / ' + fmtBytes(file.size || 0);
          ref.pct.textContent = '0%';
          ref.fill.style.transform = 'scaleX(0)';
        }
        setFileStatus(file.id, 'Sending', 'active');
      },
      onUploadProgress: function (file, info) {
        if (!state.boot || state.boot !== b || token.cancelled) return;
        var ref = b.deliveryRows[file.id];
        var total = info.total || file.size || 0;
        var filePct = total > 0 ? Math.min(100, Math.round((info.uploaded / total) * 100)) : 0;
        var isRootfs = isRootfsFile(file);
        if (ref) {
          ref.bytes.textContent = fmtBytes(info.uploaded) + ' / ' + fmtBytes(total);
          ref.pct.textContent = filePct + '%';
          ref.fill.style.transform = 'scaleX(' + (filePct / 100) + ')';
          ref.status.textContent = 'Sending ' + filePct + '%';
          ref.status.className = 'delivery-status is-active';
        }
        if (isRootfs) {
          var n = (info.partIndex || 0) + 1;
          var count = info.partCount || (file.parts ? file.parts.length : 1);
          updateRootfsPanel({
            badge: 'Sending part ' + n + '/' + count,
            pct: filePct,
            note: 'Part ' + n + ' of ' + count + ' · ' + fmtBytes(info.uploaded) + ' of ' + fmtBytes(total) + ' delivered (' + filePct + '%).'
          });
          setFileStatus(file.id, 'Sending ' + filePct + '%', 'active');
          setBootTitle(b.mode === 'preview' ? 'Delivering root filesystem (preview)' : 'Delivering root filesystem first', 'Root filesystem image first — ' + filePct + '% delivered. The installer needs the image ready before the kernel boots.');
          setStepDetail('installer', 'Root filesystem image — ' + filePct + '%');
        } else {
          setFileStatus(file.id, 'Sending ' + filePct + '%', 'active');
          setStepDetail('installer', 'Sending ' + file.filename + ' — ' + filePct + '%');
        }
        var overall = totalBytes > 0 ? Math.min(1, info.totalUploaded / totalBytes) : 0;
        var progress = 65 + Math.round(overall * 30);
        setProgress(progress, isRootfs ? 'Root filesystem' : 'Delivering files', 'Sending ' + file.filename + ' — ' + fmtBytes(info.totalUploaded) + ' of ' + fmtBytes(totalBytes) + ' sent.');
        setText(dom.deliveryBytes, fmtBytes(info.totalUploaded) + ' / ' + fmtBytes(totalBytes));
      },
      onFileDone: function (file, result) {
        if (!state.boot || state.boot !== b || token.cancelled) return;
        fetchProgress.cancel();
        var ref = b.deliveryRows[file.id];
        var isRootfs = isRootfsFile(file);
        if (ref) {
          ref.fill.style.transform = 'scaleX(1)';
          ref.pct.textContent = '100%';
          ref.bytes.textContent = fmtBytes(result.bytes) + ' / ' + fmtBytes(result.bytes);
          ref.status.textContent = isRootfs ? 'Image ready' : 'Delivered';
          ref.status.className = 'delivery-status is-done';
        }
        setFileStatus(file.id, isRootfs ? 'Image ready' : 'Delivered', 'done');
        if (isRootfs) {
          var nParts = result.parts || (file.parts ? file.parts.length : 1);
          var hashNote = result.partHashesVerified === nParts ? nParts + '/' + nParts + ' part hashes verified; ' : '';
          updateRootfsPanel({
            badge: 'Image ready',
            pct: 100,
            ready: true,
            note: hashNote + 'whole-image SHA-256 verified by the loader before rename · ' + fmtBytes(result.bytes) + ' ready at ' + (file.targetPath || '/user/home/omarchy-ps4-rootfs.tar.xz') + '.'
          });
          setBootTitle('Image ready — sending boot files', 'The root filesystem image is in place. Now sending the kernel, initramfs and bootargs, then the installer boot.');
          setStepDetail('installer', 'Root filesystem image ready → boot files');
          appendEngine('[*] OmaPS4 portal: rootfs image ready (' + fmtBytes(result.bytes) + ', ' + nParts + ' parts, part hashes verified, receiver verified whole-image sha256) -> ' + (file.targetPath || '') + '\n');
        } else {
          appendEngine('[*] OmaPS4 portal: delivered ' + file.filename + ' (' + fmtBytes(result.bytes) + (result.hashVerified ? ', sha256 ok' : ', receiver verifies sha256') + ') to ' + (file.targetPath || 'loader') + '\n');
        }
      },
      onBootStart: function () {
        if (!state.boot || state.boot !== b || token.cancelled) return;
        var rfsReady = !!rootfsFile && !!(b.deliveryRows && b.deliveryRows[rootfsFile.id] && b.deliveryRows[rootfsFile.id].status.textContent === 'Image ready');
        var imgFound = !!(b.imageInfo && b.imageInfo.valid);
        var bootNote = rfsReady ? 'Root filesystem image is ready and all files are delivered.' : (imgFound ? 'Existing OmaPS4 image found; all known-good boot files are delivered.' : 'All files are delivered.');
        setProgress(97, 'Starting installer', bootNote + ' Asking the loader to start the installer.');
        setStepDetail('installer', rfsReady ? 'Image ready · starting the installer' : (imgFound ? 'Image found · starting the installer' : 'Starting the installer'));
        appendEngine('[*] OmaPS4 portal: requesting installer boot (' + (rfsReady ? 'rootfs image ready' : (imgFound ? 'existing image found — rootfs skipped' : 'boot files ready')) + ').\n');
      },
      onBootDone: function (res) {
        if (!state.boot || state.boot !== b) return;
        if (res && !res.skipped) {
          b.bootRequested = true;
          b.filesDelivered = true;
          b.bootNext = (res.info && typeof res.info.next === 'string') ? res.info.next : null;
          if (b.bootNext) appendEngine('[*] OmaPS4 portal: receiver asked for next payload ' + b.bootNext + '\n');
        }
      }
    };

    T.deliverAll(manifest, hooks, token).then(function (summary) {
      if (!state.boot || state.boot !== b || token.cancelled) return;
      if (b.bootingLinux || b.completed || b.failed) return;
      var hasLoaderPath = !!((state.manifest.loader && state.manifest.loader.path) || b.bootNext);
      if (b.mode === 'real' && summary && summary.booted && hasLoaderPath) {
        b.filesDelivered = true;
        b.bootRequested = true;
        b.summary = summary;
        b.currentStep = 'installer';
        setStep('jailbreak', 'done');
        setStep('loader', 'done');
        setStepDetail('loader', 'File receiver complete');
        setStep('installer', 'active');
        setStepDetail('installer', 'Waiting for the receiver to return control');
        setProgress(97, 'Booting Linux', 'Files are with the loader. Waiting for the receiver to return control to Wobkot…');
        setBootTitle('Booting Linux…', 'The boot files are delivered. The loader is handing control back so Wobkot can start the OmaPS4 Linux loader.');
        appendEngine('[*] OmaPS4 portal: files delivered and /boot accepted; waiting for receiver to return.\n');
        updateBootActions();
        startReturnWatchdog();
        return;
      }
      completeBoot(summary);
    }).catch(function (err) {
      if (!state.boot || state.boot !== b) return;
      if ((err && err.code === 'cancelled') || token.cancelled) return;
      handleDeliveryError(err);
    });
  }

  function handleDeliveryError(err) {
    var b = state.boot;
    var message = (err && err.message) || String(err || 'File handoff failed');
    var failedRootfs = !!(err && err.file && isRootfsFile(err.file));
    if (err && err.file && err.file.id) {
      setFileStatus(err.file.id, 'Failed', 'error');
      var ref = b.deliveryRows[err.file.id];
      if (ref) { ref.status.textContent = 'Failed'; ref.status.className = 'delivery-status is-error'; }
    }
    if (failedRootfs) {
      updateRootfsPanel({ badge: 'Failed', error: true, note: 'Root filesystem image failed before it was ready — the boot request was not sent.' });
    }
    b.currentStep = 'installer';
    b.failed = true;
    b.token && (b.token.cancelled = true);
    clearBootTimers();
    b.endedAt = Date.now();
    updateElapsed();
    setStep('installer', 'error');
    setStepDetail('installer', failedRootfs ? 'Root filesystem image failed' : 'File handoff stopped');
    setProgress(b.progress, 'Stopped', failedRootfs ? 'Root filesystem image failed before the boot request.' : 'File handoff stopped before the installer started.');
    setBootTitle(failedRootfs ? 'Root filesystem image failed' : 'File handoff stopped', failedRootfs ? 'The rootfs image must be ready before the kernel boots; /boot was not called.' : 'The loader is still running; the portal could not finish sending the boot files.');
    showBootMessage({
      kind: 'error',
      title: failedRootfs ? 'Root filesystem image failed' : 'File handoff stopped',
      reason: message,
      note: failedRootfs ? 'The rootfs image is required before /boot, so nothing was sent to the installer. Fix the mirror or connection and retry; the image is re-sent from the start. The loader is still running, so the exploit does not need to run again.' : 'Retry the handoff without re-running the exploit. Files are re-sent from the start. If the receiver keeps failing, check the engine log and the receiver endpoint.',
      primaryAction: 'retry-delivery',
      primaryLabel: 'Retry file handoff'
    });
    if (b.minimized) restoreBootOverlay();
    updateEngineMeta();
    updateDeliverySummary();
  }

  function completeBoot(summary) {
    var b = state.boot;
    if (!b || !b.active || b.failed || b.completed) return;
    b.completed = true;
    b.summary = summary;
    b.endedAt = Date.now();
    clearBootTimers();
    updateElapsed();
    var preview = b.mode === 'preview';
    var bootSkipped = !!(summary && summary.bootSkipped);
    var rootfsReady = !!(summary && summary.rootfs && (Number(summary.rootfs.bytes) > 0 || summary.rootfs.directWrite));
    var imageFound = !!(b.imageInfo && b.imageInfo.valid);
    var imageReused = !rootfsReady && (imageFound || !!(b.imageChecked && !b.rootfsNeeded));
    setStep('jailbreak', 'done');
    setStep('loader', 'done');
    setStep('installer', 'done');
    setStepDetail('jailbreak', preview ? 'Simulated Wobkot jailbreak' : 'Wobkot finished — root credentials patched');
    setStepDetail('loader', preview ? 'Simulated loader handoff' : 'Loader payload running');
    setStepDetail('installer', rootfsReady ? (bootSkipped ? 'Image ready · files handed off' : (preview ? 'Image ready · boot trigger called' : 'Image ready · installer boot requested')) : (imageReused ? (bootSkipped ? 'Image found · files handed off' : (preview ? 'Image found · boot trigger called' : 'Image found · installer boot requested')) : (bootSkipped ? 'Files handed off' : (preview ? 'Boot trigger called' : 'Installer boot requested'))));
    setProgress(100, 'Complete', preview ? (rootfsReady ? 'Preview finished — rootfs image ready and boot files delivered.' : (imageReused ? 'Preview finished — existing image reused, boot files delivered.' : 'Preview finished — no exploit was run.')) : (rootfsReady ? 'Root filesystem image ready and all files delivered.' : (imageReused ? 'Existing OmaPS4 image found — rootfs skipped and all boot files delivered.' : 'All files are delivered.')));
    if (dom.bootError && !dom.bootError.hidden) hideBootMessage();
    if (preview) {
      setBootTitle('Preview complete', bootSkipped ? (rootfsReady ? 'The rootfs image and boot files were fetched and sent to the test receiver. The boot trigger is disabled in this manifest.' : (imageReused ? 'Existing image or verified rootfs reused — the boot files were fetched and sent to the test receiver. The boot trigger is disabled in this manifest.' : 'All files were fetched and sent to the test receiver. The boot trigger is disabled in this manifest.')) : (rootfsReady ? 'Root filesystem image first, then the boot files: all were fetched, sent in chunks to the receiver, and the boot trigger was called. On the PS4, the installer would take over with the image ready now.' : (imageReused ? 'Existing OmaPS4 image found — the 575 MB rootfs download was skipped; the boot files were fetched, sent in chunks, and the boot trigger was called. On the PS4, the installer would boot the existing image now.' : 'All files were fetched, sent in chunks to the receiver, and the boot trigger was called. On the PS4, the installer would take over now.')));
    } else {
      setBootTitle('OmaPS4 is taking over', bootSkipped ? (rootfsReady ? 'The rootfs image and boot files are with the loader. The loader will continue into the installer.' : (imageReused ? 'The boot files are with the loader; the existing image is already on the console. The loader will continue into the installer.' : 'All boot files are with the loader. The loader will continue into the installer.')) : (rootfsReady ? 'The root filesystem image is ready and the boot files are delivered. The installer boot has been requested; the console display may switch to the installer now.' : (imageReused ? 'The existing OmaPS4 image was found, the boot files are delivered, and the installer boot has been requested; the console display may switch to the installer now.' : 'All boot files are delivered and the installer boot has been requested. The console display may switch to the installer now.')));
    }
    showBootMessage({
      kind: 'notice',
      title: preview ? 'Dry run complete' : 'Handoff complete',
      reason: preview ? 'Preview only — Wobkot was not loaded and nothing was exploited.' : (bootSkipped ? 'Files were delivered; the boot trigger is disabled in this manifest.' : (rootfsReady ? 'Root filesystem image is ready, all boot files are delivered, and the installer boot request was accepted by the loader.' : (imageReused ? 'Existing OmaPS4 image reused (rootfs download skipped), all boot files are delivered, and the installer boot request was accepted by the loader.' : 'The installer boot request was accepted by the loader.'))),
      note: preview ? 'Start tests/mock_receiver.py and open with ?manifest=config/manifest.demo.json to repeat this handoff at any time.' : 'You can leave this page open. Nothing else is fetched from the internet.',
      primaryAction: 'close',
      primaryLabel: 'Close'
    });
    updateDeliverySummary();
    updateEngineMeta();
    updateBootActions();
  }

  // ---------------------------------------------------------------------------
  // Failure
  // ---------------------------------------------------------------------------
  function failBoot(reason, opts) {
    var b = state.boot;
    if (!b || !b.active || b.failed || b.completed) return;
    opts = opts || {};
    b.failed = true;
    b.endedAt = Date.now();
    if (b.token) b.token.cancelled = true;
    clearBootTimers();
    updateElapsed();
    b.receiverPollStarted = false;
    var step = b.currentStep || 'jailbreak';
    setStep(step, 'error');
    setStepDetail(step, 'Stopped before completion');
    setProgress(b.progress || 0, 'Stopped', 'The boot did not reach the installer.');
    var title = opts.title || 'Boot stopped before the installer';
    var note = opts.note;
    if (note === undefined || note === null || note === '') {
      note = 'If you are previewing on desktop, this failure is expected: Wobkot needs the PS4 WebKit and OrbisOS. On the console, reload and try again and check the engine log for the exact step.';
    }
    setBootTitle(title, 'Nothing was sent to the installer.');
    showBootMessage({
      kind: 'error',
      title: title,
      reason: reason || 'Unknown error',
      note: note,
      primaryAction: opts.primaryAction || 'reload',
      primaryLabel: opts.primaryLabel || 'Reload and try again'
    });
    if (b.minimized) restoreBootOverlay();
    updateEngineMeta();
  }

  function retryDelivery() {
    var b = state.boot;
    if (!b || !b.active) return;
    hideBootMessage();
    b.failed = false;
    b.completed = false;
    b.endedAt = 0;
    updateElapsed();
    startElapsedTimer();
    beginFileHandoff();
  }

  // ---------------------------------------------------------------------------
  // Engine drawer / privacy modal / dialogs
  // ---------------------------------------------------------------------------
  function openEngine() {
    if (isVisible(dom.privacyOverlay)) closePrivacy();
    state.engineReturnFocus = document.activeElement;
    updateEngineMeta();
    show(dom.engineBackdrop, true);
    show(dom.engineDrawer, true);
    syncBodyLock();
    try { dom.closeEngine.focus(); } catch (e) {}
  }

  function closeEngine() {
    show(dom.engineBackdrop, false);
    show(dom.engineDrawer, false);
    syncBodyLock();
    if (state.engineReturnFocus && state.engineReturnFocus.focus) {
      try { state.engineReturnFocus.focus(); } catch (e) {}
    }
    state.engineReturnFocus = null;
  }

  function openPrivacy() {
    if (isVisible(dom.engineDrawer)) closeEngine();
    state.privacyReturnFocus = document.activeElement;
    show(dom.privacyOverlay, true);
    syncBodyLock();
    try { dom.privacyClose.focus(); } catch (e) {}
  }

  function closePrivacy() {
    show(dom.privacyOverlay, false);
    syncBodyLock();
    if (state.privacyReturnFocus && state.privacyReturnFocus.focus) {
      try { state.privacyReturnFocus.focus(); } catch (e) {}
    }
    state.privacyReturnFocus = null;
  }

  function topLayer() {
    if (isVisible(dom.privacyOverlay)) return { kind: 'privacy', root: dom.privacyOverlay, close: closePrivacy };
    if (isVisible(dom.engineDrawer)) return { kind: 'engine', root: dom.engineDrawer, close: closeEngine };
    if (isVisible(dom.bootOverlay)) return { kind: 'boot', root: dom.bootPanel, close: handleBootBack };
    return null;
  }

  function getFocusable(root) {
    var sel = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"]), input, select, textarea';
    var nodes = root.querySelectorAll(sel);
    var out = [];
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.hidden) continue;
      if (el.getClientRects && el.getClientRects().length > 0) out.push(el);
    }
    return out;
  }

  function onKeydown(event) {
    var key = event.key || event.keyCode;
    if (key === 'Escape' || key === 'Esc' || key === 27) {
      var layer = topLayer();
      if (layer) {
        event.preventDefault();
        layer.close();
      }
      return;
    }
    if (key === 'Tab' || key === 9) {
      var top = topLayer();
      if (!top) return;
      var focusables = getFocusable(top.root);
      if (!focusables.length) {
        event.preventDefault();
        if (top.root.focus) top.root.focus();
        return;
      }
      var first = focusables[0];
      var last = focusables[focusables.length - 1];
      var active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !top.root.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else {
        if (active === last || !top.root.contains(active)) {
          event.preventDefault();
          first.focus();
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Receiver manual check
  // ---------------------------------------------------------------------------
  function checkReceiverManual() {
    var receiver = receiverConfig();
    if (!receiver.baseUrl || receiver.enabled === false) {
      setCheck('receiver', 'warn', 'File handoff is disabled in this manifest');
      announce('File handoff is disabled in this manifest.');
      return;
    }
    var btn = dom.retryFiles;
    if (btn) { btn.disabled = true; btn.textContent = 'Checking…'; }
    T.probeReceiver(receiver, 2500).then(function (res) {
      state.checks.receiver = res;
      updateReadiness();
      updateDeliverySummary();
      if (btn) { btn.disabled = false; btn.textContent = 'Check receiver'; }
      if (res.ok) announce('Loader receiver is ready at ' + receiver.baseUrl + '.');
      else announce('No loader receiver at ' + receiver.baseUrl + '. It starts when the loader payload runs.');
    });
  }

  function retryManifest() {
    state.manifestUrl = state.manifestUrl || 'config/manifest.json';
    if (dom.retryFiles) dom.retryFiles.disabled = false;
    loadAndRenderManifest().then(function () {
      announce('Manifest loaded.');
    }).catch(function () {});
  }

  // ---------------------------------------------------------------------------
  // Wiring
  // ---------------------------------------------------------------------------
  function wireEvents() {
    dom.bootBtn.addEventListener('click', startBoot);
    dom.viewFilesBtn.addEventListener('click', function () {
      if (dom.filesSection) dom.filesSection.scrollIntoView(true);
      if (dom.filesTitle) { try { dom.filesTitle.focus(); } catch (e) {} }
    });
    dom.openFiles.addEventListener('click', function () {
      if (dom.filesSection) dom.filesSection.scrollIntoView(true);
      if (dom.filesTitle) { try { dom.filesTitle.focus(); } catch (e) {} }
    });
    dom.openPrivacy.addEventListener('click', openPrivacy);
    dom.footerPrivacy && dom.footerPrivacy.addEventListener('click', openPrivacy);
    dom.openEngine.addEventListener('click', openEngine);
    dom.retryFiles && dom.retryFiles.addEventListener('click', checkReceiverManual);
    dom.retryManifest && dom.retryManifest.addEventListener('click', retryManifest);
    dom.bootEngineToggle.addEventListener('click', openEngine);
    dom.bootPrivacy.addEventListener('click', openPrivacy);
    dom.bootBack.addEventListener('click', handleBootBack);
    dom.bootPrimaryAction.addEventListener('click', function () {
      var action = state.boot && state.boot.primaryAction;
      if (action === 'reload') global.location.reload();
      else if (action === 'retry-delivery') retryDelivery();
      else if (action === 'retry-preview') startBoot();
      else closeBoot();
    });
    dom.bootResume.addEventListener('click', restoreBootOverlay);

    dom.closeEngine.addEventListener('click', closeEngine);
    dom.engineBackdrop.addEventListener('click', closeEngine);
    dom.privacyClose.addEventListener('click', closePrivacy);
    dom.privacyDone.addEventListener('click', closePrivacy);
    dom.privacyOverlay.addEventListener('click', function (event) {
      if (event.target === dom.privacyOverlay) closePrivacy();
    });

    document.addEventListener('keydown', onKeydown);
  }

  function attachLogObserver() {
    if (!dom.console || !global.MutationObserver) return;
    var observer = new MutationObserver(function (mutations) { handleLogMutation(mutations); });
    observer.observe(dom.console, { childList: true, characterData: true, subtree: true });
  }

  function attachGlobalErrorHandlers() {
    global.addEventListener('error', function (event) {
      var b = state.boot;
      if (!b || b.mode !== 'real' || !b.active || b.failed || b.completed) return;
      if (event && event.target && event.target !== global) return;
      var message = (event && event.message) || 'Unknown script error';
      if (/Unsupported user agent|Unsupported console/i.test(message)) return; // handled from log
      failBoot(message, { title: 'Wobkot stopped during the exploit' });
    }, false);

    global.addEventListener('unhandledrejection', function (event) {
      var b = state.boot;
      if (!b || b.mode !== 'real' || !b.active || b.failed || b.completed) return;
      var reason = event && event.reason;
      var message = reason && (reason.message || reason.stack) ? (reason.message || String(reason)) : String(reason || 'Unhandled promise rejection');
      failBoot(message, { title: 'Wobkot stopped during the exploit' });
    }, false);
  }

  function init() {
    cacheDom();
    state.detected = Oma.preflight.parseUserAgent(global.navigator.userAgent);
    state.forceDryrun = queryParam('dryrun') === '1';
    var qManifest = queryParam('manifest');
    if (qManifest) state.manifestUrl = qManifest;
    else if (queryParam('demo') === '1') state.manifestUrl = 'config/manifest.demo.json';
    else state.manifestUrl = 'config/manifest.json';

    state.boot = createBoot();
    wireEvents();
    attachLogObserver();
    attachGlobalErrorHandlers();
    updateDeviceChip();
    updateReadiness();
    updateHomeCta();
    updateEngineMeta();
    loadAndRenderManifest().catch(function () {});
    syncBodyLock();
  }

  Oma.openEngine = openEngine;
  Oma.closeEngine = closeEngine;
  Oma.openPrivacy = openPrivacy;
  Oma.closePrivacy = closePrivacy;
  Oma.startBoot = startBoot;

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window);
