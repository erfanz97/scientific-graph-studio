import { createHash } from 'node:crypto';
import { RWorker, type WorkerOptions } from './worker';
import type { RProgress, RReply } from './protocol';

const CACHEABLE = new Set(['render', 'plot_code', 'analysis_code', 'step_code', 'profile', 'gallery_render', 'gallery_list', 'env_status']);
const MAX_CACHE_BYTES = 48 * 1024 * 1024;

interface Job {
  id: string;
  method: string;
  params: object;
  timeoutMs: number;
  key?: string;
  resolve: (result: RReply) => void;
  reject: (error: Error) => void;
}

export class RService {
  private readonly slots: { worker: RWorker; job?: Job }[];
  private readonly queue: Job[] = [];
  private readonly cache = new Map<string, { reply: RReply; bytes: number }>();
  private bytes = 0;
  private closed = false;

  constructor(options: WorkerOptions, private readonly progress: (progress: RProgress) => void) {
    this.slots = Array.from({ length: 2 }, () => ({ worker: new RWorker(options) }));
  }

  call(id: string, method: string, params: object, timeoutMs: number): Promise<RReply> {
    if (this.closed) return Promise.reject(new Error('R service is closed.'));
    if (this.queue.some((job) => job.id === id) || this.slots.some((slot) => slot.job?.id === id)) {
      return Promise.reject(new Error('The R request identifier is already in use.'));
    }
    const key = CACHEABLE.has(method) ? createHash('sha1').update(JSON.stringify([method, params])).digest('hex') : undefined;
    const cached = key ? this.cache.get(key) : undefined;
    if (cached && key) {
      this.cache.delete(key);
      this.cache.set(key, cached);
      return Promise.resolve(cached.reply);
    }
    return new Promise((resolve, reject) => {
      this.queue.push({ id, method, params, timeoutMs, key, resolve, reject });
      this.dispatch();
    });
  }

  cancel(id: string): boolean {
    const index = this.queue.findIndex((job) => job.id === id);
    const error = new Error('R request cancelled.');
    if (index >= 0) {
      this.queue.splice(index, 1)[0].reject(error);
      return true;
    }
    const slot = this.slots.find((item) => item.job?.id === id);
    if (!slot) return false;
    slot.worker.stop(error);
    return true;
  }

  close(): void {
    this.closed = true;
    for (const job of this.queue.splice(0)) job.reject(new Error('R service stopped.'));
    for (const slot of this.slots) slot.worker.stop();
    this.cache.clear();
    this.bytes = 0;
  }

  private dispatch(): void {
    if (this.closed) return;
    for (const slot of this.slots) {
      if (slot.job) continue;
      const job = this.queue.shift();
      if (!job) return;
      slot.job = job;
      void slot.worker.request(job.id, job.method, job.params, job.timeoutMs, this.progress)
        .then((reply) => {
          if (job.key && !this.closed) this.remember(job.key, reply);
          if (job.method === 'run_code') slot.worker.stop();
          slot.job = undefined;
          job.resolve(reply);
          this.dispatch();
        }, (error) => {
          if (job.method === 'run_code') slot.worker.stop();
          slot.job = undefined;
          job.reject(error);
          this.dispatch();
        });
    }
  }

  private remember(key: string, reply: RReply): void {
    const bytes = Buffer.byteLength(JSON.stringify(reply));
    if (bytes > MAX_CACHE_BYTES) return;
    this.bytes -= this.cache.get(key)?.bytes ?? 0;
    this.cache.delete(key);
    this.cache.set(key, { reply, bytes });
    this.bytes += bytes;
    while (this.cache.size > 64 || this.bytes > MAX_CACHE_BYTES) {
      const oldest = this.cache.keys().next().value!;
      this.bytes -= this.cache.get(oldest)!.bytes;
      this.cache.delete(oldest);
    }
  }
}
