import { expect, it } from 'vitest';
import { LESSONS, SOURCES } from '../src/lessons';
import { PARTS } from '../src/parts';
import { sentences } from '../src/voice';

it('has a lesson with a source for every part, and no strays', () => {
  expect(Object.keys(LESSONS).sort()).toEqual(PARTS.map((p) => p.id).sort());
  for (const [id, l] of Object.entries(LESSONS)) expect(SOURCES[l.source]?.url, id).toMatch(/^https:\/\//);
  expect(new Set(Object.values(LESSONS).map((l) => l.source)).size).toBe(Object.keys(SOURCES).length);
});

it('keeps every caption short enough to read and speak', () => {
  for (const [id, l] of Object.entries(LESSONS)) for (const text of [l.say, l.more]) {
    const s = sentences(text);
    expect(s.join(' '), id).toBe(text);
    expect(s.length, id).toBeLessThanOrEqual(4);
    for (const line of s) expect(line.split(' ').length, line).toBeLessThanOrEqual(24);
  }
});
