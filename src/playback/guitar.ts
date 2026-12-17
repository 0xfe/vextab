// Resolve selected strings in written voices and track their lifetimes on one guitar's performed clock.
import type { Attack, Head, ParsedScore } from '../score/model';
import { pitchAt } from './pitch';
import type { PlaybackNote } from './transport';

/** The same written head can be muted and covered by a sustain instruction. */
interface StringMarks { palmMute?: true; ringUntil?: string }

/** Index spans in their own voice, so a second voice can stop a string without inheriting its marks. */
function stringMarks(score: ParsedScore) {
  const marks = new Map<Head, StringMarks>();
  const spans = (score.spans ?? []).filter(span => span.kind === 'letRing' || span.kind === 'palmMute');
  if (!spans.length) return marks;
  const voices: Attack[][] = [];
  const index = new Map<string, { voice: Attack[]; at: number }>();
  for (const measure of score.measures) {
    measure.voices.forEach((line, i) => {
      const voice = voices[i] ??= [];
      for (const attack of line.events) {
        index.set(attack.id, { voice, at: voice.length });
        voice.push(attack);
      }
    });
  }
  for (const span of spans) {
    const first = index.get(span.from), last = index.get(span.to);
    if (!first || !last || first.voice !== last.voice) continue;
    for (let i = first.at; i <= last.at; i++) {
      for (const head of first.voice[i].heads) {
        if (!head.position || (span.strings && !span.strings.includes(head.position.str))) continue;
        const target = marks.get(head) ?? {};
        if (span.kind === 'palmMute') target.palmMute = true;
        // A shorter nested span may add strings without cutting off the outer span.
        else if (!target.ringUntil || index.get(target.ringUntil).at < last.at) target.ringUntil = span.to;
        marks.set(head, target);
      }
    }
  }
  return marks;
}

/** Tied continuations refer to the original pick and its onset in seconds. */
interface SoundingString { note: PlaybackNote; start: number }

/** Follow physical strings across simultaneous voices, ties, repeats and partial selections. */
export function guitarStrings(score: ParsedScore, expressive: boolean) {
  const marks = stringMarks(score);
  const ringing = new Map<number, SoundingString & { until: string; end?: number }>();

  /** Another strike can cut the sustain short even during the last written note of the span. */
  function stop(string: number, time: number) {
    const active = ringing.get(string);
    if (!active) return;
    const { note, start, end } = active;
    if (time > start) note.duration = Math.min(time - start, Math.max(note.duration, (end ?? time) - start));
    if (note.bend?.some(point => point.time > note.duration)) {
      const final = { time: note.duration, semitones: pitchAt(note.bend, note.duration) };
      note.bend = [...note.bend.filter(point => point.time < note.duration), final];
    }
    ringing.delete(string);
  }

  return {
    /** A silent or dead strike also stops the preceding open string. A tie keeps the same note. */
    head(attack: Attack, i: number, time: number, sounding?: SoundingString) {
      const head = attack.heads[i], position = head.position;
      if (!position) return;
      const { str, fret, touch } = position;
      if (ringing.has(str) && ringing.get(str).note !== sounding?.note) stop(str, time);
      if (!sounding || typeof fret !== 'number') return;
      const { note, start } = sounding;
      const mark = marks.get(head);
      if (!note.guitar) {
        const connection = head.connection ?? (head.hammer ? 'hammer' : undefined);
        note.guitar = { string: str, fret, ...(touch !== undefined && { touch }), ...(connection && { connection }) };
      }
      if (mark?.palmMute) note.guitar.palmMute = true;
      for (const gesture of attack.gestures ?? []) {
        if (gesture.kind === 'vibrato' && (gesture.head === undefined || gesture.head === i))
          note.guitar.vibrato = gesture.wide ? 'wide' : 'normal';
      }
      if (mark?.ringUntil) {
        if (expressive) note.holdRelease = true;
        ringing.set(str, { note, start, until: mark.ringUntil });
      }
    },
    /** Wait for the next attack before committing the end, since another voice can intervene. */
    releaseAt(id: string, end: number) {
      for (const active of ringing.values()) if (active.until === id) active.end = end;
    },
    stopAll(time: number) {
      for (const string of ringing.keys()) stop(string, time);
    },
  };
}
