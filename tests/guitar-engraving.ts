// Exercise the public guitar projections with fresh native objects on screen and paper.
import { Annotation, Articulation, Bend, TremoloArm, Vibrato } from 'vexflow';
import { parseScore, renderScore, renderConductor, renderEdition, renderScorePart, resolvePart } from '../src/browser';

/** Connect text to the document so SVG and Canvas use the browser's loaded fonts. */
function host() {
  return document.querySelector('#qunit-fixture').appendChild(document.createElement('div'));
}
const letters = (root: Element, value: string) =>
  [...root.querySelectorAll('text')].filter(text => text.textContent === value);
const fragments = (view: ReturnType<typeof renderScore>) => view.composition.sheet.getContinuousLayout().fragments;
const modifiers = (view: ReturnType<typeof renderScore>) => view.navigation.events.flatMap(e =>
  view.composition.getNote(e.id).getModifiers());

// SVG text boxes include the font's full ascent and descent. Measure the actual
// glyphs at their printed baseline to test the white space between letters.
function ink(text: SVGTextElement) {
  const ctx = document.createElement('canvas').getContext('2d');
  const font = getComputedStyle(text);
  ctx.font = [font.fontStyle, font.fontWeight, font.fontSize, font.fontFamily].join(' ');
  const metrics = ctx.measureText(text.textContent);
  const x = Number(text.getAttribute('x')), y = Number(text.getAttribute('y'));
  return { left: x - metrics.actualBoundingBoxLeft, right: x + metrics.actualBoundingBoxRight,
    top: y - metrics.actualBoundingBoxAscent, bottom: y + metrics.actualBoundingBoxDescent };
}

