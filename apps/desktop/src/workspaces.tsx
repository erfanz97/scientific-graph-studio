import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, BookOpen, ClipboardCopy, CodeXml, Download, FileCode2, LayoutGrid, Play, Plus, ScanLine } from 'lucide-react';
import Prism from 'prismjs';
import 'prismjs/components/prism-r';
import { fileStub, newId, type GraphRecord, type LayoutRecord, type ProjectFile } from '@sgs/project-manager';
import type { Row, SgsResult } from '@sgs/statistics-schema';
import type { Column } from '@sgs/data-engine';
import type { Environment, FigureExport, Rendered, SetupProgress } from '../electron/ipc/contract';
import { resultSections } from './analysis';
import { Empty, Field, Figure, Modal, Warnings } from './components';
import { createGraph, ExportDialog, readSpec, sendSpec } from './graph';
import { message, report, run, useStudio } from './state';

function stub(name: string, id: string) {
  return fileStub(name, 'item').slice(0, 40) + '_' + fileStub(id, 'id').slice(-14);
}

export async function exportRProject(project: ProjectFile) {
  const dir = await window.sgs.openFolder();
  if (!dir) return;
  const datasets = project.datasets.map((item) => ({
    id: item.id, name: item.name, original: { columns: item.original }, steps: item.steps, file_stub: stub(item.name, item.id),
  }));
  const analyses = project.analyses.map((item) => ({ id: item.id, name: item.name, dataset_id: item.datasetId, spec: item.spec, file_stub: stub(item.name, item.id) }));
  if (project.analyses.some((item) => item.stale)) throw new Error('Rerun stale analyses before exporting the reproducible project.');
  const graphs = project.graphs.map((item) => ({ id: item.id, name: item.name, dataset_id: item.datasetId,
    spec: sendSpec(project, item), export: item.export, file_stub: stub(item.name, item.id) }));
  const { result } = await run('export_rproject', { project: { name: project.name, datasets, analyses, graphs }, dir, include_ggfigs: false });
  useStudio.setState({ warning: 'R project saved to ' + result.dir });
}

export function CodeView({ code, name, project, data, onSource, source }: {
  code: string; name: string; project: ProjectFile; data?: Column[];
  source: 'graph' | 'analysis' | 'steps'; onSource: (source: 'graph' | 'analysis' | 'steps') => void;
}) {
  const [advanced, setAdvanced] = useState(false);
  const [editor, setEditor] = useState('');
  const [output, setOutput] = useState<{ output: string; warnings: string[]; image?: Rendered['image'] }>();
  const highlighted = useMemo(() => Prism.highlight(code, Prism.languages.r, 'r'), [code]);
  return <div className="view scroll-view"><div className="view-heading"><div><h1>R code</h1><p>{name}</p></div>
    <div className="toolbar"><button onClick={() => void navigator.clipboard.writeText(code).catch(report)} disabled={!code}><ClipboardCopy size={15} /> Copy</button>
      <button onClick={() => void (async () => {
        const path = await window.sgs.saveFile('r', fileStub(name, 'analysis'));
        if (path) await window.sgs.writeText(path, 'r', code);
      })().catch(report)} disabled={!code}><Download size={15} /> Script</button>
      <button className="primary" onClick={() => void exportRProject(project).catch(report)} disabled={!project.datasets.length}>Export R project</button>
    </div></div>
    <Field title="Code source"><select value={source} onChange={(event) => onSource(event.target.value as typeof source)}>
      <option value="graph">Selected graph</option><option value="analysis">Selected analysis</option><option value="steps">Dataset transformations</option>
    </select></Field>
    {code ? <pre className="r-code"><code dangerouslySetInnerHTML={{ __html: highlighted }} /></pre>
      : <Empty icon={<FileCode2 size={26} />} title="No generated code yet"><p>Select a graph, analysis, or transformed dataset.</p></Empty>}
    <details className="advanced"><summary>Advanced R editor</summary>
      {!advanced ? <button onClick={() => void window.sgs.trustCode().then((allowed) => { if (allowed) { setAdvanced(true); setEditor(code); } }, report)}>Enable custom R code</button>
        : <><Field title="Custom R code"><textarea value={editor} rows={10} className="code-input" onChange={(event) => setEditor(event.target.value)} /></Field>
          <button onClick={() => void run('run_code', { code: editor, ...(data ? { data: { columns: data } } : {}) }).then(({ result }) => setOutput(result), report)} disabled={!editor.trim()}><Play size={14} /> Run R code</button>
          {output && <><pre className="r-code">{output.output}</pre><Warnings items={output.warnings} />{output.image && <Figure image={output.image} alt="Custom R output" />}</>}
        </>}
    </details>
  </div>;
}

