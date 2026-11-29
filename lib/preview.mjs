import fs from 'node:fs';
import net from 'node:net';

export function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

// Compose override'ı: servisin portunu bindHost:hostPort'a bağlar. YAML elle yazılır (küçük, sabit biçim);
// sunucu betiği (sdlc-remote) aynı biçimi üretir.
export function writeOverride(file, { service, hostPort, containerPort, bindHost = '127.0.0.1', envFile = null }) {
  const lines = ['services:', `  ${service}:`, '    ports:', `      - ${JSON.stringify(`${bindHost}:${hostPort}:${containerPort}`)}`];
  if (envFile) lines.push('    env_file:', `      - ${envFile}`);
  fs.writeFileSync(file, lines.join('\n') + '\n');
}
