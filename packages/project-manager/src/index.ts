// .sgsproj project format: versioned JSON (see docs/PROJECT_FORMAT.md).
import { z } from 'zod';

export const PROJECT_SCHEMA_VERSION = 1;
export const PROJECT_FORMAT = 'scientific-graph-studio-project';

const cell = z.union([z.number(), z.string(), z.boolean(), z.null()]);
const column = z.object({ name: z.string(), type: z.enum(['numeric', 'text', 'factor', 'logical', 'date']), values: z.array(cell), levels: z.array(z.string()).optional() });
const step = z.object({ op: z.string(), args: z.record(z.string(), z.unknown()), at: z.string().optional(), note: z.string().optional() });

export const datasetSchema = z.object({
  id: z.string(), name: z.string(), tableType: z.string().default('column'),
  import: z.object({ path: z.string().optional(), format: z.string().optional(), sheet: z.string().nullable().optional(), header: z.boolean().optional(), source: z.string().optional() }).default({}),
  original: z.array(column),
  steps: z.array(step).default([]),
  current: z.array(column),
  meta: z.record(z.string(), z.object({ role: z.string().optional(), unit: z.string().optional(), unitConfirmed: z.boolean().optional(), description: z.string().optional() })).default({}),
  createdAt: z.string().optional(),
});

export const analysisSchema = z.object({
  id: z.string(), name: z.string(), datasetId: z.string(), defId: z.string(), design: z.string().optional(),
  spec: z.object({ fn: z.string(), args: z.record(z.string(), z.unknown()) }),
  result: z.unknown().optional(), code: z.string().optional(), ranAt: z.string().optional(), stale: z.boolean().optional(),
});

export const graphSchema = z.object({
  id: z.string(), name: z.string(), datasetId: z.string(), spec: z.record(z.string(), z.unknown()),
  export: z.object({ width_mm: z.number(), height_mm: z.number(), dpi: z.number(), formats: z.array(z.string()) }).partial().optional(),
});

export const layoutSchema = z.object({
  id: z.string(), name: z.string(), panels: z.array(z.string()), ncol: z.number().default(2), tags: z.string().default('A'),
  customTags: z.array(z.string()).optional(), collectLegends: z.boolean().default(false), widthMm: z.number().default(180), heightMm: z.number().default(120),
});

export const auditSchema = z.object({ at: z.string(), action: z.string(), detail: z.string().optional(), target: z.string().optional() });

export const projectSchema = z.object({
  format: z.literal(PROJECT_FORMAT),
  schemaVersion: z.number().int(),
  appVersion: z.string().optional(),
  name: z.string(),
  createdAt: z.string(),
  modifiedAt: z.string(),
  datasets: z.array(datasetSchema).default([]),
  analyses: z.array(analysisSchema).default([]),
  graphs: z.array(graphSchema).default([]),
  layouts: z.array(layoutSchema).default([]),
  stylePresets: z.array(z.record(z.string(), z.unknown())).default([]),
  projectStyle: z.string().nullable().optional(),
  exports: z.array(z.object({ at: z.string(), files: z.array(z.string()), target: z.string().optional() })).default([]),
  exportSettings: z.object({ formats: z.array(z.string()), dpi: z.number(), widthPreset: z.string().optional() }).partial().default({}),
  audit: z.array(auditSchema).default([]),
  reportNotes: z.string().optional(),
});

export type ProjectFile = z.infer<typeof projectSchema>;
export type DatasetRecord = z.infer<typeof datasetSchema>;
export type AnalysisRecord = z.infer<typeof analysisSchema>;
export type GraphRecord = z.infer<typeof graphSchema>;
export type LayoutRecord = z.infer<typeof layoutSchema>;

export function emptyProject(name = 'Untitled project', appVersion?: string): ProjectFile {
  const now = new Date().toISOString();
  return projectSchema.parse({ format: PROJECT_FORMAT, schemaVersion: PROJECT_SCHEMA_VERSION, appVersion, name, createdAt: now, modifiedAt: now });
}

/** Upgrades older files; throws for files from a newer app version. */
export function migrate(raw: unknown): ProjectFile {
  if (!raw || typeof raw !== 'object') throw new Error('Not a project file.');
  const o = raw as Record<string, unknown>;
  if (o.format !== PROJECT_FORMAT) throw new Error('Not a Scientific Graph Studio project.');
  const v = Number(o.schemaVersion ?? 0);
  if (v > PROJECT_SCHEMA_VERSION) throw new Error(`This project was saved by a newer version (schema ${v}). Update Scientific Graph Studio.`);
  // v0 -> v1: no structural changes besides the explicit version number
  return projectSchema.parse({ ...o, schemaVersion: PROJECT_SCHEMA_VERSION });
}

export function serializeProject(p: ProjectFile): string {
  return JSON.stringify({ ...p, modifiedAt: new Date().toISOString() });
}

export function parseProject(text: string): ProjectFile {
  return migrate(JSON.parse(text));
}

export function newId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`;
}

export function fileStub(name: string, fallback: string): string {
  const s = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
  return s || fallback;
}
