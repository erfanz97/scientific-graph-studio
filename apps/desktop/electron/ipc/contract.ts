import type { Column, ImportInfo } from '@sgs/data-engine';
import type { ProjectFile } from '@sgs/project-manager';
import type { SgsResult } from '@sgs/statistics-schema';
import type { RProgress, RReply } from '../r-service/protocol';
import type { ExportCheck } from '../export/verify';

export interface Environment {
  r_version: string;
  ggplot2_version: string | null;
  ggfigs: { loaded: boolean; commit?: string; error?: string; pinned_commit: string };
  missing_required: string[];
  packages: { name: string; version: string | null; required: boolean }[];
  fonts: { family: string; installed: boolean }[];
  font_in_use: string | null;
}

export interface ImageData {
  base64: string;
  mime: 'image/png';
  width_px: number;
  height_px: number;
  warnings?: string[] | string;
  edge?: { possibly_clipped?: boolean };
}

export interface Rendered {
  image: ImageData;
  code: string;
  warnings: string[] | string;
  font?: string;
}

export interface FigureExport {
  files: Record<string, string> | string[];
  checks: unknown;
  verified: ExportCheck[];
  code: string;
  warnings: string[] | string;
}

export interface SetupProgress {
  stage: 'start' | 'package' | 'done' | 'finished' | 'download' | 'verify';
  name?: string;
  ok?: boolean;
  todo?: number;
  i?: number;
  n?: number;
}

export interface ProjectOpened { path: string | null; project: ProjectFile }
export type FileKind = 'data' | 'project' | 'projectZip' | 'preset' | 'rscript' | 'report-image';
export type SaveKind = 'project' | 'projectZip' | 'preset' | 'r' | 'xlsx' | 'docx';

interface DataResult { columns: Column[]; profile: unknown }
export interface RResults {
  ping: { pong: boolean; pid: number; protocol: number };
  env_status: Environment;
  list_fonts: { families: string[] };
  list_sheets: { sheets: string[] };
  list_rdata: { objects: string[] };
  import: DataResult & { import: ImportInfo; sheets?: string[] };
  parse_text: DataResult;
  apply_steps: DataResult & { code: string[]; step_warnings: string[] };
  step_code: { code: string[] };
  profile: unknown;
  analysis: SgsResult;
  analysis_code: { code: string };
  plot_code: { code: string };
  render: Rendered;
  export_figure: FigureExport;
  gallery_list: { items: { index: number; label: string; category: string; chart: string }[] };
  gallery_render: Rendered & { spec: Record<string, unknown> };
  layout: Rendered | FigureExport;
  write_report: { path: string };
  export_rproject: { dir: string };
  run_code: { output: string; image?: ImageData; warnings: string[] };
}
export type RMethod = keyof RResults;

export interface SgsApi {
  call<M extends RMethod>(method: M, params: object, options?: { id?: string; timeoutMs?: number }): Promise<RReply<RResults[M]>>;
  cancel(id: string): Promise<boolean>;
  onProgress(callback: (progress: RProgress) => void): () => void;
  onWorker(callback: (state: string) => void): () => void;
  onSetup(callback: (progress: SetupProgress) => void): () => void;
  onProject(callback: (project: ProjectOpened) => void): () => void;
  ready(): Promise<void>;
  setup(packages: string[], download: boolean, rscript?: string): Promise<Environment>;
  trustCode(): Promise<boolean>;
  openFile(kind: FileKind): Promise<string | null>;
  saveFile(kind: SaveKind, suggestedName: string): Promise<string | null>;
  openFolder(): Promise<string | null>;
  projectOpen(path: string): Promise<ProjectOpened>;
  projectSave(path: string, project: ProjectFile): Promise<void>;
  projectZip(path: string, project: ProjectFile): Promise<void>;
  recent(): Promise<string[]>;
  recovery(): Promise<ProjectFile | null>;
  autosave(project: ProjectFile | null): Promise<void>;
  readPreset(path: string): Promise<string>;
  writeText(path: string, kind: 'preset' | 'r', content: string): Promise<void>;
  theme(value?: 'light' | 'dark' | 'system'): Promise<'light' | 'dark' | 'system'>;
}
