import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { atomicWrite } from './project/atomic';

const schema = z.object({
  recent: z.array(z.string()).default([]),
  ggfigs: z.string().optional(),
  rscript: z.string().optional(),
  theme: z.enum(['light', 'dark', 'system']).default('system'),
});
export type SettingsData = z.infer<typeof schema>;

export class Settings {
  private path: string;
  private tail: Promise<unknown> = Promise.resolve();
  value: SettingsData = schema.parse({});

  constructor(userData: string) {
    this.path = join(userData, 'settings.json');
  }

  async load(): Promise<void> {
    try {
      this.value = schema.parse(JSON.parse(await readFile(this.path, 'utf8')));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }

  update(patch: Partial<SettingsData>): Promise<void> {
    const operation = this.tail.then(async () => {
      const next = schema.parse({ ...this.value, ...patch });
      await atomicWrite(this.path, JSON.stringify(next, null, 2));
      this.value = next;
    });
    this.tail = operation.catch(() => {});
    return operation;
  }
}
