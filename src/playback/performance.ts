// Translate parsed scores and legacy fixed rows into sounding notes on one timeline.
import type { createPerformer, PerformanceBar } from './performer';
import { measureVisits } from './visits';
import { decorateAttack } from './decorations';
import { guitarStrings } from './guitar';
import { applyTremoloArm, armMove, type ArmMove } from './pitch';
import VexFlow, { KeyManager } from 'vexflow/core';
import { midiPitch } from '../score/music';
import type { SourceRange } from '../score/source';
import type Artist from '../artist';
import type { Attack, Head, Measure, ParsedScore } from '../score/model';
import type { Performance, PlaybackEvent, PlaybackNote } from './transport';

/** A single picked string owns its pitch envelope, including the release of a pre-bend. */
function soundingNote(key: string, duration: number, release?: number): PlaybackNote | undefined {
  const pitch = midiPitch(key);
  if (pitch === undefined) return;
  const note: PlaybackNote = { pitch, duration, velocity: 100 };
  if (release) note.bend = [{ time: duration, semitones: -release }];
  return note;
}

function seconds(value: string, whole: number) {
  const [n, d] = value.split('/').map(Number);
  return n / d * whole;
}

/** Convert the written fraction of a sounding head into seconds since its initial pick. */
type PhaseTime = (fraction: readonly number[]) => number;

/** Keep a continuation flat up to its written onset, then bend on its own clock. */
function appendStringBend(note: PlaybackNote, event: Attack, head: Head, time: PhaseTime, offset = 0) {
  const spec = head.bend ?? event.bend?.spec;
  if (!spec || spec.string !== head.position?.str) return;
  const points = [...(note.bend ?? [])];
  const last = points[points.length - 1];
  if (offset > (last?.time ?? 0)) points.push({ time: offset, semitones: last?.semitones ?? 0 });
  points.push({ time: time(spec.rise), semitones: spec.semitones });
  if (spec.hold) points.push({ time: time(spec.hold), semitones: spec.semitones });
  if (spec.release) points.push({ time: time(spec.release), semitones: 0 });
  note.bend = points;
}

/** Pick a new sounding head and apply only its own string contour. */
function scoreNote(event: Attack, head: Head, duration: number, phase: PhaseTime) {
  if (head.midi !== undefined && !event.silent) return { pitch: head.midi, duration, velocity: 100 } as PlaybackNote;
  if (!head.sounding || event.silent) return;
  const note = soundingNote(head.sounding, duration, head.prebend?.release && head.prebend.semitones);
  if (note) appendStringBend(note, event, head, phase);
  return note;
}

/** A player leans into a new dynamic on its first attack and settles over the next quarter note. */
class DynamicLevel {
  private from = 100;
  private target = 100;
  private start = 0;
  private hasSounded = false;

  private at(time: number) {
    const quarterNotes = (time - this.start) * 4;
    const remaining = Math.max(0, 1 - quarterNotes);
    return this.target + (this.from - this.target) * remaining * remaining;
  }

  attack(time: number, target: number | undefined, sounding: boolean, ease: boolean) {
    if (target !== undefined && (target !== this.target || !ease)) {
      const previous = this.at(time);
      this.from = this.hasSounded && ease ? (previous + target) / 2 : target;
      this.target = target;
      this.start = time;
    }
    if (sounding) this.hasSounded = true;
    return Math.round(this.at(time));
  }
}

