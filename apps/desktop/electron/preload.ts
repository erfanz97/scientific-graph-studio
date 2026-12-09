import { contextBridge, ipcRenderer } from 'electron';
import type { SgsApi } from './ipc/contract';

function listen<T>(channel: string, callback: (value: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, value: T) => callback(value);
  ipcRenderer.on(channel, listener);
  return () => { ipcRenderer.removeListener(channel, listener); };
}

const api: SgsApi = {
  call: (method, params, options) => ipcRenderer.invoke('sgs:call', {
    method, params, id: options?.id ?? globalThis.crypto.randomUUID(), timeoutMs: options?.timeoutMs,
  }),
  cancel: (id) => ipcRenderer.invoke('sgs:cancel', id),
  onProgress: (callback) => listen('sgs:r-progress', callback),
  onWorker: (callback) => listen('sgs:r-status', callback),
  onSetup: (callback) => listen('sgs:setup-progress', callback),
  onProject: (callback) => listen('sgs:associated-project', callback),
  ready: () => ipcRenderer.invoke('sgs:ready'),
  setup: (packages, download, rscript) => ipcRenderer.invoke('sgs:setup', { packages, download, rscript }),
  trustCode: () => ipcRenderer.invoke('sgs:trust-code'),
  openFile: (kind) => ipcRenderer.invoke('sgs:open-file', kind),
  saveFile: (kind, name) => ipcRenderer.invoke('sgs:save-file', { kind, name }),
  openFolder: () => ipcRenderer.invoke('sgs:open-folder'),
  projectOpen: (path) => ipcRenderer.invoke('sgs:project-open', path),
  projectSave: (path, project) => ipcRenderer.invoke('sgs:project-save', { path, project }),
  projectZip: (path, project) => ipcRenderer.invoke('sgs:project-zip', { path, project }),
  recent: () => ipcRenderer.invoke('sgs:recent'),
  recovery: () => ipcRenderer.invoke('sgs:recovery'),
  autosave: (project) => ipcRenderer.invoke('sgs:autosave', project),
  readPreset: (path) => ipcRenderer.invoke('sgs:read-preset', path),
  writeText: (path, kind, content) => ipcRenderer.invoke('sgs:write-text', { path, kind, content }),
  theme: (value) => ipcRenderer.invoke('sgs:theme', value),
};
contextBridge.exposeInMainWorld('sgs', api);
