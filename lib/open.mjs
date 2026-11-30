import { spawnSync } from 'node:child_process';

// Dosyayı platformun varsayılan tarayıcısında açacak komut.
export function openerCommand(file, platform = process.platform) {
  if (platform === 'darwin') return { cmd: 'open', args: [file] };
  if (platform === 'win32') return { cmd: 'cmd', args: ['/c', 'start', '""', file] };
  return { cmd: 'xdg-open', args: [file] };
}

// Açıcı komutunu ve argümanlarını kurar. windowsVerbatimArguments açıkken Node argümanları
// tırnaklamadan birleştirir; cmd komut satırında boşluklu yolun bozulmaması için dosya yolu
// win32'de çift tırnağa sarılır (SDLC_OPEN sahtesi için de aynı kural geçerlidir).
export function openerInvocation(file, env = process.env, platform = process.platform) {
  const arg = platform === 'win32' ? `"${file}"` : file;
  const custom = typeof env.SDLC_OPEN === 'string' && env.SDLC_OPEN.trim() !== '' ? env.SDLC_OPEN : null;
  return custom !== null ? { cmd: custom, args: [arg] } : openerCommand(arg, platform);
}

// Dosyayı açar. Açıcı başlatılamaz ya da hata koduyla biterse (ör. ekransız Linux) false döner;
// bu bir CLI hatası değildir: kullanıcıya dosya yolu söylenir. Testlerde SDLC_OPEN ile değiştirilir.
export function openFile(file, env = process.env) {
  const { cmd, args } = openerInvocation(file, env);
  const r = spawnSync(cmd, args, {
    stdio: 'ignore',
    timeout: 10000,
    windowsVerbatimArguments: process.platform === 'win32',
  });
  return !r.error && r.status === 0;
}
