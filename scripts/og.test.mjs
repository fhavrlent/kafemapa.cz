import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wrap, textWidth, cafeOgPath, cityOgPath } from './build-og.mjs';

test('wrap: krátké jméno zůstane na jednom řádku', () => {
  assert.deepEqual(wrap('Monogram', 'fraunces-600', 84, 540, 3), { lines: ['Monogram'], fits: true });
});

test('wrap: dlouhé jméno se zalomí a žádný řádek nepřeteče', () => {
  const { lines, fits } = wrap('Monogram Espresso Bar', 'fraunces-600', 84, 540, 3);
  assert.equal(fits, true);
  assert.ok(lines.length > 1);
  for (const l of lines) assert.ok(textWidth(l, 'fraunces-600', 84) <= 540, l);
});

test('wrap: co se nevejde, skončí výpustkou', () => {
  const name = 'To místo, tréninková kavárna s netradičními baristy, kamenná kavárna projektu Mental Café';
  const { lines, fits } = wrap(name, 'fraunces-600', 84, 540, 2);
  assert.equal(fits, false);
  assert.equal(lines.length, 2);
  assert.ok(lines[1].endsWith('…'));
  assert.ok(textWidth(lines[1], 'fraunces-600', 84) <= 540);
});

test('wrap: jedno slovo delší než řádek se zkrátí', () => {
  const { lines } = wrap('Kaffeehausmitsehrlangemnamenohnemezer', 'fraunces-600', 84, 300, 1);
  assert.equal(lines.length, 1);
  assert.ok(lines[0].endsWith('…'));
  assert.ok(textWidth(lines[0], 'fraunces-600', 84) <= 300);
});

test('cesty k obrázkům', () => {
  assert.equal(cafeOgPath({ i: 'n123' }), '/og/n123.png');
  assert.equal(cityOgPath({ slug: 'brno' }, 'cs'), '/og/mesto/brno.png');
  assert.equal(cityOgPath({ slug: 'brno' }, 'en'), '/og/mesto/brno-en.png');
});
