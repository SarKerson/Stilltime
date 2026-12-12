import test from 'node:test';
import assert from 'node:assert/strict';
import { contrastStyle, sourceRegion, isPhoto } from '../web/photos.js';

function pixels(...levels) {
  return new Uint8ClampedArray(levels.flatMap(value => [value, value, value, 255]));
}

test('opposite local tones get independent, unshaded text', () => {
  const bright = contrastStyle(pixels(225, 240, 232));
  const dark = contrastStyle(pixels(4, 30, 48));
  assert.notEqual(bright.ink, dark.ink);
  assert.equal(bright.scrim, 'transparent');
  assert.equal(dark.scrim, 'transparent');
});

test('mixed dark and bright detail gets a local scrim', () => {
  assert.notEqual(contrastStyle(pixels(0, 0, 255, 255)).scrim, 'transparent');
});

test('portrait view samples the centered slice of a landscape photo', () => {
  const frame = { left: 10, top: 20, width: 300, height: 600 };
  const target = { left: 110, top: 220, width: 100, height: 50 };
  assert.deepEqual(sourceRegion(1200, 600, frame, target),
    { x: 550, y: 200, width: 100, height: 50 });
});

test('wide screen samples the centered vertical crop, clipping target to image', () => {
  const frame = { left: 0, top: 0, width: 800, height: 400 };
  const target = { left: -40, top: 0, width: 100, height: 80 };
  assert.deepEqual(sourceRegion(400, 400, frame, target),
    { x: 0, y: 100, width: 30, height: 40 });
  assert.equal(sourceRegion(0, 0, frame, target), null);
});

test('accepts supported photo signatures even without a MIME type', async () => {
  for (const bytes of [
    [255, 216, 255], [137, 80, 78, 71, 13, 10, 26, 10],
    Array.from(Buffer.from('RIFF1234WEBP')),
  ]) {
    assert.equal(await isPhoto(new Blob([new Uint8Array(bytes)])), true);
  }
  assert.equal(await isPhoto(new Blob(['<svg/>'], { type: 'image/png' })), false);
});

test('photo hue changes the automatic tint and custom ink keeps contrast support',()=>{
  const warm=[85,30,10,255], cool=[10,30,85,255];
  assert.notEqual(contrastStyle(warm).ink,contrastStyle(cool).ink);
  const style=contrastStyle(warm,'#551e0a');
  assert.equal(style.ink,'#551e0a');
  assert.notEqual(style.scrim,'transparent');
});
