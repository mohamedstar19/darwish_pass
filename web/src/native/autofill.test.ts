import { describe, expect, it } from 'vitest';
import { entryMatches, toAutofillEntry } from './autofill';
import type { ItemData, VaultItem } from '../types';

const item = (id: string, d: Partial<ItemData>): VaultItem => ({
  id,
  revision: 1,
  data: { type: 'login', title: id, createdAt: 0, updatedAt: 0, ...d } as ItemData,
});

describe('phone autofill copy', () => {
  it('keeps every entry separate, even with the same username at the same address', () => {
    const a = toAutofillEntry(item('clinic', { type: 'device', host: '192.168.1.1', label: 'Clinic', username: 'admin', password: 'C1' }))!;
    const b = toAutofillEntry(item('home', { type: 'device', host: '192.168.1.1:8080', label: 'Home', username: 'admin', password: 'H2' }))!;
    expect([a.domains, b.domains]).toEqual([['192.168.1.1'], ['192.168.1.1']]);
    expect([a.password, b.password]).toEqual(['C1', 'H2']);
    expect(entryMatches(a, { domain: '192.168.1.1' }) && entryMatches(b, { domain: '192.168.1.1' })).toBe(true);
  });

  it('leaves protected entries out: they open only in the app, with the master password', () => {
    expect(toAutofillEntry(item('bank', { urls: ['https://mybank.example'], username: 'me', password: 'x', reprompt: true }))).toBeNull();
  });

  it('matches sites by registrable domain and apps by package', () => {
    const e = toAutofillEntry(item('mail', { urls: ['https://accounts.example.com/login', 'androidapp://com.Example.Mail'], username: 'me', password: 'x' }))!;
    expect(e.domains).toEqual(['example.com']);
    expect(e.apps).toEqual(['com.example.mail']);
    expect(entryMatches(e, { domain: 'www.example.com' })).toBe(true);
    expect(entryMatches(e, { domain: 'example.com.evil.org' })).toBe(false);
    expect(entryMatches(e, { domain: 'notexample.com' })).toBe(false);
    expect(entryMatches(e, { app: 'com.example.mail' })).toBe(true);
    expect(entryMatches(e, { app: 'com.other' })).toBe(false);
  });

  it('fills in the app an entry imported from Google was saved for', () => {
    const e = toAutofillEntry(item('fb', { urls: ['android://AbC_d-1==@com.facebook.katana/'], username: 'me', password: 'x' }))!;
    expect(e.apps).toEqual(['com.facebook.katana']);
    expect(entryMatches(e, { app: 'com.facebook.katana' })).toBe(true);
    expect(entryMatches(e, { app: 'com.facebook.lite' })).toBe(false);
    const slack = toAutofillEntry(item('slack', { urls: ['android://AbC_d-1==@com.Slack/'], username: 'me', password: 'x' }))!;
    expect(entryMatches(slack, { app: 'com.Slack' })).toBe(true);
  });

  it('never takes an app for a website, even when its name ends like one', () => {
    for (const url of ['android://AbC_d-1==@com.mybank.app/', 'androidapp://com.mybank.app', 'iosapp://com.mybank.app']) {
      const e = toAutofillEntry(item('bank', { urls: [url], username: 'me', password: 'x' }))!;
      expect(e.domains).toEqual([]);
      expect(entryMatches(e, { domain: 'mybank.app' })).toBe(false);
    }
  });

  it('gives nothing to another app when the address is not a plain package name', () => {
    for (const url of ['android://AbC==@com.real-other/', 'androidapp://com.real@evil.example', 'android://com.real:x@com.other/']) {
      const e = toAutofillEntry(item('odd', { urls: [url], username: 'me', password: 'x' }))!;
      expect(entryMatches(e, { app: 'com.real' }), url).toBe(false);
      expect(e.domains, url).toEqual([]);
    }
  });

  it('a router remembered for an app fills there too, and only that router', () => {
    const clinic = toAutofillEntry(
      item('clinic', { type: 'device', host: '192.168.1.1', username: 'admin', password: 'C1', autofillLinks: ['androidapp://com.vendor.Router'] }),
    )!;
    const home = toAutofillEntry(item('home', { type: 'device', host: '192.168.1.1', username: 'admin', password: 'H2' }))!;
    expect(clinic.apps).toEqual(['com.vendor.router']);
    expect(clinic.domains).toEqual(['192.168.1.1']);
    expect(entryMatches(clinic, { app: 'com.vendor.router' })).toBe(true);
    expect(entryMatches(home, { app: 'com.vendor.router' })).toBe(false);
  });

  it('leaves out notes, cards, Wi-Fi, trashed entries and entries without a password', () => {
    expect(toAutofillEntry(item('n', { type: 'note', password: 'x' }))).toBeNull();
    expect(toAutofillEntry(item('w', { type: 'wifi', ssid: 'Home', password: 'x' }))).toBeNull();
    expect(toAutofillEntry(item('t', { urls: ['a.com'], password: 'x', trashedAt: 1 }))).toBeNull();
    expect(toAutofillEntry(item('e', { urls: ['a.com'], username: 'u' }))).toBeNull();
  });
});
