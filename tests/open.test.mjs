import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openerCommand, openerInvocation, openFile } from '../lib/open.mjs';

const posixSkip = process.platform === 'win32' ? 'win32: POSIX komutları yok' : false;

test('openerCommand darwin: open ve dosya', () => {
  assert.deepEqual(openerCommand('/a b/x.html', 'darwin'), { cmd: 'open', args: ['/a b/x.html'] });
});

test('openerCommand win32: cmd /c start "" ve dosya', () => {
  assert.deepEqual(openerCommand('/a b/x.html', 'win32'), {
    cmd: 'cmd',
    args: ['/c', 'start', '""', '/a b/x.html'],
  });
});

test('openerCommand diğer platformlar: xdg-open ve dosya', () => {
  assert.deepEqual(openerCommand('/a b/x.html', 'linux'), { cmd: 'xdg-open', args: ['/a b/x.html'] });
  assert.deepEqual(openerCommand('/a b/x.html', 'freebsd'), { cmd: 'xdg-open', args: ['/a b/x.html'] });
});

test('openerInvocation win32: dosya yolu çift tırnaklı (boşluklu yol bozulmaz)', () => {
  assert.deepEqual(openerInvocation('/a b/x.html', {}, 'win32'), {
    cmd: 'cmd',
    args: ['/c', 'start', '""', '"/a b/x.html"'],
  });
});

test('openerInvocation win32 SDLC_OPEN: dosya yolu çift tırnaklı', () => {
  assert.deepEqual(openerInvocation('/a b/x.html', { SDLC_OPEN: 'C:\\Tools\\acici.exe' }, 'win32'), {
    cmd: 'C:\\Tools\\acici.exe',
    args: ['"/a b/x.html"'],
  });
});

test('openerInvocation darwin ve linux: dosya yolu tırnaksız', () => {
  assert.deepEqual(openerInvocation('/a b/x.html', {}, 'darwin'), { cmd: 'open', args: ['/a b/x.html'] });
  assert.deepEqual(openerInvocation('/a b/x.html', {}, 'linux'), { cmd: 'xdg-open', args: ['/a b/x.html'] });
  assert.deepEqual(openerInvocation('/a b/x.html', { SDLC_OPEN: 'echo' }, 'linux'), {
    cmd: 'echo',
    args: ['/a b/x.html'],
  });
});

test('openFile SDLC_OPEN 0 ile biten komut → true', { skip: posixSkip }, () => {
  assert.equal(openFile('/a b/x.html', { SDLC_OPEN: 'true' }), true);
});

test('openFile SDLC_OPEN 1 ile biten komut → false', { skip: posixSkip }, () => {
  assert.equal(openFile('/a b/x.html', { SDLC_OPEN: 'false' }), false);
});

test('openFile başlatılamayan komut → false', () => {
  assert.equal(openFile('/a b/x.html', { SDLC_OPEN: '/olmayan-dizin/acici' }), false);
});
