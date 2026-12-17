// Piecewise linear guitar pitch envelopes on the performed clock.
import type { TremoloArm } from '../score/grammar2/model';
import type { PitchPoint, PlaybackEvent, PlaybackNote } from './transport';

/** Seconds accumulated over many bars can round to either side of a simultaneous onset. */
const precision = 1e-9;

/** Interpolate from an implicit unbent onset, holding the final value through the release. */
export function pitchAt(points: readonly PitchPoint[], elapsed: number): number {
  let low = 0, high = points.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (points[middle].time <= elapsed + precision) low = middle + 1;
    else high = middle;
  }
  const prior = points[low - 1] ?? { time: 0, semitones: 0 };
  const next = points[low];
  if (!next || elapsed <= prior.time + precision) return prior.semitones;
  return prior.semitones + (next.semitones - prior.semitones) * (elapsed - prior.time) / (next.time - prior.time);
}

/** A move belongs to one performed visit and uses absolute seconds within that guitar part. */
export interface ArmMove { start: number; end: number; points: PitchPoint[] }

/** Map each authored phase separately, including a tempo change inside the gesture. */
export function armMove(spec: TremoloArm, at: (fraction: number) => number): ArmMove {
  const { semitones, dip, hold, release } = spec;
  const start = at(0);
  const points = [{ time: start, semitones: 0 }, { time: at(dip[0] / dip[1]), semitones }];
  if (hold) points.push({ time: at(hold[0] / hold[1]), semitones });
  if (release) points.push({ time: at(release[0] / release[1]), semitones: 0 });
  return { start, end: at(1), points };
}

/** Add curves at the union of their corners, including the portion heard by a shorter string. */
function bendString(note: PlaybackNote, start: number, moves: ArmMove[]) {
  const bend = note.bend ?? [];
  const times = new Set(bend.map(point => point.time));
  for (const move of moves) for (const point of move.points) {
    const time = point.time - start;
    times.add(time <= precision ? 0 : time >= note.duration - precision ? note.duration : time);
  }

  const result: PitchPoint[] = [];
  const active = new Set<ArmMove>();
  let next = 0, held = 0, previous = -Infinity;
  for (const time of [...times].sort((a, b) => a - b)) {
    if (time <= previous + precision) continue;
    previous = time;
    const at = start + time;
    while (next < moves.length && moves[next].start <= at + precision) active.add(moves[next++]);
    let semitones = pitchAt(bend, time) + held;
    for (const move of active) {
      const offset = pitchAt(move.points, at);
      semitones += offset;
      if (move.end <= at + precision) {
        // A move with no return stays depressed on this ringing note until it stops.
        held += offset;
        active.delete(move);
      }
    }
    // Only a string picked during a move needs an explicit pitch offset at time zero.
    if (time || semitones) result.push({ time, semitones });
  }
  if (result.length) note.bend = result;
}

/** Walk both timelines in onset order once ties and let-ring spans have fixed the sounding ends. */
export function applyTremoloArm(events: PlaybackEvent[], moves: ArmMove[]) {
  if (!moves.length) return;
  const active = new Set<ArmMove>();
  let next = 0;
  for (const { time, notes } of events) {
    while (next < moves.length && moves[next].start <= time + precision) active.add(moves[next++]);
    for (const move of active) if (move.end <= time + precision) active.delete(move);
    for (const note of notes) {
      const end = time + note.duration;
      const affected = [...active];
      for (let i = next; i < moves.length && moves[i].start < end - precision; i++) affected.push(moves[i]);
      if (affected.length) bendString(note, time, affected);
    }
  }
}
