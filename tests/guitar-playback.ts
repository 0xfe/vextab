// Verify performed guitar notes and the public plugin callbacks using a deterministic transport clock.
import { parseScore, Player, resolvePart, type PlaybackNote } from '../src/browser';
import { scorePerformance } from '../src/playback/performance';

/** Advance the plugin clock by one quarter at a time and collect attacks across all parts. */
async function playQuarters(source: string): Promise<PlaybackNote[]> {
  const notes: PlaybackNote[] = [];
  let clock = 0;
  const player = new Player(parseScore('play { performer robot tempo 120 } ' + source), {
    playback: { open: () => ({ get currentTime() { return clock; }, playNote: note => notes.push(note), stop() {} }) },
  });
  try {
    const finished = player.play();
    for (clock = .5; clock <= 2; clock += .5) player.setTempo(120);
    await finished;
    return notes;
  } finally { player.dispose(); }
}

/** Supply explicit visits to check repeats, partial playback and discontinuous jumps. */
function events(source: string, visits?: number[]) {
  return scorePerformance(resolvePart(parseScore(source)), 120, undefined, visits).events;
}

QUnit.module('Guitar playback', () => {
  QUnit.test('the arm reaches its target on the marked note without affecting the next pick or another guitar', async assert => {
    const notes = await playQuarters('guitar lead { :h 5/1[whammy -3] 2/1 | } guitar rhythm { :w 7/1 | }');
    assert.deepEqual(notes.map(n => [n.guitar.fret, n.pitch, n.duration]), [[5, 69, 1], [7, 71, 2], [2, 66, 1]]);
    assert.deepEqual(notes.map(n => n.bend), [[{ time: 1, semitones: -3 }], undefined, undefined]);
  });

  QUnit.test('a dip on a tied chord moves the already bent string and returns to the bent pitch', async assert => {
    const notes = await playQuarters('guitar { :h (5/1[bend +2 rise=1/2] 7/2) '
      + '(5/1[tie] 7/2[tie])[whammy -3 dip=1/2 hold=3/4 release=1] | }');
    assert.deepEqual(notes.map(n => [n.guitar.string, n.duration]), [[1, 2], [2, 2]]);
    assert.deepEqual(notes[0].bend, [
      { time: .5, semitones: 2 }, { time: 1, semitones: 2 }, { time: 1.5, semitones: -1 },
      { time: 1.75, semitones: -1 }, { time: 2, semitones: 2 },
    ]);
    assert.deepEqual(notes[1].bend, [
      { time: 1, semitones: 0 }, { time: 1.5, semitones: -3 }, { time: 1.75, semitones: -3 }, { time: 2, semitones: 0 },
    ]);
  });

  QUnit.test('independent bends and arm moves add at every change in slope, even through a tempo change', assert => {
    const chord = events('guitar { :w (5/1[bend +2 rise=1/2 release=1] 7/2)[whammy -3 dip=1/4 hold=3/4 release=1] | }')[0].notes;
    assert.deepEqual(chord[0].bend, [
      { time: .5, semitones: -2 }, { time: 1, semitones: -1 }, { time: 1.5, semitones: -2 }, { time: 2, semitones: 0 },
    ]);
    const slow = events('play { tempo 120 tempo 60 at 1 + 1/2 } guitar { :w 5/1[bend +1 rise=1/2,whammy -3 dip=1/2 release=1] | }');
    assert.deepEqual(slow[0].notes[0].bend, [{ time: 1, semitones: -2 }, { time: 3, semitones: 1 }]);
    const cut = events('guitar { voice arp { letRing { :h 0/5[bend +2 rise=1] 2/4 } | } voice second { :q rest 3/5 :h rest | } }');
    assert.deepEqual(cut[0].notes[0].bend, [{ time: .5, semitones: 1 }], 'a new attack interrupts the ramp at its current pitch');
  });

  QUnit.test('strings ringing before the dip and notes picked during it share the same arm position', assert => {
    const prior = events('guitar { letRing { :q 0/5 2/4[whammy -3 dip=1/2 release=1] 2/3 0/2 } | }');
    assert.deepEqual(prior[0].notes[0].bend, [{ time: .5, semitones: 0 }, { time: .75, semitones: -3 }, { time: 1, semitones: 0 }]);
    assert.deepEqual(prior[1].notes[0].bend, [{ time: .25, semitones: -3 }, { time: .5, semitones: 0 }]);
    assert.notOk(prior[2].notes[0].bend);
    const held = events('guitar { letRing { :q 0/5 2/4[whammy -3] 2/3 0/2 } | }');
    assert.deepEqual(held[0].notes[0].bend, [{ time: .5, semitones: 0 }, { time: 1, semitones: -3 }]);
    assert.equal(held[0].notes[0].duration, 2, 'the offset is held without a release');
    assert.notOk(held[2].notes[0].bend, 'the next pick starts at its own fret');
    const during = events('guitar { voice one { :q rest 2/2 3/3 rest | } voice two { :w 7/4[whammy -3 dip=1/2 release=1] | } }');
    const [, second, third] = during.flatMap(e => e.notes);
    assert.deepEqual(second.bend, [{ time: 0, semitones: -1.5 }, { time: .5, semitones: -3 }]);
    assert.deepEqual(third.bend, [{ time: 0, semitones: -3 }, { time: .5, semitones: -1.5 }]);
  });

  QUnit.test('fractional elapsed seconds at repeated barlines keep adjacent picks unbent', assert => {
    const score = resolvePart(parseScore('guitar { :8 5/1 5/1[whammy -3] 5/1 5/1[whammy -3] 5/1 5/1[whammy -3] 5/1 5/1[whammy -3] | }'));
    const take = scorePerformance(score, 92, undefined, [1, 1, 1]);
    assert.ok(take.events.every((e, i) => i % 2 ? e.notes[0].bend[0].semitones === -3 : !e.notes[0].bend));
  });

  QUnit.test('a plugin sees the destination string and technique without changing pitch or rhythm', async assert => {
    const notes = await playQuarters('guitar { :q 5/3 7/3[hammer] 5/3[pull] 6/3[slide,vibrato wide] | }');
    assert.deepEqual(notes.map(n => [n.pitch, n.velocity, n.duration]), [[60, 100, .5], [62, 100, .5], [60, 100, .5], [61, 100, .5]]);
    assert.deepEqual(notes.map(n => n.guitar), [
      { string: 3, fret: 5 }, { string: 3, fret: 7, connection: 'hammer' },
      { string: 3, fret: 5, connection: 'pull' }, { string: 3, fret: 6, connection: 'slide', vibrato: 'wide' },
    ]);
    assert.notOk(notes.some(n => n.bend), 'slide delegates the transition sound to the plugin');
  });

  QUnit.test('palm mute and head vibrato affect only their selected chord members', async assert => {
    const notes = await playQuarters('guitar { palmMute strings(6) { :q (3/6 2/4[vibrato]) (4/6 2/4)[vibrato wide] } :h 7/2[harmonic 19] | }');
    assert.deepEqual(notes.map(n => n.guitar), [
      { string: 6, fret: 3, palmMute: true }, { string: 4, fret: 2, vibrato: 'normal' },
      { string: 6, fret: 4, palmMute: true, vibrato: 'wide' }, { string: 4, fret: 2, vibrato: 'wide' },
      { string: 2, fret: 7, touch: 19 },
    ]);
    assert.equal(notes[4].pitch, 78);
    assert.strictEqual(events('staff { :w E4 | }')[0].notes[0].guitar, undefined);
  });

  QUnit.test('each string rings to the final release while the written attacks keep their beats', async assert => {
    const source = 'guitar { view both letRing { :q 0/5 2/4 2/3 0/2 } | }';
    assert.deepEqual(events(source).map(e => [e.time, e.duration]), [[0, .5], [.5, .5], [1, .5], [1.5, .5]]);
    assert.deepEqual((await playQuarters(source)).map(n => n.duration), [2, 1.5, 1, .5]);
    const label = events('guitar { :q 0/5[label "let ring"] 2/4 2/3 0/2 | }');
    assert.deepEqual(label.map(e => e.notes[0].duration), [.5, .5, .5, .5]);
  });

  QUnit.test('restriking or damping a selected string ends its sustain across voices and bars', assert => {
    const partial = events('guitar { letRing strings(5 3) { :q 0/5 2/4 2/3 2/5 } | }');
    assert.deepEqual(partial.map(e => e.notes[0].duration), [1.5, .5, 1, .5]);
    const shared = events('guitar { voice arp { letRing { :q 0/5 2/4 :h 2/3 } | } voice other { :h rest :q x/5 5/4 | } }');
    assert.deepEqual(shared.flatMap(e => e.notes.map(n => n.duration)), [1, 1, 1, .5]);
    const across = 'meter 2/4 guitar { letRing { :q 0/5 2/4 | 2/3 0/2 } | }';
    assert.deepEqual(events(across, [1, 1, 2]).map(e => e.notes[0].duration), [1, .5, 2, 1.5, 1, .5]);
    assert.deepEqual(events(across, [2]).map(e => e.notes[0].duration), [1, .5]);
    const tied = events('guitar { :q 0/5 letRing { 0/5[tie] 2/4 2/3 } | }');
    assert.deepEqual(tied.flatMap(e => e.notes.map(n => n.duration)), [2, 1, .5]);
  });
});
