// Verify the musical meaning of fretted techniques independently of the chosen staff view.
import { parseScore, resolvePart } from '../src/browser';
import { scorePerformance } from '../src/playback/performance';

/** Read the principal attack of one four-beat example. */
function firstAttack(source: string) {
  return resolvePart(parseScore(source)).measures[0].voices[0].events[0];
}

QUnit.module('Guitar technique resolution', () => {
  QUnit.test('a bend may start on a tied chord member without sounding its partner again', assert => {
    const part = resolvePart(parseScore('meter 2/4 guitar { :q (7/1 5/2) (5/2[tie] 7/1[tie,bend +2 rise=1/2]) | }'));
    const events = scorePerformance(part, 120).events;
    assert.deepEqual(events.map(e => e.notes.length), [2, 0]);
    const [bent, steady] = events[0].notes;
    assert.deepEqual([bent.pitch, bent.duration, bent.velocity], [71, 1, 100]);
    assert.deepEqual(bent.bend, [{ time: .5, semitones: 0 }, { time: .75, semitones: 2 }]);
    assert.deepEqual([steady.pitch, steady.duration, steady.bend], [64, 1, undefined]);
  });

  QUnit.test('a late bend can release on a further continuation across the barline', assert => {
    const part = resolvePart(parseScore('meter 2/4 guitar { :q 7/1 7/1[tie,bend +2 rise=1/2] | :h 7/1[tie,release hold=1/4 release=3/4] | }'));
    const notes = scorePerformance(part, 120).events.flatMap(e => e.notes);
    assert.equal(notes.length, 1);
    assert.equal(notes[0].duration, 2);
    assert.deepEqual(notes[0].bend, [
      { time: .5, semitones: 0 }, { time: .75, semitones: 2 },
      { time: 1.25, semitones: 2 }, { time: 1.75, semitones: 0 },
    ]);
  });

  QUnit.test('a stopped harmonic follows the tuning and transposition on one string', assert => {
    const part = resolvePart(parseScore('guitar { view both :w (7/2[harmonic 19] 0/1) | }'));
    const { heads } = part.measures[0].voices[0].events[0];
    assert.deepEqual(heads.map(h => [h.position, h.written, h.sounding]), [
      [{ str: 2, fret: 7, touch: 19 }, 'f#/6', 'f#/5'], [{ str: 1, fret: 0 }, 'e/5', 'e/4'],
    ]);
    assert.deepEqual(scorePerformance(part, 120).events.flatMap(e => e.notes.map(n => n.pitch)), [78, 64]);
    const lowered = firstAttack('guitar { tuning (E5 Bb4 G4 D4 A3 E3) :w 7/2[harmonic 19] | }').heads[0];
    assert.deepEqual([lowered.position, lowered.written, lowered.sounding], [heads[0].position, 'f/6', 'f/5']);
    const moved = firstAttack('guitar { capo 1 transpose +1 { :w 7/2[harmonic 19] | } }').heads[0];
    assert.deepEqual([moved.position, moved.sounding], [{ str: 2, fret: 8, touch: 20 }, 'g#/5']);
    const circle = firstAttack('guitar { :w 7/2[articulation ah] | }').heads[0];
    assert.deepEqual([circle.position, circle.sounding], [{ str: 2, fret: 7 }, 'f#/4']);
  });

  QUnit.test('the tremolo arm belongs to the guitar and vibrato can belong to one chord head', assert => {
    const mark = firstAttack('guitar { :w (3/6 2/4[vibrato wide])[whammy -3 dip=1/2 hold=3/4 release=1] | }');
    assert.deepEqual(mark.whammy, { semitones: -3, dip: [1, 2], hold: [3, 4], release: [1, 1] });
    assert.deepEqual(mark.gestures, [{ kind: 'vibrato', wide: true, head: 1 }]);
    assert.deepEqual(mark.heads.map(h => h.position), [{ str: 6, fret: 3 }, { str: 4, fret: 2 }]);
    assert.deepEqual(firstAttack('guitar { :w 5/1[whammy +0.5] | }').whammy, { semitones: .5, dip: [1, 1] });
  });

  QUnit.test('let ring spans identify the first and last attacks in their voice', assert => {
    const part = resolvePart(parseScore('guitar { letRing strings(5 4) { :q 0/5 2/4 rest 0/2 } | }'));
    const [span] = part.spans, events = part.measures[0].voices[0].events;
    assert.deepEqual([span.kind, span.from, span.to], ['letRing', events[0].id, events[3].id]);
    assert.deepEqual(span.kind === 'letRing' && span.strings, [5, 4]);
    const [single] = resolvePart(parseScore('guitar { letRing { :w 0/5 } | }')).spans;
    assert.equal(single.from, single.to);
    assert.notOk('strings' in single);
    const nested = resolvePart(parseScore('guitar { letRing strings(5) { letRing strings(4) { :q (0/5 2/4) 2/3 } 3/2 0/1 } | }'));
    assert.notEqual(nested.spans[0].id, nested.spans[1].id);
    assert.deepEqual(scorePerformance(nested, 120).events[0].notes.map(note => note.duration), [2, 1]);
  });

  QUnit.test('diagnose unsupported touch points, conflicting marks and unplayable spans', assert => {
    for (const note of ['0/2[harmonic 12]', '7/2[harmonic 18]', 'x/2[harmonic 19]', 'B4[harmonic 19]',
      '7/2[harmonic 19,harmonic 19]', '7/2[whammy 0]', '7/2[whammy -0]', 'rest[whammy +3]',
      '7/2[whammy -2 dip=1/2 hold=1/2]', '7/2[whammy -2 dip=1/2 release=1/4]',
      '7/2[whammy -2,whammy -2]', '(7/2[whammy -2] 3/1)', '(7/2[vibrato] 3/1)[vibrato wide]'])
      assert.throws(() => parseScore('guitar { :w ' + note + ' | }'), note);
    assert.throws(() => parseScore('guitar { letRing strings(6) { :w 7/2 } | }'), /selected string/);
    assert.throws(() => parseScore('staff { letRing { :w B4 } | }'), /guitar/);
    assert.throws(() => parseScore('staff { :w B4[whammy -3] | }'), /guitar/);
    assert.throws(() => firstAttack('guitar { transpose -7 { :w 7/2[harmonic 19] | } }'), /stopped fret/);
    assert.throws(() => firstAttack('guitar { :h 5/1[bend +1 rise=1/2] 5/1[tie,release hold=1/4 release=3/4,bend +2 rise=1] | }'),
      /one contour/, 'a tied release and a new bend cannot own the same string contour');
  });
});
