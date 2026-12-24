(function () {
  if (window.TB_RADIO_READY) return;

  var audio = document.getElementById('audio');
  var player = document.getElementById('player');
  var power = document.getElementById('power');
  var state = document.getElementById('state');
  var title = document.getElementById('title');
  var meta = document.getElementById('meta');
  var volume = document.getElementById('vol');
  var days = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo'];
  var data = null;
  var isOn = false;
  var blocked = false;
  var loading = false;
  var callbacks = [];
  var currentTrackId = null;
  var ready = {};
  var pending = {};
  var urlApi = window.URL || window.webkitURL;
  var silentUrl = makeSilentUrl();

  function makeSilentUrl() {
    if (!window.Uint8Array || !window.DataView || !window.Blob || !urlApi || !urlApi.createObjectURL) return null;
    var size = 800;
    var bytes = new Uint8Array(44 + size);
    var view = new DataView(bytes.buffer);
    var header = function (offset, text) {
      var i;
      for (i = 0; i < text.length; i++) bytes[offset + i] = text.charCodeAt(i);
    };
    header(0, 'RIFF');
    view.setUint32(4, 36 + size, true);
    header(8, 'WAVE');
    header(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, 8000, true);
    view.setUint32(28, 8000, true);
    view.setUint16(32, 1, true);
    view.setUint16(34, 8, true);
    header(36, 'data');
    view.setUint32(40, size, true);
    var i;
    for (i = 44; i < bytes.length; i++) bytes[i] = 128;
    return urlApi.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
  }

  function setStatus(message) {
    state.textContent = message;
  }

  function setPowered(value) {
    var names = (' ' + player.className + ' ').replace(/\s+/g, ' ');
    if (value && names.indexOf(' on ') === -1) player.className += ' on';
    if (!value && names.indexOf(' on ') !== -1) player.className = names.replace(' on ', ' ').replace(/^\s+|\s+$/g, '');
  }

  function playAudio(onSuccess, onFailure) {
    var result;
    try {
      result = audio.play();
    } catch (error) {
      if (onFailure) onFailure(error);
      return;
    }
    if (result && typeof result.then === 'function') {
      result.then(function () {
        if (onSuccess) onSuccess();
      }, function (error) {
        if (onFailure) onFailure(error);
      });
    } else if (onSuccess) {
      onSuccess();
    }
  }

  function loadSchedule(callback) {
    if (data) {
      callback();
      return;
    }
    callbacks.push(callback);
    if (loading) return;
    loading = true;

    var script = document.createElement('script');
    script.src = 'planning.js?_=' + new Date().getTime();
    script.onload = function () {
      if (script.parentNode) script.parentNode.removeChild(script);
      data = window.TB_PLANNING || null;
      loading = false;
      runCallbacks(data ? null : new Error('planning.js is leeg'));
    };
    script.onerror = function () {
      if (script.parentNode) script.parentNode.removeChild(script);
      loading = false;
      runCallbacks(new Error('planning.js niet gevonden'));
    };
    document.getElementsByTagName('head')[0].appendChild(script);
  }

  function runCallbacks(error) {
    var queued = callbacks;
    var i;
    callbacks = [];
    for (i = 0; i < queued.length; i++) {
      if (error) {
        if (isOn) setStatus('⚠ De radio-planning kon niet worden geladen');
      } else {
        queued[i]();
      }
    }
  }

  function clockParts(ms) {
    var parts = {};
    var dayNumber;
    var second;
    var dayIndex;
    try {
      if (window.Intl && window.Intl.DateTimeFormat) {
        var formatter = new window.Intl.DateTimeFormat('en-GB', {
          timeZone: 'Europe/Amsterdam',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hourCycle: 'h23'
        });
        if (formatter.formatToParts) {
          var formatted = formatter.formatToParts(new Date(ms));
          var i;
          for (i = 0; i < formatted.length; i++) parts[formatted[i].type] = formatted[i].value;
        }
      }
    } catch (e) {}

    if (parts.year) {
      dayNumber = Math.floor(Date.UTC(+parts.year, +parts.month - 1, +parts.day) / 86400000);
      second = (+parts.hour) * 3600 + (+parts.minute) * 60 + (+parts.second) + (ms % 1000) / 1000;
    } else {
      var local = new Date(ms);
      dayNumber = Math.floor(Date.UTC(local.getFullYear(), local.getMonth(), local.getDate()) / 86400000);
      second = local.getHours() * 3600 + local.getMinutes() * 60 + local.getSeconds() + (ms % 1000) / 1000;
    }
    dayIndex = ((dayNumber + 3) % 7 + 7) % 7;
    return { dayNumber: dayNumber, second: second, dayIndex: dayIndex };
  }

  function playlist(key) {
    var result = [];
    var library = {};
    var i;
    for (i = 0; i < data.library.length; i++) library[data.library[i].id] = data.library[i];
    var ids = data.days && data.days[key] ? data.days[key] : [];
    for (i = 0; i < ids.length; i++) {
      if (library[ids[i]] && library[ids[i]].duration > 0) result.push(library[ids[i]]);
    }
    return result;
  }

  function simulateDay(list, start) {
    var total = 0;
    var i;
    for (i = 0; i < list.length; i++) total += list[i].duration;
    if (!list.length || total <= 0 || start >= 86400) {
      return { start: start, list: list, total: total, last: null, nextOffset: Math.max(0, start - 86400) };
    }
    var elapsed = 86400 - start;
    var cycles = Math.floor(elapsed / total);
    var position = elapsed - cycles * total;
    var accumulated = 0;
    for (i = 0; i < list.length; i++) {
      if (position < accumulated + list[i].duration) {
        var trackStart = start + cycles * total + accumulated;
        if (trackStart >= 86399.999) break;
        return {
          start: start,
          list: list,
          total: total,
          last: { index: i, startSec: trackStart },
          nextOffset: trackStart + list[i].duration - 86400
        };
      }
      accumulated += list[i].duration;
    }
    return { start: start, list: list, total: total, last: null, nextOffset: 0 };
  }

  function getCurrent() {
    var clock = clockParts(new Date().getTime());
    var offset = 0;
    var previous = null;
    var today = null;
    var k;
    for (k = 7; k >= 0; k--) {
      var index = ((clock.dayIndex - k) % 7 + 7) % 7;
      var simulated = simulateDay(playlist(days[index]), offset);
      if (k === 0) today = simulated;
      else {
        previous = simulated;
        offset = simulated.nextOffset;
      }
    }
    if (clock.second < today.start && previous && previous.last) {
      var oldIndex = previous.last.index;
      return {
        track: previous.list[oldIndex],
        position: clock.second + 86400 - previous.last.startSec,
        index: oldIndex,
        list: previous.list
      };
    }
    if (!today.total) return { track: null, list: [] };
    var positionToday = (clock.second - today.start) % today.total;
    var accumulated = 0;
    for (k = 0; k < today.list.length; k++) {
      if (positionToday < accumulated + today.list[k].duration) {
        return {
          track: today.list[k],
          position: positionToday - accumulated,
          index: k,
          list: today.list
        };
      }
      accumulated += today.list[k].duration;
    }
    return { track: today.list[0], position: 0, index: 0, list: today.list };
  }

  function isArray(value) {
    return Object.prototype.toString.call(value) === '[object Array]';
  }

  function isChunked(track) {
    return !!(track.parts || (isArray(track.segments) && track.segments.length));
  }

  function absoluteUrl(path) {
    var link = document.createElement('a');
    link.href = path;
    return link.href;
  }

  function chunkFiles(track) {
    var files = isArray(track.segments) && track.segments.length ? track.segments.slice(0) : [];
    var i;
    if (!files.length) {
      for (i = 0; i < track.parts; i++) files.push(track.file + '.p' + i);
    }
    return files;
  }

  function loadChunks(track, callback) {
    if (ready[track.id]) {
      callback(null, ready[track.id]);
      return;
    }
    if (pending[track.id]) {
      pending[track.id].push(callback);
      return;
    }
    pending[track.id] = [callback];
    var files = chunkFiles(track);
    var blobs = [];
    var index = 0;

    function finish(error, url) {
      var queued = pending[track.id] || [];
      var i;
      delete pending[track.id];
      if (!error) ready[track.id] = url;
      for (i = 0; i < queued.length; i++) queued[i](error, url);
    }

    function next() {
      if (index >= files.length) {
        if (!urlApi || !urlApi.createObjectURL || !window.Blob) {
          finish(new Error('Deze tv-browser ondersteunt geen samengestelde audiobestanden'));
          return;
        }
        var mime = track.mimeType || 'audio/mpeg';
        finish(null, urlApi.createObjectURL(new Blob(blobs, { type: mime })));
        return;
      }
      var request = new XMLHttpRequest();
      var file = files[index++];
      try { request.responseType = 'arraybuffer'; } catch (e) {}
      request.onreadystatechange = function () {
        if (request.readyState !== 4) return;
        if (request.status < 200 || request.status >= 300 || !request.response) {
          finish(new Error('Audiodeel kon niet worden geladen: ' + file));
          return;
        }
        blobs.push(request.response);
        next();
      };
      request.onerror = function () { finish(new Error('Audiodeel kon niet worden geladen: ' + file)); };
      request.open('GET', absoluteUrl(file), true);
      request.send(null);
    }
    next();
  }

  function onPlayError(error) {
    if (error && error.name === 'NotAllowedError') {
      blocked = true;
      setStatus('Tik nog een keer op de knop om het geluid aan te zetten');
    } else {
      setStatus('Audio starten is niet gelukt. Controleer het volume van de tv.');
    }
  }

  function startAudio() {
    audio.muted = false;
    playAudio(function () {
      setStatus('Je luistert live naar T.B Music');
    }, onPlayError);
  }

  function playCurrent() {
    if (!isOn || !data) return;
    var current = getCurrent();
    if (!current.track) {
      setStatus('Wachten op muziek…');
      return;
    }
    title.textContent = current.track.radioTitle || current.track.title || 'T.B Music';
    meta.textContent = current.track.radioArtist || '';
    if (!meta.textContent) meta.innerHTML = '&nbsp;';

    if (currentTrackId === current.track.id && !audio.paused) {
      if (Math.abs(audio.currentTime - current.position) > 4) {
        try { audio.currentTime = current.position; } catch (e) {}
      }
      return;
    }
    currentTrackId = current.track.id;
    setStatus(isChunked(current.track) ? 'Laden…' : 'Verbinden…');

    if (isChunked(current.track)) {
      if (silentUrl) {
        audio.src = silentUrl;
        playAudio();
      }
      loadChunks(current.track, function (error, url) {
        if (!isOn) {
          currentTrackId = null;
          return;
        }
        if (error) {
          setStatus('Muziek kon niet worden geladen. Probeer het opnieuw.');
          currentTrackId = null;
          return;
        }
        var latest = getCurrent();
        if (!latest.track || latest.track.id !== current.track.id) {
          currentTrackId = null;
          playCurrent();
          return;
        }
        audio.src = url;
        try { audio.currentTime = latest.position; } catch (e) {}
        startAudio();
      });
    } else {
      audio.src = absoluteUrl(current.track.file);
      try { audio.currentTime = current.position; } catch (e) {}
      startAudio();
    }
  }

  audio.volume = parseFloat(volume.value) || 0.8;
  volume.oninput = function () { audio.volume = parseFloat(volume.value) || 0; };
  audio.addEventListener('playing', function () {
    var name = ' ' + player.className + ' ';
    if (name.indexOf(' playing ') === -1) player.className += ' playing';
  });
  audio.addEventListener('pause', function () {
    player.className = (' ' + player.className + ' ').replace(' playing ', ' ').replace(/^\s+|\s+$/g, '');
  });
  audio.addEventListener('ended', function () {
    currentTrackId = null;
    playCurrent();
  });
  audio.addEventListener('error', function () {
    if (isOn) {
      currentTrackId = null;
      setStatus('Audio afspelen is niet gelukt op deze tv-browser.');
    }
  });

  power.onclick = function () {
    if (isOn && blocked) {
      blocked = false;
      playCurrent();
      return;
    }
    isOn = !isOn;
    setPowered(isOn);
    if (!isOn) {
      currentTrackId = null;
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      setStatus('Druk op de knop om live te luisteren');
      title.textContent = 'T.B Music';
      meta.innerHTML = '&nbsp;';
      return;
    }
    setStatus('Verbinden…');
    if (silentUrl) {
      audio.src = silentUrl;
      playAudio();
    }
    loadSchedule(function () { playCurrent(); });
  };

  window.setInterval(function () {
    if (!isOn || !data || audio.paused) return;
    var current = getCurrent();
    if (!current.track || current.track.id !== currentTrackId) {
      currentTrackId = null;
      playCurrent();
    } else if (!isChunked(current.track) && Math.abs(audio.currentTime - current.position) > 4) {
      try { audio.currentTime = current.position; } catch (e) {}
    }
  }, 15000);

  loadSchedule(function () {});
})();
