import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { dialog, ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import { z } from 'zod';
import { migrate, projectSchema } from '@sgs/project-manager';
import { atomicWrite } from '../project/atomic';
import type { ProjectStore } from '../project/store';
import type { Settings } from '../settings';
import { verifyExport } from '../export/verify';
import type { RService } from '../r-service/pool';
import { fetchGgfigs, installPackages, isRscript, setupLibrary, supportedR } from '../r-service/setup';
import type { Environment, FileKind, FigureExport, ProjectOpened, RMethod, SaveKind } from './contract';
import { approvedDirectory, DialogPaths, pathKey, safeOutput } from './paths';
import { callEnvelope, id, methods } from './validation';

const OPEN: Record<FileKind, { name: string; extensions: string[] }> = {
  data: { name: 'Research data', extensions: ['xlsx', 'xls', 'xlsm', 'csv', 'tsv', 'txt', 'sav', 'por', 'rds', 'rdata'] },
  project: { name: 'Scientific Graph Studio project', extensions: ['sgsproj'] },
  projectZip: { name: 'Portable project', extensions: ['zip'] },
  preset: { name: 'Style preset', extensions: ['json'] },
  rscript: { name: 'Rscript', extensions: ['exe', '*'] },
  'report-image': { name: 'Report image', extensions: ['png', 'jpeg', 'jpg'] },
};
const SAVE: Record<SaveKind, { name: string; extensions: string[] }> = {
  project: OPEN.project, projectZip: OPEN.projectZip, preset: OPEN.preset,
  r: { name: 'R script', extensions: ['R'] }, xlsx: { name: 'Excel report', extensions: ['xlsx'] },
  docx: { name: 'Word report', extensions: ['docx'] },
};

interface Services {
  window(): BrowserWindow | null;
  trusted(url: string): boolean;
  onReady(): void;
  service(): Promise<RService>;
  stopR(): void;
  settings: Settings;
  projects: ProjectStore;
  log(message: string): void;
  engineDir: string;
  userData: string;
  bundledR: string;
}

export function registerHandlers(services: Services) {
  const paths = new DialogPaths();
  const { projects, settings } = services;
  let trustedCode = false;
  let settingUp = false;
  let currentR: RService | undefined;
  const approvedProjects = new Set<string>();
  const window = () => {
    const active = services.window();
    if (!active) throw new Error('The application window is unavailable.');
    return active;
  };
  const emit = (channel: string, value: unknown) => services.window()?.webContents.send(channel, value);
  const register = <T>(channel: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>, action: (input: T) => unknown) => {
    ipcMain.handle(channel, (event: IpcMainInvokeEvent, input: unknown) => {
      const sender = event.senderFrame;
      if (event.sender !== window().webContents || !sender || sender !== event.sender.mainFrame || !services.trusted(sender.url)) {
        throw new Error('Rejected IPC request from an untrusted frame.');
      }
      return action(schema.parse(input));
    });
  };

  register('sgs:ready', z.undefined(), services.onReady);
  register('sgs:open-file', z.enum(['data', 'project', 'projectZip', 'preset', 'rscript', 'report-image']), async (kind) => {
    const picked = await dialog.showOpenDialog(window(), { properties: ['openFile'], filters: [OPEN[kind]] });
    if (picked.canceled) return null;
    const path = picked.filePaths[0];
    if (kind === 'rscript' && !isRscript(path)) throw new Error('Select the Rscript executable.');
    paths.grant(path, 'open:' + kind);
    return path;
  });
  register('sgs:save-file', z.object({ kind: z.enum(['project', 'projectZip', 'preset', 'r', 'xlsx', 'docx']), name: z.string().max(512) }).strict(),
    async ({ kind, name }) => {
      const filter = SAVE[kind];
      const extension = filter.extensions[0];
      const suggested = basename(name).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_') || 'Untitled';
      const defaultPath = suggested.toLowerCase().endsWith('.' + extension.toLowerCase()) ? suggested : suggested + '.' + extension;
      const picked = await dialog.showSaveDialog(window(), { defaultPath, filters: [filter] });
      if (picked.canceled || !picked.filePath) return null;
      if (extname(picked.filePath).toLowerCase() !== '.' + extension.toLowerCase()) throw new Error('Choose a .' + extension + ' file.');
      paths.grant(picked.filePath, 'save:' + kind);
      if (kind === 'project') approvedProjects.add(pathKey(picked.filePath));
      return picked.filePath;
    });
  register('sgs:open-folder', z.undefined(), async () => {
    const picked = await dialog.showOpenDialog(window(), { properties: ['openDirectory', 'createDirectory'] });
    if (picked.canceled) return null;
    paths.grant(picked.filePaths[0], 'folder');
    return picked.filePaths[0];
  });
  register('sgs:recent', z.undefined(), () => settings.value.recent);
  register('sgs:recovery', z.undefined(), () => projects.recover() ?? null);
  register('sgs:autosave', projectSchema.nullable(), (project) => projects.stage(project ? migrate(project) : null));
  register('sgs:project-open', z.string(), async (path): Promise<ProjectOpened> => {
    if (extname(path).toLowerCase() === '.zip') {
      paths.require(path, 'open:projectZip');
      return { path: null, project: await projects.readZip(path) };
    }
    if (!settings.value.recent.some((recent) => pathKey(recent) === pathKey(path)) && !approvedProjects.has(pathKey(path))) {
      paths.require(path, 'open:project');
    }
    const project = await projects.open(path);
    approvedProjects.add(pathKey(path));
    return { path, project };
  });
  register('sgs:project-save', z.object({ path: z.string(), project: projectSchema }).strict(), async ({ path, project }) => {
    if (!approvedProjects.has(pathKey(path))) throw new Error('Select a location for this project.');
    await projects.save(await safeOutput(path), migrate(project));
  });
  register('sgs:project-zip', z.object({ path: z.string(), project: projectSchema }).strict(), async ({ path, project }) => {
    paths.require(path, 'save:projectZip');
    await projects.exportZip(await safeOutput(path), migrate(project));
  });
  register('sgs:read-preset', z.string(), (path) => {
    paths.require(path, 'open:preset');
    return readFile(path, 'utf8');
  });
  register('sgs:write-text', z.object({ path: z.string(), kind: z.enum(['r', 'preset']), content: z.string() }).strict(),
    async ({ path, kind, content }) => {
      paths.require(path, 'save:' + kind);
      await atomicWrite(await safeOutput(path), content);
    });
  register('sgs:theme', z.enum(['light', 'dark', 'system']).optional(), async (theme) => {
    if (theme) await settings.update({ theme });
    return settings.value.theme;
  });
  register('sgs:trust-code', z.undefined(), async () => {
    if (trustedCode) return true;
    const answer = await dialog.showMessageBox(window(), {
      type: 'warning', title: 'Run trusted R code', message: 'Allow custom R code for this session?',
      detail: 'R code runs with your account’s permissions. It can read, modify, or send files and start other programs. Run code only from a source you trust.',
      buttons: ['Cancel', 'Allow for this session'], defaultId: 0, cancelId: 0, noLink: true,
    });
    trustedCode = answer.response === 1;
    return trustedCode;
  });
  register('sgs:setup', z.object({ packages: z.array(z.string()).max(40), download: z.boolean(), rscript: z.string().optional() }).strict(),
    async ({ packages, download, rscript }) => {
      if (settingUp) throw new Error('Setup is already running.');
      if (rscript) paths.require(rscript, 'open:rscript');
      settingUp = true;
      services.stopR();
      try {
        const install = await supportedR(services.bundledR, rscript ?? settings.value.rscript);
        const library = setupLibrary(services.userData, install.version!);
        await mkdir(library, { recursive: true });
        await installPackages(install.rscript, services.engineDir, library, packages, (event) => emit('sgs:setup-progress', event), services.log);
        const patch: { ggfigs?: string; rscript?: string } = {};
        if (download) {
          emit('sgs:setup-progress', { stage: 'download' });
          patch.ggfigs = await fetchGgfigs(services.userData);
        }
        if (rscript) patch.rscript = install.rscript;
        await settings.update(patch);
        emit('sgs:setup-progress', { stage: 'verify' });
        currentR = await services.service();
        const reply = await currentR.call(randomUUID(), 'env_status', {}, 120_000);
        return reply.result as Environment;
      } finally {
        settingUp = false;
      }
    });
  register('sgs:cancel', id, (requestId) => currentR?.cancel(requestId) ?? false);
  register('sgs:call', callEnvelope, async ({ id: requestId, method: rawMethod, params: raw, timeoutMs }) => {
    const method = rawMethod as RMethod;
    const params = methods[method].parse(raw);
    if (settingUp) throw new Error('Wait for R environment setup to finish.');
    if (method === 'run_code' && !trustedCode) throw new Error('Confirm the native R code warning first.');
    if (method === 'import' || method === 'list_sheets' || method === 'list_rdata') {
      paths.require(methods.list_sheets.passthrough().parse(params).path, 'open:data');
    }
    if (method === 'write_report') {
      const report = methods.write_report.parse(params);
      paths.require(report.path, 'save:' + report.format);
      if (report.format === 'docx') {
        for (const block of report.blocks) if (block.type === 'image') paths.require(block.path, 'open:report-image');
      }
      Object.assign(params, { path: await safeOutput(report.path) });
    }
    if (method === 'export_rproject') {
      const project = methods.export_rproject.parse(params);
      paths.require(project.dir, 'folder');
      const selected = await approvedDirectory(project.dir);
      Object.assign(params, { dir: await mkdtemp(join(selected, 'SGS-R-project-')) });
    }

    const layout = method === 'layout' ? methods.layout.parse(params) : undefined;
    const figure = method === 'export_figure' ? methods.export_figure.parse(params) : undefined;
    const target = figure ?? layout?.export;
    if (target) {
      paths.require(target.dir, 'folder');
      target.dir = await approvedDirectory(target.dir);
      for (const format of target.formats) await safeOutput(join(target.dir, target.stem + '.' + format));
      Object.assign(params, figure ? { dir: target.dir } : { export: target });
    }

    currentR = await services.service();
    if (settingUp) throw new Error('Wait for R environment setup to finish.');
    const reply = await currentR.call(requestId, method, params, timeoutMs ?? (target || method === 'export_rproject' ? 300_000 : 120_000));
    if (target) {
      const result = reply.result as FigureExport;
      const graphStyle = figure?.spec.style;
      const widthMm = figure?.width_mm ?? layout?.width_mm ?? (graphStyle?.width_mm as number | undefined) ?? 120;
      const heightMm = figure?.height_mm ?? layout?.height_mm ?? (graphStyle?.height_mm as number | undefined) ?? 80;
      const expected = { widthMm, heightMm, dpi: target.dpi ?? 600 };
      const verified = await Promise.all(target.formats.map((format) => verifyExport(join(target.dir, target.stem + '.' + format), expected)));
      return { ...reply, result: { ...result, verified } };
    }
    return reply;
  });

  return {
    async openAssociated(path: string): Promise<ProjectOpened> {
      const project = await projects.open(path);
      approvedProjects.add(pathKey(path));
      return { path, project };
    },
  };
}