/** Resolve tempo and attack velocities on the written clock so a repeat restores its own expression. */
function expression(score: ParsedScore, tempo: number, expressive: boolean) {
  const tempi: number[] = [];
  const tempoChanges = new Map<number, { at: number; bpm: number }[]>();
  for (const e of score.playback?.tempoChanges ?? []) {
    const list = tempoChanges.get(e.bar) ?? [];
    list.push({at: seconds(e.at, 1), bpm: e.bpm * tempo / (score.playback.tempo ?? 120)});
    tempoChanges.set(e.bar, list);
  }
  const velocities = new Map<string, number>();
  type Position = { id: string; time: number; explicit: boolean; index: number; voice: number };
  const positions = new Map<string, Position>();
  const lanes: Position[][] = [];
  const levels = { ppp: 28, pp: 40, p: 52, mp: 66, mf: 82, f: 98, ff: 112, fff: 124 };
  // With dynamics written for both piano hands, the performer voices each independently.
  // A dynamic written for only one staff still sets the level of the whole instrument.
  const markedHands = new Set(expressive && score.measures[0]?.state.piano
    ? score.measures.flatMap(m => m.voices.filter(v => v.hand && v.events.some(e => e.dynamic)).map(v => v.hand)) : []);
  const levelsByHand = new Map<string, DynamicLevel>();
  // Written hairpins already shape the approach to their marked endpoints.
  const endpoints = new Set((score.spans ?? []).flatMap(s =>
    s.kind === 'crescendo' || s.kind === 'diminuendo' ? [s.from, s.to] : []));
  let bpm = tempo, time = 0;
  for (const m of score.measures) {
    const change = score.playback?.tempos?.[m.number];
    if (change) bpm = change * tempo / (score.playback.tempo ?? 120);
    tempi.push(bpm);
    const inside = tempoChanges.get(m.number);
    if (inside) bpm = inside[inside.length - 1].bpm;
    const byTime = m.voices.flatMap((voice, index) => voice.events.map(attack => ({
      attack, voice: index, onset: seconds(attack.onset, 1),
    }))).sort((a, b) => a.onset - b.onset || Number(!!b.attack.dynamic) - Number(!!a.attack.dynamic));
    for (const { attack, voice, onset } of byTime) {
      const hand = markedHands.size === 2 ? m.voices[voice].hand ?? '' : '';
      if (!levelsByHand.has(hand)) levelsByHand.set(hand, new DynamicLevel());
      const level = levelsByHand.get(hand);
      velocities.set(attack.id, level.attack(time + onset, levels[attack.dynamic],
        !attack.silent && attack.heads.length > 0, expressive && !endpoints.has(attack.id)));
      const lane = lanes[voice] ??= [];
      const point = { id: attack.id, time: time + onset, voice, explicit: !!attack.dynamic, index: lane.length };
      positions.set(attack.id, point);
      lane.push(point);
    }
    time += seconds(m.span, 1);
  }
  for (const span of score.spans ?? []) {
    if (span.kind !== 'crescendo' && span.kind !== 'diminuendo') continue;
    const first = positions.get(span.from), last = positions.get(span.to);
    if (!first || !last || last.time <= first.time) continue;
    const rising = span.kind === 'crescendo';
    const start = rising && span.niente ? 1 : velocities.get(span.from);
    const end = !rising && span.niente ? 1 : last.explicit ? velocities.get(span.to) : Math.min(127, Math.max(1, start + (rising ? 24 : -24)));
    for (let i = first.index; i <= last.index; i++) {
      const point = lanes[first.voice][i];
      velocities.set(point.id, Math.round(start + (end - start) * (point.time - first.time) / (last.time - first.time)));
    }
  }
  return { tempi, tempoChanges, velocities };
}

/** Dampers affect both hands. Repeated strikes of the same key still get their own attack. */
function sustainNotes(events: PlaybackEvent[], windows: { start: number; end: number }[], expressive: boolean) {
  if (!windows.length) return;
  windows.sort((a, b) => a.start - b.start);
  const ranges: typeof windows = [];
  for (const window of windows) {
    const last = ranges[ranges.length - 1];
    if (last && window.start < last.end) last.end = Math.max(last.end, window.end);
    else ranges.push(window);
  }
  const nextStrike = new Map<number, number>();
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i];
    for (const note of event.notes) {
      const release = event.time + note.duration;
      let low = 0, high = ranges.length;
      while (low < high) {
        const mid = (low + high) >>> 1;
        if (ranges[mid].end <= release) low = mid + 1;
        else high = mid;
      }
      const pedal = ranges[low];
      // A finger may lift early, but the damper still determines the audible note-off.
      if (expressive && (pedal?.start < release || ranges[low - 1]?.end === release)) note.holdRelease = true;
      if (pedal && pedal.start < release) {
        const end = Math.min(pedal.end, nextStrike.get(note.pitch) ?? Infinity);
        note.duration = Math.max(note.duration, end - event.time);
      }
      nextStrike.set(note.pitch, event.time);
    }
  }
}

