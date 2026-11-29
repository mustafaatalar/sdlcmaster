import { spawnSync } from 'node:child_process';

// Dosyayı platformun varsayılan tarayıcısında açacak komut.
export function openerCommand(file, platform = process.platform) {
  if (platform === 'darwin') return { cmd: 'open', args: [file] };
  if (platform === 'win32') return { cmd: 'cmd', args: ['/c', 'start', '""', file] };
  return { cmd: 'xdg-open', args: [file] };
}

// Dosyayı açar. Açıcı başlatılamaz ya da hata koduyla biterse (ör. ekransız Linux) false döner;
// bu bir CLI hatası değildir: kullanıcıya dosya yolu söylenir. Testlerde SDLC_OPEN ile değiştirilir.
export function openFile(file, env = process.env) {
  const custom = typeof env.SDLC_OPEN === 'string' && env.SDLC_OPEN.trim() !== '' ? env.SDLC_OPEN : null;
  const { cmd, args } = custom !== null ? { cmd: custom, args: [file] } : openerCommand(file);
  const r = spawnSync(cmd, args, {
    stdio: 'ignore',
    timeout: 10000,
    windowsVerbatimArguments: process.platform === 'win32',
  });
  return !r.error && r.status === 0;
}