QUnit.module('Guitar staff projections', () => {
  QUnit.test('a change of pitch across the barline never becomes a pitch tie', assert => {
    for (const [action, kind, letter] of [['hammer','slur','H'], ['pull','slur','P'], ['slide','glissando','sl.']]) {
      const [a, b] = action === 'pull' ? [6, 5] : [5, 6];
      for (const wrap of ['', 'break system']) {
        const doc = parseScore('guitar { view both :w ' + a + '/3 | ' + wrap + ' ' + b + '/3[' + action + '] | }');
        const root = host();
        const view = renderScore(root, doc, { width: 480 });
        const parts = fragments(view);
        assert.deepEqual(parts.map(f => f.kind), wrap ? [kind, kind] : [kind]);
        if (kind === 'glissando') assert.ok(parts.every(f => f.y2 < f.y1), 'C to C sharp rises on each system');
        assert.equal(view.score.ties.length, 0);
        assert.ok(letters(root, letter).length, 'the TAB connection remains');
        const staff = renderScore(root, doc, { width: 480, part: 'notation' });
        assert.equal(fragments(staff)[0].kind, kind);
        if (kind === 'slur') assert.equal(letters(root, letter).length, 1, 'the first arc owns the label');
        assert.deepEqual(renderScorePart(host(), doc, 'notation').diagnostics, []);
      }
    }
    assert.throws(() => resolvePart(parseScore('guitar { :w 5/3 | 6/3[tie] | }')), /tie|match/i);
  });

  QUnit.test('first-system TAB chord symbols fit above the stem and accent', assert => {
    for (const phrase of [':q 0/6[symbol "Em"] 2/5 2/4', ':h. (0/6 2/5 2/4)[accent,symbol "Em"]']) {
      for (const view of ['tab', 'both']) {
        const doc = parseScore('meter 6/8 guitar { view ' + view + ' tabStems on ' + phrase + ' | }');
        const root = host();
        const score = renderScore(root, doc, { width: 420, part: view === 'both' ? 'tab' : 'score' });
        const [chord] = letters(root, 'Em');
        const top = root.querySelector('svg').getBoundingClientRect().top;
        assert.ok(chord.getBoundingClientRect().top >= top, 'complete text box inside SVG');
        const note = score.composition.getNote(score.navigation.events[0].id);
        assert.ok(ink(chord).bottom + 2 < note.getStemExtents().topY, 'clear of the stem');
        const accent = modifiers(score).find(mark => mark instanceof Articulation);
        if (phrase.includes('accent')) assert.ok(ink(chord).bottom + 2 < accent.getInkBounds().y, 'clear of the accent');
      }
    }
  });

  QUnit.test('TAB harmony clears accents and let-ring text without moving the span off its attack', assert => {
    const phrases = [
      'off :h. (0/6 2/5 2/4)[accent,symbol "Em"]',
      'on letRing { :8 (0/6 2/5 2/4)[symbol "Em(add9)"] 0/3 0/2 :q. 2/1 }',
      'on letRing { :h. (0/6 2/5 2/4)[accent,symbol "Em"] }',
    ];
    for (const phrase of phrases) for (const view of ['tab', 'both']) {
      const root = host();
      const doc = parseScore('meter 6/8 guitar { view ' + view + ' tabStems ' + phrase + ' | }');
      const score = renderScore(root, doc, { width: 420, part: view === 'both' ? 'tab' : 'score' });
      const name = phrase.includes('add9') ? 'Em(add9)' : 'Em';
      const [chord] = letters(root, name);
      let bottom = ink(chord).bottom;
      if (phrase.includes('letRing')) {
        const [label] = letters(root, 'let ring');
        assert.ok(bottom + 2 < ink(label).top, 'separate text lines');
        bottom = ink(label).bottom;
        const note = score.composition.getNote(score.navigation.events[0].id);
        assert.closeTo(fragments(score)[0].x1, note.getAbsoluteX(), 0.01, 'span starts at the attack');
        const page = renderScorePart(host(), doc, 'tab').publication.pages[0].svg;
        assert.ok(ink(letters(page, name)[0]).bottom + 2 < ink(letters(page, 'let ring')[0]).top, 'printed part');
      }
      if (phrase.includes('accent')) {
        const accent = modifiers(score).find(mark => mark instanceof Articulation);
        assert.ok(bottom + 2 < accent.getInkBounds().y, 'accent clears the lowest label');
      }
    }
  });

  QUnit.test('a continuing let-ring line clears TAB harmony on a new system in SVG and Canvas', assert => {
    const doc = parseScore('guitar { view tab tabStems on letRing { :h 0/5 2/4 | break system 2/3[symbol "Am"] 0/2 } | }');
    for (const renderer of ['svg', 'canvas'] as const) {
      const view = renderScore(host(), doc, { width: 420, renderer });
      const chord = modifiers(view).find(mark => mark instanceof Annotation && mark.getText() === 'Am') as Annotation;
      const line = fragments(view)[1];
      const box = chord.getTextInk(chord.computeX().x, chord.computeY().y);
      assert.ok(box.y + box.h + 2 < line.y1 - line.space / 2, renderer);
      assert.ok(box.y >= view.composition.sheet.getRows()[1].y, 'the new row includes the chord');
    }
  });

  QUnit.test('TAB hairpins keep their tip and side in authored and extracted views', assert => {
    for (const tabStems of ['on', 'off']) {
      const phrase = 'tabStems ' + tabStems + ' diminuendo above niente { :q 5/3 6/3 7/3 8/3 | break system :w 9/3 } |';
      for (const view of ['tab', 'both']) {
        const doc = parseScore('guitar { view ' + view + ' ' + phrase + ' }');
        const spans = fragments(renderScore(host(), doc, { width: 520, part: 'tab' }));
        assert.deepEqual(spans.map(s => [s.kind, s.part, s.above, !!s.nienteTip]),
          [['diminuendo', 'first', true, false], ['diminuendo', 'last', true, true]]);
        assert.equal(fragments(renderScore(host(), doc, { width: 520 })).length, 2, 'one wedge across two rows');
        assert.deepEqual(renderScorePart(host(), doc, 'tab').diagnostics, []);
      }
    }
    const grow = parseScore('guitar { view tab crescendo { :q 5/3 6/3 7/3 8/3 } | }');
    assert.equal(fragments(renderScore(host(), grow))[0].kind, 'crescendo');
  });

  QUnit.test('bends and tied releases move to the visible staff and keep one contour', assert => {
    const timed = parseScore('guitar { view both :q 7/1[bend +2 rise=1/3 hold=3/4 release=1] 5/1 :h rest | }');
    const tied = parseScore('guitar { view both :w 7/1[bend +2 rise=1/2] | break system 7/1[tie,release hold=1/4 release=3/4] | }');
    for (const part of ['notation', 'tab', 'score'] as const) {
      const options = { part, width: 360 };
      const view = renderScore(host(), timed, options);
      assert.equal(modifiers(view).filter(m => m instanceof Bend).length, 1, part);
      const held = renderScore(host(), tied, options);
      assert.deepEqual(fragments(held).filter(f => f.bend).map(f => f.part), ['first', 'last']);
      assert.equal(modifiers(held).filter(m => m instanceof Bend).length, 0, 'the tie owns the complete bend');
      if (part !== 'score') assert.deepEqual(renderScorePart(host(), tied, part).diagnostics, []);
    }
  });

  QUnit.test('string instructions span the written attacks in each view and in print', assert => {
    for (const kind of ['palmMute', 'letRing']) {
      const source = 'guitar { view both ' + kind + ' strings(6) { :h (3/6 2/4) 3/6 | break system :h 3/6 } :h 5/6 | }';
      for (const part of ['notation', 'tab', 'score'] as const) {
        const doc = parseScore(source);
        const marks = fragments(renderScore(host(), doc, { width: 480, part })).filter(f => f.kind === kind);
        assert.deepEqual(marks.map(f => [f.part, f.strings]), [['first', [6]], ['last', [6]]]);
        if (part !== 'score') {
          const page = renderScorePart(host(), doc, part).publication.pages[0].svg;
          assert.equal(letters(page, kind === 'palmMute' ? 'P.M. 6' : 'let ring 6').length, 1);
        }
      }
    }
    const arpeggio = parseScore('guitar { view notation letRing { :q 0/5 2/4 2/3 0/2 } | }');
    assert.equal(fragments(renderScore(host(), arpeggio))[0].kind, 'letRing');
  });

  QUnit.test('notation shows H, P, a descending slide and vibrato on the selected head', assert => {
    const doc = parseScore('guitar { view notation :q 5/3 7/3[hammer] 5/3[pull] 3/3[slide,vibrato wide] | }');
    for (const renderer of ['svg', 'canvas'] as const) {
      const view = renderScore(host(), doc, { width: 360, renderer });
      assert.deepEqual(fragments(view).map(f => [f.kind, f.slurLabel?.text]),
        [['slur','H'], ['slur','P'], ['glissando', undefined]]);
      const slide = fragments(view)[2];
      assert.ok(slide.y2 > slide.y1);
      const wide = modifiers(view).find(m => m instanceof Vibrato);
      const chord = parseScore('guitar { view notation :w (3/6 2/4[vibrato]) | }');
      const normal = modifiers(renderScore(host(), chord, { renderer })).find(m => m instanceof Vibrato);
      assert.equal(normal.getIndex(), 1);
      assert.ok(wide.getWidth() > normal.getWidth());
    }
  });

  QUnit.test('free slides and pre-bends fit at normal scale with spoken descriptions', assert => {
    for (const notes of ['5/3[slideIn below] 7/3 5/3 3/3[slideOut below]', '7/1[prebend +1 release] 5/1 5/1[slideIn below] 5/1']) {
      const root = host();
      const view = renderScore(root, parseScore('guitar { view notation :q ' + notes + ' | }'), { width: 360 });
      assert.equal(root.querySelector('svg').getAttribute('width'), '360');
      assert.equal(view.navigation.events.length, 4);
      assert.ok(view.navigation.events.some(e => e.label.includes('Slide in from below')));
      assert.ok(root.querySelector('.vf-open-slide'));
    }
  });

  QUnit.test('artificial harmonics and timed arm moves keep one visible instruction per part', assert => {
    const doc = parseScore('guitar lead { view both :h (7/2[harmonic 19] 0/1) 5/1[whammy -3] | }');
    for (const part of ['notation', 'tab', 'score'] as const) {
      const root = host();
      const view = renderScore(root, doc, { width: 480, part });
      assert.equal(letters(root, 'A.H. ◇ 19').length, 1);
      assert.equal(letters(root, 'T.B. −3 st').length, 1);
      assert.equal(modifiers(view).filter(m => m instanceof TremoloArm).length, 1);
      assert.ok(view.navigation.events.some(e => e.label.includes('touch 19')));
      if (part !== 'notation') assert.equal(letters(root, '7').length, 1);
      if (part !== 'score') {
        const printed = renderScorePart(host(), doc, part).publication.pages[0].svg;
        assert.equal(letters(printed, 'A.H. ◇ 19').length, 1);
        assert.equal(letters(printed, 'T.B. −3 st').length, 1);
      }
    }
  });
});

