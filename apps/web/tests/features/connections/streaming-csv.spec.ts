import { describe, expect, it } from 'vitest';

import { baseTitle, parseWatchHistoryCsv } from '../../../src/features/connections/lib/streaming-csv.js';

describe('baseTitle', () => {
  it('collapses a Netflix episode to its show title', () => {
    expect(baseTitle('Stranger Things: Stranger Things 4: Chapter One')).toBe('Stranger Things');
    expect(baseTitle('La Casa de Papel: Partie 5: Le pilote')).toBe('La Casa de Papel');
  });

  it('keeps a film title that legitimately contains a colon', () => {
    expect(baseTitle('Mission: Impossible')).toBe('Mission: Impossible');
    expect(baseTitle('The Gray Man')).toBe('The Gray Man');
  });
});

describe('parseWatchHistoryCsv', () => {
  it('parses a Netflix export, skipping the header and normalizing dates', () => {
    const csv = ['Title,Date', '"The Gray Man","3/2/23"'].join('\n');
    const entries = parseWatchHistoryCsv(csv);
    expect(entries).toEqual([{ title: 'The Gray Man', rawTitle: 'The Gray Man', watchedAt: '2023-03-02' }]);
  });

  it('de-duplicates episodes of the same show and keeps the most recent date', () => {
    const csv = [
      'Title,Date',
      '"Stranger Things: Stranger Things 4: Chapter One","4/12/22"',
      '"Stranger Things: Stranger Things 4: Chapter Two","5/1/22"',
      '"The Gray Man","3/2/23"',
    ].join('\n');
    const entries = parseWatchHistoryCsv(csv);
    expect(entries).toHaveLength(2);
    const stranger = entries.find((e) => e.title === 'Stranger Things');
    expect(stranger?.watchedAt).toBe('2022-05-01');
    // Most-recent first.
    expect(entries[0]?.title).toBe('The Gray Man');
  });

  it('handles a headerless file and ISO dates', () => {
    const csv = '"Dark","2020-06-27"';
    expect(parseWatchHistoryCsv(csv)).toEqual([{ title: 'Dark', rawTitle: 'Dark', watchedAt: '2020-06-27' }]);
  });

  it('tolerates rows without a date', () => {
    expect(parseWatchHistoryCsv('Title\nInception')).toEqual([
      { title: 'Inception', rawTitle: 'Inception', watchedAt: null },
    ]);
  });

  it('returns nothing for an empty file', () => {
    expect(parseWatchHistoryCsv('')).toEqual([]);
  });
});
