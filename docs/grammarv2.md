# A second grammar for VexTab

**VexTab 6 reads grammar v2 by default.** This document records the language design and distinguishes runnable examples from proposals. See the [guide](https://vexflow.com/vextab/guide/) for released syntax and the [migration guide](migrate-scores.md) for the v1 reader.

For a large score, the host can call `parseScore(source, { capacity: 'large' })`, `new VexTab({ capacity: 'large' })` or `new Div(element, { capacity: 'large' })`. An embed can set `data-capacity="large"`. The resulting document goes directly to the editor, conductor, print renderer or player. The default permits 64 KiB of source, 8,192 tokens, 4,096 events and 32,768 compiler steps. The large profile permits 1 MiB, 131,072 tokens, 32,768 events and 524,288 steps respectively. The host chooses the profile for every edit. Both profiles enforce the same limits on expression depth, ratios, chord heads and repeat counts.


**Design goals.** Keep the compact fret/string pair. Give each voice a sequence, each chord one attack, and each technique a typed attachment. Use named musical phrases and bounded repetition for reuse. A shared score model should drive engraving, reading, parts, and playback.

A first guitar score fits on one line. Play four quarter notes on the high E string in standard tuning.

```vextab2
guitar { 0/1 2/1 3/1 2/1 | }
```

This example runs in VexTab 6. The comparable grammar v1 example starts with `tabstave notation=true`, then `notes :q 0-2-3-2/1 |`. In v2, the compact spelling is `guitar { 0-2-3-2/1 | }`. Spell out a fret/string pair to move one note to a different string. The braces give the outer score and reusable phrases the same shape. [Existing first-fret lesson](../guide/scores/first-fret.vextab)

## The public parser class

Use the stateful parser when an editor needs to ask whether its last revision parsed. Each successful v2 parse returns a fresh score. Its source ranges refer to that revision.

```js
import { VexTab, renderScore } from 'vextab/browser';

const parser = new VexTab();
const score = parser.parse('guitar { 4-5-6/3 }');
renderScore(document.querySelector('#score'), score);
```

A parse error clears `parser.isValid()` and throws a `ScoreV2Error` with a source range. The package root, `vextab/browser`, and the script-tag globals `vextab` and `VexTabDiv` expose the same parser and rendering functions. Node programs can import the standalone `parseScore` function from `vextab/parse`.

To keep a v1 fixed-layout integration, add the language option when constructing its parser. The original Artist receives the commands, and `parse` returns the v1 syntax elements. To keep a measured v1 integration, use `parseScore(source, { language: 1 })`.

```js
import { Artist, VexTab, Vex } from 'vextab/browser';

const host = document.querySelector('#score');
const artist = new Artist(10, 10, 480);
const parser = new VexTab(artist, { language: 1 });
parser.parse('tabstave\nnotes 4-5-6/3');
artist.render(new Vex.Flow.Renderer(host, Vex.Flow.Renderer.Backends.SVG));
```

## What to try

VexTab 6 reads this language by default. Both `vextab/parse` and `vextab/browser` export the parser. Select `{ language: 1 }` for a historical measured score.

```js
import { parseScore } from 'vextab/parse';

const score = parseScore('piano { upper { :w C4 | } lower { :w C3 | } }');
const upper = score.parts[0].staves[0].voices[0];
const bar = upper.measures[0];
const notes = upper.events.slice(bar.start, bar.end);
console.log(notes[0].duration); // 1/1 of a whole note
```

Run the same reader from the repository root with the Node version in `.nvmrc`. The CLI and standalone grammar tests need no installed dependencies.

```sh
echo 'guitar { 0/1 2/1 3/1 2/1 | }' | node experiments/grammarv2/cli.mjs
node --test experiments/grammarv2/compiler.test.mjs
```

The CLI prints the meter, parts, staves and voices. Each event has an exact onset within its bar, written and scaled durations, head and event marks, original source offsets and an expansion trace. Paste the examples into the visual preview after running `npm run build-dev` and `npm run serve`. [Open the local preview](http://127.0.0.1:8052/experiments/grammarv2/preview.html) · [Parser source](../src/score/grammar2/compiler.mts) · [ScoreV2 types](../src/score/grammar2/model.ts)

Fences labelled `vextab2` in this document are executable and exercised by the test suite. Fences labelled `text` illustrate the wider proposal. The sketchbook draws each instrument with the public renderer. Click a note or a timeline event to select its authored source, including notes expanded from patterns.

### Reading a v2 result

`ScoreV2` is a serializable snapshot of the source revision. `parts` contain named staves and voices. Each voice has one ordered array of events, measure slices into that array, and spans joining expanded event IDs. Hammer spans identify both chord heads. Tuplet spans retain their written ratio and endpoints even across a barline.

Use `source.slice(...event.range)` to find an authored attack. Heads, marks, barlines and explicit duration tokens also have source ranges. Expanded copies have distinct IDs. Their `trace` lists enclosing invocations from the outside in. The same input and language produce the same IDs; keep the source revision with any selection.

Catch `ScoreV2Error` for v2 syntax, time, alignment or resource errors. Its `range` contains half-open UTF-16 offsets ready for `setSelectionRange`. Its `line` and `column` start at one, and its `trace` points back to a failing pattern invocation. Pass the same parsed score to the screen, printer and player. An editable `Div` displays each instrument in source order. A direct `renderScore` call draws one instrument and accepts `partId` or `partIndex` to select it. Use `renderConductor` to align instruments on one system. The player schedules all instruments together unless you select one.

```js
const score = parseScore('piano { upper { :w G4 | } lower { :w C3 | } }');
renderScore(screen, score, { width: 640, renderer: 'svg' });
renderScorePart(paper, score, 'left');
const player = new Player(score, { controls, playback });
```

For an editable embed, set `data-editor="true"` on the source element. See [milestone 3 verification](../issues/182/parity.md) for the comparison scores and output-specific limits.

### Resolve a part before engraving

Use `resolvePart` in a Node program, a worker or a browser to read the notes a musician will play. It returns the same measured part that `renderScore(...).score` exposes. A MIDI exporter can read sounding pitches while a notation editor uses written pitches from the same events.

```js
import { parseScore } from 'vextab/parse';
import { resolvePart } from 'vextab/resolve';

const document = parseScore('meter 2/4 staff cello { :h C3 | } staff reed { sounds -2 :q D4 rest | }');
const reed = resolvePart(document, { partId: 'reed' });
const [note, rest] = reed.measures[0].voices[0].events;
console.log(note.heads[0].written, note.heads[0].sounding); // d/4, c/4
console.log(rest.onset, rest.duration); // 1/4, 1/4
```

Select an instrument by its declared `partId` or zero-based `partIndex`. Omitting both selects the first instrument. An unknown ID, an invalid index, or selectors that identify different instruments throw `RangeError`. Browser integrations can also import `resolvePart` from `vextab/browser`.

- Measures appear in written order, numbered from one including a pickup. Measure spans, event durations and onsets are whole-note fractions. Onsets start at zero in each measure. Tuplet durations include their timing ratio.
- Read each measure’s `voices` in source staff and voice order. Each v2 voice has a `name`. Each event has an `id`, `range`, and `heads`. A rest occupies time and has an empty head list. Structured chord symbols appear on the event as `harmony` with a root, quality and optional bass.
- Tie endpoints identify the events by `from` and `to` and the chord heads by zero-based `fromHead` and `toHead`. Use `document.source.slice(event.range.start, event.range.end)` to recover the authored text.
- Treat the resolved part as read-only. VexTab caches it for the parsed document. Join event IDs to a render of that revision, and resolve a new part after an edit.

### Working with historical scores

```js
const pickup = parseScore('meter 2/4 pickup 1/8 staff { :8 G4 | :q A4 G4 | }');
```

| Intent | V2 spelling |
| --- | --- |
| Change key for every voice of a part | Declare `key D key G at 4` at the beginning of the part. |
| Change the key, chord names, frets and diagrams together | Declare `transpose +2` before the first part. Inside a voice, `transpose +2 { … }` moves a phrase and keeps the surrounding signature. Use `octave +1 { … }` for a playback-only shift. |
| Play a shaped guitar chord | Put `[symbol "Am", frame (x 0 2 2 1 0) barre=2/4..3]` after the chord. Diagram strings run from low to high. |
| Mark a guitar technique | Attach `[hammer]`, `[pull]` or `[slide]` to the destination head. Use `[tap]`, `[vibrato wide]`, `[stroke down]` or `[brush up]` on the attack. `palmMute strings(5 6) { … }` covers a phrase. |
| Sustain or connect notes | Use `[tie]` on a destination head. Across an intervening rest or another voice, use the same lowercase name in `[tieStart name]` and `[tieEnd name]`. Use `slur { … }` for a visual connection. |
| Set rhythm, grouping and boundaries | `slash` is an unpitched rhythm. `B4[slash]` has a pitch. `rest[line -1]` places a rest. Use `beam { … }`, `groupBeats (3 3)`, `break system`, `repeatStart`, `bar repeatEnd`, `bar double` and `bar final` as needed. |
| Control ink and labels | Use part-level `ink navy`, attack-level `[ink crimson]`, or `[label "P.H." below font "Georgia" size 14 style italic ink teal]`. |
| Set engraving or playback defaults | `voice bass stem down { … }` sets a voice’s stem direction. `layout { width 640 rowGap 36 }`, `measureNumbers on`, and `play { tempo 84 instrument 24 }` go before the first part. |
| Use handwritten engraving | `layout { font Petaluma }` pairs Petaluma music glyphs with Petaluma Script lettering on screen and in print. `font Bravura` selects the standard Bravura and Academico faces. |
| Fit more bars in a responsive embed | `layout { scale 0.75 spacing optical }` draws at three-quarter size and reflows to fill the host. Add `width` for fixed system breaks, as in the Ballade. |
| Space neighboring piano systems | Adjacent grand staves share space where their markings fall at different horizontal positions. Timed words, rolled chords, ossias and pedal symbols count toward clearance. Increase `rowGap` for more space on screen. Printed editions use the page’s system gap. |
| Center the heading above the diagram key | `layout { heading { align center title "All of Me" composer "Chord melody for guitar" } }` stacks the title and credits above the music on screen and in print. Diagrams wrap and center by row. |
| Indent the first system | `layout { firstSystemIndent 80 }` reserves 80 engraving pixels before the opening brace or staff, in addition to any instrument labels. Screen and print use this space when choosing system breaks. The default is zero. |

Declare changes of tuning, ink or meter visibility at a bar boundary in the part header. For example, `tuning dropD at 3` retunes the same strings from bar three. `ink default at 2` returns the staff to its default colour, and `display meter shown at 3` prints the meter at that boundary.

A text lane belongs inside its instrument after the music. Its durations are independent of the notes. Change its font, ink, alignment or staff line where the change should begin. A `start` or `end` marker sits on the bar boundary.

```text
meter 2/4
staff {
  :h C4 |
  text counts font "Georgia" size 14 line 10 {
    start sign coda :8 "One," "and" ink crimson "three" "four" |
  }
}
```

## What a musician has to remember today

Three existing phrases expose more friction than an unfamiliar command name does.

| Task | Today | Design consequence |
| --- | --- | --- |
| Add a fingering and an accent to a chord | An annotation string refers back to a head number. The author must count heads and decode position, modifier type and value. | Put fingerings next to the head they describe. Put a chord-wide accent after the closing parenthesis. |
| Add a tuplet before an existing note | A trailing `^3,2^` reaches backward across two events and changes their timing. A new event between them changes the group. | A block encloses the intended music. Its ratio and written durations together determine elapsed time. |
| Sustain a bass under a moving melody | It already works with two voices. The source uses another `voice` declaration in a stave that also doubles as a system break. | Give each voice a clock, name, and lexical scope. A printed line break belongs to layout. |

Fixed-layout VexTab and the measure-based compiler share the Jison lexer. Their later passes implement different subsets. The language uses newline-dependent lexer states, several overlapping meanings for `#`, string conventions inside `$…$`, and another command language inside `!…!`. These constraints show up in the tutorial, the two-voice bossa, the 12-bar lead sheet and the tests for mixed-duration tuplets. [Grammar](../src/vextab.jison) · [Fixed compiler](../src/vextab/VexTabParser.ts) · [Measured compiler](../src/score/parse.ts) · [Bossa](../guide/scores/bossa.vextab) · [Lead sheet](../guide/scores/slow-river.vextab) · [Regression corpus](../tests/baseline/music.mjs)

### Three designs considered

| Design | Same three attacks | Tradeoff |
| --- | --- | --- |
| Extend the current suffixes | `6/4[f2] h7/4[f3] 0/2[f3:r, >]` | Fast for someone who knows the vocabulary. The contributor’s #121 example demonstrates a worthwhile shorthand. Further one-letter commands compete with note names and each other. |
| Build music with function calls | `pick(6,4).finger(2) hammer(7,4).finger(3) pick(0,2).finger(3,right).accent()` | Names are discoverable. Seeing the rhythm of a long line gets harder. Method chains invite assumptions about mutation and arbitrary code. |
| **Compact attacks and named blocks** | `6/4[finger 2] 7/4[hammer, finger 3] 0/2[finger 3 right, accent]` | Reading pitches and frets stays quick. A less common technique costs a word and can have named arguments. The three marks stay attached when one moves the note. |

The proposed default places the finger label to the left and an accent above the attack. Here `right` means the label’s position. The hammer connects the two frets on string four. This phrase, including the eighth/eighth/quarter rhythm, is the concrete #121 comparison. [Contributor's original example and spike](https://github.com/0xfe/vextab/issues/121)

```vextab2
meter 2/4
guitar {
  :8 6/4[finger 2] 7/4[hammer, finger 3]
  :q 0/2[finger 3 right, accent] |
}
```

## Lessons from other notation systems

**LilyPond makes sequences and simultaneous music composable.** Two phrases can have different subdivisions yet occupy the same time, whether they share one staff or sit on separate staves. In VexTab a voice can own rhythmic order and a staff can own placement. A `piano` part below declares both directly. Absolute octaves make a copied phrase keep its register. [LilyPond on music expressions](https://lilypond.org/doc/v2.24/Documentation/learning/music-expressions-explained)

**Repetition has two musical jobs.** An author can generate several written copies of a passage or ask a performer to revisit a single printed passage and take a different ending. LilyPond exposes both. Choose distinct words for these operations and keep a performance traversal separate from written event IDs. [LilyPond on repeats and alternative endings](https://lilypond.org/doc/v2.24/Documentation/notation/long-repeats)

**A physical gesture carries information beyond pitch.** A string assignment changes how a guitar phrase is played even when it sounds the same. A diagram also has its own orientation and fingering. Keep the authored string, capo and fret alongside the sounding pitch. Keep a diagram as an attachment. [LilyPond on fretted strings](https://lilypond.org/doc/v2.24/Documentation/notation/common-notation-for-fretted-strings.html) · [MusicXML tablature tutorial](https://www.w3.org/2021/06/musicxml40/tutorial/tablature/)

**MusicXML carries several layers of time.** Written note value and dots, elapsed duration, tuplet ratio, ties, voice membership and staff placement are separate facts. Its serialization moves a measure cursor backward and forward to encode concurrent lines. A VexTab author can instead write a complete voice in reading order. The compiler aligns its rational onsets with the other voices. Keep visual slurs and playback sustains independently identifiable. [MusicXML notation basics](https://www.w3.org/2021/06/musicxml40/tutorial/notation-basics/) · [Time modification](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/time-modification/) · [Written ties](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/tied/)

**Unpitched heads and directions deserve identities.** The vertical position of a snare head and the instrument it denotes belong in different fields. Similarly, a direction such as a crescendo has a timing anchor, staff and placement. That leads to separate head, onset, boundary and span attachment types. The external formats inform the feature inventory. File interchange stays outside this library. [MusicXML percussion tutorial](https://www.w3.org/2021/06/musicxml40/tutorial/percussion/) · [Directions](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/direction/)

## Reading and writing the core

Whitespace and newlines separate words. Braces delimit structure, parentheses group simultaneous heads, and square brackets attach marks. `#` or `//` starts a comment through the end of the line. Sharps such as `F#4`, quoted labels and hex ink such as `ink #1565c0` keep their usual spelling. Use signed integers for semitones, positive integer ratios for musical time, and quoted strings for lyrics, labels and font names in the full language. Strings represent literal text.

Declare a short name for one note mark before the parts that use it. For example, `alias v="vibrato" sd="stroke down"` lets you write `5/3[sd]` or `2/2[bend +1 rise=1, v]`. The quoted value is a complete built-in mark. It takes the same attachment position as its long form. Alias names are lowercase and each name has one definition per score.

Write `4-5-6/3` for three successive attacks on string three. Each fret takes the current duration. A suffix such as `4-5-6/3[v]` marks the last attack. Write the notes separately to mark an earlier attack. An unmetered single-voice guitar sketch can contain just the notes, as in `guitar { 4-5-6/3 }`. An explicit meter or barline asks the reader to check the bar length.

The following sketch describes the executable subset. In the grammar, `head` means a named pitch, physical position, or drum instrument, `duration` is a colon-prefixed rhythmic value, and `ratio` is actual:normal. A lowercase name begins with a letter and can contain digits or underscores. A part with one unnamed voice can contain the music directly. A piano declares both hands. Each hand can contain one or several voices. A document may contain multiple parts.

```ebnf
document = { alias | meter | pattern | part } ;
alias    = "alias" name "=" quotedMark { name "=" quotedMark } ;
meter    = "meter" fraction ;
pattern  = "pattern" name "{" sequence "}" ;
part     = ("guitar" | "staff" | "drums") "{" voices "}"
         | "piano" "{" "upper" "{" voices "}" "lower" "{" voices "}" "}" ;
voices   = sequence | voice { voice } ;
voice    = "voice" name "{" sequence "}" ;
sequence = { duration | attack | "rest" | "skip" | "|" | "use" name
           | "times" count "{" sequence "}" | "tuplet" ratio "{" sequence "}" } ;
attack   = head [marks] | "(" head [marks] { head [marks] } ")" [marks] ;
marks    = "[" (mark | name) { "," (mark | name) } "]" ;
mark     = "finger" digit [side] | "accent" | "hammer" ;
```

- **Head.** `C4`, `Bb3` and `F#5` name pitches. `7/3` names fret 7 on string 3, counted from the highest string. `x/6` is a dead strike. `kick`, `snare` and `hat` name kit instruments. A slash between two numbers in a head always means fret/string. A meter requires the preceding keyword. A `rest` prints a rest and advances time. A `skip` advances time invisibly.
- **Rhythm.** Each voice starts with quarters. `:h`, `:q`, `:8` and `:16` change the written duration for following events. One or two dots augment it. `:8.` lasts 3/16 of a whole. A chord advances the clock once. A barline checks exact elapsed time and resets the local onset. Its voice keeps the previous duration.
- **Scope.** A `times` or `tuplet` block inherits the entry duration. Every iteration starts with that same value. The caller resumes its own duration after the block. A pattern starts in quarters on every use. Rewriting a bass rhythm cannot change the register or duration in the melody.
- **Meter.** The score defaults to 4/4. A document-level `meter 2/4` applies to instruments that inherit it. Inside a part, write `meter 3/4` before the first note or immediately after a barline. A local signature stays in effect until that part changes it. `meter 3/8 at 4` in the part header schedules the change at its fourth written bar. Use `common`, `cut` or `3+2/8` to preserve a displayed sign. `pickup 1/8` sets a shared opening duration, which must fit each instrument's initial meter. `fragment { :8 C4 D4 E4 }` writes an intentionally short measure.
- **Pitch in the full design.** Bare `F4` means the fourth-octave F degree in the current key. `Fn4`, `Fb4` and `F#4` choose an exact alteration. A written key change affects every voice on that staff. A change to a preceding attack in another voice cannot respell or retune the input. The engraver manages bar accidental memory and simultaneous conflicts and supplies necessary printed cancellations. `[showSign]` and `[courtesy]` preserve deliberately explicit and cautionary signs. Migration resolves pitches that v1 inherited from earlier notes before generating v2 text.
- **Attachment.** In `(5/2[finger 2] 7/3[finger 3])[accent]` the fingers belong to physical heads, and the accent belongs to the attack. Attachment kinds are validated after parsing. A source selection on a finger can lead to the specific head. A label on a chord survives pitch-order sorting.

### More than one clock

The two voices below start together. The bass sounds twice and the melody sounds four times. There are no placeholder attacks. This is also the answer to the fingerpicking use case in #153. The same V1 music uses `tabstave notation=true time=4/4 voice=top`, a `notes` line of quarters, then `voice voice=bottom` and a second `notes` line of halves. [Two-voice VexTab study](../guide/scores/bossa.vextab)

```vextab2
guitar {
  voice melody { 0/1 1/1 3/1 1/1 | }
  voice bass   { :h 0/5 2/4 | }
}
```

In the piano example, a rhythmic figure begins in the upper staff while the bass hand holds a chord. The upper voice uses the pattern twice. The lower staff still contains one half note per bar. The `piano` grouping tells the layout adapter to share barlines, beat columns and a brace across the two staves. The V1 grand-staff form uses `piano time=2/4` and hand assignments on voice declarations. Each hand here can also host named independent voices, such as soprano and alto.

```vextab2
meter 2/4
pattern turn { :8 C5 D5 E5 D5 | }
piano {
  upper { times 2 { use turn } }
  lower { :h (C3 G3) | (G2 D3) | }
}
```

A kit backbeat and a triplet figure each fit one bar of 2/4. The kit has four eighth-note attacks. The melody has three triplet eighths and one quarter. The first three melody onsets are 0, 1/12 and 1/6 of a whole note. Their written value remains an eighth.

```vextab2
meter 2/4
drums { :8 (kick hat) hat (snare hat) hat | }
staff { tuplet 3:2 { :8 G4 A4 B4 } C5 | }
```

### Conductor scores and named parts

Give an instrument a stable ID after its kind. Declare its full name, short name and written-to-sounding interval before the musical settings. VexFlow measures the full label on the opening system and the short label on later systems. IDs start with a lowercase letter and may contain lowercase letters, digits and underscores.

```vextab2
meter 2/4
staff clarinet { name "Clarinet in B-flat" shortName "Cl." sounds -2
  D4 E4 | :h F4 |
}
staff cello { name "Violoncello" shortName "Vc." clef bass
  :h C3 | D3 |
}
```

The clarinet reads D4 and plays concert C4. `sounds` counts semitones from written to sounding pitch. Each stave inherits its instrument’s interval and may override it. Guitar retains its tuning and normal octave convention when the source omits an interval.

```js
import { Div, parseScore, renderConductor, renderScore, renderScorePart } from 'vextab/browser';

const score = parseScore(source);
const ensemble = renderConductor(screen, score, { width: 800 });
const clarinet = renderScore(practice, score, { partId: 'clarinet', width: 360 });
renderScorePart(paper, score, 'notation', { partId: 'clarinet' });

// The embed reads the VexTab source from editorHost and reflows on resize.
const editor = new Div(editorHost, { view: 'conductor', player: true });
```

A host may use `data-view="conductor"` or `data-part-id="clarinet"` on a v2 embed. Both the conductor and extracted part show written pitch. The conductor shares one native measure grid across all staves. Each player’s view chooses its own breaks. An incompatible bar span locates the offending meter or barline and the instruments remain independently renderable.

Named piano hands use `upper treble { name "Right hand" … }` and `lower bass { … }`. A single staff can add `stave melody { name "Melody" }` before its musical settings. `navigation.events` identifies each displayed stave and the underlying `source` event. Paired guitar notation and TAB have two display IDs for the same source event and one playback attack. A named event keeps its ID when players change order. Call `rangeFor(event.id, score.source)` on either view to select the original text. [Complete Haydn example](../guide/scores/haydn-emperor-theme.vextab)

### Different meters in the same score

Two bars of 3/4 take as long as three bars of 2/4. Both instruments below start together. The second guitar attack arrives with the fourth quarter note in the melody.

```vextab2
staff {
  meter 2/4
  C4 D4 | E4 F4 | G4 A4 |
}
guitar {
  meter 3/4
  :h. 0/6 | 3/6 |
}
```

To change a signature where you hear it, write `staff { meter 2/4 C4 D4 | meter 3/8 :8 E4 F4 G4 | }`. A change in one voice governs every voice, text lane and piano hand in that instrument. Conflicting declarations on a shared barline select the offending signature. Other instruments keep their own barlines. A shorter part falls silent while the longer one finishes.

`Div` displays the instruments in source order and plays them together from one set of sheet controls. `partIndex` selects one instrument for a view or player. In the parsed score, `parts[i].measureCount` counts the selected instrument's written bars and the score's `measureCount` is the largest count. Each voice measure retains its effective meter, actual duration and the authored signature’s `meterRange`.

## Expressive notation and VexFlow

The following is a **design coverage map**. The examples above and the parity ledger describe the implemented subset. This table assigns the remaining current capabilities a spelling and a place in the score model. Acceptance for a production compiler comes from translating and comparing real scores.

| Existing musical intent | Proposed authoring form or rule | Required score data |
| --- | --- | --- |
| Fixed rows, wrapped staff/tab, multiple staves, independent voices, piano group | `guitar`, `staff`, `piano`, `drums`. `view tab`, `view notation`, `view both`. `break system` at a bar or an explicit fragment boundary | Part, staff and voice IDs, shared measure grid, system-break hint and optional fragment length |
| Meter, pickup, hidden signatures, key changes, clefs, additive beat groups | `meter 6/8`, `pickup 1/8`, `display meter hidden`, `key Eb`, `clef bass`, `groupBeats (3 2 2)` | Per-boundary staff/meter state, explicit grouping separate from time signature |
| Open strings, alternate tuning, custom string count, capo, named pitch with a chosen fret, octave shift and transpose | `tuning dropD` or ordered pitches, `capo 2`, `7/3[write D5]`, `octave +1 { … }`, `transpose +2 { … }` | Written pitch, sounding pitch, original tuning, physical string/fret. Preserve the features3 same-string transposition policy and diagnostics |
| Rests on selected lines, invisible rests, dead hits, slash notation, unpitched hits | `rest[line -1]`, `skip`, `x/6`, `slash`, `(kick hat)` | Distinct rhythmic event types, optional rest line, percussion identity and display head |
| Ties on individual or reordered heads, slurs across attacks, explicit beams, stem direction and dots | `tie` joins compatible heads, `slur { … }` connects a phrase, `beam { … }` sets a visual group. `stem up`, `flatBeams on` (level beams), and `beamRests on` are scoped settings | Tie endpoints with head identity and sustained sound. Slur/beam spans with written endpoints. Keep explicit labels for ties across a rest in another voice |
| Tuplets, mixed values and labelled ratios | `tuplet 3:2 { :q C4 :8 D4 }` scales two written events by 2/3 | Written value/dots, elapsed ratio and bracket/number visibility. Capturing a group by scope supports varying event counts |
| Hammer, pull-off, tap, measured and chained slides/bends, pre-bend release, vibrato, brushes and rolls | `[hammer]`, `[pull]`, `[tap]`, `[slide]`, `[slideIn below]`, `[slideOut above]`, `[prebend +2 release]`, `[bend +2 rise=1/2 hold=3/4 release=1]`, `[vibrato wide]`, `[brush up]` | Physical string, picked versus connected attack, ordered bend curve, directional open endpoint. A bend on one head leaves its chord partners alone |
| Palm mute across selected strings, fingerings, fingering position, circled string numbers, strokes and accents | `palmMute strings(5 6) { … }`, `[finger 3 right]`, `[stringNumber 3 above]`, `[stroke down]`, `[accent]` | Head or attack target, typed placement and style, span for the mute. Extend finger values to classical right-hand names |
| Chord names, slash bass, fret frames, barre, timed text, lyrics, hyphens and extenders | `[symbol "Dm7/A"]`, `[frame (x 0 2 2 1 0) barre=2/4..3]`, `[lyric "riv" hyphen]`, `[lyric "sea" extend=2]`. `text bassLine { :h "Am" "G" \| }` | Distinct structured harmony, diagram, syllable/verse and lyric-end events. A text lane has its own onset, line, align, strict/smooth and zero-width boundary marks |
| Accents, staccato, fermata, ornaments, dynamics, arbitrary labels, style and colors | `[staccato]`, `[fermata above]`, `[dynamic mf]`, `[label "P.H." style=pinch]`, `[ink crimson]` and named `style` declarations | Typed marks by target and value. Legacy font face, weight, size, annotation position, chord label color and score/attack ink map to properties. Literal text retains punctuation |
| Single/double/end bars, both repeat directions, endings, rehearsal labels, coda/segno | Ordinary `\|`, `bar double`, `bar final`. `volta 2 { … } ending 1 { … } ending 2 { … }`, `mark "A"`, `sign coda` | Written shared boundaries, ending ranges and finite performance traversal. A drawn repeat mark can also be given a purely visual boundary |
| Layout controls, rhythm on tab, appearance, playback and print | Settings have named owners including `layout { … }`, `tabStyle { … }`, `play { tempo 90 instrument 24 }`, `edition { … }` | Score data with typed width/scale, spacing, fonts, accidental and beam policy, tab stems/direction, measure numbers. Host chooses layout width, SVG/Canvas, editor, playback plugin, selected part/voice and print page |
| Source navigation, revision-aware editing, parts and access | Every authored and expanded head/onset/span has provenance. Each projection maps its rendered IDs to the same event | Preserve UTF-16 ranges, source revision, keyboard reading labels, and locations on printed parts. Retain last valid preview on diagnostics |

The current `bossa`, `slow-river`, `drop-d-turnaround` and tutorial illustrate these combinations more extensively than isolated syntax fixtures. A legacy chained chord can encode successive positions on one string inside a single parenthesis. Migration must recover its actual attacks and write explicit sequences, with simultaneous heads grouped at each onset. A v2 chord can require one physical position per string. [Classical and tab articulations](../src/artist/ArticulationBuilder.ts) · [Tutorial and timed text](../doc/tutorial.html) · [Measured commands](../src/score/commands.ts) · [Transposition](../src/score/transpose.ts) · [Colors](colors.md)

### Named spans and new engraving capabilities

A named span can cross a bar, staff or system. Mark endpoints in the music. Resolve them to IDs after all voices and pattern instances exist. In the following proposed piano phrase, `id` on G4 names one onset. `id` inside a multi-head chord would name only that head. The pedal and hairpin have different endpoints. The bass hand remains independently playable.

```text
meter 3/4
piano {
  upper { G4[id entry] A4 B4 | :h C5[id crest] :q G4[id lift] | }
  lower { :h. (C3 G3) | (F2 C3) | }
  span crescendo from entry to crest
  span pedal from entry to lift
}
```

- A tie matches the same written pitch and string where known. It joins the sounding duration. A slur shapes a phrase. All independently picked notes underneath it keep their attacks. A chord-head tie uses explicit head IDs when unison or reordering makes the match ambiguous.
- A span written inside a pattern binds to endpoints in that invocation. Named endpoints inside two uses of the same pattern have different instance IDs. An outer score can name a use and qualify an endpoint, e.g. `answer.crest`. An unqualified ambiguous name is a diagnosis at the reference.
- A keyboard part can show simultaneous voices with separate stems, cross-staff material and pedalling. The cross-staff projection annotates an event's display staff while keeping its voice, written rhythm and source identity intact.
- Add one public typed feature at a time. For a hairpin, define its name, valid anchor kinds, endpoint and placement rules, drawing adapter, text description, print projection, and any playback effect. Unsupported effects on a chosen backend get a diagnostic at the mark. Hosts keep supplying trusted rendering and playback code through ordinary APIs. Score text consists of data.

VexFlow **5.7.0** provides shared staff groups and barlines, split chords, percussion maps and navigation. Pedal, trill, ottava, hairpin, tuplet and palm-mute spans can cross systems. [Continuous layout](https://github.com/vexflow/vexflow/blob/5.7.0/src/continuouslayout.ts) · [Span kinds and fragment drawing](https://github.com/vexflow/vexflow/blob/5.7.0/src/continuousspan.ts) · [Instrument profiles](https://github.com/vexflow/vexflow/blob/5.7.0/src/instrumentprofile.ts)

VexTab's independently printed parts retain forced accidentals and chord diagrams. The M1 audit records which marks work on SVG, Canvas and paper. The M4 expressive commands below cover grace groups, ornaments and alternating tremolos. Edition settings control multimeasure rests. [M1 engraving audit](../issues/196/README.md) · [Publication](https://github.com/vexflow/vexflow/blob/5.7.0/src/publication.ts) · [VexTab projection](../src/score/layout.ts)

As an extension example, reserve qualified mark names such as `[ornament.turn above]`. A mark definition specifies its target (head, attack, boundary, or span), argument types, units and legal values. The compiler can then locate an invalid direction, a wrong endpoint or a missing print implementation before drawing. A core descriptor can map a pedal line to `ContinuousSpan`, a tremolo to a stem modifier and a grace passage to a pre-attack group whose written time belongs to the anchor. Implement a typed adapter and editor help together. This route can expose new VexFlow primitives without making their JavaScript constructor signatures part of the language.

## Expansion, diagnostics, and limits

### Patterns and printed repeats

**Ordering.** A `pattern` is an immutable declaration in the score. `use` can name a previously completed declaration only. This gives a directed acyclic dependency graph by construction, including unused definitions. `times 3 { … }` emits three written copies with separate event IDs. A `volta` instead emits its body once in the written score and schedules bounded visits in the proposed performance plan. Endings select passes by ordinal. Give every traversal a separate visit budget and report the repeat that exhausts it. Start with structured repeats and named endings. Navigation signs such as segno can be engraved independently until their playback semantics are specified.

In VexTab 6.5.0, use `repeatCount 5 { :w C4 | }` to print one bar with a repeat count and play it five times. The count must be an integer from 2 through 32, and the body must contain whole written bars. Use the same form in each staff that shares the itinerary.

The following repeat prints a first and second ending. Its four performed bars are body, first ending, body, second ending. Only three written bars exist. A fixed-count `times 2` of the body alone prints two copies. At a shared repeat boundary the same traversal drives every voice and part.

```text
meter 2/4
staff {
  volta 2 { :q C4 D4 | }
  ending 1 { :h E4 | }
  ending 2 { :h C4 | }
}
```

### Resource and editor behavior

**The prototype enforces these limits.**

| Quantity | Maximum | Failure example |
| --- | ---: | --- |
| Source size and tokens | 64 KiB UTF-8, 8,192 tokens | Huge pasted text is rejected before building the tree |
| Syntactic and expansion depth | 24 blocks or expansion frames | Deep nesting and long chains of earlier patterns are bounded |
| Repeat count and tuplet ratio | Literal counts 1–32 and ratio operands 1–16 | `times forever` points to the count |
| Expansion work and output | 32,768 node/iteration steps, 4,096 timed events per document | Nested repetition of even an empty phrase spends work. All parts share the budget |
| Chord size and rational arithmetic | 16 heads, reduced numerator and denominator at most 2,147,483,647 | Extreme nested tuplets yield a located fraction-limit error |

A parser with no general loop can still expand exponentially. The compiler spends work **before** descent, each iteration, and output allocation. BigInt products are reduced and checked after every timing operation. Names, keywords and literal values are the available operands. A score cannot call a host operation, fetch another score or run JavaScript. The public implementation also needs page/system/dimension limits, cancellation of stale editor jobs, bounded performed visits and a render budget independent of parser limits. Existing VexTab documents that the current parser/renderer run synchronously and have no built-in score-length bound. [Current security and embedding notes](../SECURITY.md)

**Editing a reused phrase.** The CLI records half-open UTF-16 character offsets, including CRLF exactly as typed. Identical written attacks in two copies have distinct occurrence IDs. In the piano example, selecting the second D5 of the second copy offers the D5 in `pattern turn` and the `use turn`/iteration frame that placed it there. Editing the definition changes both copies. A proposed editor action *make this occurrence local* would expand just that source invocation before the edit. Do not silently edit every occurrence from a transient rendered ID. Bind selections to the exact source revision. A parse error retains that revision's range and the previous valid engraving can remain visible.

**Example diagnostic.** Put `pattern short { C4 | }` before `staff { use short }` in the default 4/4 meter. The primary location is the premature barline. The message reports `1/4` against `4/4`. The trace points back to the invocation. A missing `}` points to end of input. Unknown features should offer the nearest registered name and its legal attachment sites in the editor.

## Original implementation plan

1. **Agree on the five writing decisions.** Fret/string order, explicit register, named scoped durations/voices, typed attachments and finite pattern use determine most examples. Ask a tab author and a pianist to enter the first-fret phrase, add a head fingering, edit an inner voice and move a repeated phrase. Record mistakes and correction steps. The comparisons above come from reading the existing scores and running the prototype. User testing is still needed.
2. **Prove musical equivalence.** Translate all guide scores, tutorial snippets, current features and regression fixtures to paired versions. Compare meter, written heads, physical strings, tie endpoint identity, exact durations, simultaneous starts, key changes and playback pitches. Include #121 fingering/placement, two grand-staff hands, the open slide's single attack, transposition around a capo, unpitched kit hits, mixed tuplets, and lyric spans. Preserve the tests for stale selections, responsive breaks, SVG/Canvas and independent parts.
3. **Use one typed score representation and multiple adapters.** Retain authored tokens and trivia in a revision-indexed syntax tree. Lower to parts → staves → voices → measures → attacks/heads/spans. Give every variant source ranges. Resolve keys, ties and physical playing instructions once. Feed that model to a fixed engraver, a flow/publication adapter, a performance scheduler and reading navigation. During transition, emit a feature/backend capability diagnostic for every missing projection. The public parser and score renderer implement the first part of this design. The parity ledger records the qualified score families and publication diagnostics.
4. **Select the major version explicitly.** Offer a versioned parser entry or `parseScore(source, { language: 2 })` during previews. A new major may choose v2 as its default. Versioning belongs to the host or document header. Guessing from the first symbol makes a broken v2 edit accidentally parse as another language.
5. **Migrate authored scores with an explicit tool.** Parse v1 using its own semantics, then emit canonical v2 and a change report with source ranges. Preserve literal signs, derive the real attack order of grouped legacy frets, name the target of each backward annotation, and resolve timed text positions. Flag malformed-but-accepted fragments, unsupported output effects and ambiguous defaults for review. Provide a per-score diff before replacing user text. A v1-to-v2 migration of this library's source format is separate from importing music files.
6. **Set the release gate.** Publish a capability table for fixed SVG/Canvas, responsive SVG, printed parts, navigation and playback. Every currently documented feature needs a translated fixture and either matching observable behavior or an explicit, reviewed major-version change. Grow the syntax for new VexFlow features only after their real scores work. Keep the prototype available for comparison while qualifying the replacement compiler.

## Print editions

One score can supply shared print defaults, a conductor edition and an edition for each named instrument. Dimensions are millimeters. Staff size measures the height of four staff spaces. Margins follow top, right, bottom, left order.

```vextab
edition {
  paper A4 margins 15 16 15 16 staffSize 6
  title "Quartet" subtitle "Theme and Variation I"
  header "Haydn · Op. 76 No. 3" footer "Rehearsal edition" pageNumbers on
}
edition conductor { system at 5 page at 9 }
edition part cello {
  paper Letter compressRests on
  page at 13 prefer after 12 forbid after 15
  cue violin_ii at 13 "Vln. II"
}
```

Measure references follow written order starting at 1. A pickup or written fragment counts as a measure. A system or page starts **at** the named measure. The player turns **after** the named measure. Preferred and forbidden turns guide the native paginator at system ends. Pair a preference with a system break if the player needs that location available. A forced page break can make a forbidden turn unavoidable. The result then includes a located `ForbiddenTurn` diagnostic.

Cues quote one written measure from the first display staff of a named part on the same measure grid. The label, written notes and source selections belong to the donor. The cue carries note decorations and spans with both endpoints inside the quoted measure. The timeline and printed rests belong to the player. Rest compression uses VexFlow's numbered multimeasure rest. A cue keeps its measure visible.

```ts
const score = parseScore(source);
const conductor = renderEdition(conductorHost, score);
const cello = renderEdition(celloHost, score, { partId: 'cello' });
const letterScore = renderEdition(otherHost, score, 'conductor', { paper: 'Letter' });
```

Settings apply in order from shared defaults to the selected edition to explicit API options. Authored break and turn lists accumulate. An explicit list replaces that category, including an empty list. Explicit margins override individual sides. An explicit `regions` list replaces the authored cues. `renderScorePart` uses the same edition with its existing staff and voice selection. Screen layout and playback read the musical source independently.

Read `result.diagnostics` for source ranges and `result.publication.pages` for systems and written measure numbers. `publication.toSVG(page, fonts)` and `publication.toPrintHTML(fonts)` accept outline faces for the fonts used in the score. The Haydn inspection script shows the complete export. [Editable quartet](../guide/scores/haydn-emperor-variation.vextab) · [Edition evidence](../issues/198/README.md)

## Expressive score commands

See [Guitar parts on screen and in print](guitar.md) for a complete example with bend amounts, technique fonts and separate TAB and notation parts.

| Write | Meaning |
| --- | --- |
| `C4[verse one "ev" hyphen, verse two "I" elide "am"]` | Attach independent named underlays to one attack. A hyphen finds the next syllable of its verse. `extend=2` carries a word through two following events in the same voice, including across a bar. |
| `C4[harmony C "m7" bass Bb]` | Specify root, quality and optional slash bass. Score transposition spells both pitches. |
| `crescendo above niente { :q C4[dynamic p] D4 E4 F4[dynamic f] }` | Place a hairpin above the staff and mark its closed end with a circle. The side and `niente` are both optional. The default side is below. Dynamics range from ppp through fff. Diminuendos use the same syntax. |
| `E4[harmony C "m7", diagram (x 3 1 3 1 3) barre=1/4..2]` | Draw an independent low-to-high guitar grip for the chord above a melody note or rest. Only the written notes sound. A `frame` requires the chord’s actual frets and strings. |
| `layout { stemPolicy pitch }` | Let the native note and beam choose neutral stems from the pitches. The default `activeVoices` separates overlapping voices. Explicit stems take precedence in either policy. |
| `C4[stem up]` and `(C4 E4)[stem down]` | Give one note or chord an explicit stem direction. Other attacks keep the voice default. An outgoing named tie can independently take a side, as in `C4[tieStart held below]`. |
| `Ab3[onStaff lower]` and `C5[sharedStem opening]` | In a piano part, move a written note or rest to the named hand’s stave. A shared stem joins simultaneously marked upper and lower notes with the same name. The original hand retains playback and source ownership. |
| `continuousBeam { :8 C5 D5 E5 F5 }` and `feather right { :16 C5 D5 E5 F5 }` | Carry a beam across bars or systems, or fan a single-bar group toward the specified end. A feathered beam preserves the authored durations. |
| `tuplet 3:2 { :q C5 tuplet 3:2 { :8 D5 E5 F5 } :q G5 }` | Multiply each nested ratio on the voice clock. The example occupies one half note. |
| `tremolo 2 { :h C5 E5 }` | Alternate two equal whole, half or quarter notes in one bar. Their combined time is the value of one written endpoint. Supply one to four strokes. Use explicit beams for any separate beamed group in the same voice and bar. |
| `5/1[bend +2 rise=1/2] 5/1[tie, release hold=1/4 release=3/4]` | Bend the first attack and release during the tied note on that string. Fractions on the continuation are relative to its own duration. |
| `:q 7/1 7/1[tie, bend +2 rise=1/2]` | Pick once, hold for one beat, then bend up two semitones over the first half of the next beat. |
| `5/1[whammy -3]` | Lower all sounding strings on this guitar by three semitones over the note. A positive sign raises the pitch. Half-semitone steps are allowed. |
| `(5/1 7/2)[whammy -3 dip=1/2 hold=3/4 release=1]` | Reach the target halfway through the chord, hold until three quarters, then return. Write these optional endpoints in increasing order as fractions of the marked attack. |
| `(7/2[harmonic 19] 0/1)` | Stop string 2 at fret 7 and touch it twelve frets higher for an artificial octave harmonic. Both frets are relative to the capo. The open first string sounds normally. |
| `letRing { :q 0/5 2/4 2/3 0/2 }` | Sustain each string through the final attack or until that string is struck again. Use `letRing strings(5 4) { … }` to select only the bass strings in this voice. |
| `(3/6 2/4[vibrato wide])` | Apply wide vibrato to string 4. Use `[vibrato]` for ordinary vibrato or place either mark after the closing parenthesis for the whole chord. |
| `(5/2 5/1) (7/2 8/1[gliss 2])` | Slide from head 2 of the preceding attack to the marked destination head. Head numbers start at one in authored chord order. |
| `0/1[grace before ((0/1 1/2) 2/3)]` | Engrave an opening grace chord on strings one and two, followed by fret two on string three. Use only fret/string positions within this group. Capo and transposition apply to both notation and playback. The tab part retains the chosen strings. |
| `0/1[grace before (0/1[finger i above] 0/1[finger a above])]` | Place each finger on its own grace note. The same syntax marks an individual pitch inside a grace chord. |
| `E4[grace before (D4 Eb4), ornament turn]` | Attach up to sixteen grace pitches before or after the principal. Supported signs are `tr`, `turn`, `turn_inverted`, `mordent` and `mordent_inverted`. |
| `C5[grace before slashed ((Eb5 Ab5 Eb6))]` | Play the three grace pitches together. Separate attacks can mix single pitches and parenthesized chords. |
| `Bb3[ossia :8 (Bb3[ornament mordent] An3 Bb3)]` | Engrave a cue-sized alternative below this attack. Write up to 16 pitches with one shared quarter, eighth, sixteenth or thirty-second duration. Playback uses the principal voice. |
| `C3[pedal down] E3 G3[pedal up]` | Depress the piano sustain pedal at the start of C3 and lift at the end of G3. Pair the marks in one voice. Both hands sustain. |
| `slur below { C4 D4 E4 }` | Choose the side of a phrase slur. An unqualified slur uses the native placement. |
| `map bell "Ride bell" line 4.5 head triangle stem up midi 53` | Declare a named hit inside a drums part. Use its ID as a note or chord head. Available shapes are normal, cross, circle-cross and triangle. |

### Independent durations and named endpoints

A chord shares its written note value. Use a head's `sustain` mark for a shorter
sounding duration in whole notes. Use separate voices when the printed rhythms
differ. Ties can join individual heads even when the chord order changes.

```vextab
staff {
  :q (C4[tieStart c] E4[sustain 1/8])[slurStart phrase above]
     (G4 C4[tieEnd c])[crescendoStart swell niente]
     E4[slurEnd phrase] F4[hairpinEnd swell, dynamic f] |
}
```

Here C4 sounds for two beats. E4 releases after half a beat. The slur
ends on the third beat, and the crescendo reaches forte on the fourth.
Use `diminuendoStart` for a falling hairpin. Slur, beam and hairpin names
are local to a voice. `beamStart group` and `beamEnd group` join short
events, including a group that starts outside a tuplet and ends inside it.
Within one measure, a named beam can include rests or notes moved with
`onStaff`. Across a barline, it becomes a continuous beam. Its attacks must
stay on their owning notation staff and their fixed stems must agree. The
engraver splits this beam into connected pieces at system breaks.

Use `F4[grace before slashed steal=1/5 (D4 E4)]` to assign one fifth
of F4's time to the grace group. `grace after` takes time at the end
of its anchor. An explicit share follows the written tempo changes and overrides the performer's grace setting.
A before-grace must leave sounding time for each head. Each expansion of a
self-contained phrase owns its named ties and expressive spans.
On a piano part, `pedal up onset` lifts the sustain pedal when the marked
event starts. `pedal up` lifts it when that event finishes.

### Playing expression

Use `play { controls always position top-right inset 16 }` to place persistent playback buttons near the score’s visible top-right edge. The default is `controls hover controlSize large position bottom-center inset 12`. Use `controls off` to hide the buttons. [Sheet controls and embed settings](playback.md)

Set `program 26` inside an instrument for a zero-based General MIDI program. Write `play { tempo 96 tempo 72 at 2 }` to change speed at written bar 2. Each distinct program gets a playback-plugin session on the shared transport.

```js
const player = new Player(parseScore(source), { order: 'performed' });
await player.play();
```

Written order is the default. Performed order revisits repeat bodies and selects successive endings. Equal bar grids share an authored repeat across instruments. Repeated attacks retain their written source IDs. A display staff, printed cue or paired guitar TAB adds no playback voice.

An individual head can carry an integer MIDI velocity from 0 through 127. In
`(C4[velocity 60] E4[velocity 95])`, the player sounds E more strongly than C.
A zero leaves a visible, silent head. The authored velocity survives accents,
hairpins, and performer chord balancing. A tied continuation keeps the original
attack and its velocity.

Dynamics set attack velocity. Hairpins interpolate between endpoint velocities in their own voice. An unmarked open end uses a 24-step change and niente uses the softest sounding velocity. Glissandi and tied bends supply timed pitch ramps to the playback plugin. Grace pitches share a quarter of the principal attack’s time. The five ornamental signs use short diatonic figures in the written key and resolve to the principal. These are playback interpretations of unmeasured signs. [Complete musical examples and controls](../issues/199/README.md)

### Staff changes and ensemble groups

```text
meter 2/4
play { tempo 120 tempo 80 at 2 + 1/8 }
group bracket (reed horn)
staff reed {
  sounds -2
  clef bass at 1 + 1/4
  key G at 1 + 1/4
  sounds -3 at 2
  :q F4 F4 | :h F4 |
}
staff horn { :h C3 | C3 | }
```

Bar numbers start at one and include pickups. The optional offset is a fraction of a whole note measured from the beginning of that written bar. Settings persist until changed. A sounding interval specifies semitones added to the written pitch. Put a hand-specific declaration inside the corresponding piano hand. An inline clef or key uses a shared onset in every music voice on that stave. A separate text lane with an inline visual change currently produces an alignment diagnostic. A tempo change can fall inside a held note. Its release follows both tempo segments. Global inline tempos require a shared bar grid through the referenced position.

A top-level `group brace (a b)` or `group bracket (a b c)` names consecutive parts in written order. The conductor and its printed edition use those groups. Part extraction keeps the selected instrument's own staves.