QUnit.module('Guitar engraving options', () => {
  QUnit.test('connectors stack in string order, matching slides share a label, and amounts stay legible', assert => {
    const together = parseScore('guitar { view tab :h (3/6 5/4) (5/6[hammer] 3/4[pull]) | }');
    const slides = parseScore('guitar { view tab :h (3/6 3/4) (5/6[slide] 5/4[slide]) | }');
    const amounts = parseScore('guitar { view both :q 7/1[bend +0.5 rise=1/2] 5/1[pull] 7/1[hammer,bend +1.5 rise=1/3] 5/1[pull] | }');
    const root = host();
    for (const width of [360, 540, 360]) {
      renderScore(root, together, { width });
      const p = ink(letters(root, 'P')[0]), h = ink(letters(root, 'H')[0]);
      assert.ok(p.bottom + 1 <= h.top, 'the higher string has the higher label');
      const view = renderScore(root, slides, { width });
      assert.equal(letters(root, 'sl.').length, 1);
      assert.equal(view.score.spans.length, 2);
      renderScore(root, amounts, { width });
      const pulls = letters(root, 'P');
      for (const [i, label] of ['0.5 st','1.5 st'].entries()) {
        const bend = ink(letters(root, label)[0]), pull = ink(pulls[i]);
        assert.ok(pull.bottom + 1 <= bend.top || pull.left >= bend.right + 1, label);
      }
      for (const model of [together, slides, amounts]) assert.ok(renderScore(root, model, { width, renderer: 'canvas' }));
    }
  });

  QUnit.test('whole-tone labels and technique fonts are independent of pitches and fret numbers', assert => {
    const doc = parseScore('guitar { view tab :q 7/1[bend +0.5 rise=1/2] 7/1[bend +1 rise=1/2] 7/1[bend +1.5 rise=1/2] 7/1[bend +2 rise=1/2] | }');
    const root = host();
    const guitar = { bendLabels: 'whole-tone' as const, bendFont: { family: 'Georgia', size: '14px' },
      techniqueFont: { family: 'Arial', size: '10px', weight: 'normal' } };
    const view = renderScore(root, doc, { width: 360, guitar });
    assert.deepEqual(view.score.measures[0].voices[0].events.map(e => e.bend.spec.semitones), [.5, 1, 1.5, 2]);
    assert.ok(view.navigation.events[0].label.includes('0.5 semitones'));
    const page = renderScorePart(host(), doc, 'tab', { guitar }).publication.pages[0].svg;
    for (const label of ['¼','½','¾','full']) {
      const amount = letters(root, label)[0];
      assert.equal(getComputedStyle(amount).fontSize, '14px');
      assert.ok(getComputedStyle(amount).fontFamily.includes('Georgia'));
      assert.equal(letters(page, label).length, 1);
    }
    const legato = parseScore('guitar { view tab :h 5/3 7/3[hammer] | }');
    renderScore(root, legato, { width: 360, guitar });
    const h = getComputedStyle(letters(root, 'H')[0]);
    assert.equal(h.fontSize, '10px');
    assert.equal(h.fontWeight, '400');
    assert.notEqual(getComputedStyle(letters(root, '5')[0]).fontSize, h.fontSize);
    renderScore(root, doc, { width: 360 });
    assert.equal(letters(root, '0.5 st').length, 1, 'the options did not change the cached score');
  });

  QUnit.test('the outer conductor bracket preserves aligned staves and instruments on screen and paper', assert => {
    const doc = parseScore('guitar a { name "A" view both :w 5/3 | } guitar b { name "B" view both :w 0/6 | }');
    const root = host();
    const grouped = renderConductor(root, doc, { width: 280 });
    assert.equal(letters(root, '\uE003').length, 3);
    const guitar = { brackets: 'outer' as const };
    const view = renderConductor(root, doc, { width: 280, guitar });
    assert.equal(letters(root, '\uE003').length, 1);
    assert.deepEqual(view.navigation.events.map(e => e.staff), grouped.navigation.events.map(e => e.staff));
    const laidOut = [0, 1].flatMap(partIndex => [0, 1].map(staffIndex =>
      view.layoutMap.positionAt({ partIndex, staffIndex, measure: 1, offset: 0 })));
    for (const position of laidOut) {
      assert.closeTo(position.x, laidOut[0].x, .001);
      const hit = view.layoutMap.hitTest({ x: position.x, y: position.staffCenterY });
      assert.equal(hit.partIndex, position.partIndex);
      assert.equal(hit.staffIndex, position.staffIndex);
    }
    const page = renderEdition(host(), doc, 'conductor', { guitar }).publication.pages[0].svg;
    assert.equal(letters(page, '\uE003').length, 1);
    for (const label of ['A','B']) assert.equal(letters(page, label).length, 1);
  });

  QUnit.test('a primary instruction follows the first visible staff without becoming a chord', assert => {
    const doc = parseScore('guitar { view both :q 5/3[label "hybrid pick"] 3/2 5/3 3/2 | }');
    const root = host();
    renderScore(root, doc);
    assert.equal(letters(root, 'hybrid pick').length, 2, 'default');
    const guitar = { attackLabels: 'primary' as const };
    for (const part of ['notation', 'tab', 'score'] as const) {
      const view = renderScore(root, doc, { part, guitar });
      assert.equal(letters(root, 'hybrid pick').length, 1, part);
      assert.notOk(view.score.measures[0].voices[0].events[0].chord);
      if (part !== 'score') {
        const page = renderScorePart(host(), doc, part, { guitar }).publication.pages[0].svg;
        assert.equal(letters(page, 'hybrid pick').length, 1);
      }
    }
  });
});
