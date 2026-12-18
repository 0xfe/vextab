// Fit standalone TAB harmony above the native stem, articulation and let-ring geometry.
import { Annotation, Articulation, TabNote, type EasyScoreComposition, type EasyScoreCompositionSpec,
  type SpanFragment } from 'vexflow';

/** VexFlow attaches harmony last, after the authored fingerings and text annotations. */
function chordLabel(note: TabNote) {
  return note.getModifiers().filter((mark): mark is Annotation =>
    mark instanceof Annotation && mark.getVerticalJustification() === Annotation.VerticalJustify.TOP).pop();
}

/** Keep the technique's horizontal endpoints and move its text and line together above accents. */
function techniqueTop(spans: SpanFragment[], ceiling: number, gap: number) {
  if (!spans.length) return ceiling;
  // The native span profile extends one space above its baseline. Allow for the g below it.
  const descent = new Annotation('let ring').getTextMetrics().actualBoundingBoxDescent;
  const shift = Math.max(0, Math.max(...spans.map(span => span.y1)) + descent + gap - ceiling);
  for (const span of spans) {
    span.y1 -= shift;
    span.y2 -= shift;
  }
  return Math.min(...spans.map(span => span.y1 - span.space));
}

/** Measure one physical TAB staff after line breaking. Only vertical shifts survive a refit. */
function fitChords(notes: TabNote[], chords: Annotation[], spans: SpanFragment[]) {
  const stave = notes[0].checkStave();
  const gap = stave.space(0.45);
  let ceiling = stave.getYForLine(0) - stave.space(0.5);
  for (const note of notes) {
    if (note.hasStem()) ceiling = Math.min(ceiling, note.getStemExtents().topY);
    for (const mark of note.getModifiers()) {
      if (mark instanceof Articulation) ceiling = Math.min(ceiling, mark.getInkBounds().y);
    }
  }
  ceiling = techniqueTop(spans, ceiling, gap);
  const descent = Math.max(...chords.map(mark => mark.getTextMetrics().actualBoundingBoxDescent));
  const baseline = Math.min(ceiling - gap - descent, ...chords.map(mark => mark.computeY().y));
  let changed = false;
  for (const mark of chords) {
    const shift = baseline - mark.computeY().y;
    if (Math.abs(mark.getYShift() - shift) > 0.01) changed = true;
    mark.setYShift(shift);
  }
  return changed;
}

/** Pitched notes use VexFlow's harmony lanes. TabNote annotations need their own common baseline. */
export function fitTabHarmony(spec: EasyScoreCompositionSpec) {
  const ids = new Set<string>();
  for (const staff of spec.staves) {
    if (staff.kind !== 'tab') continue;
    for (const measure of staff.measures) for (const chord of measure.chords ?? []) ids.add(chord.note);
  }
  if (!ids.size) return;
  // The envelope mode counts TAB stems but omits the text. Profiles include the shifted glyph ink.
  spec.continuous.verticalSpacing = 'profile';
  const place = spec.engraving.place;
  let refitting = false;
  spec.engraving = { ...spec.engraving, place(score, add) {
    if (refitting) return;
    if (alignRows(score, ids)) {
      // One vertical refit reserves the measured labels before painting or paginating.
      // Defer source mapping and custom marks until the final staff positions are known.
      refitting = true;
      try { score.sheet.format(); } finally { refitting = false; }
      alignRows(score, ids);
    }
    place(score, add);
  } };
}

/** Match by projected ID so conductors and independently extracted parts keep their own labels. */
function alignRows(score: EasyScoreComposition, ids: Set<string>) {
  const layout = score.sheet.getContinuousLayout();
  // Only the first fragment carries the source attack. Later rows keep the same span ID.
  const owners = new Map<string, number>();
  let changed = false;
  for (const [index, row] of layout.rows.entries()) {
    const bars = row.measures.map(number => score.notes[number - 1]);
    const ringing = layout.fragments.filter(f => f.row === index && f.kind === 'letRing');
    for (let staff = 0; staff < bars[0].length; staff++) {
      const notes = bars.flatMap(bar => bar[staff].flat()).filter((note): note is TabNote => note instanceof TabNote);
      if (!notes.length) continue;
      for (const span of ringing) {
        if (span.from && notes.some(note => note.getAttribute('id') === span.from)) owners.set(span.id, staff);
      }
      const chords = notes.filter(note => ids.has(note.getAttribute('id'))).map(chordLabel).filter(Boolean);
      if (!chords.length) continue;
      const spans = ringing.filter(span => owners.get(span.id) === staff);
      if (fitChords(notes, chords, spans)) changed = true;
    }
  }
  return changed;
}
