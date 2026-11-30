import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSpeaker, rankVoices, splitForSpeech } from '../js/speech.js';

class FakeUtterance {
  constructor(text) {
    this.text = text;
  }
}

function fakeSynth(voices = []) {
  return {
    spoken: [],
    cancelled: 0,
    speaking: false,
    pending: false,
    paused: false,
    getVoices: () => voices,
    speak(u) {
      this.spoken.push(u);
    },
    cancel() {
      this.cancelled++;
    },
    resume() {},
  };
}

const V = (name, lang, extra = {}) => ({ name, lang, voiceURI: `uri:${name}`, localService: false, default: false, ...extra });

test('splitForSpeech: one chunk per sentence, long sentences broken at commas, no words lost', () => {
  const text = 'Ladies and gentlemen, welcome aboard. Our flight time today is 6 hours and 45 minutes! Thank you?';
  assert.deepEqual(splitForSpeech(text), ['Ladies and gentlemen, welcome aboard.', 'Our flight time today is 6 hours and 45 minutes!', 'Thank you?']);
  const long = `Please make sure ${Array.from({ length: 20 }, (_, i) => `item ${i}`).join(', ')}.`;
  const chunks = splitForSpeech(long, 60);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((c) => c.length <= 60), chunks.join(' | '));
  assert.equal(chunks.join(' '), long);
  assert.deepEqual(splitForSpeech(''), []);
});

test('rankVoices: English only, quality voices first, novelty voices last', () => {
  const ranked = rankVoices([
    V('Zarvox', 'en-US', { localService: true }),
    V('Thomas', 'fr-FR', { localService: true }),
    V('Daniel', 'en-GB', { localService: true }),
    V('Google UK English Female', 'en-GB'),
    V('Samantha (Enhanced)', 'en-US', { localService: true }),
  ]).map((v) => v.name);
  assert.deepEqual(ranked, ['Samantha (Enhanced)', 'Google UK English Female', 'Daniel', 'Zarvox']);
});

test('speaker queues every sentence at full volume with the chosen voice, and tracks speaking state', () => {
  const voices = [V('Daniel', 'en-GB', { localService: true }), V('Karen', 'en-AU', { localService: true })];
  const synth = fakeSynth(voices);
  const sp = createSpeaker({ synth, Utterance: FakeUtterance });
  const states = [];
  sp.onSpeakingChange((on) => states.push(on));
  assert.equal(sp.supported, true);

  assert.equal(sp.speak('First sentence. Second sentence.', { voiceURI: 'uri:Karen' }), true);
  assert.equal(synth.spoken.length, 2);
  for (const u of synth.spoken) {
    assert.equal(u.volume, 1);
    assert.equal(u.voice.name, 'Karen');
    assert.equal(u.lang, 'en-AU');
  }
  assert.equal(sp.speaking, true);
  synth.spoken[0].onend?.(); // only the last chunk ends the announcement
  assert.equal(sp.speaking, true);
  synth.spoken[1].onend();
  assert.equal(sp.speaking, false);
  assert.deepEqual(states, [true, false]);

  // Unknown voice falls back to the best available; a new announcement cancels the old one.
  sp.speak('Again.', { voiceURI: 'uri:gone' });
  assert.equal(synth.spoken.at(-1).voice.name, 'Daniel');
  const first = synth.spoken.at(-1);
  sp.speak('Interrupting.');
  first.onerror(); // the cancelled batch reports 'interrupted' — must not clear the new one
  assert.equal(sp.speaking, true);
  sp.stop();
  assert.equal(sp.speaking, false);
  assert.ok(synth.cancelled >= 3);
});

test('speaker without voices still speaks; sync clears a stuck flag; unsupported is a no-op', () => {
  const synth = fakeSynth([]);
  const sp = createSpeaker({ synth, Utterance: FakeUtterance });
  sp.speak('Hello.');
  assert.equal(synth.spoken[0].lang, 'en-GB');
  assert.equal(synth.spoken[0].voice, undefined);
  sp.sync(); // browser says nothing is speaking or pending
  assert.equal(sp.speaking, false);

  const none = createSpeaker({ synth: undefined, Utterance: undefined });
  assert.equal(none.supported, false);
  assert.equal(none.speak('Hello.'), false);
  assert.deepEqual(none.voices(), []);
  assert.doesNotThrow(() => none.stop());
});
