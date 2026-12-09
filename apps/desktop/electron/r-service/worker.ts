import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { PROGRESS_PREFIX, RESPONSE_PREFIX, type RProgress, type RReply } from './protocol';

export interface WorkerOptions {
  rscript: string;
  engineDir: string;
  library: string;
  ggfigs?: string;
  font?: string;
  log?: (message: string) => void;
  status?: (state: 'starting' | 'ready' | 'stopped') => void;
}

export const R_FLAGS = ['--no-save', '--no-restore', '--no-site-file', '--no-init-file'];

export function rEnvironment(library: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, R_LIBS: library };
  if (process.platform === 'win32' && env['LANG'] === 'C.UTF-8') delete env['LANG'];
  if (process.platform === 'win32' && env['LC_ALL'] === 'C.UTF-8') delete env['LC_ALL'];
  return env;
}

type Pending = {
  resolve: (reply: RReply) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  progress?: (progress: RProgress) => void;
};

export class RWorker {
  private child?: ChildProcessWithoutNullStreams;
  private pending = new Map<string, Pending>();
  private ready?: Promise<RReply>;
  private stopped?: Error;

  constructor(private readonly options: WorkerOptions) {}

  start(): Promise<RReply> {
    if (this.ready) return this.ready;
    const { rscript, engineDir, ggfigs, font, library } = this.options;
    const args = [...R_FLAGS, join(engineDir, 'core', 'worker.R')];
    if (ggfigs) args.push('--ggfigs=' + ggfigs);
    if (font) args.push('--font=' + font);
    const child = spawn(rscript, args, { cwd: engineDir, env: rEnvironment(library), windowsHide: true });
    this.child = child;
    this.stopped = undefined;
    this.options.status?.('starting');
    this.ready = this.waitFor('__ready__', 120_000).then((reply) => {
      if ((reply.result as { protocol?: number })?.protocol !== 1) {
        this.stop(new Error('Unsupported R worker protocol.'));
        throw new Error('Unsupported R worker protocol.');
      }
      this.options.status?.('ready');
      return reply;
    });

    createInterface({ input: child.stdout }).on('line', (line) => {
      if (this.child !== child || !line.startsWith(RESPONSE_PREFIX)) return;
      try {
        const response = JSON.parse(line.slice(RESPONSE_PREFIX.length));
        const request = this.pending.get(response.id);
        if (!request) return;
        this.finish(response.id);
        if (response.ok === true) {
          request.resolve({ result: response.result, warnings: response.warnings ?? [], ms: response.ms ?? 0 });
        } else {
          const error = new Error(response.error?.message ?? 'The R worker returned an error.');
          request.reject(error);
          if (response.id === '__ready__') this.stop(error);
        }
      } catch {
        this.stop(new Error('Invalid response from the R worker.'));
      }
    });
    createInterface({ input: child.stderr }).on('line', (line) => {
      if (this.child !== child) return;
      if (line.startsWith(PROGRESS_PREFIX)) {
        try {
          const progress: RProgress = JSON.parse(line.slice(PROGRESS_PREFIX.length));
          this.pending.get(progress.id)?.progress?.(progress);
        } catch {
          this.options.log?.('Invalid R progress message.');
        }
      } else {
        this.options.log?.(line);
      }
    });
    const onFailure = (error: Error) => {
      if (this.child === child) this.stop(error);
    };
    child.on('error', onFailure);
    child.stdin.on('error', onFailure);
    child.on('exit', (code, signal) => onFailure(new Error('R worker exited (' + (signal ?? code) + ').')));
    return this.ready;
  }

  private waitFor(id: string, timeoutMs: number, progress?: Pending['progress']): Promise<RReply> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.stop(new Error('R request timed out.')), timeoutMs);
      this.pending.set(id, { resolve, reject, timer, progress });
    });
  }

  private finish(id: string): void {
    const request = this.pending.get(id);
    if (request) clearTimeout(request.timer);
    this.pending.delete(id);
  }

  async request(id: string, method: string, params: object, timeoutMs: number, onProgress?: Pending['progress']): Promise<RReply> {
    await this.start();
    if (!this.child) throw this.stopped ?? new Error('R worker stopped before the request started.');
    const line = JSON.stringify({ id, method, params }) + '\n';
    const reply = this.waitFor(id, timeoutMs, onProgress);
    this.child.stdin.write(line);
    return reply;
  }

  stop(error = new Error('R worker stopped.')): void {
    const child = this.child;
    if (!child) return;
    this.child = undefined;
    this.stopped = error;
    this.ready = undefined;
    for (const [id, request] of this.pending) {
      this.finish(id);
      request.reject(error);
    }
    child.kill();
    this.options.status?.('stopped');
  }
}
