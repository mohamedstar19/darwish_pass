import { describe, expect, it } from 'vitest';
import { deviceAddress } from './url';
import { buildImport } from './csv';
import { asDevice, itemPlaces, loginsThatAreDevices } from './vault-logic';
import type { ItemData, VaultItem } from '../types';

const NOW = new Date(2026, 11, 14).getTime();
const item = (id: string, d: Partial<ItemData>): VaultItem => ({ id, revision: 3, data: { type: 'login', title: 't', createdAt: NOW, updatedAt: NOW, ...d } });

describe('device addresses', () => {
  it('knows routers, local names and makers’ setup addresses', () => {
    expect(deviceAddress('http://192.168.1.1/')).toEqual({ host: '192.168.1.1', port: undefined, protocol: 'http' });
    expect(deviceAddress('https://10.0.0.1:8443/login.html')).toEqual({ host: '10.0.0.1', port: '8443', protocol: 'https' });
    expect(deviceAddress('192.168.100.1')).toEqual({ host: '192.168.100.1', port: undefined, protocol: 'http' });
    expect(deviceAddress('http://41.33.10.20:8080')).toMatchObject({ host: '41.33.10.20', port: '8080' });
    expect(deviceAddress('http://tplinkwifi.net/')?.host).toBe('tplinkwifi.net');
    expect(deviceAddress('http://www.routerlogin.net')?.host).toBe('routerlogin.net');
    expect(deviceAddress('http://nas.local:5000')).toMatchObject({ host: 'nas.local', port: '5000' });
    expect(deviceAddress('http://router/')?.host).toBe('router');
    expect(deviceAddress('http://[fe80::1]:8080/')).toMatchObject({ host: '[fe80::1]', port: '8080' });
  });
  it('leaves websites and phone apps alone', () => {
    expect(deviceAddress('https://accounts.google.com/')).toBeNull();
    expect(deviceAddress('https://www.tp-link.com/')).toBeNull();
    expect(deviceAddress('android://AbCd==@com.whatsapp/')).toBeNull();
    expect(deviceAddress('')).toBeNull();
  });
});

describe('importing routers from Google Password Manager', () => {
  const csv = [
    'name,url,username,password,note',
    '192.168.1.1,http://192.168.1.1/,admin,Clinic#2024,',
    '192.168.1.1,http://192.168.1.1/,admin,Pharmacy!77,',
    '192.168.1.1,http://192.168.1.1/,admin,Office-55,',
    '10.0.0.138,https://10.0.0.138:8443/,root,R00t-pass,',
    'tplinkwifi.net,http://tplinkwifi.net/,admin,TpLink-1,',
    'accounts.google.com,https://accounts.google.com/,me@example.com,G00gle-pass,',
  ].join('\n');

  it('puts device addresses under Devices & routers, one entry per password', () => {
    const p = buildImport(csv, [], NOW);
    expect(p.candidates).toHaveLength(6);
    expect(p.devices).toBe(5);
    const devices = p.candidates.filter((c) => c.data.type === 'device');
    expect(devices.map((c) => c.data.password)).toEqual(['Clinic#2024', 'Pharmacy!77', 'Office-55', 'R00t-pass', 'TpLink-1']);
    expect(devices[0].data).toMatchObject({ host: '192.168.1.1', protocol: 'http', username: 'admin' });
    expect(devices[0].data.urls).toBeUndefined();
    expect(devices[3].data).toMatchObject({ host: '10.0.0.138', port: '8443', protocol: 'https' });
    expect(p.sameUserDifferentPassword).toBe(2);
    expect(p.candidates[5].data).toMatchObject({ type: 'login', urls: ['https://accounts.google.com/'] });
  });

  it('keeps a Darwish Pass export exactly as it was', () => {
    const own = 'name,url,username,password,note,totp,folder,darwish_label,darwish_type\nSwitch,ssh://10.0.0.5:2222,admin,x,,,,Rack 2,device\nNAS panel,http://192.168.1.20:5000,admin,y,,,,,login\n';
    const p = buildImport(own, [], NOW);
    expect(p.devices).toBe(0);
    expect(p.candidates[0].data).toMatchObject({ type: 'device', host: '10.0.0.5', port: '2222', protocol: 'ssh', label: 'Rack 2' });
    expect(p.candidates[1].data).toMatchObject({ type: 'login', urls: ['http://192.168.1.20:5000'] });
  });
});

describe('moving routers that came in as website logins', () => {
  const vault = [
    item('a', { title: '192.168.1.1', username: 'admin', password: 'p1', label: 'Clinic', notes: 'n', urls: ['http://192.168.1.1/'] }),
    item('b', { title: '192.168.1.1', username: 'admin', password: 'p2', urls: ['http://192.168.1.1/'] }),
    item('c', { title: 'Google', username: 'me', password: 'g', urls: ['https://accounts.google.com/'] }),
    item('d', { title: 'Two places', password: 'x', urls: ['http://192.168.1.1/', 'androidapp://com.example'] }),
    item('e', { title: 'Old', password: 'x', urls: ['http://10.0.0.1/'], trashedAt: NOW }),
    item('f', { type: 'device', title: 'Router', host: '192.168.0.1' }),
  ];

  it('finds only live website logins with one device address', () => {
    expect(loginsThatAreDevices(vault).map((i) => i.id)).toEqual(['a', 'b']);
  });

  it('changes the type and address fields, and nothing else', () => {
    const before = vault[0].data;
    const after = asDevice(before);
    expect(after).toMatchObject({ type: 'device', host: '192.168.1.1', protocol: 'http', title: '192.168.1.1', username: 'admin', password: 'p1', label: 'Clinic', notes: 'n', createdAt: NOW });
    expect(after.urls).toBeUndefined();
    // Autofill matches the same place as before.
    expect(itemPlaces(after)).toEqual(itemPlaces(before));
    expect(asDevice(vault[2].data)).toBe(vault[2].data);
  });
});
