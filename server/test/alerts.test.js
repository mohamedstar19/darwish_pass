import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alertMessage, describeDevice, maskEmail, placeText } from '../src/alerts.js';

const UA = {
  chromeWin: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36',
  edgeWin: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 Edg/141.0.0.0',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
};

test('the device is described from known words only', () => {
  assert.equal(describeDevice('Chrome · Windows', 'ar'), 'كمبيوتر Windows، متصفح Chrome');
  assert.equal(describeDevice('Chrome · Windows', 'en'), 'Windows computer, Chrome browser');
  assert.equal(describeDevice('Edge · Windows (extension)', 'ar'), 'كمبيوتر Windows، إضافة درويش باس في Edge');
  assert.equal(describeDevice('Darwish Pass · Android', 'ar'), 'موبايل Android، تطبيق درويش باس');
  assert.equal(describeDevice('Chrome · Android (app)', 'en'), 'Android phone, the installed web app (Chrome)');
  assert.equal(describeDevice(UA.edgeWin, 'en'), 'Windows computer, Edge browser');
  assert.equal(describeDevice(UA.chromeWin, 'en'), 'Windows computer, Chrome browser');
  assert.equal(describeDevice(UA.iphone, 'ar'), 'موبايل iOS، متصفح Safari');
  assert.equal(describeDevice('', 'ar'), 'جهاز، متصفح');
  const sneaky = describeDevice('Chrome · Windows *Reset now* at https://evil.example/x', 'ar');
  assert.doesNotMatch(sneaky, /evil|Reset|\*/);
});

test('email, place and the whole message', () => {
  assert.equal(maskEmail('someone@example.com'), 'so•••@example.com');
  assert.equal(maskEmail('a@b.co'), 'a•••@b.co');
  assert.equal(placeText('41.33.1.2', 'EG', 'ar'), '41.33.1.2 (مصر)');
  assert.equal(placeText('41.33.1.2', 'EG', 'en'), '41.33.1.2 (Egypt)');
  assert.equal(placeText('not-an-ip', 'XX', 'en'), 'unknown');
  assert.equal(placeText('2001:db8::1', 'T1', 'en'), '2001:db8::1 (Tor network)');
  const text = alertMessage({
    kind: 'login', lang: 'ar', email: 'owner@example.test', device: 'Chrome · Windows', at: Date.UTC(2026, 11, 14, 9, 30),
    ip: '41.33.1.2', country: 'EG', link: 'https://pass.example.test/r/#tok', timeZone: 'Africa/Cairo',
  });
  assert.match(text, /^\*درويش باس: تسجيل دخول جديد\*/);
  assert.match(text, /ow•••@example\.test/);
  assert.match(text, /الجهاز: كمبيوتر Windows، متصفح Chrome/);
  assert.match(text, /المكان: 41\.33\.1\.2 \(مصر\)/);
  assert.match(text, /١١:٣٠/, 'Cairo time (UTC+2), written the Egyptian way');
  assert.match(text, /https:\/\/pass\.example\.test\/r\/#tok/);
});
