import { useCallback, useEffect, useState, type ReactNode } from 'react';
import * as Menu from '@radix-ui/react-menubar';
import { Activity, ArrowDownToLine, BookOpen, ChartNoAxesCombined, ChevronDown, ClipboardPaste, Code2, Database,
  FilePlus2, FileText, FlaskConical, FolderOpen, Grid2X2, LayoutGrid, Moon, Plus, Save, Settings2, Sun, Table2, X } from 'lucide-react';
import { ensureRowId, nRows, visibleColumns } from '@sgs/data-engine';
import { emptyProject, newId, type ProjectFile } from '@sgs/project-manager';
import type { ProjectOpened } from '../electron/ipc/contract';
import { AnalysisWizard, ResultsView } from './analysis';
import { Field, Modal } from './components';
import { DataView } from './data';
import { createGraph, ExportDialog, GraphInspector, GraphView, readSpec, sendSpec, useGraphRender } from './graph';
import { ImportDialog } from './import';
import { active, addDataset, collectionTabs, report, run, useStudio, type Collection, type Tab } from './state';
import { Transforms } from './transforms';
import { CodeView, exportRProject, GalleryView, LayoutView, newLayout, ReportView, selectGraphDataset, SetupDialog } from './workspaces';

const tabs = [
  { title: 'Data grid', icon: Table2 }, { title: 'Results', icon: FlaskConical }, { title: 'Graph', icon: ChartNoAxesCombined },
  { title: 'R code', icon: Code2 }, { title: 'Layout', icon: LayoutGrid }, { title: 'Report', icon: FileText }, { title: 'Gallery', icon: Grid2X2 },
] as const;
const collections = [
  { id: 'datasets', label: 'Datasets', addLabel: 'Import data', icon: Database }, { id: 'analyses', label: 'Analyses', addLabel: 'New analysis', icon: FlaskConical },
  { id: 'graphs', label: 'Graphs', addLabel: 'New graph', icon: ChartNoAxesCombined }, { id: 'layouts', label: 'Layouts', addLabel: 'New layout', icon: LayoutGrid },
] as const;

type ModalName = 'new' | 'import' | 'clipboard' | 'analysis' | 'rerun' | 'transforms' | 'setup' | 'export' | 'help' | 'manage';
type Theme = 'light' | 'dark' | 'system';
type MenuAction = { title: string; run: () => void; shortcut?: string; disabled?: boolean };

function AppMenu({ label, items }: { label: string; items: MenuAction[] }) {
  return <Menu.Menu><Menu.Trigger className="menu-trigger">{label}</Menu.Trigger><Menu.Portal><Menu.Content className="menu-content" align="start" sideOffset={4}>
    {items.map((item) => <Menu.Item className="menu-item" key={item.title} disabled={item.disabled} onSelect={item.run}>
      {item.title}{item.shortcut && <kbd>{item.shortcut}</kbd>}</Menu.Item>)}
  </Menu.Content></Menu.Portal></Menu.Menu>;
}

function FileMenuAction({ run, children, primary = false }: { run: () => void; children: ReactNode; primary?: boolean }) {
  return <button className={primary ? 'primary' : undefined} onClick={run}>{children}</button>;
}

const tableTypes = ['Column data', 'Grouped data', 'XY data', 'Paired data', 'Repeated measures', 'Longitudinal data', 'Survival data',
  'Dose–response data', 'Contingency tables', 'Correlation data', 'Multiple-variable data', 'qPCR data', 'Pharmacokinetic data', 'Diagnostic accuracy', 'Summary statistics'];
