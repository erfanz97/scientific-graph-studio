import { execFile } from 'node:child_process';
import { lstat, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { createInterface } from 'node:readline';
import JSZip from 'jszip';
import { compareVersions, detectR, MIN_R_VERSION } from './detect';
import { R_FLAGS, rEnvironment } from './worker';
import type { SetupProgress } from '../ipc/contract';

export const REQUIRED_PACKAGES = [
  'jsonlite', 'ggplot2', 'dplyr', 'tidyr', 'readr', 'readxl', 'patchwork', 'ragg', 'scales', 'systemfonts',
  'svglite', 'multcompView', 'effectsize', 'emmeans', 'car', 'lme4', 'lmerTest', 'survival', 'pROC', 'png', 'tiff', 'openxlsx',
];
export const OPTIONAL_PACKAGES = [
  'haven', 'rstatix', 'ggbeeswarm', 'ggdist', 'ggridges', 'ggrepel', 'ggsignif', 'ggpubr', 'drc', 'nlme',
  'broom', 'broom.mixed', 'survminer', 'officer', 'renv', 'gghalves', 'testthat',
];
const PIN = 'cb534d0f3671d216506d62543ba652c5238d65a4';

export async function supportedR(bundledR: string, override?: string) {
  const installs = await detectR({ bundledR, override });
  const install = installs.find((item) => item.version && compareVersions(item.version, MIN_R_VERSION) >= 0);
  if (!install) throw new Error('Install R ' + MIN_R_VERSION + ' or later, then check the environment again.');
  return install;
}

export async function installPackages(
  rscript: string, engineDir: string, library: string, packages: string[],
  progress: (event: SetupProgress) => void, log: (message: string) => void,
): Promise<void> {
  const allowed = new Set([...REQUIRED_PACKAGES, ...OPTIONAL_PACKAGES]);
  if (packages.some((name) => !allowed.has(name))) throw new Error('Unknown setup package.');
  if (!packages.length) return;
  await mkdir(library, { recursive: true });
  const failed: string[] = [];
  await new Promise<void>((resolve, reject) => {
    const child = execFile(rscript, [...R_FLAGS, join(engineDir, 'setup', 'install_packages.R'), '--lib=' + library, ...new Set(packages)], {
      cwd: engineDir, env: rEnvironment(library), windowsHide: true, timeout: 45 * 60_000, maxBuffer: 8 * 1024 * 1024,
    }, (error) => error ? reject(new Error('R package setup stopped. See the application log.')) : resolve());
    if (child.stdout) createInterface({ input: child.stdout }).on('line', (line) => {
      if (!line.startsWith('@@SETUP@@')) {
        log(line);
        return;
      }
      try {
        const event: SetupProgress = JSON.parse(line.slice('@@SETUP@@'.length));
        if (event.stage === 'done' && !event.ok && event.name) failed.push(event.name);
        progress(event);
      } catch {
        log('Invalid R setup message.');
      }
    });
    if (child.stderr) createInterface({ input: child.stderr }).on('line', log);
  });
  const missing = failed.filter((name) => REQUIRED_PACKAGES.includes(name));
  if (missing.length) throw new Error('Required packages could not be installed: ' + missing.join(', '));
}

export async function fetchGgfigs(userData: string): Promise<string> {
  const target = join(userData, 'gg-figs-' + PIN.slice(0, 7));
  const existing = await lstat(target).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (existing?.isDirectory() && !existing.isSymbolicLink()) return target;
  if (existing) throw new Error('The gg-figs installation path is occupied.');
  const url = 'https://codeload.github.com/erfanz97/gg-figs/zip/' + PIN;
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(90_000) });
  if (!response.ok) throw new Error('gg-figs download failed (HTTP ' + response.status + ').');
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > 30 * 1024 * 1024) throw new Error('The gg-figs archive exceeds the expected size.');
  const archive = await JSZip.loadAsync(bytes);
  const root = 'gg-figs-' + PIN + '/';
  const files = Object.values(archive.files).filter((entry) => !entry.dir);
  if (!files.some((entry) => entry.name === root + 'assets/gg_pub.R')) throw new Error('The gg-figs archive is incomplete.');
  const stage = await mkdtemp(join(userData, 'gg-figs-download-'));
  try {
    let extracted = 0;
    for (const entry of files) {
      const original = entry.unsafeOriginalName ?? entry.name;
      const path = original.slice(root.length);
      const parts = path.split('/');
      const permissions = typeof entry.unixPermissions === 'number' ? entry.unixPermissions : 0;
      if (!original.startsWith(root) || original !== entry.name ||
          parts.some((part) => !part || part === '.' || part === '..' || /[\\:\0]/.test(part)) ||
          (permissions & 0o170000) === 0o120000) throw new Error('Unsafe path in gg-figs archive.');
      const contents = await entry.async('nodebuffer');
      extracted += contents.length;
      if (extracted > 120 * 1024 * 1024) throw new Error('The extracted gg-figs archive exceeds the expected size.');
      const dest = join(stage, ...parts);
      await mkdir(join(stage, ...parts.slice(0, -1)), { recursive: true });
      await writeFile(dest, contents, { flag: 'wx' });
    }
    await writeFile(join(stage, 'SGS_GGFIGS_COMMIT'), PIN + '\n', { flag: 'wx' });
    await rename(stage, target);
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
  return target;
}

export const setupLibrary = (userData: string, version: string) => join(userData, 'R', 'library', version.split('.').slice(0, 2).join('.'));
export const isRscript = (path: string) => /^Rscript(?:\.exe)?$/i.test(basename(path));