export function newLayout() {
  const studio = useStudio.getState();
  const id = newId('layout');
  const layout: LayoutRecord = { id, name: 'Figure layout', panels: [], ncol: 2, tags: 'A', collectLegends: true, widthMm: 180, heightMm: 120 };
  studio.change((project) => ({ ...project, layouts: [...project.layouts, layout] }), 'Created layout', id);
  studio.select('layouts', id, 'Layout');
}

function layoutParams(layout: LayoutRecord, project: ProjectFile) {
  const panels = layout.panels.map((id) => {
    const graph = project.graphs.find((item) => item.id === id);
    const dataset = project.datasets.find((item) => item.id === graph?.datasetId);
    if (!graph || !dataset) throw new Error('A panel is missing its graph or dataset.');
    return { data: { columns: dataset.current }, spec: sendSpec(project, graph), dataset_id: dataset.id };
  });
  return { panels, ncol: layout.ncol, tags: layout.tags, custom_tags: layout.customTags, collect_legends: layout.collectLegends,
    width_mm: layout.widthMm, height_mm: layout.heightMm };
}

export function LayoutView({ layout, project }: { layout?: LayoutRecord; project: ProjectFile }) {
  const [add, setAdd] = useState('');
  const [preview, setPreview] = useState<{ key: string; value: Rendered }>();
  const [exporting, setExporting] = useState(false);
  const [drag, setDrag] = useState<number>();
  if (!layout) return <Empty icon={<LayoutGrid size={27} />} title="Arrange figure panels"><p>Combine graphs into a single publication figure.</p><button className="primary" onClick={newLayout}>New layout</button></Empty>;
  const patch = (change: Partial<LayoutRecord>) => useStudio.getState().change((current) => ({ ...current, layouts: current.layouts.map((item) => item.id === layout.id ? { ...item, ...change } : item) }));
  const layoutKey = JSON.stringify([layout, project.modifiedAt]);
  const move = (from: number, to: number) => {
    const next = layout.panels.slice();
    next.splice(to, 0, next.splice(from, 1)[0]);
    patch({ panels: next });
  };
  return <div className="view scroll-view">
    <div className="view-heading"><div><h1>{layout.name}</h1><p>{layout.panels.length} panels · {layout.ncol} per row</p></div>
      <div className="toolbar"><button disabled={!layout.panels.length} onClick={() => void (async () => {
        const { result } = await run('layout', layoutParams(layout, project));
        if ('image' in result) setPreview({ key: layoutKey, value: result });
      })().catch(report)}><ScanLine size={15} /> Render layout</button>
      <button className="primary" disabled={!layout.panels.length} onClick={() => setExporting(true)}><Download size={15} /> Export</button></div>
    </div>
    <div className="layout-controls">
      <Field title="Add graph"><select value={add} onChange={(event) => setAdd(event.target.value)}><option value="">Select a graph</option>
        {project.graphs.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field>
      <button aria-label="Add panel" disabled={!add || layout.panels.length >= 36} onClick={() => { patch({ panels: [...layout.panels, add] }); setAdd(''); }}><Plus size={16} /></button>
      <Field title="Columns"><input type="number" min={1} max={12} value={layout.ncol} onChange={(event) => { if (event.target.valueAsNumber > 0) patch({ ncol: Math.min(12, event.target.valueAsNumber) }); }} /></Field>
      <Field title="Panel tags"><select value={layout.customTags ? 'custom' : layout.tags} onChange={(event) => patch(event.target.value === 'custom' ? { customTags: [] } : { tags: event.target.value, customTags: undefined })}>
        <option value="A">A, B, C</option><option value="a">a, b, c</option><option value="1">1, 2, 3</option><option value="fa">الف، ب، ج</option><option value="none">None</option><option value="custom">Custom</option>
      </select></Field>
      <label className="check"><input type="checkbox" checked={layout.collectLegends} onChange={(event) => patch({ collectLegends: event.target.checked })} />Collect legends</label>
    </div>
    {layout.customTags && <Field title="Custom tags, one per line"><textarea rows={2} defaultValue={layout.customTags.join('\n')} onBlur={(event) => patch({ customTags: event.target.value.split('\n') })} /></Field>}
    <ol className="layout-panels">{layout.panels.map((id, index) => {
      const graph = project.graphs.find((item) => item.id === id);
      return <li key={id + index} draggable onDragStart={() => setDrag(index)} onDragOver={(event) => event.preventDefault()} onDrop={() => { if (drag !== undefined) move(drag, index); setDrag(undefined); }}>
        <span>{graph?.name ?? 'Missing graph'}</span><button aria-label="Move panel up" disabled={!index} onClick={() => move(index, index - 1)}><ArrowUp size={14} /></button>
        <button aria-label="Move panel down" disabled={index === layout.panels.length - 1} onClick={() => move(index, index + 1)}><ArrowDown size={14} /></button>
        <button onClick={() => patch({ panels: layout.panels.filter((_, n) => n !== index) })}>Remove</button>
      </li>;
    })}</ol>
    {preview?.key === layoutKey && <><div className="plot-area layout-preview"><Figure image={preview.value.image} alt={layout.name} /></div><Warnings items={preview.value.warnings} /></>}
    {exporting && <ExportDialog name={layout.name} initial={{ width: layout.widthMm, height: layout.heightMm }} close={() => setExporting(false)}
      perform={async ({ width_mm, height_mm, ...target }) => {
        const { result } = await run('layout', { ...layoutParams(layout, project), width_mm, height_mm, export: target });
        const exported = result as FigureExport;
        const studio = useStudio.getState();
        studio.change((current) => ({ ...current, exports: [...current.exports,
          { at: new Date().toISOString(), files: Object.values(exported.files), target: layout.id }] }), 'Exported layout', layout.id);
        return exported;
      }} />}
  </div>;
}

function columnsFor(rows: Row[]): Column[] {
  return [...new Set(rows.flatMap((row) => Object.keys(row)))].map((name) => {
    const values = rows.map((row) => row[name] ?? null);
    const observed = values.filter((value) => value !== null);
    if (observed.length && observed.every((value) => typeof value === 'number')) return { name, type: 'numeric', values };
    if (observed.length && observed.every((value) => typeof value === 'boolean')) return { name, type: 'logical', values };
    return { name, type: 'text', values: values.map((value) => value === null ? null : String(value)) };
  });
}

export function ReportView({ project }: { project: ProjectFile }) {
  const [format, setFormat] = useState<'xlsx' | 'docx'>('xlsx');
  const [destination, setDestination] = useState('');
  const [busy, setBusy] = useState(false);
  const current = project.analyses.filter((item) => !item.stale && item.result);
  const sectionRows: [string, Row[]][] = [
    ['Datasets', project.datasets.map((item) => ({ name: item.name, rows: item.current[0]?.values.length ?? 0,
      missing_cells: item.current.filter((col) => col.name !== '.row_id').reduce((n, col) => n + col.values.filter((value) => value === null).length, 0),
      transformations: item.steps.length }))],
    ['Transformation history', project.datasets.flatMap((item) => item.steps.map((step) => ({ dataset: item.name, operation: step.op, arguments: JSON.stringify(step.args), timestamp: step.at ?? '' })))],
    ['Figure manifest', project.graphs.map((graph) => ({ name: graph.name, chart: readSpec(graph).chart,
      caption: readSpec(graph).style.caption ?? '', files: project.exports.filter((item) => item.target === graph.id).flatMap((item) => item.files).join('\n') }))],
    ...current.flatMap((analysis): [string, Row[]][] => {
      const result = analysis.result as SgsResult;
      return [[analysis.name + ' · Methods', [{ test: result.test, methods: result.methods, warnings: result.warnings?.join('\n') ?? '' }]],
        ...resultSections(result).map(([title, rows]): [string, Row[]] => [analysis.name + ' · ' + title, rows])];
    }),
  ];
  const environment = useStudio((state) => state.environment);
  if (environment) sectionRows.push(['R environment', [{ R: environment.r_version, ggplot2: environment.ggplot2_version, 'gg-figs': environment.ggfigs.commit ?? null }]]);
  const sections = sectionRows.filter(([, rows]) => rows.length);
  async function write() {
    setBusy(true);
    try {
      const path = await window.sgs.saveFile(format, project.name + ' report');
      if (!path) return;
      const params = format === 'xlsx'
        ? { format, path, sheets: Object.fromEntries(sections.map(([title, rows], index) => [
          String(index + 1) + ' ' + title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 26), { columns: columnsFor(rows) },
        ])) }
        : { format, path, title: project.name, blocks: [
          ...(project.reportNotes ? [{ type: 'paragraph', text: project.reportNotes }] : []),
          ...sections.flatMap(([title, rows]) => {
            const names = [...new Set(rows.flatMap((row) => Object.keys(row)))];
            return [{ type: 'heading', text: title }, { type: 'table', rows: rows.map((row) => Object.fromEntries(names.map((name) => [name, row[name] ?? null]))) }];
          }),
        ] };
      const { result } = await run('write_report', params);
      setDestination(result.path);
    } catch (failure) { report(failure); }
    finally { setBusy(false); }
  }
  return <div className="view scroll-view"><div className="view-heading"><div><h1>Analysis report</h1><p>{current.length} completed analyses · {project.datasets.length} datasets</p></div>
    <button className="primary" disabled={busy || !project.datasets.length} onClick={() => void write()}><Download size={15} /> {busy ? 'Writing…' : 'Export report'}</button></div>
    <Field title="Report format"><select value={format} onChange={(event) => setFormat(event.target.value as typeof format)}><option value="xlsx">Excel workbook</option><option value="docx">Word document</option></select></Field>
    <Field title="Report notes"><textarea rows={5} value={project.reportNotes ?? ''} onChange={(event) => {
      const reportNotes = event.target.value;
      useStudio.getState().change((current) => ({ ...current, reportNotes }));
    }} /></Field>
    {project.analyses.some((item) => item.stale) && <Warnings items="Rerun stale analyses to include them in the report." />}
    <h2>Sections</h2><ul className="report-sections">{sections.map(([title], index) => <li key={index}><BookOpen size={15} />{title}</li>)}</ul>
    {destination && <p className="muted preserve">Saved to {destination}</p>}
  </div>;
}