const templates: Record<string, [string, 'numeric' | 'text', string][]> = {
  'Column data': [['Value', 'numeric', 'value']],
  'Grouped data': [['Group', 'text', 'group'], ['Value', 'numeric', 'value']],
  'XY data': [['X', 'numeric', 'x'], ['Y', 'numeric', 'y']],
  'Paired data': [['Subject', 'text', 'subject'], ['Condition', 'text', 'time'], ['Value', 'numeric', 'value']],
  'Repeated measures': [['Subject', 'text', 'subject'], ['Visit', 'text', 'time'], ['Value', 'numeric', 'value']],
  'Longitudinal data': [['Subject', 'text', 'subject'], ['Group', 'text', 'group'], ['Time', 'numeric', 'time'], ['Value', 'numeric', 'value']],
  'Survival data': [['Time', 'numeric', 'time'], ['Event', 'numeric', 'event'], ['Group', 'text', 'group']],
  'Dose–response data': [['Dose', 'numeric', 'x'], ['Response', 'numeric', 'value'], ['Group', 'text', 'group']],
  'qPCR data': [['Sample', 'text', 'biological_replicate'], ['Gene', 'text', 'none'], ['Group', 'text', 'group'], ['Ct', 'numeric', 'value']],
};

function NewProject({ close }: { close: () => void }) {
  const [name, setName] = useState('');
  const [design, setDesign] = useState('Empty project');
  return <Modal title="New project" close={close}><form onSubmit={(event) => {
    event.preventDefault();
    const studio = useStudio.getState();
    studio.setProject({ path: null, project: emptyProject(name.trim() || 'Untitled project') }, true);
    if (design !== 'Empty project') {
      const fields = templates[design] ?? [['Variable 1', 'numeric', 'none'], ['Variable 2', 'numeric', 'none']];
      const dataset = addDataset(design, ensureRowId(fields.map(([name, type]) => ({ name, type, values: [] }))), { source: 'blank' }, design);
      studio.change((project) => ({ ...project, datasets: project.datasets.map((item) => item.id === dataset.id ? {
        ...item, meta: Object.fromEntries(fields.map(([name, , role]) => [name, { role }])),
      } : item) }));
    }
    close();
  }}><Field title="Project name"><input autoFocus value={name} onChange={(event) => setName(event.target.value)} placeholder="Untitled project" /></Field>
    <Field title="Initial data table"><select value={design} onChange={(event) => setDesign(event.target.value)}><option>Empty project</option>
      {tableTypes.map((type) => <option key={type}>{type}</option>)}</select></Field>
    <footer><button type="button" onClick={close}>Cancel</button><button type="submit" className="primary">Create project</button></footer>
  </form></Modal>;
}

function Navigator({ project, selected, pick, add, manage }: {
  project: ProjectFile; selected: Partial<Record<Collection, string>>;
  pick: (collection: Collection, id: string) => void; add: (collection: Collection) => void; manage: (collection: Collection, id: string) => void;
}) {
  return <aside className="navigator"><div className="navigator-heading"><h2>Project</h2><button className="icon-btn" title="Import data" aria-label="Import data into project" onClick={() => add('datasets')}><Plus size={17} /></button></div>
    <div className="project-name"><BookOpen size={16} /><span title={project.name}>{project.name}</span></div>
    <div className="tree">{collections.map(({ id, label, addLabel, icon: Icon }) => <details key={id} open>
      <summary><ChevronDown size={13} /><Icon size={15} /><span>{label}</span><small>{project[id].length}</small></summary>
      <ul>{project[id].map((item) => <li key={item.id}>
        <button className={'tree-item' + (item.id === (selected[id] ?? project[id][0]?.id) ? ' selected' : '')} onClick={() => pick(id, item.id)} title={item.name}>{item.name}</button>
        <button className="tree-options" aria-label={'Manage ' + item.name} onClick={() => manage(id, item.id)}>···</button>
      </li>)}<li><button className="tree-add" onClick={() => add(id)}><Plus size={13} />{addLabel}</button></li></ul>
    </details>)}</div>
  </aside>;
}

