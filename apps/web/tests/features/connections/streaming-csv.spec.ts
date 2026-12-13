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
    const entries = parseWatchHistoryCsv(csv, 'netflix')[0]?.entries;
    expect(entries).toEqual([{ title: 'The Gray Man', rawTitle: 'The Gray Man', watchedAt: '2023-03-02' }]);
  });

  it('de-duplicates episodes of the same show and keeps the most recent date', () => {
    const csv = [
      'Title,Date',
      '"Stranger Things: Stranger Things 4: Chapter One","4/12/22"',
      '"Stranger Things: Stranger Things 4: Chapter Two","5/1/22"',
      '"The Gray Man","3/2/23"',
    ].join('\n');
    const entries = parseWatchHistoryCsv(csv, 'netflix')[0]?.entries ?? [];
    expect(entries).toHaveLength(2);
    const stranger = entries.find((e) => e.title === 'Stranger Things');
    expect(stranger?.watchedAt).toBe('2022-05-01');
    // Most-recent first.
    expect(entries[0]?.title).toBe('The Gray Man');
  });

  it('requires an explicit title and date header to reject unrelated private exports', () => {
    expect(() => parseWatchHistoryCsv('"Dark","2020-06-27"', 'netflix')).toThrow();
    expect(() => parseWatchHistoryCsv('Name,Email\nPerson,example@example.test', 'generic')).toThrow();
  });

  it('tolerates rows without a date', () => {
    expect(parseWatchHistoryCsv('Title,Date\nInception,', 'generic')[0]?.entries).toEqual([
      { title: 'Inception', rawTitle: 'Inception', watchedAt: null },
    ]);
  });

  it('returns nothing for an empty file', () => {
    expect(parseWatchHistoryCsv('', 'generic')).toEqual([]);
  });

  it('supports French spreadsheet exports, quoting, and real calendar dates', () => {
    const content = '\uFEFFTitre;Date\r\n"Dr. ""A"", Jr.";18/04/2025\r\n"Mission: Impossible";31/02/2025';
    expect(parseWatchHistoryCsv(content, 'generic')[0]?.entries).toEqual([
      { title: 'Dr. "A", Jr.', rawTitle: 'Dr. "A", Jr.', watchedAt: '2025-04-18' },
      { title: 'Mission: Impossible', rawTitle: 'Mission: Impossible', watchedAt: null },
    ]);
  });

  it('keeps Netflix activity separated by profile and ignores supplemental autoplay', () => {
    const csv = [
      'Profile Name,Start Time,Duration,Attributes,Title,Supplemental Video Type',
      'Alpha,2025-04-18 00:01:02,00:12:34,,Dark: Season 1: Part A,',
      'Alpha,2025-04-18 00:01:03,00:00:04,,Preview,TRAILER',
      'Alpha,2025-04-18 00:01:04,00:00:04,Autoplayed: user action: None,Autoplay,',
      'Beta,2025-04-19 00:01:04,00:34:12,,"The film, continued",',
    ].join('\n');
    const profiles = parseWatchHistoryCsv(csv, 'netflix');
    expect(profiles.map(({ name, entries }) => [name, entries.map(({ title }) => title)])).toEqual([
      ['Alpha', ['Dark']], ['Beta', ['The film, continued']],
    ]);
    expect(() => parseWatchHistoryCsv(csv, 'generic')).toThrow();
  });
});
