// Fake audio + recorded Media Session handlers for the car study page (T-022).
// Installed with page.addInitScript(installFakeMedia) before the page loads.
//
// Every <audio> element is driven by the test instead of real decoding/playback (like video.js's
// tech faker or AntennaPod's synthetic playback events):
//   - play() / pause() / src only change fake state and fire 'play' / 'pause' like a browser;
//     setting src never loads anything.
//   - window.__media.current(id)   -> src (relative to the page) the element is playing, or null
//   - window.__media.finish(id)    -> the clip plays to its end: 'pause' then 'ended' (ended = true)
//   - window.__media.interrupt(id) -> the system pauses it (call, Maps prompt): an unexpected 'pause'
//   - window.__media.systemPlay(id)-> the system resumes it: an unexpected 'play'
//   - window.__media.played        -> every play() call: [{ el, src }]
// Media Session: setActionHandler is wrapped so handlers land in window.__mediaActions; call
// them like the car's buttons would: window.__mediaActions.nexttrack().
function installFakeMedia() {
  const proto = HTMLMediaElement.prototype;
  const states = new WeakMap();
  const st = (el) => {
    if (!states.has(el)) states.set(el, { playing: false, ended: false, src: '' });
    return states.get(el);
  };
  const fire = (el, type) => el.dispatchEvent(new Event(type));
  const rel = (url) => (url ? new URL(url, document.baseURI).href.replace(new URL('.', document.baseURI).href, '') : '');

  Object.defineProperty(proto, 'paused', { configurable: true, get() { return !st(this).playing; } });
  Object.defineProperty(proto, 'ended', { configurable: true, get() { return st(this).ended; } });
  Object.defineProperty(proto, 'src', {
    configurable: true,
    get() { return st(this).src ? new URL(st(this).src, document.baseURI).href : ''; },
    set(v) { const s = st(this); s.src = String(v); s.ended = false; },
  });
  proto.load = function load() {};
  proto.play = function play() {
    const s = st(this);
    window.__media.played.push({ el: this.id, src: rel(this.src) });
    const wasPaused = !s.playing;
    s.playing = true;
    s.ended = false;
    if (wasPaused) fire(this, 'play');
    return Promise.resolve();
  };
  proto.pause = function pause() {
    const s = st(this);
    if (!s.playing) return;
    s.playing = false;
    fire(this, 'pause');
  };

  const el = (id) => document.getElementById(id);
  window.__media = {
    played: [],
    current(id = 'voice') { const s = st(el(id)); return s.playing ? rel(el(id).src) : null; },
    finish(id = 'voice') {
      const e = el(id);
      const s = st(e);
      if (!s.playing) return false;
      s.playing = false;
      s.ended = true;
      fire(e, 'pause');
      fire(e, 'ended');
      return true;
    },
    interrupt(id = 'bed') {
      const s = st(el(id));
      if (!s.playing) return false;
      s.playing = false;
      fire(el(id), 'pause');
      return true;
    },
    systemPlay(id = 'bed') {
      const s = st(el(id));
      if (s.playing) return false;
      s.playing = true;
      fire(el(id), 'play');
      return true;
    },
  };

  window.__mediaActions = {};
  if (navigator.mediaSession) {
    const session = navigator.mediaSession;
    const original = session.setActionHandler.bind(session);
    session.setActionHandler = (action, handler) => {
      if (handler) window.__mediaActions[action] = handler;
      else delete window.__mediaActions[action];
      return original(action, handler);
    };
  }
  // No real speech or wake lock in tests.
  if (window.speechSynthesis) window.speechSynthesis.speak = () => {};
}

module.exports = { installFakeMedia };
