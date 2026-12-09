import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import JSZip from 'jszip';
import { parseProject, serializeProject, type ProjectFile } from '@sgs/project-manager';
import { atomicWrite } from './atomic';
import type { Settings } from '../settings';

const ZIP_MEMBER = 'project.sgsproj';

export class ProjectStore {
  private readonly dir: string;
  private readonly snapshot: string;
  private readonly dirty: string;
  private active?: ProjectFile;
  private recovered?: ProjectFile;
  private timer?: ReturnType<typeof setInterval>;
  private writes: Promise<unknown> = Promise.resolve();

  constructor(userData: string, private settings: Settings, private log: (message: string) => void) {
    this.dir = join(userData, 'autosave');
    this.snapshot = join(this.dir, 'recovery.sgsproj');
    this.dirty = join(this.dir, 'session.dirty');
  }

  async start(): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    try {
      await access(this.dirty);
      this.recovered = parseProject(await readFile(this.snapshot, 'utf8'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.log('Autosave recovery failed: ' + String(error));
    }
    await writeFile(this.dirty, new Date().toISOString());
    this.timer = setInterval(() => { void this.flush().catch((error) => this.log('Autosave failed: ' + String(error))); }, 120_000);
  }

  recover(): ProjectFile | undefined {
    return this.recovered;
  }

  stage(project: ProjectFile | null): void {
    if (!project && this.active) {
      const clear = this.writes.then(() => rm(this.snapshot, { force: true }));
      this.writes = clear.catch((error) => this.log('Could not clear the autosave snapshot: ' + String(error)));
    }
    this.active = project ?? undefined;
  }

  flush(): Promise<void> {
    const pending = this.active;
    if (!pending) return Promise.resolve();
    const write = this.writes.then(() => atomicWrite(this.snapshot, serializeProject(pending)));
    this.writes = write.catch(() => {});
    return write;
  }

  async stop(): Promise<void> {
    clearInterval(this.timer);
    await this.writes;
    await rm(this.dirty, { force: true });
    await rm(this.snapshot, { force: true });
  }

  async open(path: string): Promise<ProjectFile> {
    const contents = await readFile(path);
    const project = parseProject(contents.toString('utf8'));
    await this.remember(path);
    return project;
  }

  async readZip(path: string): Promise<ProjectFile> {
    const archive = await JSZip.loadAsync(await readFile(path));
    const entry = archive.file(ZIP_MEMBER);
    if (!entry || entry.unsafeOriginalName !== ZIP_MEMBER) throw new Error('The archive does not contain a Scientific Graph Studio project.');
    return parseProject(await entry.async('string'));
  }

  async save(path: string, project: ProjectFile): Promise<void> {
    await atomicWrite(path, serializeProject(project));
    await this.remember(path);
  }

  async exportZip(path: string, project: ProjectFile): Promise<void> {
    const archive = new JSZip();
    archive.file(ZIP_MEMBER, serializeProject(project));
    await atomicWrite(path, await archive.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
  }

  private async remember(path: string): Promise<void> {
    const recent = [path, ...this.settings.value.recent.filter((item) => item !== path)].slice(0, 12);
    try {
      await this.settings.update({ recent });
    } catch (error) {
      this.log('Could not update recent projects for ' + basename(path) + ': ' + String(error));
    }
  }
}
