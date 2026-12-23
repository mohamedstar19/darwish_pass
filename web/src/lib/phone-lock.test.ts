import { describe, expect, it } from 'vitest';
import { addDot, isPattern, patternFromText, patternText } from './pattern';
import { fromStored, secretOf, securityReport, toStored, withPasswordHistory, matchesSearch } from './vault-logic';
import { buildImport, exportCsv } from './csv';
import { shareSnapshot } from './share';
import type { ItemData, VaultItem } from '../types';

const NOW = new Date(2026, 11, 23).getTime();
const phone = (d: Partial<ItemData> = {}): ItemData => ({ type: 'phone', title: 'Samsung A54', createdAt: NOW, updatedAt: NOW, ...d });
const item = (id: string, data: ItemData): VaultItem => ({ id, revision: 1, data });
const draw = (...dots: number[]) => dots.reduce(addDot, '');

describe('unlock pattern', () => {
  it('follows the phone’s rules', () => {
    expect(draw(1, 4, 7, 8, 9)).toBe('14789');
    expect(draw(1, 1, 4, 1, 7)).toBe('147'); // a dot counts once
    expect(draw(1, 3)).toBe('123'); // the dot on the way is taken
    expect(draw(1, 9)).toBe('159');
    expect(draw(3, 7, 1)).toBe('35741'); // 5, then 4 on the way back up
    expect(draw(2, 1, 3)).toBe('213'); // already used: passed over
    expect(draw(1, 6)).toBe('16'); // a knight's move crosses no dot
    expect(draw(0, 10, 5)).toBe('5');
  });
  it('needs 4 to 9 different dots', () => {
    expect(isPattern('1478')).toBe(true);
    expect(isPattern('123456789')).toBe(true);
    for (const bad of ['', '147', '1447', '14780', '1234567891', 'abcd', undefined]) expect(isPattern(bad)).toBe(false);
  });
  it('survives being written in an exported file', () => {
    expect(patternFromText(`Mum’s\n${patternText('14789')}`)).toEqual({ pattern: '14789', notes: 'Mum’s' });
    expect(patternFromText('Pattern (dots 1-9 from the top left): 1-1-1-1')).toEqual({ notes: 'Pattern (dots 1-9 from the top left): 1-1-1-1' });
  });
});

describe('phone lock entries', () => {
  it('are written as a note, so older apps show them instead of failing', () => {
    const d = phone({ password: '4821', pattern: '14789', reprompt: true, label: 'Mum' });
    const stored = toStored(d);
    expect(stored.type).toBe('note');
    expect(fromStored(stored)).toEqual(d);
    // An older app that edits it keeps the fields it doesn't know.
    expect(fromStored({ ...stored, title: 'New name' })).toEqual({ ...d, title: 'New name' });
    const note = phone({ type: 'note', notes: 'x' });
    expect(fromStored(toStored(note))).toEqual(note);
  });
  it('stay out of the security report: a PIN is short by nature', () => {
    const report = securityReport([item('a', phone({ password: '1234' })), item('b', phone({ password: '1234', changeEvery: 30, createdAt: 0 }))], NOW);
    expect(report).toMatchObject({ total: 0, problems: 0, score: 100, weak: [], reused: [], old: [], defaults: [], due: [] });
    expect(secretOf(phone({ password: '1234' }))).toBe('');
  });
  it('keep the earlier PIN and pattern when either changes', () => {
    const first = withPasswordHistory(undefined, phone({ pattern: '14789' }), NOW);
    expect(first.passwordChangedAt).toBe(NOW);
    const second = withPasswordHistory(first, { ...first, pattern: '3579' }, NOW + 1);
    expect(second.passwordHistory).toEqual([{ password: '', pattern: '14789', changedAt: NOW }]);
    const third = withPasswordHistory(second, { ...second, password: '4821', pattern: undefined }, NOW + 2);
    expect(third.passwordHistory?.[0]).toEqual({ password: '', pattern: '3579', changedAt: NOW + 1 });
    expect(withPasswordHistory(third, { ...third, title: 'x' }, NOW + 3).passwordHistory).toHaveLength(2);
    // Everything else keeps its history as before.
    const login = phone({ type: 'login', password: 'a' });
    expect(withPasswordHistory(login, { ...login, password: 'b' }, NOW + 1).passwordHistory).toEqual([{ password: 'a', changedAt: NOW }]);
  });
  it('come back whole from an exported file', () => {
    const csv = exportCsv([item('a', phone({ label: 'Mum', password: '4821', pattern: '14789', notes: 'old, "blue" one' })), item('b', phone({ title: 'Tablet', pattern: '3579' }))], []);
    const back = buildImport(csv, []).candidates.map((c) => c.data);
    expect(back[0]).toMatchObject({ type: 'phone', title: 'Samsung A54', label: 'Mum', password: '4821', pattern: '14789', notes: 'old, "blue" one' });
    expect(back[1]).toMatchObject({ type: 'phone', title: 'Tablet', pattern: '3579' });
    expect(back[1].notes).toBeUndefined();
  });
  it('can be shared, and can’t be found by their secret', () => {
    const d = phone({ label: 'Clinic', password: '4821', pattern: '14789' });
    expect(shareSnapshot(d, { notes: false })).toEqual({ type: 'phone', title: 'Samsung A54', label: 'Clinic', password: '4821', pattern: '14789' });
    expect(matchesSearch(d, 'samsung')).toBe(true);
    expect(matchesSearch(d, '14789')).toBe(false);
  });
});