export function GalleryView({ dataset }: { dataset?: ProjectFile['datasets'][number] }) {
  type Item = { index: number; label: string; category: string; chart: string };
  const [items, setItems] = useState<Item[]>([]);
  const [item, setItem] = useState<Item>();
  const [preview, setPreview] = useState<Rendered>();
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    void window.sgs.call('gallery_list', {}).then(({ result }) => { if (current) { setItems(result.items); setItem(result.items[0]); } },
      (failure) => { if (current) setError(message(failure)); });
    return () => { current = false; };
  }, []);
  useEffect(() => {
    if (!item) return;
    let current = true;
    const id = crypto.randomUUID();
    setPreview(undefined); setError('');
    void window.sgs.call('gallery_render', { index: item.index, dpi: 120 }, { id }).then(({ result }) => { if (current) setPreview(result); },
      (failure) => { if (current) setError(message(failure)); });
    return () => { current = false; void window.sgs.cancel(id).catch(() => {}); };
  }, [item]);
  return <div className="view graph-view"><div className="view-heading"><div><h1>Graph gallery</h1><p>R previews use demonstration data.</p></div>
    <button className="primary" disabled={!dataset || !item} onClick={() => { if (dataset && item) createGraph(dataset, item.chart as Parameters<typeof createGraph>[1]); }}>Use this chart</button></div>
    <Field title="Chart example"><select value={item?.index ?? ''} onChange={(event) => setItem(items.find((entry) => entry.index === Number(event.target.value)))}>
      {items.map((entry) => <option key={entry.index} value={entry.index}>{entry.category} · {entry.label}</option>)}</select></Field>
    <div className="plot-area">{preview ? <Figure image={preview.image} alt={item?.label ?? 'Gallery figure'} />
      : <Empty icon={<CodeXml size={26} />} title={error ? 'Preview unavailable' : 'Loading R preview…'}><p>{error}</p></Empty>}</div><Warnings items={preview?.warnings} />
  </div>;
}

