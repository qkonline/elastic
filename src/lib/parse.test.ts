import { describe, expect, it } from 'vitest';
import { parseQuick } from './parse';
import type { List } from './types';

const lists: List[] = [
  { id: 'mine', name: 'My tasks', hue: 'cyan', order: 0 },
  { id: 'w', name: 'Work', hue: 'indigo', order: 1 },
  { id: 'h', name: 'Home stuff', hue: 'lime', order: 2 },
];

describe('reading a task name', () => {
  it('takes a length, a time and a list out of the name', () => {
    expect(parseQuick('Call Sam 30m at 3pm #Work', lists)).toEqual({
      title: 'Call Sam',
      min: 30,
      at: 900,
      listId: 'w',
    });
    expect(parseQuick('Deep work 1h30m', lists)).toEqual({ title: 'Deep work', min: 90 });
    expect(parseQuick('Gym 1 hour', lists)).toEqual({ title: 'Gym', min: 60 });
    expect(parseQuick('Read 45 min', lists)).toEqual({ title: 'Read', min: 45 });
    expect(parseQuick('Standup 9:30am 15m', lists)).toEqual({ title: 'Standup', min: 15, at: 570 });
    expect(parseQuick('Lunch at 12:30', lists)).toEqual({ title: 'Lunch', at: 750 });
    expect(parseQuick('Dinner 7pm', lists)).toEqual({ title: 'Dinner', at: 1140 });
  });

  it('reads "at 3" as the afternoon on a 12-hour clock, and as it is on a 24-hour one', () => {
    expect(parseQuick('Call at 3', lists).at).toBe(900);
    expect(parseQuick('Call at 3', lists, true).at).toBe(180);
    expect(parseQuick('Call at 15', lists).at).toBe(900);
  });

  it('matches a list by its name without spaces, or the one it starts', () => {
    expect(parseQuick('Plants #homestuff', lists).listId).toBe('h');
    expect(parseQuick('Plants #home', lists).listId).toBe('h');
    expect(parseQuick('Plants #my', lists).listId).toBe('mine');
  });

  it('leaves the name alone when nothing in it is meant that way', () => {
    expect(parseQuick('Buy 2 apples', lists)).toEqual({ title: 'Buy 2 apples' });
    expect(parseQuick('Read #hashtags', lists)).toEqual({ title: 'Read #hashtags' });
    expect(parseQuick('Watch 30mins.com', lists)).toEqual({ title: 'Watch 30mins.com' });
    expect(parseQuick('30m', lists)).toEqual({ title: '30m' });
    expect(parseQuick('Meet at 25', lists)).toEqual({ title: 'Meet at 25' });
  });
});
