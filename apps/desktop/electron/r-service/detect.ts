// Locates an R installation. Every external command is run with execFile and an
// argument array (never a shell string).
import { execFile } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join, delimiter } from 'node:path';

export interface RInstall { rscript: string; version: string | null; source: string }

function run(cmd: string, args: string[], timeoutMs = 8000): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs, windowsHide: true }, (_err, stdout, stderr) => resolve({ stdout: String(stdout ?? ''), stderr: String(stderr ?? '') }));
  });
}

export function compareVersions(a: string, b: string): number {
  const pa = a.split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const pb = b.split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** Parses "Rscript (R) version 4.4.1 (2024-06-14)" or "R scripting front-end version 4.3.2". */
export function parseRVersion(text: string): string | null {
  const m = text.match(/version\s+(\d+\.\d+\.\d+)/i);
  return m ? m[1] : null;
}

const exe = process.platform === 'win32' ? 'Rscript.exe' : 'Rscript';

async function windowsRegistryCandidates(): Promise<string[]> {
  const out: string[] = [];
  for (const hive of ['HKLM', 'HKCU']) {
    for (const key of [`${hive}\\Software\\R-core\\R`, `${hive}\\Software\\R-core\\R64`, `${hive}\\Software\\WOW6432Node\\R-core\\R`]) {
      const { stdout } = await run('reg', ['query', key, '/v', 'InstallPath']);
      const m = stdout.match(/InstallPath\s+REG_SZ\s+(.+)/);
      if (m) out.push(join(m[1].trim(), 'bin', exe), join(m[1].trim(), 'bin', 'x64', exe));
    }
  }
  return out;
}

function programFilesCandidates(): string[] {
  const roots = [process.env['ProgramFiles'], process.env['ProgramW6432'], process.env['LOCALAPPDATA'] && join(process.env['LOCALAPPDATA']!, 'Programs')]
    .filter(Boolean) as string[];
  const out: string[] = [];
  for (const root of roots) {
    const rdir = join(root, 'R');
    if (!existsSync(rdir)) continue;
    const versions = readdirSync(rdir).filter((d) => /^R-\d/.test(d)).sort((a, b) => compareVersions(b.slice(2), a.slice(2)));
    for (const v of versions) out.push(join(rdir, v, 'bin', exe), join(rdir, v, 'bin', 'x64', exe));
  }
  return out;
}

function pathCandidates(): string[] {
  return (process.env['PATH'] ?? '').split(delimiter).filter(Boolean).map((p) => join(p, exe));
}

export function candidatePaths(bundledR?: string | null): string[] {
  const list: string[] = [];
  if (bundledR) list.push(join(bundledR, 'bin', exe), join(bundledR, 'bin', 'x64', exe));
  if (process.platform === 'darwin') list.push('/opt/homebrew/bin/Rscript', '/usr/local/bin/Rscript', '/Library/Frameworks/R.framework/Resources/bin/Rscript');
  if (process.platform === 'linux') list.push('/usr/bin/Rscript', '/usr/local/bin/Rscript');
  if (process.platform === 'win32') list.push(...programFilesCandidates());
  list.push(...pathCandidates());
  return [...new Set(list)];
}

export async function probeRscript(rscript: string, source: string): Promise<RInstall | null> {
  if (!existsSync(rscript)) return null;
  const { stdout, stderr } = await run(rscript, ['--version']);
  const version = parseRVersion(stdout + stderr);
  return version ? { rscript, version, source } : null;
}

/** Returns all working R installations, best (newest) first. A user override wins. */
export async function detectR(opts: { override?: string | null; bundledR?: string | null } = {}): Promise<RInstall[]> {
  const found: RInstall[] = [];
  if (opts.override) {
    const r = await probeRscript(opts.override, 'settings');
    if (r) found.push(r);
  }
  const regs = process.platform === 'win32' ? await windowsRegistryCandidates() : [];
  const seen = new Set(found.map((f) => f.rscript.toLowerCase()));
  for (const c of [...regs, ...candidatePaths(opts.bundledR)]) {
    if (seen.has(c.toLowerCase())) continue;
    seen.add(c.toLowerCase());
    const r = await probeRscript(c, regs.includes(c) ? 'registry' : c.startsWith(opts.bundledR ?? '\0') ? 'bundled' : 'search');
    if (r) found.push(r);
  }
  const head = found.filter((f) => f.source === 'settings');
  const rest = found.filter((f) => f.source !== 'settings').sort((a, b) => compareVersions(b.version ?? '0', a.version ?? '0'));
  return [...head, ...rest];
}

export const MIN_R_VERSION = '4.2.0';
