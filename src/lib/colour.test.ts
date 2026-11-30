import { describe, expect, it } from 'vitest';
import { normalizeItem, normalizeSettings, parseBackup } from './backup';
import { DEFAULT_SETTINGS, hueColor, inkOn, isHue, sharedSettings } from './types';

describe('task colours', () => {
  it('accepts the five named colours and custom #rrggbb ones', () => {
    expect(isHue('lime')).toBe(true);
    expect(isHue('#F472B6')).toBe(true);
    expect(isHue('pink')).toBe(false);
    expect(isHue('#fff')).toBe(false);
    expect(isHue('toString')).toBe(false);
  });

  it('resolves to a CSS colour', () => {
    expect(hueColor('cyan')).toBe('#22d3ee');
    expect(hueColor('#f472b6')).toBe('#f472b6');
  });

  it('picks ink that reads on the colour', () => {
    expect(inkOn('yellow')).toBe('#16181d');
    expect(inkOn('#1e3a8a')).toBe('#ffffff');
  });

  it('keeps a custom colour through import, and replaces anything else', () => {
    expect(normalizeItem({ title: 'A', min: 30, hue: '#f472b6' }).hue).toBe('#f472b6');
    expect(normalizeItem({ title: 'B', min: 30, hue: 'url(x)' }).hue).toBe('cyan');
  });
});

describe('the length new tasks start with', () => {
  it('is No time unless set, and a backup keeps a sensible one', () => {
    expect(normalizeSettings({}).defLength).toBe(0);
    expect(normalizeSettings({ defLength: 45 }).defLength).toBe(45);
    expect(normalizeSettings({ defLength: -5 }).defLength).toBe(0);
    expect(normalizeSettings({ defLength: 'x' }).defLength).toBe(0);
    expect(sharedSettings({ ...DEFAULT_SETTINGS, defLength: 30 })).toMatchObject({ defLength: 30 });
  });
});

describe('lists in a backup', () => {
  it('keeps lists and which list a task is in, and drops what is off', () => {
    const res = parseBackup(
      JSON.stringify({
        app: 'elastic-day',
        version: 3,
        settings: { defList: 'w' },
        series: [],
        days: [{ key: '2026-09-25', items: [{ id: 'a', title: 'Report', min: 30, listId: 'w', listHue: true }] }],
        lists: [{ id: 'w', name: ' Work ', hue: 'indigo', order: 1 }, { name: 'no id' }, { id: 'x', hue: 'plaid' }],
      }),
    );
    if (!('kind' in res) || res.kind !== 'full') throw new Error('not read');
    expect(res.lists).toEqual([
      { id: 'w', name: 'Work', hue: 'indigo', order: 1 },
      { id: 'x', name: 'Untitled', hue: 'cyan', order: 2 },
    ]);
    expect(res.settings.defList).toBe('w');
    expect(res.days[0].items[0]).toMatchObject({ listId: 'w', listHue: true });
  });
});
