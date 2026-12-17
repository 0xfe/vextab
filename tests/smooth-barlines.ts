// Exercise smooth external timing against the actual engraved barlines on both drawing surfaces.
import { parseScore, renderScore } from '../src/browser';
import { scoreSurfaces } from '../src/playback/geometry';
import { writtenPlaybackOverlay } from '../src/playback/written-overlay';

QUnit.module('External cursor across barlines', () => {
  QUnit.test('ease only the closing gap on a shared system and preserve note glows and hit testing', assert => {
    const model = parseScore('guitar { view both :q 5/3 7/3 5/3 7/3 | 6/3 5/3 7/3 5/3 | break system :w 5/3 | }');
    for (const renderer of ['svg', 'canvas'] as const) {
      const host = document.querySelector('#qunit-fixture').appendChild(document.createElement('div'));
      const view = renderScore(host, model, { renderer, width: 640 });
      const map = view.layoutMap;
      const address = (measure: number, offset: number) => ({ measure, offset, partIndex: 0, staffIndex: 1 });
      const closing = map.positionAt(address(1, 1)), downbeat = map.positionAt(address(2, 0));
      assert.equal(closing.system, downbeat.system);
      assert.ok(downbeat.x > closing.x);
      const barX = () => host.querySelector<SVGLineElement>('.vextab-playback-ink line').transform.baseVal.getItem(0).matrix.e;
      const glows = () => Array.from(host.querySelectorAll('.vextab-playback-ink ellipse'),
        e => ['cx', 'cy', 'rx', 'ry', 'opacity'].map(attribute => e.getAttribute(attribute)));
      const ordinary = view.createPlaybackOverlay();
      ordinary.setPosition(address(1, 1));
      assert.closeTo(barX(), closing.x, .001);
      ordinary.setPosition(address(1, 31 / 32));
      const expectedGlows = glows();
      ordinary.dispose();
      const surface = host.querySelector<SVGSVGElement | HTMLCanvasElement>('canvas, svg');
      const ink = writtenPlaybackOverlay(host, surface, map, view.parts, scoreSurfaces.get(surface).read(), { smoothBarlines: true });
      const seek = (measure: number, offset: number) => {
        ink.setPosition(address(measure, offset));
        return barX();
      };
      assert.closeTo(seek(1, 15 / 16), map.positionAt(address(1, 15 / 16)).x, .001);
      assert.closeTo(seek(1, 31 / 32), map.positionAt(address(1, 31 / 32)).x + (downbeat.x - closing.x) / 2, .001);
      assert.deepEqual(glows(), expectedGlows);
      assert.closeTo(seek(1, .99999), downbeat.x, .02);
      assert.closeTo(seek(1, 1), downbeat.x, .001);
      assert.closeTo(seek(2, 0), downbeat.x, .001);
      assert.closeTo(seek(2, 1), map.positionAt(address(2, 1)).x, .001, 'end of the system');
      assert.closeTo(seek(1, 0), map.positionAt(address(1, 0)).x, .001, 'jump back immediately');
      assert.equal(map.positionAt(address(1, 1)).x, closing.x);
      assert.equal(map.hitTest({ x: closing.x, y: closing.staffCenterY }).offset, 1);
      ink.dispose();
    }
  });

  QUnit.test('a short final note keeps its own attack column', assert => {
    const host = document.querySelector('#qunit-fixture').appendChild(document.createElement('div'));
    const view = renderScore(host, parseScore('meter 1/8 staff { :16 C4 :32 D4 E4 | :8 F4 | }'), { width: 480 });
    const surface = host.querySelector('svg');
    const ink = writtenPlaybackOverlay(host, surface, view.layoutMap, view.parts, scoreSurfaces.get(surface).read(), { smoothBarlines: true });
    const last = { partIndex: 0, measure: 1, offset: '3/32' };
    ink.setPosition(last);
    const bar = host.querySelector<SVGLineElement>('.vextab-playback-ink line');
    assert.closeTo(bar.transform.baseVal.getItem(0).matrix.e, view.layoutMap.positionAt(last).x, .001);
    ink.dispose();
  });
});
