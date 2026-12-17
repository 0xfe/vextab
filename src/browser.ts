// Entry-point barrel that re-exports the public VexTab API for bundlers and consumers.
import Vex from './vexflow';
import Artist from './artist';
import VexTab from './vextab';
import Div from './div';
import Player from './player';

export {
  // VexFlow export (aliased for legacy API paths).
  Vex,
  // Core renderer for VexTab content.
  Artist,
  // Stateful v2 parser, with explicit v1 support for the fixed-layout Artist.
  VexTab,
  // DOM plugin for rendering inside divs.
  Div,
  // Playback overlay for rendered notes.
  Player,
};

export { parseScore, ScoreError, ScoreV2Error, type ScoreCapacity, type ScoreV2, type ParsedScore, type SourceRange } from './score/parse';
export { resolvePart, type PartSelector } from './score/resolve';
export type { GuitarEngravingOptions } from './score/guitar-engraving';
export { renderScore, renderConductor, renderEdition, renderScorePart, type Part } from './score/layout';

export type { PlaybackOverlay, PlaybackOverlayOptions } from './playback/written-overlay';
export type { ScoreLocation, ScoreBounds, ScoreLayoutPosition, ScoreLayoutMap } from './score/layout-map';

export * from './playback/performer';
export { createWebAudioPlayback } from './playback/web-audio';
export { createSpessaSynthPlayback, type SpessaSynthHost } from './playback/spessasynth';
export type { PlaybackPlugin, PlaybackSession, PlaybackNote, PlaybackGuitar, PitchPoint } from './playback/transport';
export type { PlayerOptions } from './player';
export type { DivOptions } from './div';
export type { SheetControls, ControlPosition, ControlSize } from './playback/control-options.mts';
