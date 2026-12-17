// Project guitar techniques onto the available staves without changing the performance model.
import { FrettedInstrument, type FontInfo, type NotationIdentity, type TiedBend, type TimedStringBend } from 'vexflow';
import type { Attack } from './model';
import { describeOpenSlide } from './open-slide';
import { bendAmount, describePrebend } from './music';

/** The same optional settings apply to responsive scores, conductors and printed editions. */
export interface GuitarEngravingOptions {
  /** Keep familiar default amounts or spell quarter and three-quarter tones as fractions. */
  bendLabels?: 'default' | 'whole-tone';
  /** VexFlow font sizes accept CSS units. Bare numbers are points. */
  bendFont?: FontInfo;
  /** Style TAB hammer, pull and slide labels independently of frets and bend amounts. */
  techniqueFont?: FontInfo;
  /** Print each authored label on both staves (default) or only the first visible one. */
  attackLabels?: 'both' | 'primary';
  /** Omit automatic inner guitar brackets in a multi-instrument conductor. */
  brackets?: 'grouped' | 'outer';
}

/** A view owns its instrument identity and chooses which stave carries string-specific marks. */
export interface GuitarView {
  owner: string;
  hasTab: boolean;
  options: GuitarEngravingOptions;
}

/** VexFlow measures these labels before layout. Never overwrite the authored pitch or timing. */
export function writtenBend<T extends TimedStringBend | TiedBend>(bend: T, options: GuitarEngravingOptions): T {
  return {
    ...bend,
    ...(options.bendLabels === 'whole-tone' && { label: bendAmount(bend.semitones, true) }),
    ...(options.bendFont && { labelFont: options.bendFont }),
  };
}

/** Preserve tuning and spoken descriptions on both views, even when only one draws the sign. */
export function guitarNotation(event: Attack, instrument: FrettedInstrument, tab: boolean, view: GuitarView) {
  const physical = event.heads.flatMap((h, index) => h.position ? [{ ...h.position, displayKey: h.written, index }] : []);
  const labels: NotationIdentity[] = [];
  const show = tab || !view.hasTab;
  if (physical.length) {
    for (const mark of instrument.attack(physical, event.base).note.notation) {
      labels.push({ ...mark, index: physical[mark.index].index, ...(!show && mark.harmonic && { display: false }) });
    }
  }
  if (event.bend) {
    const pitched = physical.map(p => ({ ...p, fret: Number(p.fret) }));
    // A bend held into another attack is drawn by its continuous tie.
    const contours = event.heads.some(h => h.bend)
      ? event.heads.flatMap(h => h.bend && !h.tiedBendStart ? [h.bend] : []) : [event.bend.spec];
    for (const contour of contours) {
      const bend = writtenBend(contour, view.options);
      const attack = instrument.bentAttack(pitched, event.base, { ...bend, drawOnStaff: !view.hasTab });
      for (const mark of attack.note.notation) {
        if (mark.bend) labels.push({ ...mark, index: physical[mark.index].index });
      }
    }
  }
  if (event.whammy) {
    labels.push({ ...instrument.tremoloArm({ ...event.whammy, instrument: view.owner }), display: show });
  }
  event.heads.forEach((h, index) => {
    if (h.openSlide) labels.push({ kind: 'technique', id: 'open-slide', index, label: describeOpenSlide(h.openSlide, h.position.str) });
    if (h.prebend) labels.push({ kind: 'technique', id: 'pre-bend', index, label: describePrebend(h.prebend, h.position.str) });
    if (h.connection) {
      const action = { hammer: 'Hammer-on', pull: 'Pull-off', slide: 'Slide' }[h.connection];
      labels.push({ kind: 'technique', id: h.connection, index, label: action + ' on string ' + h.position.str });
    }
    if (!h.position && h.sounding === null) labels.push({ kind: 'unpitched', id: 'slash', label: 'Rhythm slash', index });
  });
  for (const gesture of event.gestures ?? []) {
    if (gesture.kind === 'vibrato') labels.push({ kind: 'technique', id: 'vibrato', index: gesture.head ?? 0,
      label: gesture.wide ? 'Wide vibrato' : 'Vibrato' });
  }
  return labels;
}
