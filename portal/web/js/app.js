'use strict';

/**
 * HomeFlix setup portal wizard.
 * Steps: welcome -> networks -> password (skipped for open networks) -> connecting.
 * While connecting, /api/state is polled for as long as the hotspot is
 * reachable so a failed attempt sends the user back to the network list.
 */
(function () {
  var STEPS = ['welcome', 'networks', 'password', 'connecting'];
  var POLL_INTERVAL_MS = 2500;
  var POLL_TIMEOUT_MS = 2000;
  var MAX_UNREACHABLE_POLLS = 48; // ~2 min of silence: hotspot is gone, stop polling

  var $ = function (id) { return document.getElementById(id); };

  var selectedNetwork = null;
  var pollTimer = null;
  var unreachableCount = 0;
  // mDNS name of the device; refreshed from GET /api/device so custom
  // hostnames show accurate instructions. Sensible default until then.
  var mdnsHostname = 'homeflix.local';

  /** Rewrite every hardcoded http://homeflix.local notice with the real name. */
  function applyHostname(hostname) {
    mdnsHostname = hostname + '.local';
    var targets = document.querySelectorAll('.homeflix-url');
    for (var i = 0; i < targets.length; i++) {
      targets[i].textContent = 'http://' + mdnsHostname;
    }
  }

  // --- Step navigation -------------------------------------------------------

  function showStep(name) {
    STEPS.forEach(function (step) {
      $('step-' + step).classList.toggle('hidden', step !== name);
    });
    window.scrollTo(0, 0);
  }

  // --- Inline SVG icons ------------------------------------------------------

  /** WiFi icon with 1-4 arcs lit depending on signal strength (0-100). */
  function signalIcon(signal) {
    var level = signal >= 75 ? 4 : signal >= 50 ? 3 : signal >= 25 ? 2 : 1;
    var dim = 'opacity="0.22"';
    return (
      '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" focusable="false">' +
      '<circle cx="12" cy="19" r="2" fill="currentColor"' + (level >= 1 ? '' : ' ' + dim) + '/>' +
      '<path d="M7.75 14.75a6 6 0 0 1 8.5 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"' + (level >= 2 ? '' : ' ' + dim) + '/>' +
      '<path d="M4.9 11.9a10 10 0 0 1 14.2 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"' + (level >= 3 ? '' : ' ' + dim) + '/>' +
      '<path d="M2 9a14 14 0 0 1 20 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"' + (level >= 4 ? '' : ' ' + dim) + '/>' +
      '</svg>'
    );
  }

  function lockIcon() {
    return (
      '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">' +
      '<path d="M17 9V7a5 5 0 0 0-10 0v2H5v13h14V9h-2zm-8-2a3 3 0 0 1 6 0v2H9V7zm4 9.7V19h-2v-2.3a2 2 0 1 1 2 0z" fill="currentColor"/>' +
      '</svg>'
    );
  }

  // --- Networks step ----------------------------------------------------------

  function setNetworksError(message) {
    var banner = $('networks-error');
    if (message) {
      banner.textContent = message;
      banner.classList.remove('hidden');
    } else {
      banner.classList.add('hidden');
    }
  }

  function loadNetworks() {
    var list = $('network-list');
    list.innerHTML = '';
    $('networks-empty').classList.add('hidden');
    $('networks-loading').classList.remove('hidden');
    $('btn-rescan').disabled = true;

    fetch('/api/networks')
      .then(function (res) {
        if (!res.ok) throw new Error('scan failed');
        return res.json();
      })
      .then(function (data) {
        renderNetworks(data.networks || []);
      })
      .catch(function () {
        setNetworksError('No se pudieron buscar redes WiFi. Inténtalo de nuevo.');
      })
      .then(function () {
        $('networks-loading').classList.add('hidden');
        $('btn-rescan').disabled = false;
      });
  }

  function renderNetworks(networks) {
    var list = $('network-list');
    list.innerHTML = '';
    if (!networks.length) {
      $('networks-empty').classList.remove('hidden');
      return;
    }
    networks.forEach(function (net) {
      var li = document.createElement('li');
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'network-item';

      var isOpen = !net.security;
      var signal = document.createElement('span');
      signal.className = 'network-signal';
      signal.innerHTML = signalIcon(net.signal);

      var name = document.createElement('span');
      name.className = 'network-name';
      name.textContent = net.ssid;

      btn.appendChild(signal);
      btn.appendChild(name);

      if (isOpen) {
        var openTag = document.createElement('span');
        openTag.className = 'network-open';
        openTag.textContent = 'Abierta';
        btn.appendChild(openTag);
      } else {
        var lock = document.createElement('span');
        lock.className = 'network-lock';
        lock.innerHTML = lockIcon();
        lock.setAttribute('title', 'Red protegida con contraseña');
        btn.appendChild(lock);
      }

      btn.setAttribute(
        'aria-label',
        net.ssid + ', señal ' + net.signal + ' por ciento' + (isOpen ? ', red abierta' : ', red protegida')
      );
      btn.addEventListener('click', function () {
        selectNetwork(net);
      });

      li.appendChild(btn);
      list.appendChild(li);
    });
  }

  function selectNetwork(net) {
    selectedNetwork = net;
    setNetworksError(null);
    if (!net.security) {
      // Open network: no password needed, connect right away.
      startConnect(net.ssid, null);
    } else {
      $('pw-ssid').textContent = net.ssid;
      $('pw-input').value = '';
      hidePasswordError();
      showStep('password');
      $('pw-input').focus();
    }
  }

  // --- Password step ------------------------------------------------------------

  function hidePasswordError() {
    $('pw-error').classList.add('hidden');
  }

  function showPasswordError(message) {
    var el = $('pw-error');
    el.textContent = message;
    el.classList.remove('hidden');
  }

  function togglePasswordVisibility() {
    var input = $('pw-input');
    var visible = input.type === 'text';
    input.type = visible ? 'password' : 'text';
    $('icon-eye').classList.toggle('hidden', !visible);
    $('icon-eye-off').classList.toggle('hidden', visible);
    var btn = $('btn-toggle-pw');
    btn.setAttribute('aria-pressed', String(!visible));
    btn.setAttribute('aria-label', visible ? 'Mostrar contraseña' : 'Ocultar contraseña');
    input.focus();
  }

  function submitPassword(event) {
    event.preventDefault();
    if (!selectedNetwork) {
      showStep('networks');
      return;
    }
    var password = $('pw-input').value;
    if (!password) {
      showPasswordError('Escribe la contraseña de la red.');
      return;
    }
    hidePasswordError();
    startConnect(selectedNetwork.ssid, password);
  }

  // --- Connecting step --------------------------------------------------------------

  function startConnect(ssid, password) {
    var submitBtn = $('btn-pw-submit');
    submitBtn.disabled = true;

    fetch('/api/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ssid: ssid, password: password || '' }),
    })
      .then(function (res) {
        return res.json().then(function (data) {
          return { ok: res.ok, data: data };
        });
      })
      .then(function (result) {
        submitBtn.disabled = false;
        if (!result.ok) {
          var message = (result.data && result.data.error) || 'No se pudo iniciar la conexión.';
          if (selectedNetwork && selectedNetwork.security) {
            showPasswordError(message);
          } else {
            setNetworksError(message);
            showStep('networks');
          }
          return;
        }
        showConnecting(ssid, result.data.hostname || mdnsHostname);
      })
      .catch(function () {
        submitBtn.disabled = false;
        var message = 'No se pudo contactar con HomeFlix. Comprueba que sigues conectado a la red HomeFlix-Setup.';
        if (selectedNetwork && selectedNetwork.security) {
          showPasswordError(message);
        } else {
          setNetworksError(message);
          showStep('networks');
        }
      });
  }

  function showConnecting(ssid, hostname) {
    $('connecting-progress').classList.remove('hidden');
    $('connecting-success').classList.add('hidden');
    $('connecting-text').textContent =
      'HomeFlix se está conectando a «' + ssid + '». Esto puede tardar hasta un minuto.';
    $('success-text').textContent =
      'HomeFlix ya está conectado a «' + ssid + '» y disponible en http://' + hostname + '.';
    showStep('connecting');
    startPolling(ssid);
  }

  function startPolling(ssid) {
    stopPolling();
    unreachableCount = 0;
    pollTimer = setInterval(function () {
      pollState(ssid);
    }, POLL_INTERVAL_MS);
  }

  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  function pollState(ssid) {
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timeout = null;
    if (controller) {
      timeout = setTimeout(function () { controller.abort(); }, POLL_TIMEOUT_MS);
    }

    fetch('/api/state', controller ? { signal: controller.signal } : {})
      .then(function (res) {
        if (!res.ok) throw new Error('bad status');
        return res.json();
      })
      .then(function (state) {
        unreachableCount = 0;
        if (state.mode === 'failed') {
          // The hotspot came back after a failed attempt: report and retry.
          stopPolling();
          setNetworksError(state.lastError || 'No se pudo conectar a la red. Inténtalo de nuevo.');
          showStep('networks');
          loadNetworks();
        } else if (state.mode === 'connected') {
          stopPolling();
          $('connecting-progress').classList.add('hidden');
          $('connecting-success').classList.remove('hidden');
        }
        // mode "connecting" (or "hotspot" during the switchover): keep waiting.
      })
      .catch(function () {
        // Unreachable — expected while the hotspot is down. If it stays
        // silent long enough, the switch to the home network succeeded and
        // this page will never get an answer again: stop quietly and leave
        // the instructions on screen.
        unreachableCount += 1;
        if (unreachableCount >= MAX_UNREACHABLE_POLLS) {
          stopPolling();
        }
      })
      .then(function () {
        if (timeout) clearTimeout(timeout);
      });
  }

  // --- Device info footer -----------------------------------------------------------

  function loadDeviceInfo() {
    fetch('/api/device')
      .then(function (res) { return res.json(); })
      .then(function (device) {
        if (device.hostname) applyHostname(device.hostname);
        $('device-info').textContent =
          'HomeFlix v' + device.version + ' · ' + device.model + ' · ' + device.hostname + '.local';
      })
      .catch(function () {
        $('device-info').textContent = 'HomeFlix';
      });
  }

  // --- Wiring -------------------------------------------------------------------------

  $('btn-start').addEventListener('click', function () {
    showStep('networks');
    loadNetworks();
  });

  $('btn-rescan').addEventListener('click', loadNetworks);
  $('btn-toggle-pw').addEventListener('click', togglePasswordVisibility);
  $('password-form').addEventListener('submit', submitPassword);
  $('btn-pw-back').addEventListener('click', function () {
    selectedNetwork = null;
    showStep('networks');
  });

  loadDeviceInfo();
  showStep('welcome');
})();
