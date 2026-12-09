import { randomUUID } from 'node:crypto';
import { rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export async function atomicWrite(destination: string, contents: string | Buffer): Promise<void> {
  const stage = join(dirname(destination), '.sgs-' + randomUUID() + '.tmp');
  try {
    await writeFile(stage, contents, { flag: 'wx' });
    await rename(stage, destination);
  } finally {
    await rm(stage, { force: true });
  }
}