/** Translate meter, pickup and phrasing marks to seconds on this performed visit. */
function performanceBar(measure: Measure, whole: number, slurEnds: Set<string>, elapsed: (position: number) => number,
  endingQuarter?: number): PerformanceBar {
  const duration = elapsed(seconds(measure.span, 1)), quarter = whole / 4;
  const [count, unit] = measure.state.meter.split('/').map(Number);
  // A fractional pickup ends on the downbeat even if it starts halfway through a beat.
  const missing = Math.max(0, count / unit - seconds(measure.span, 1)) * 4;
  const beatOffset = Math.abs(missing - Math.round(missing)) > 1e-8 ? (missing % 1) * quarter : 0;
  // A tempo inside this measure can move a quarter boundary and its intervening eighth independently.
  // Project the written beats with the same piecewise clock as the note onsets and releases.
  const beats: {end: number; eighth?: number}[] = [];
  if (endingQuarter !== undefined) {
    const span = seconds(measure.span, 1);
    let start = 0, remaining = (1 - beatOffset / quarter) / 4;
    while (start < span - 1e-12) {
      const end = Math.min(start + remaining, span);
      beats.push({ end: elapsed(end), ...(end - start >= .25 - 1e-12 && {eighth: elapsed(start + .125)}) });
      start = end; remaining = .25;
    }
  }
  const fermatas: number[] = [];
  let phraseEnd = false;
  for (const voice of measure.voices) {
    for (const attack of voice.events) {
      const release = elapsed(seconds(attack.onset, 1) + seconds(attack.duration, 1));
      if (attack.heads.some(h => h.marks?.some(m => m.articulation?.startsWith('a@')))) fermatas.push(release);
      if (release >= duration - 1e-8 && slurEnds.has(attack.id)) phraseEnd = true;
    }
  }
  return { duration, quarter, beatOffset, ...(endingQuarter !== undefined && { beats, endingQuarter }), swingable: unit === 2 || unit === 4, fermatas, phraseEnd: phraseEnd || !!fermatas.length };
}

/** Conduct from the lead meter. A held beat in another part also holds the ensemble.
 * Overlapping compound meters keep their written divisions, including at independent barlines. */
export function ensembleBars(tracks: PerformanceBar[][]): PerformanceBar[] {
  const grid = tracks[0] ?? [];
  for (const track of tracks.slice(1)) {
    let first = 0, gridStart = 0, partStart = 0;
    for (const measure of track) {
      let i = first, start = gridStart;
      const partEnd = partStart + measure.duration;
      while (i < grid.length && start < partEnd - 1e-9) {
        const bar = grid[i], end = start + bar.duration;
        if (measure.swingable === false) bar.swingable = false;
        if (measure.phraseEnd && Math.abs(partEnd - end) < 1e-8) bar.phraseEnd = true;
        for (const at of measure.fermatas ?? []) {
          const t = partStart + at;
          if (t > start + 1e-9 && t <= end + 1e-9) bar.fermatas = [...(bar.fermatas ?? []), t - start];
        }
        if (end > partEnd + 1e-9) break;
        start = end;
        i++;
      }
      first = i;
      gridStart = start;
      partStart = partEnd;
    }
  }
  return grid;
}