function Manage({ collection, id, close }: { collection: Collection; id: string; close: () => void }) {
  const item = useStudio((state) => state.project[collection].find((entry) => entry.id === id));
  const [name, setName] = useState(item?.name ?? '');
  const [confirm, setConfirm] = useState(false);
  if (!item) return null;
  const studio = useStudio.getState();
  function rename() {
    studio.change((project) => ({ ...project, [collection]: project[collection].map((entry) => entry.id === id ? { ...entry, name: name.trim() } : entry) }), 'Renamed project item', id);
    close();
  }
  function duplicate() {
    const next = newId(collection.slice(0, -1));
    studio.change((project) => ({ ...project, [collection]: [...project[collection], { ...item, id: next, name: item!.name + ' copy' }] }), 'Duplicated project item', next);
    studio.select(collection, next, collectionTabs[collection]);
    close();
  }
  function remove() {
    studio.change((project) => {
      const graphIds = new Set(collection === 'datasets' ? project.graphs.filter((graph) => graph.datasetId === id).map((graph) => graph.id) : collection === 'graphs' ? [id] : []);
      const analysisIds = new Set(collection === 'datasets' ? project.analyses.filter((analysis) => analysis.datasetId === id).map((analysis) => analysis.id) : collection === 'analyses' ? [id] : []);
      return {
        ...project,
        datasets: project.datasets.filter((dataset) => collection !== 'datasets' || dataset.id !== id),
        analyses: project.analyses.filter((analysis) => !analysisIds.has(analysis.id)),
        graphs: project.graphs.filter((graph) => !graphIds.has(graph.id)).map((graph) => {
          const spec = readSpec(graph);
          return spec.annotation.analysisId && analysisIds.has(spec.annotation.analysisId)
            ? { ...graph, spec: { ...spec, annotation: { ...spec.annotation, analysisId: null, mode: 'none' } } } : graph;
        }),
        layouts: project.layouts.filter((layout) => collection !== 'layouts' || layout.id !== id)
          .map((layout) => ({ ...layout, panels: layout.panels.filter((panel) => !graphIds.has(panel)) })),
      };
    }, 'Deleted project item', id);
    close();
  }
  return <Modal title={confirm ? 'Delete ' + item.name : 'Manage ' + item.name} close={close}>
    {confirm ? <><p className="muted">{collection === 'datasets' ? 'The dataset and its analyses and graphs will be removed from the current project.' : 'The selected item will be removed from the current project.'}</p>
      <footer><button onClick={() => setConfirm(false)}>Back</button><button className="danger" onClick={remove}>Delete item</button></footer></>
      : <form onSubmit={(event) => { event.preventDefault(); if (name.trim()) rename(); }}><Field title="Name"><input required value={name} onChange={(event) => setName(event.target.value)} /></Field>
        <footer><button type="button" onClick={() => setConfirm(true)}>Delete</button><button type="button" onClick={duplicate}>Duplicate</button><button type="submit" className="primary">Rename</button></footer></form>}
  </Modal>;
}

