/* YummyAnime -> Pylon bridge for LG webOS / Lampa
 * Experimental, reversible Lampa plugin. No global LG app substitution.
 * Requires the official YummyAnime stable plugin and com.sostk.vplayer.
 * Select "webOS player" in YummyAnime to route direct HTTP(S) streams to Pylon.
 */
(function () {
  'use strict';
  if (window.__yummyPylonBridgeLoaded) return;
  window.__yummyPylonBridgeLoaded = true;

  var APP = 'com.sostk.vplayer';
  var TARGETS = [
    'com.webos.app.mediadiscovery',
    'com.webos.app.photovideo',
    'com.webos.app.smartshare'
  ];
  var CHECK_EVERY_MS = 1000;
  var MAX_CHECKS = 180;
  var checks = 0;
  var activeCleanup = null;

  function log(message) {
    if (window.console && console.log) console.log('[Yummy -> Pylon] ' + message);
  }
  function notify(message) {
    if (window.Lampa && Lampa.Noty && Lampa.Noty.show) Lampa.Noty.show(message);
  }
  function normalized(url) { return String(url || '').split('#')[0]; }
  function isStream(url) { return /^https?:\/\//i.test(String(url || '')); }
  function contains(list, url) {
    url = normalized(url);
    for (var i = 0; i < list.length; i++) {
      if (normalized(list[i]) === url) return true;
    }
    return false;
  }
  function install() {
    var api = window.LampaYaniWebOsPlayer;
    if (!api || typeof api.prepare !== 'function') return false;
    if (api.prepare.__yummyPylonBridge) return true;

    var originalPrepare = api.prepare;
    function patchedPrepare(options) {
      var svc = window.webOS && window.webOS.service;
      if (!svc || typeof svc.request !== 'function' || !options || !options.urls || !options.urls.length) {
        return originalPrepare.apply(this, arguments);
      }

      if (activeCleanup) activeCleanup();
      var allowed = options.urls.slice(0);
      var originalRequest = svc.request;
      var timeoutId;
      var redirected = false;

      function cleanup() {
        if (timeoutId) clearTimeout(timeoutId);
        if (svc.request === wrapper) svc.request = originalRequest;
        if (activeCleanup === cleanup) activeCleanup = null;
      }

      function wrapper(uri, request) {
        var p = request && request.parameters;
        var args = p && p.params;
        var payload = args && args.payload;
        var item = payload && payload[0];
        var url = item && item.fullPath;
        if (request && request.method === 'launch' && p &&
            TARGETS.indexOf(p.id) >= 0 && url && contains(allowed, url) && isStream(url)) {
          redirected = true;
          var patched = {};
          for (var key in request) if (Object.prototype.hasOwnProperty.call(request, key)) patched[key] = request[key];
          patched.parameters = {id: APP, params: {play: normalized(url)}};
          // Experimental: keep play as fallback and pass through the native list.
          try {
            var paths = [], valid = Array.isArray(payload);
            for (var n = 0; valid && n < payload.length; n++) {
              var path = payload[n] && payload[n].fullPath;
              if (!isStream(path) || !contains(allowed, path)) valid = false;
              else if (!contains(paths, path)) paths.push(normalized(path));
            }
            var pass = valid && paths.length > 1;
            if (pass) patched.parameters.params.payload = payload;
            var summary = 'Yummy ' + allowed.length + ' / webOS ' + payload.length +
              ' / Pylon ' + (pass ? 'play + payload' : 'play');
            log(summary);
            function report() {
              if (document.hidden) return;
              document.removeEventListener('visibilitychange', report);
              notify(summary);
            }
            document.addEventListener('visibilitychange', report);
            setTimeout(function () { if (!document.hidden) notify(summary); }, 200);
            setTimeout(function () { document.removeEventListener('visibilitychange', report); }, 3600000);
          } catch (e) { log('Queue inspection unavailable'); }
          var originalSuccess = request.onSuccess;
          patched.onSuccess = function () {
            cleanup();
            if (typeof originalSuccess === 'function') originalSuccess.apply(this, arguments);
          };
          log('Redirecting YummyAnime to Pylon');
          // Keep the original callback chain: YummyAnime can detect launch failures.
          try {
            return originalRequest.call(svc, uri, patched);
          } catch (error) {
            log('Pylon launch threw: ' + (error && error.message || String(error)));
            cleanup();
            throw error;
          }
        }
        return originalRequest.call(svc, uri, request);
      }

      activeCleanup = cleanup;
      svc.request = wrapper;
      if (svc.request !== wrapper) {
        log('webOS service.request cannot be intercepted');
        return originalPrepare.apply(this, arguments);
      }
      timeoutId = setTimeout(function () {
        cleanup();
        if (!redirected) log('No suitable HTTP(S) video launch was seen; leaving default YummyAnime behavior');
      }, 30000);
      var succeeded;
      try {
        // YummyAnime's own temporary interception will delegate to our wrapper.
        succeeded = originalPrepare.apply(this, arguments);
      } catch (error) {
        cleanup();
        throw error;
      }
      if (!succeeded) cleanup();
      return succeeded;
    }
    patchedPrepare.__yummyPylonBridge = true;
    api.prepare = patchedPrepare;
    if (window.LampaYani && window.LampaYani.WebOsPlayer === api) {
      window.LampaYani.WebOsPlayer.prepare = patchedPrepare;
    }
    log('Ready; select the webOS player in YummyAnime');
    notify('Yummy -> Pylon: тест очереди готов');
    return true;
  }
  if (!install()) {
    var interval = setInterval(function () {
      checks++;
      if (install() || checks >= MAX_CHECKS) {
        clearInterval(interval);
        if (checks >= MAX_CHECKS) log('YummyAnime player API not found');
      }
    }, CHECK_EVERY_MS);
  }
})();
