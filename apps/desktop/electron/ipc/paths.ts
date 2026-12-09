import { lstat, realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, normalize } from 'node:path';

export function pathKey(path: string): string {
  const canonical = normalize(path);
  return process.platform === 'win32' ? canonical.toLowerCase() : canonical;
}

export class DialogPaths {
  private readonly paths = new Map<string, Set<string>>();

  grant(path: string, use: string): void {
    const key = pathKey(path);
    const uses = this.paths.get(key) ?? new Set<string>();
    uses.add(use);
    this.paths.set(key, uses);
  }

  require(path: string, use: string): void {
    if (!isAbsolute(path) || !this.paths.get(pathKey(path))?.has(use)) {
      throw new Error('Select this path using the application’s native dialog.');
    }
  }
}

export async function safeOutput(path: string): Promise<string> {
  const parent = await realpath(dirname(path));
  const filename = basename(path);
  if (process.platform === 'win32' && (filename.includes(':') || /[. ]$/.test(filename))) throw new Error('Invalid output filename.');
  const destination = join(parent, filename);
  try {
    const stats = await lstat(destination);
    if (!stats.isFile() || stats.isSymbolicLink() || stats.nlink !== 1) throw new Error('The output path is not a regular file.');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  return destination;
}

export async function approvedDirectory(path: string): Promise<string> {
  const target = await realpath(path);
  const stats = await lstat(target);
  if (!stats.isDirectory()) throw new Error('Select a folder for the export.');
  return target;
}
