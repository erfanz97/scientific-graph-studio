import { create } from 'zustand';
import { History, type Column, type ImportInfo, type Snapshot, type TransformStep } from '@sgs/data-engine';
import { emptyProject, newId, type DatasetRecord, type ProjectFile } from '@sgs/project-manager';
import type { Environment, ProjectOpened, RMethod, RResults } from '../electron/ipc/contract';
import type { RProgress, RReply } from '../electron/r-service/protocol';

export type Tab = 'Data grid' | 'Results' | 'Graph' | 'R code' | 'Layout' | 'Report' | 'Gallery';
export type Collection = 'datasets' | 'analyses' | 'graphs' | 'layouts';
type Selection = Partial<Record<Collection, string>>;
type DatasetSnapshot = Snapshot & { meta: DatasetRecord['meta'] };
type Drafts = Partial<Record<string, History<DatasetSnapshot>>>;

interface State {
  project: ProjectFile;
  path: string | null;
  dirty: boolean;
  tab: Tab;
  selected: Selection;
  histories: Drafts;
  environment?: Environment;
  activity?: RProgress;
  warning: string;
  error: string;
  setProject(opened: ProjectOpened, dirty?: boolean): void;
  change(recipe: (project: ProjectFile) => ProjectFile, action?: string, target?: string): void;
  select(collection: Collection, id: string, tab?: Tab): void;
  save(path: string): void;
}

const initial = emptyProject();
export const useStudio = create<State>((set) => ({
  project: initial, path: null, dirty: false, tab: 'Data grid', selected: {}, histories: {}, warning: '', error: '',
  setProject: ({ path, project }, dirty = false) => set({ project, path, dirty, selected: {}, histories: {}, tab: 'Data grid', warning: '', error: '' }),
  change: (recipe, action, target) => set((state) => {
    const current = recipe(state.project);
    if (current === state.project) return state;
    const at = new Date().toISOString();
    return { dirty: true, project: { ...current, modifiedAt: at,
      audit: action ? [...current.audit, { at, action, target }] : current.audit } };
  }),
  select: (collection, id, tab) => set((state) => ({ selected: { ...state.selected, [collection]: id }, tab: tab ?? state.tab })),
  save: (path) => set({ path, dirty: false }),
}));

export const collectionTabs: Record<Collection, Tab> = { datasets: 'Data grid', analyses: 'Results', graphs: 'Graph', layouts: 'Layout' };

export function active<T extends { id: string }>(items: readonly T[], id?: string): T | undefined {
  return items.find((item) => item.id === id) ?? items[0];
}

export function message(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': Error: /, '');
}

export function report(error: unknown): void {
  useStudio.setState({ error: message(error) });
}

export function asWarnings(value?: string[] | string | null): string[] {
  return typeof value === 'string' ? [value] : value ?? [];
}

export function addDataset(name: string, columns: Column[], info: ImportInfo, tableType = 'column'): DatasetRecord {
  const dataset: DatasetRecord = {
    id: newId('data'), name, tableType, original: columns, current: columns, import: info,
    meta: {}, steps: [], createdAt: new Date().toISOString(),
  };
  const studio = useStudio.getState();
  studio.change((project) => ({ ...project, datasets: [...project.datasets, dataset] }), 'Added dataset', dataset.id);
  studio.select('datasets', dataset.id, 'Data grid');
  return dataset;
}

function editedProject(project: ProjectFile, datasetId: string, current: Column[], steps: TransformStep[], meta?: DatasetRecord['meta']): ProjectFile {
  return {
    ...project,
    datasets: project.datasets.map((item) => item.id === datasetId ? { ...item, current, steps, meta: meta ?? item.meta } : item),
    analyses: project.analyses.map((item) => item.datasetId === datasetId ? { ...item, stale: true } : item),
  };
}

export function editDataset(dataset: DatasetRecord, columns: Column[], steps: TransformStep[], label: string, meta?: DatasetRecord['meta']) {
  const studio = useStudio.getState();
  if (studio.project.datasets.find((item) => item.id === dataset.id) !== dataset) {
    throw new Error('The dataset changed while this edit was running. Apply the edit to the current data.');
  }
  const history = studio.histories[dataset.id] ?? new History<DatasetSnapshot>();
  history.push({ columns: dataset.current, steps: dataset.steps, label, meta: dataset.meta });
  useStudio.setState({ histories: { ...studio.histories, [dataset.id]: history } });
  const at = new Date().toISOString();
  studio.change((project) => editedProject(project, dataset.id, columns, [...dataset.steps, ...steps.map((step) => ({ ...step, at }))], meta), label, dataset.id);
}

export function historyEdit(dataset: DatasetRecord, direction: 'undo' | 'redo') {
  const studio = useStudio.getState();
  const history = studio.histories[dataset.id];
  const next = history?.[direction]({ columns: dataset.current, steps: dataset.steps, label: direction, meta: dataset.meta });
  if (next) studio.change((project) => editedProject(project, dataset.id, next.columns, next.steps, next.meta), direction === 'undo' ? 'Undid edit' : 'Redid edit', dataset.id);
}

export async function run<M extends RMethod>(method: M, params: object, timeoutMs?: number): Promise<RReply<RResults[M]>> {
  const id = crypto.randomUUID();
  useStudio.setState({ error: '', warning: '', activity: { id, pct: 0, message: 'Running R' } });
  try {
    const reply = await window.sgs.call(method, params, { id, timeoutMs });
    if (reply.warnings.length) useStudio.setState({ warning: reply.warnings.join('\n') });
    return reply;
  } finally {
    if (useStudio.getState().activity?.id === id) useStudio.setState({ activity: undefined });
  }
}
