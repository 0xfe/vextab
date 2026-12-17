# Guitar parts on screen and in print

Write a phrase once with `view both` to give the reader standard notation, TAB or both staves together. A slide, hammer-on or pull-off belongs to the fret you arrive at, even when the two notes fall in different bars.

```vextab
guitar {
  view both
  :h 5/3 7/3[hammer] |
     5/3[pull] 3/3[slide, vibrato wide] |
}
```

In standard notation alone, look for H and P on the slurs and a diagonal line leading to the last note. When you include TAB, the letters follow the fret numbers. Use `[tie]` to sustain the same pitch across the barline.

## Choose the lettering

In a browser app with VexTab installed, load the fonts you intend to use before rendering. The example expects two empty elements with IDs `screen` and `print`.

```js
import { parseScore, renderScore, renderScorePart } from 'vextab/browser';

const score = parseScore(`guitar {
  view both
  :q 7/1[bend +0.5 rise=1/2] 5/1[pull]
     7/1[hammer, bend +1.5 rise=1/3] 5/1[pull] |
}`);
const guitar = {
  bendLabels: 'whole-tone',
  bendFont: { family: 'Georgia', size: '14px' },
  techniqueFont: { family: 'Arial', size: '11px', weight: 'normal' },
};

await document.fonts.ready;
renderScore(document.getElementById('screen'), score, { width: 360, guitar });
renderScorePart(document.getElementById('print'), score, 'tab', { guitar });
```

The first bend raises the pitch by half a semitone. The arrow reads ¼ because the label measures whole tones. The second arrow reads ¾. Playback and the spoken descriptions keep the original values in semitones.

Pass the same `guitar` options to `renderScore`, `renderConductor`, `renderScorePart` and `renderEdition`. TypeScript users can import the type `GuitarEngravingOptions` from `vextab/browser`.

| Option | Default | Effect |
| --- | --- | --- |
| `bendLabels` | `'default'` | `'whole-tone'` prints ¼, ½, ¾ and full for bends of 0.5, 1, 1.5 and 2 semitones. Other distances use semitones. |
| `bendFont` | VexFlow bend font | Sets the font for bend amounts before the renderer measures them. A number specifies points. Use a string such as `'14px'` for pixels. |
| `techniqueFont` | VexFlow connector font | Styles H, P and slide labels in TAB independently of frets and chord names. Accepts the same font fields as `bendFont`. |
| `attackLabels` | `'both'` | `'primary'` puts an instruction such as `[label "hybrid pick"]` on the first visible staff of each part. Extracted TAB keeps the instruction. |
| `brackets` | `'grouped'` | `'outer'` omits inner guitar brackets in a multi-instrument conductor score. Piano braces and explicitly declared groups remain. |

## Sustain several strings

```vextab
play { tempo 120 performer robot }
guitar {
  view both
  letRing { :q 0/5 2/4 2/3 0/2 } |
  palmMute strings(6) { :h (3/6 2/4) 3/6 } |
}
```

The first four notes keep their quarter-note spacing and ring to the barline. Playing a string again stops its earlier note. In the next bar, only the sixth string is muted. The lines appear on TAB when it is available and follow the music into a notation-only part.

Use `[whammy -3]` to lower every sounding string on one guitar by three semitones over the marked note. To play an artificial octave harmonic, write `7/2[harmonic 19]`. The player stops fret 7 and touches the string twelve frets higher. Both fret numbers are relative to the capo.

See the [timing and string examples](grammarv2.md#expressive-score-commands), [playback plugin data](playback.md) and [cursor options](layout-map.md).