const bootstrapPackages = ['jsonlite', 'ggplot2', 'dplyr', 'tidyr', 'readr', 'readxl', 'patchwork', 'ragg', 'scales', 'systemfonts', 'svglite', 'multcompView',
  'effectsize', 'emmeans', 'car', 'lme4', 'lmerTest', 'survival', 'pROC', 'png', 'tiff', 'openxlsx'];

export function SetupDialog({ environment, close }: { environment?: Environment; close: () => void }) {
  const [progress, setProgress] = useState<SetupProgress>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [rscript, setRscript] = useState<string>();
  const [smoke, setSmoke] = useState(false);
  const [installOptional, setOptional] = useState(true);
  useEffect(() => window.sgs.onSetup(setProgress), []);

  async function configure() {
    setBusy(true); setError(''); setSmoke(false);
    try {
      const required = environment?.missing_required ?? bootstrapPackages;
      const optional = installOptional ? environment?.packages.filter((item) => !item.required && !item.version && !['gghalves', 'testthat'].includes(item.name)).map((item) => item.name)
        ?? ['haven', 'rstatix', 'ggbeeswarm', 'ggdist', 'ggridges', 'ggrepel', 'ggsignif', 'ggpubr', 'drc', 'nlme', 'broom', 'broom.mixed', 'survminer', 'officer', 'renv'] : [];
      const next = await window.sgs.setup([...required, ...optional], !environment?.ggfigs.loaded, rscript);
      useStudio.setState({ environment: next });
      if (next.missing_required.length || !next.ggfigs.loaded) throw new Error(next.ggfigs.error || 'Some required R packages are missing.');
      await window.sgs.call('analysis', { data: { columns: [{ name: 'value', type: 'numeric', values: [1, 2, 3, 4] }] },
        spec: { fn: 'sgs_descriptives', args: { value: 'value' } } });
      await window.sgs.call('gallery_render', { index: 1 });
      setSmoke(true);
    } catch (failure) { setError(message(failure)); }
    finally { setBusy(false); }
  }
  return <Modal title="R environment" close={close}><div className="environment">
    <dl><dt>R</dt><dd>{environment?.r_version ?? 'Pending detection'}</dd><dt>ggplot2</dt><dd>{environment?.ggplot2_version ?? 'Unavailable'}</dd>
      <dt>gg-figs</dt><dd>{environment?.ggfigs.loaded ? environment.ggfigs.commit ?? 'Loaded' : 'Setup needed'}</dd>
      <dt>Figure font</dt><dd>{environment?.font_in_use ?? 'Pending detection'}</dd></dl>
    {environment?.packages.length ? <details><summary>Package and font details</summary><ul className="environment-packages">
      {environment.packages.map((item) => <li key={item.name}>{item.name} · {item.version ?? (item.required ? 'Required' : 'Optional')}</li>)}
      {environment.fonts.map((font) => <li key={font.family}>{font.family} · {font.installed ? 'Installed' : 'Unavailable'}</li>)}</ul></details> : null}
    <p className="muted">Install R on Windows if needed, then select its Rscript executable or check the detected installation.</p>
    <button disabled={busy} onClick={() => void window.sgs.openFile('rscript').then((path) => { if (path) setRscript(path); }, (failure) => setError(message(failure)))}>Browse for Rscript</button>
    {rscript && <p className="muted preserve">{rscript}</p>}
    <label className="check"><input type="checkbox" checked={installOptional} onChange={(event) => setOptional(event.target.checked)} />Install optional packages for additional charts and reports</label>
    {progress && busy && <p role="status">{progress.stage === 'package' ? 'Installing ' + progress.name + ' (' + progress.i + '/' + progress.n + ')' : progress.stage === 'download' ? 'Downloading pinned gg-figs…' : 'Verifying R setup…'}</p>}
    {error && <p className="error">{error}</p>}
    {smoke && <p className="success">R completed a test analysis and rendered a test figure.</p>}
    <footer><button onClick={close}>Close</button><button className="primary" disabled={busy} onClick={() => void configure()}>{busy ? 'Setting up…' : 'Check and configure R'}</button></footer>
  </div></Modal>;
}

export function selectGraphDataset(project: ProjectFile, graph?: GraphRecord) {
  return project.datasets.find((item) => item.id === graph?.datasetId);
}
