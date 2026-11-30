// Text-to-speech for cabin announcements (Web Speech API).
// Speaks at full volume with the best English voice the device has, one sentence per utterance:
// Chrome silently stops a single utterance after ~15 s, which cuts long PAs off mid-sentence.

// macOS/iOS novelty voices that make a PA sound like a joke.
const NOVELTY = /\b(albert|bad news|bahh|bells|boing|bubbles|cellos|deranged|fred|good news|hysterical|jester|junior|kathy|organ|princess|ralph|superstar|trinoids|whisper|wobble|zarvox)\b/i;
const QUALITY = /(natural|neural|premium|enhanced|google|siri)/i;

function voiceScore(v) {
  let s = 0;
  if (NOVELTY.test(v.name)) s -= 10;
  if (QUALITY.test(v.name)) s += 4;
  if (/^en[-_](GB|US|AU|IE|CA|NZ)/i.test(v.lang)) s += 1;
  if (v.default) s += 1;
  if (v.localService) s += 1; // keeps working without a signal
  return s;
}

/** English voices, best first. */
export function rankVoices(voices) {
  return [...(voices || [])]
    .filter((v) => /^en/i.test(v.lang || ''))
    .map((v, i) => ({ v, i, s: voiceScore(v) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.v);
}

/** Split a script into sentence-sized chunks of at most `max` characters (longer sentences break at commas). */
export function splitForSpeech(text, max = 180) {
  const sentences = String(text || '').replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+/).filter(Boolean);
  const out = [];
  for (const s of sentences) {
    if (s.length <= max) {
      out.push(s);
      continue;
    }
    let cur = '';
    for (const part of s.split(/(?<=,)\s+/)) {
      if (cur && cur.length + part.length + 1 > max) {
        out.push(cur);
        cur = part;
      } else cur = cur ? `${cur} ${part}` : part;
    }
    if (cur) out.push(cur);
  }
  return out;
}

export function createSpeaker({ synth = globalThis.speechSynthesis, Utterance = globalThis.SpeechSynthesisUtterance } = {}) {
  const supported = !!(synth && typeof synth.speak === 'function' && Utterance);
  const listeners = new Set();
  let speaking = false;
  let queue = []; // hold references: Chrome can garbage-collect a queued utterance and never fire onend

  const setSpeaking = (on) => {
    if (speaking === on) return;
    speaking = on;
    for (const fn of listeners) fn(on);
  };

  const voices = () => {
    if (!supported) return [];
    try {
      return rankVoices(synth.getVoices?.() || []);
    } catch {
      return [];
    }
  };

  const pickVoice = (uri) => {
    const list = voices();
    return (uri && list.find((v) => v.voiceURI === uri)) || list[0] || null;
  };

  function stop() {
    queue = [];
    if (supported) {
      try {
        synth.cancel();
      } catch {
        /* ignore */
      }
    }
    setSpeaking(false);
  }

  function speak(text, { voiceURI = '', rate = 0.95 } = {}) {
    if (!supported || !text) return false;
    stop();
    const voice = pickVoice(voiceURI);
    const chunks = splitForSpeech(text);
    const batch = chunks.map((chunk, i) => {
      const u = new Utterance(chunk);
      u.volume = 1; // the API maximum; the device's media volume sets the rest
      u.rate = rate;
      u.pitch = 1;
      if (voice) u.voice = voice;
      u.lang = voice?.lang || 'en-GB';
      if (i === chunks.length - 1) {
        // A cancelled batch reports an 'interrupted' error; only the current batch may clear the flag.
        u.onend = () => {
          if (queue === batch) {
            queue = [];
            setSpeaking(false);
          }
        };
        u.onerror = u.onend;
      }
      return u;
    });
    queue = batch;
    setSpeaking(true);
    try {
      for (const u of batch) synth.speak(u);
      if (synth.paused) synth.resume();
    } catch {
      stop();
      return false;
    }
    return true;
  }

  /** Clear a stuck "speaking" flag if the browser finished without firing onend. */
  function sync() {
    if (speaking && supported && !synth.speaking && !synth.pending) {
      queue = [];
      setSpeaking(false);
    }
  }

  return {
    supported,
    voices,
    speak,
    stop,
    sync,
    get speaking() {
      return speaking;
    },
    onSpeakingChange: (fn) => listeners.add(fn),
    onVoicesChanged: (fn) => {
      if (supported && typeof synth.addEventListener === 'function') synth.addEventListener('voiceschanged', fn);
    },
  };
}