/** Traverse the chosen written measures, carrying sounding heads through adjacent ties. */
export function scorePerformance(score: ParsedScore, tempo: number, mark?: (id: string) => void, visits = measureVisits(score, false),
  take?: ReturnType<typeof createPerformer>, bars?: PerformanceBar[]): Performance {
  const events: PlaybackEvent[] = [];
  const prior = new Map(score.ties.map(tie => [tie.to + ':' + tie.toHead, tie]));
  const sounding = new Map<string, { note: PlaybackNote; start: number; barNumber:number; writtenEnd:number }>();
  const expressive = !!take && !take.literal;
  const strings = guitarStrings(score, expressive);
  const arm: ArmMove[] = [];
  let hasSilentHeads = false;
  const { tempi, tempoChanges, velocities } = expression(score, tempo, expressive);
  const slurEnds = new Set((score.spans ?? []).filter(s => s.kind === 'slur').map(s => s.to));
  const tremolos = new Map((score.spans ?? []).filter(span => span.kind === 'tremolo').map(span => [span.from, span]));
  const glissandi = new Map((score.spans ?? []).flatMap(span => span.kind === 'glissando' ? [[span.to + ':' + span.toHead, span] as const] : []));
  const decorations = new Map<string, { attack: Attack; key: KeyManager; graceShare?: number }>();
  const keys = new Map<string, KeyManager>();
  const pedals = (score.spans ?? []).filter(s => s.kind === 'pedal');
  const downs = new Map(pedals.map(s => [s.from, s.to]));
  const onsetLifts = new Set(pedals.filter(s => s.onset).map(s => s.to));
  const held = new Map<string, number>();
  const windows: { start: number; end: number }[] = [];
  // A repeat jump or a partial playback selection releases any unfinished pedal.
  function liftAll(end: number) {
    strings.stopAll(end);
    for (const start of held.values()) windows.push({ start, end });
    held.clear();
  }
  const alternateBodies = new Map((score.repeats ?? []).flatMap(repeat =>
    repeat.endings.slice(1).map(ending => [ending.first, repeat.bodyEnd] as const)));
  let previousBar = 0;
  let bar = 0;
  for (const number of visits) {
    const measure = score.measures[number - 1];
    if (number !== previousBar + 1) {
      // The head sounding at the end of the body can tie into the selected alternative.
      if (alternateBodies.get(number) === previousBar) {
        for (const [id, head] of sounding) {
          if (head.barNumber !== previousBar || Math.abs(head.writtenEnd - bar) > 1e-8) sounding.delete(id);
        }
      } else sounding.clear();
      liftAll(bar);
    } else if (alternateBodies.has(number)) {
      // Consecutive written playback arrived from an earlier ending, not from this ending's body.
      const bodyEnd = alternateBodies.get(number);
      for (const [id, head] of sounding) if (head.barNumber === bodyEnd) sounding.delete(id);
    }
    previousBar = number;
    const whole = 240 / tempi[number - 1];
    // Integrate each tempo segment. A note that spans the change keeps its exact written release.
    let start = 0, timeAtStart = 0, rate = whole;
    const segments = [{ start, timeAtStart, rate }];
    for (const change of tempoChanges.get(number) ?? []) {
      timeAtStart += (change.at - start) * rate;
      start = change.at; rate = 240 / change.bpm;
      segments.push({ start, timeAtStart, rate });
    }
    const elapsed = (position: number) => {
      let low = 0, high = segments.length;
      while (low + 1 < high) {
        const middle = (low + high) >>> 1;
        if (segments[middle].start <= position) low = middle;
        else high = middle;
      }
      const segment = segments[low];
      return segment.timeAtStart + (position - segment.start) * segment.rate;
    };
    // Process by onset so an earlier attack in a later-written voice can start a named tie.
    const attacks = measure.voices.flatMap(v => v.events).map(attack => ({ attack, time: bar + elapsed(seconds(attack.onset, 1)) }));
    attacks.sort((a, b) => a.time - b.time);
    if (bars && seconds(measure.span, whole) > 0) bars.push(performanceBar(measure, whole, slurEnds, elapsed, segments.length > 1 ? rate / 4 : undefined));
    const inBar = new Map<string, PlaybackEvent>();
    for (const { attack, time } of attacks) {
      const onset = seconds(attack.onset, 1), length = seconds(attack.duration, 1);
      const duration = elapsed(onset + length) - elapsed(onset);
      if (attack.whammy) {
        arm.push(armMove(attack.whammy, fraction => bar + elapsed(onset + length * fraction)));
      }
      if (downs.has(attack.id)) held.set(downs.get(attack.id), time);
      if (held.has(attack.id)) {
        windows.push({ start: held.get(attack.id), end: onsetLifts.has(attack.id) ? time : time + duration });
        held.delete(attack.id);
      }
      const notes: PlaybackNote[] = [];
      if (attack.grace || attack.ornament) {
        const key = attack.activeKey ?? measure.state.key ?? 'C';
        if (!keys.has(key)) keys.set(key, new KeyManager(key));
        // Explicit grace stealing is a fraction of score time; a tempo boundary can divide that window.
        let graceShare: number | undefined;
        if (attack.grace?.steal) {
          const onset = seconds(attack.onset, 1), span = seconds(attack.duration, 1);
          const window = span * seconds(attack.grace.steal, 1);
          const start = attack.grace.side === 'before' ? onset : onset + span - window;
          graceShare = (elapsed(start + window) - elapsed(start)) / duration;
        }
        decorations.set(attack.id, { attack, key: keys.get(key), graceShare });
      }
      attack.heads.forEach((head, i) => {
        const headLength = head.sustain ? seconds(head.sustain, 1) : length;
        const headDuration = head.sustain ? elapsed(onset + headLength) - elapsed(onset) : duration;
        const id = attack.id + ':' + i;
        const tie = prior.get(id);
        const tied = tie && sounding.get(tie.from + ':' + tie.fromHead);
        const offset = tied ? time - tied.start : 0;
        const phase: PhaseTime = ([n, d]) => offset + (elapsed(onset + headLength * n / d) - elapsed(onset));
        if (tied) {
          if (expressive) tied.note.holdRelease = true;
          tied.note.duration = Math.max(tied.note.duration, time + headDuration - tied.start);
          appendStringBend(tied.note, attack, head, phase, offset);
          if (tie.bend) {
            const { semitones, hold, release } = tie.bend;
            tied.note.bend = [...(tied.note.bend ?? []),
              { time: phase(hold), semitones },
              { time: phase(release), semitones: 0 }];
          }
          sounding.set(id, { ...tied, barNumber: number, writtenEnd: time + headDuration });
        } else {
          const note = scoreNote(attack, head, headDuration, phase);
          if (note) {
            const gliss = glissandi.get(id);
            const source = gliss && sounding.get(gliss.from + ':' + gliss.fromHead);
            if (source) source.note.bend = [...(source.note.bend ?? []),
              { time: time - source.start, semitones: note.pitch - source.note.pitch }];
            note.velocity = velocities.get(attack.id);
            if (expressive && head.marks) {
              if (head.marks.some(m => m.articulation === 'a>' || (!m.articulation && !m.finger && !m.stringNumber)))
                note.velocity = Math.min(127, note.velocity + 10);
              if (!note.bend && !attack.grace && !attack.ornament && head.marks.some(m => m.articulation === 'a.'))
                note.duration *= .58;
            }
            if (head.velocity !== undefined) {
              note.velocity = head.velocity;
              note.fixedVelocity = true;
              if (head.velocity === 0) hasSilentHeads = true;
            }
            if (score.program !== undefined) note.program = score.program;
            notes.push(note);
            sounding.set(id, { note, start: time, barNumber: number, writtenEnd: time + headDuration });
          }
        }
        if (head.position) strings.head(attack, i, time, sounding.get(id));
      });
      strings.releaseAt(attack.id, time + duration);
      inBar.set(attack.id, { time, duration, source: attack.id, notes, mark: mark && (() => mark(attack.id)) });
    }
    for (const [id, first] of inBar) {
      const span = tremolos.get(id);
      if (span?.kind !== 'tremolo') { events.push(first); continue; }
      const last = inBar.get(span.to);
      const length = first.duration + last.duration, pulse = whole / 2 ** (2 + span.strokes);
      // Alternate source IDs so the cursor returns to the correct written head on every pulse.
      for (let i = 0; i * pulse < length - 1e-9; i++) {
        const event = i % 2 ? last : first, duration = Math.min(pulse, length - i * pulse);
        events.push({ ...event, time: first.time + i * pulse, duration, notes: event.notes.map(n => ({ ...n, duration })) });
      }
      inBar.delete(span.to);
    }
    bar += elapsed(seconds(measure.span, 1));
  }
  liftAll(bar);
  const sounded = decorations.size ? events.flatMap(event => {
    const word = decorations.get(String(event.source));
    if (!word) return [event];
    const grace = word.attack.grace;
    const share = word.graceShare ?? (grace && take?.graceFraction(event.time, event.duration, grace.pitches.length, grace.slash));
    return decorateAttack(event, word.attack, word.key, share);
  }) : events;
  // Zero-velocity principals still own their ties and ornaments, but MIDI Note On 0 is a note-off.
  if (hasSilentHeads) for (const event of sounded) event.notes = event.notes.filter(note => note.velocity !== 0);
  sounded.sort((a,b) => a.time - b.time);
  sustainNotes(sounded, windows, expressive);
  applyTremoloArm(sounded, arm);
  return { events: sounded, duration: bar };
}

