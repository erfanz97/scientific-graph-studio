import { appendFile, mkdir, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

export async function createLogger(userData: string) {
  const dir = join(userData, 'logs');
  await mkdir(dir, { recursive: true });
  const date = () => new Date().toISOString().slice(0, 10);
  const retained = new Date(Date.now() - 14 * 86400_000).toISOString().slice(0, 10);
  for (const name of await readdir(dir)) {
    if (/^sgs-\d{4}-\d{2}-\d{2}\.log$/.test(name) && name.slice(4, 14) < retained) {
      await rm(join(dir, name), { force: true });
    }
  }
  return (message: string) => {
    void appendFile(join(dir, 'sgs-' + date() + '.log'), new Date().toISOString() + ' ' + message + '\n').catch(() => {});
  };
}