export function App() {
  const studio = useStudio();
  const { project, selected, tab, environment, activity, warning, error, dirty } = studio;
  const [modal, setModal] = useState<ModalName>();
  const [theme, setTheme] = useState<Theme>('system');
  const [recent, setRecent] = useState<string[]>([]);
  const [recovery, setRecovery] = useState<ProjectFile | null>(null);
  const [pending, setPending] = useState<{ run: () => void }>();
  const [manage, setManage] = useState<{ collection: Collection; id: string }>();
  const [codeSource, setCodeSource] = useState<'graph' | 'analysis' | 'steps'>('graph');
  const [stepsCode, setStepsCode] = useState<{ id: string; code: string }>();
  const [workerState, setWorkerState] = useState('Checking R…');

  const dataset = active(project.datasets, selected.datasets);
  const graph = active(project.graphs, selected.graphs);
  const analysis = active(project.analyses, selected.analyses);
  const layout = active(project.layouts, selected.layouts);
  const graphData = selectGraphDataset(project, graph);
  const analysisData = project.datasets.find((item) => item.id === analysis?.datasetId);
  const ready = Boolean(environment?.ggfigs.loaded && !environment.missing_required.length);
  const preview = useGraphRender(project, graph, graphData, ready && (tab === 'Graph' || (tab === 'R code' && codeSource === 'graph')));
  const close = () => setModal(undefined);
  const toTab = (next: Tab) => useStudio.setState({ tab: next });
  const switchProject = useCallback((action: () => void) => {
    if (useStudio.getState().dirty) setPending({ run: action });
    else action();
  }, []);

  useEffect(() => {
    const stop = [
      window.sgs.onProgress((progress) => { if (useStudio.getState().activity?.id === progress.id) useStudio.setState({ activity: progress }); }),
      window.sgs.onWorker((state) => setWorkerState(state === 'starting' ? 'Starting R…' : state === 'ready' ? 'R ready' : 'R idle')),
      window.sgs.onProject((opened) => switchProject(() => useStudio.getState().setProject(opened))),
    ];
    let current = true;
    void window.sgs.ready().catch(report);
    void window.sgs.theme().then((value) => { if (current) setTheme(value); }, report);
    void window.sgs.recent().then((files) => { if (current) setRecent(files); }, report);
    void window.sgs.recovery().then((saved) => { if (current) setRecovery(saved); }, report);
    void window.sgs.call('env_status', {}).then(({ result }) => {
      if (!current) return;
      useStudio.setState({ environment: result });
      if (!result.ggfigs.loaded || result.missing_required.length) setModal('setup');
    }, () => { if (current) { setWorkerState('R setup required'); setModal('setup'); } });
    return () => { current = false; stop.forEach((unsubscribe) => unsubscribe()); };
  }, [switchProject]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  useEffect(() => {
    const timer = setTimeout(() => { void window.sgs.autosave(dirty ? project : null).catch(report); }, 200);
    const leave = (event: BeforeUnloadEvent) => { if (dirty) event.preventDefault(); };
    window.addEventListener('beforeunload', leave);
    return () => { clearTimeout(timer); window.removeEventListener('beforeunload', leave); };
  }, [dirty, project]);
  useEffect(() => {
    if (tab !== 'R code' || codeSource !== 'steps' || !dataset?.steps.length) return;
    let live = true;
    void window.sgs.call('step_code', { steps: dataset.steps }).then(({ result }) => {
      if (live) setStepsCode({ id: dataset.id, code: result.code.join('\n') });
    }, (failure) => { if (live) report(failure); });
    return () => { live = false; };
  }, [tab, codeSource, dataset]);

  const save = useCallback(async (saveAs = false) => {
    const current = useStudio.getState();
    const path = !saveAs && current.path ? current.path : await window.sgs.saveFile('project', current.project.name);
    if (!path) return false;
    await window.sgs.projectSave(path, current.project);
    if (useStudio.getState().project === current.project) useStudio.getState().save(path);
    else useStudio.setState({ path });
    setRecent(await window.sgs.recent());
    return true;
  }, []);
  const open = useCallback((kind: 'project' | 'projectZip' = 'project', recentPath?: string) => {
    switchProject(() => void (async () => {
      const path = recentPath ?? await window.sgs.openFile(kind);
      if (!path) return;
      const opened = await window.sgs.projectOpen(path);
      useStudio.getState().setProject(opened, kind === 'projectZip');
      setRecent(await window.sgs.recent());
    })().catch(report));
  }, [switchProject]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      if (event.key.toLowerCase() === 's') { event.preventDefault(); void save(event.shiftKey).catch(report); }
      if (event.key.toLowerCase() === 'o') { event.preventDefault(); open(); }
      if (event.key.toLowerCase() === 'n') { event.preventDefault(); switchProject(() => setModal('new')); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, save, switchProject]);

  const add = (collection: Collection) => {
    if (collection === 'datasets') setModal('import');
    else if (collection === 'layouts') newLayout();
    else if (!dataset) setModal('import');
    else if (collection === 'analyses') setModal('analysis');
    else createGraph(dataset);
  };
  const themeChange = (next: Theme) => void window.sgs.theme(next).then(setTheme, report);
  const toCode = (source: typeof codeSource) => { setCodeSource(source); toTab('R code'); };
  const openAction = () => open();
  const saveAction = () => void save().catch(report);
  const showError = error || warning;
  const activeDataset = tab === 'Graph' ? graphData : tab === 'Results' ? analysisData : dataset;
  const currentCode = codeSource === 'graph' ? preview.result?.code ?? '' : codeSource === 'analysis' ? analysis?.code ?? '' : stepsCode?.id === dataset?.id ? stepsCode?.code ?? '' : '';
  const tabContent: Record<Tab, () => ReactNode> = {
    'Data grid': () => <DataView dataset={dataset} onImport={() => setModal('import')} onTransform={() => setModal('transforms')} />,
    Results: () => <ResultsView analysis={analysis} create={() => add('analyses')} rerun={() => setModal('rerun')} />,
    Graph: () => <GraphView graph={graph} preview={preview} onNew={() => add('graphs')} onExport={() => setModal('export')} onCode={() => toCode('graph')} />,
    'R code': () => <CodeView project={project} code={currentCode} name={(codeSource === 'graph' ? graph?.name : codeSource === 'analysis' ? analysis?.name : dataset?.name) ?? 'Generated R script'}
      data={(codeSource === 'graph' ? graphData : codeSource === 'analysis' ? analysisData : dataset)?.current} source={codeSource} onSource={setCodeSource} />,
    Layout: () => <LayoutView key={layout?.id ?? 'new'} layout={layout} project={project} />,
    Report: () => <ReportView project={project} />,
    Gallery: () => <GalleryView dataset={dataset} />,
  };

  return <div className="app-shell">
    <header className="app-header"><div className="branding"><span className="brand-icon"><Activity size={21} strokeWidth={2.2} /></span><span>Scientific Graph Studio</span></div>
      <div className="header-actions">
        <button className="icon-btn" aria-label="Open project" title="Open project" onClick={openAction}><FolderOpen size={17} /></button>
        <button className="icon-btn" aria-label="Save project" title="Save project" onClick={saveAction}><Save size={16} /></button>
        <span className="header-rule" />
        <button className="icon-btn" aria-label="Toggle color theme" title="Toggle color theme" onClick={() => themeChange(theme === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? <Sun size={17} /> : <Moon size={16} />}</button>
      </div>
    </header>
    <div className="menu-bar">
      <Menu.Root className="menu-list">
        <AppMenu label="File" items={[
          { title: 'New project', shortcut: 'Ctrl+N', run: () => switchProject(() => setModal('new')) },
          { title: 'Open project', shortcut: 'Ctrl+O', run: openAction },
          { title: 'Save project', shortcut: 'Ctrl+S', run: saveAction },
          { title: 'Save as', shortcut: 'Ctrl+Shift+S', run: () => void save(true).catch(report) },
          { title: 'Import portable project', run: () => open('projectZip') },
          { title: 'Export portable project', run: () => void (async () => {
            const path = await window.sgs.saveFile('projectZip', project.name);
            if (path) await window.sgs.projectZip(path, project);
          })().catch(report) },
          ...recent.slice(0, 6).map((path) => ({ title: 'Open recent · ' + (path.split(/[/\\]/).at(-1) ?? path), run: () => open('project', path) })),
        ]} />
        <AppMenu label="Edit" items={[{ title: 'Import clipboard data', run: () => setModal('clipboard') }]} />
        <AppMenu label="Data" items={[{ title: 'Import data', run: () => setModal('import') }, { title: 'Transform working data', run: () => setModal('transforms'), disabled: !dataset }]} />
        <AppMenu label="Analyze" items={[{ title: 'New analysis', run: () => add('analyses') }, { title: 'Edit and rerun', run: () => setModal('rerun'), disabled: !analysisData }]} />
        <AppMenu label="Graph" items={[{ title: 'New graph', run: () => add('graphs') }, { title: 'Graph gallery', run: () => toTab('Gallery') }]} />
        <AppMenu label="Format" items={[{ title: 'Graph properties', run: () => toTab('Graph'), disabled: !graph }]} />
        <AppMenu label="Layout" items={[{ title: 'New figure layout', run: newLayout }]} />
        <AppMenu label="Export" items={[
          { title: 'Publication figure', run: () => setModal('export'), disabled: !graphData },
          { title: 'Generated R code', run: () => toCode('graph') },
          { title: 'Reproducible R project', run: () => void exportRProject(project).catch(report), disabled: !project.datasets.length },
          { title: 'Analysis report', run: () => toTab('Report') },
        ]} />
        <AppMenu label="Tools" items={[{ title: 'R code workspace', run: () => toTab('R code') }, { title: 'R environment', run: () => setModal('setup') }]} />
        <AppMenu label="Settings" items={[{ title: 'Light appearance', run: () => themeChange('light') }, { title: 'Dark appearance', run: () => themeChange('dark') },
          { title: 'Follow system', run: () => themeChange('system') }]} />
        <AppMenu label="Help" items={[{ title: 'Using Scientific Graph Studio', run: () => setModal('help') }]} />
      </Menu.Root>
      <button className="quiet engine-indicator" onClick={() => setModal('setup')}><span className={'status-dot' + (ready ? ' active' : '')} />{ready ? 'R connected' : workerState}</button>
    </div>
    <div className="desktop">
      <Navigator project={project} selected={selected} pick={(collection, id) => studio.select(collection, id, collectionTabs[collection])} add={add}
        manage={(collection, id) => { setManage({ collection, id }); setModal('manage'); }} />
      <main className="workbench">
        <nav className="workspace-tabs" aria-label="Workspaces">{tabs.map(({ title, icon: Icon }) =>
          <button key={title} aria-current={tab === title ? 'page' : undefined} className={tab === title ? 'active-tab' : ''} onClick={() => toTab(title)}><Icon size={15} />{title}</button>)}</nav>
        {showError && <div className={error ? 'notice error' : 'notice'} role={error ? 'alert' : 'status'}><span>{showError}</span>
          <button className="icon-btn" aria-label="Dismiss message" onClick={() => useStudio.setState({ error: '', warning: '' })}><X size={15} /></button></div>}
        {tab === 'Data grid' && !dataset ? <div className="start-view">
          <div className="start-symbol"><Table2 size={30} strokeWidth={1.6} /></div>
          <h1>Import your research data</h1>
          <p>Open a workbook or paste observations to start your project.</p>
          <div className="start-actions">
            <FileMenuAction run={() => setModal('import')} primary><ArrowDownToLine size={17} /> Import data</FileMenuAction>
            <FileMenuAction run={() => setModal('clipboard')}><ClipboardPaste size={16} /> Paste data</FileMenuAction>
            <FileMenuAction run={() => switchProject(() => setModal('new'))}><FilePlus2 size={16} /> New project</FileMenuAction>
          </div>
          {recent.length > 0 && <div className="start-recent"><h2>Recent projects</h2>{recent.slice(0, 4).map((path) => <button key={path} onClick={() => open('project', path)}><FolderOpen size={15} />{path.split(/[/\\]/).at(-1)}</button>)}</div>}
        </div> : tabContent[tab]()}
      </main>
      {tab === 'Graph' && graph && graphData ? <GraphInspector key={graph.id} graph={graph} dataset={graphData} project={project} />
        : <aside className="inspector context-inspector" aria-label="Project details"><h2>{tab === 'Data grid' ? 'Dataset details' : 'Project details'}</h2>
          {activeDataset ? <section><dl><dt>Table</dt><dd>{activeDataset.name}</dd><dt>Rows</dt><dd>{nRows(activeDataset.current)}</dd><dt>Columns</dt><dd>{visibleColumns(activeDataset.current).length}</dd>
            <dt>Edits</dt><dd>{activeDataset.steps.length}</dd>{activeDataset.import.sheet && <><dt>Worksheet</dt><dd>{activeDataset.import.sheet}</dd></>}</dl>
            {tab === 'Data grid' && <><h3>Column roles</h3><ul className="column-list">{visibleColumns(activeDataset.current).map((col) => <li key={col.name}>
              <span>{col.name}</span><small>{activeDataset.meta[col.name]?.role?.replaceAll('_', ' ') ?? col.type}</small></li>)}</ul></>}</section>
            : <section><p className="muted">Dataset dimensions, assigned roles, and transformation counts appear after you import a table.</p></section>}
        </aside>}
    </div>
    <footer className="status-bar">
      <button className="quiet" onClick={() => setModal('setup')}><Settings2 size={13} />{environment ? 'R ' + environment.r_version : 'R environment'}</button>
      {environment && <span>ggplot2 {environment.ggplot2_version ?? '—'} · gg-figs {environment.ggfigs.commit?.slice(0, 7) ?? '—'} · {preview.result?.font ?? environment.font_in_use ?? 'Font pending'}</span>}
      <span className="status-spacer" />
      {activity && <span className="active-status"><progress max={100} value={activity.pct} /><span>{activity.message}</span><button onClick={() => {
        void window.sgs.cancel(activity.id).then(() => useStudio.setState({ activity: undefined }), report);
      }}>Cancel</button></span>}
      {activeDataset && <span>{nRows(activeDataset.current)} × {visibleColumns(activeDataset.current).length}</span>}
      {warning && <span>{warning.split('\n').length} messages</span>}
      <span>{dirty ? 'Unsaved changes' : project.name}</span>
    </footer>
    {modal === 'new' && <NewProject close={close} />}
    {modal === 'import' && <ImportDialog close={close} />}
    {modal === 'clipboard' && <ImportDialog close={close} clipboard />}
    {modal === 'analysis' && dataset && <AnalysisWizard dataset={dataset} close={close} />}
    {modal === 'rerun' && analysisData && analysis && <AnalysisWizard dataset={analysisData} existing={analysis} close={close} />}
    {modal === 'transforms' && dataset && <Transforms dataset={dataset} close={close} />}
    {modal === 'setup' && <SetupDialog environment={environment} close={close} />}
    {modal === 'manage' && manage && <Manage {...manage} close={close} />}
    {modal === 'help' && <Modal title="Using Scientific Graph Studio" close={close}>
      <ol className="help-steps"><li>Import a worksheet, text file, SPSS dataset, or R data object.</li><li>Open a column heading to assign its scientific role and units.</li>
        <li>Create an analysis using the experimental design, then inspect the results and assumptions.</li><li>Create a graph and choose the mapped columns. Link compatible results in Annotations.</li>
        <li>Export the figure and the R project, then save the Scientific Graph Studio project.</li></ol><footer><button onClick={close}>Close</button></footer>
    </Modal>}
    {modal === 'export' && graph && graphData && <ExportDialog name={graph.name} initial={{ width: readSpec(graph).style.width_mm, height: readSpec(graph).style.height_mm }}
      close={close} perform={async (params) => {
        const { result } = await run('export_figure', { ...params, data: { columns: graphData.current }, spec: sendSpec(project, graph) });
        studio.change((current) => ({ ...current, graphs: current.graphs.map((item) => item.id === graph.id ? {
          ...item, export: { width_mm: params.width_mm, height_mm: params.height_mm, dpi: params.dpi, formats: params.formats },
        } : item), exports: [...current.exports, { at: new Date().toISOString(), files: Object.values(result.files), target: graph.id }] }), 'Exported publication figure', graph.id);
        return result;
      }} />}
    {!modal && recovery && <Modal title="Recover autosaved project" description={recovery.name} close={() => setRecovery(null)}><footer>
      <button onClick={() => setRecovery(null)}>Dismiss</button><button className="primary" onClick={() => {
        const opened: ProjectOpened = { path: null, project: recovery };
        switchProject(() => studio.setProject(opened, true)); setRecovery(null);
      }}>Recover</button></footer></Modal>}
    {pending && <Modal title="Save project changes?" close={() => setPending(undefined)}><p className="muted">Save {project.name} before switching projects.</p><footer>
      <button onClick={() => setPending(undefined)}>Cancel</button>
      <button onClick={() => { setPending(undefined); pending.run(); }}>Discard changes</button>
      <button className="primary" onClick={() => void save().then((saved) => { if (saved) { setPending(undefined); pending.run(); } }, report)}>Save and continue</button>
    </footer></Modal>}
  </div>;
}