/** Fixed scores may contain fragments and text voices outside the shared parser's grammar. */
export function artistPerformance(artist: Artist, tempo: number): Performance {
  const events: PlaybackEvent[] = [];
  const tickSeconds = 240 / (tempo * VexFlow.RESOLUTION);
  const sounding = new Map<object, Map<number, PlaybackNote>>();
  let row = 0;
  for (const voices of artist.getPlayerData().voices) {
    let span = 0;
    for (const voice of voices) {
      let tick = 0;
      for (const glyph of voice.getTickables()) {
        if (glyph.shouldIgnoreTicks()) continue;
        const length = glyph.getTicks().value();
        const duration = length * tickSeconds;
        const notes: PlaybackNote[] = [];
        if (!glyph.isRest()) {
          const heads = fixedHeads.get(glyph) ?? (glyph.getPlayNote?.() ?? []).map((key: string) => ({ key }));
          const byHead = new Map<number, PlaybackNote>();
          heads.forEach((head: FixedHead, i: number) => {
            const note = soundingNote(head.key, duration, head.release);
            if (!note) return;
            const tie = fixedTies.get(glyph)?.get(i);
            const previous = tie && sounding.get(tie.glyph)?.get(tie.index);
            if (previous && previous.pitch === note.pitch) {
              previous.duration += duration;
              byHead.set(i, previous);
            } else {
              notes.push(note);
              byHead.set(i, note);
            }
          });
          sounding.set(glyph, byHead);
        }
        events.push({ time: (row + tick) * tickSeconds, duration, source: glyph, notes });
        tick += length;
      }
      span = Math.max(span, tick);
    }
    row += span;
  }
  return { events: events.sort((a, b) => a.time - b.time), duration: row * tickSeconds };
}

/** Keep legacy VexFlow getPlayNote() values intact while recording the physical sounding octave. */
interface FixedHead { key: string; release?: number; inherit?: { written: string; range: SourceRange } }
export const fixedHeads = new WeakMap<object, FixedHead[]>();

/** Each tied destination head remembers its source even when the chord is reordered. */
const fixedTies = new WeakMap<object, Map<number, { glyph: object; index: number }>>();
/** An implicit continuation can inherit a source accidental across the barline. */
export function tiedFixedHead(glyph: object, index: number): FixedHead | undefined {
  const tie = fixedTies.get(glyph)?.get(index);
  return tie && fixedHeads.get(tie.glyph)?.[tie.index];
}

export function recordFixedTie(from: object, to: object, first: number[], last: number[]): void {
  if (!from || !to) return;
  const ties = fixedTies.get(to) ?? new Map();
  last.forEach((index, i) => ties.set(index, { glyph: from, index: first[i] }));
  fixedTies.set(to, ties);
}
