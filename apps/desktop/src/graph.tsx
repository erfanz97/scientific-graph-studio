import { useEffect, useMemo, useState } from 'react';
import { ChartNoAxesCombined, Download, FileCode2 } from 'lucide-react';
import { CHARTS, DEFAULT_ANNOTATION, DEFAULT_STYLE, PALETTES, POINT_SHAPES, STYLE_PRESETS, WIDTH_PRESETS, chartDef, newGraphSpec, presetFromJson, presetToJson,
  validateGraph, type Annotation, type ChartId, type GraphSpec, type ManualAnnotation, type MappingKey, type Style, type StylePreset } from '@sgs/graph-config';
import { levelsOf, visibleColumns } from '@sgs/data-engine';
import { fileStub, newId, type DatasetRecord, type GraphRecord, type ProjectFile } from '@sgs/project-manager';
import type { SgsResult } from '@sgs/statistics-schema';
import type { Rendered, FigureExport } from '../electron/ipc/contract';
import { Empty, Field, Figure, Modal, Warnings } from './components';
import { asWarnings, message, report, useStudio } from './state';
import { suggestCharts } from './suggestions';

function autoMapping(dataset: DatasetRecord, chart: ChartId): GraphSpec['mapping'] {
  const roles: Record<MappingKey, string[]> = {
    x: chartDef(chart).category === 'Paired' ? ['time', 'group'] : chartDef(chart).category === 'Longitudinal' ? ['time'] : ['group', 'x', 'time'],
    y: ['value', 'y'], subject: ['subject'], colour: ['group'], event: ['event'], y2: [], label: [], size: [],
  };
  return Object.fromEntries(chartDef(chart).mappings.flatMap((mapping) => {
    const column = visibleColumns(dataset.current).find((col) => roles[mapping.key].includes(dataset.meta[col.name]?.role ?? '') && (!mapping.numeric || col.type === 'numeric'));
    return column ? [[mapping.key, column.name]] : [];
  }));
}

export function createGraph(dataset: DatasetRecord, chart: ChartId = 'violin_box_points', mapping?: GraphSpec['mapping']) {
  const spec = { ...newGraphSpec(chart, chartDef(chart).label), mapping: mapping ?? autoMapping(dataset, chart) };
  if (mapping && chart === 'scatter') spec.style.fit = 'none';
  const graph: GraphRecord = { id: newId('graph'), name: spec.name, datasetId: dataset.id, spec: { ...spec } };
  const studio = useStudio.getState();
  studio.change((project) => ({ ...project, graphs: [...project.graphs, graph] }), 'Created graph', graph.id);
  studio.select('graphs', graph.id, 'Graph');
}

export function GraphSuggestions({ dataset, close }: { dataset: DatasetRecord; close: () => void }) {
  const suggestions = useMemo(() => suggestCharts(dataset), [dataset]);
  const [chart, setChart] = useState<ChartId>('histogram');
  return <Modal title="Suggested graphs" close={close}>
    <div className="suggestions">
      {suggestions.map((item) => <button key={item.chart} className="suggestion" onClick={() => {
        createGraph(dataset, item.chart, item.mapping); close();
      }}><span><strong>{chartDef(item.chart).label}</strong><small>{item.why}</small></span></button>)}
      {!suggestions.length && <p className="muted">Enter a numeric column or mark a column as Group to get suggestions.</p>}
    </div>
    <details className="guidance"><summary>Choose a chart manually</summary>
      <Field title="Chart type"><select value={chart} onChange={(event) => setChart(event.target.value as ChartId)}>
        {CHARTS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select></Field>
      <button onClick={() => { createGraph(dataset, chart, suggestions.find((item) => item.chart === chart)?.mapping); close(); }}>Create graph</button>
    </details>
  </Modal>;
}

export function readSpec(graph: GraphRecord): GraphSpec {
  const saved = graph.spec as unknown as Partial<GraphSpec>;
  return { ...newGraphSpec('violin_box_points', graph.name), ...saved,
    name: graph.name, style: { ...DEFAULT_STYLE, ...saved.style }, annotation: { ...DEFAULT_ANNOTATION, ...saved.annotation } };
}

function eligible(project: ProjectFile, graph: GraphRecord) {
  const spec = readSpec(graph);
  return project.analyses.filter((analysis) => {
    const result = analysis.result as SgsResult | undefined;
    return analysis.datasetId === graph.datasetId && !analysis.stale && Boolean(result?.pairwise?.length)
      && (!result?.group_col || result.group_col === spec.mapping.x) && (!result?.value_col || result.value_col === spec.mapping.y);
  });
}

export function sendSpec(project: ProjectFile, graph: GraphRecord) {
  const spec = readSpec(graph);
  const { analysis_code: _oldCode, ...annotation } = spec.annotation;
  if (annotation.mode === 'none') return { ...spec, annotation };
  const analysis = eligible(project, graph).find((item) => item.id === annotation.analysisId);
  if (!analysis) throw new Error('Select a current analysis that compares the plotted groups and outcome.');
  return { ...spec, annotation: { ...annotation, analysisSpec: analysis.spec } };
}

export function graphProblems(graph: GraphRecord, dataset: DatasetRecord) {
  return validateGraph(readSpec(graph), Object.fromEntries(dataset.current.map((col) => [col.name, col.type])));
}

export function useGraphRender(project: ProjectFile, graph: GraphRecord | undefined, dataset: DatasetRecord | undefined, enabled: boolean) {
  const analysisRecords = project.analyses;
  const [state, setState] = useState<{ result?: Rendered; error?: string; busy?: boolean }>({});
  const input = useMemo(() => {
    if (!graph || !dataset || !enabled) return;
    const problems = graphProblems(graph, dataset);
    if (problems.length) return { error: problems.join('\n') };
    try { return { params: { data: { columns: dataset.current }, spec: sendSpec({ analyses: analysisRecords } as ProjectFile, graph), dpi: 144, format: 'png' } }; }
    catch (error) { return { error: message(error) }; }
  }, [analysisRecords, graph, dataset, enabled]);
  useEffect(() => {
    setState({});
    if (!input) return;
    if (input.error) { setState({ error: input.error }); return; }
    const id = crypto.randomUUID();
    let live = true;
    let sent = false;
    const timer = window.setTimeout(() => {
      if (!input.params) return;
      sent = true;
      setState({ busy: true });
      void window.sgs.call('render', input.params, { id }).then(({ result, warnings }) => {
        if (live) setState({ result: { ...result, warnings: [...new Set([...asWarnings(result.warnings), ...warnings])] } });
      }, (error) => { if (live) setState({ error: message(error) }); });
    }, 350);
    return () => { live = false; clearTimeout(timer); if (sent) void window.sgs.cancel(id).catch(() => {}); };
  }, [input]);
  return state;
}

export function GraphView({ graph, preview, onNew, onExport, onCode, onSetup }: { graph?: GraphRecord; preview: ReturnType<typeof useGraphRender>; onNew: () => void; onExport: () => void; onCode: () => void; onSetup?: () => void }) {
  if (!graph) return <Empty icon={<ChartNoAxesCombined size={27} />} title="Graph your data"><button className="primary" onClick={onNew}>Suggest graphs</button></Empty>;
  return <div className="view graph-view">
    <div className="view-heading"><div><h1>{graph.name}</h1><p>{chartDef(readSpec(graph).chart).category}{preview.result?.font ? ' · ' + preview.result.font : ''}</p></div>
      <div className="toolbar"><button onClick={onNew}>Suggest graphs</button><button onClick={onCode}><FileCode2 size={15} /> R code</button><button className="primary" onClick={onExport} disabled={!preview.result}><Download size={15} /> Export</button></div>
    </div>
    <div className="plot-area">{preview.result ? <Figure image={preview.result.image} alt={graph.name} />
      : <Empty icon={<ChartNoAxesCombined size={28} />} title={preview.busy ? 'Rendering in R…' : 'Figure preview'}>
        {preview.error && <p className="preserve">{preview.error}</p>}
        {onSetup && <button className="primary" onClick={onSetup}>Set up R to render</button>}
      </Empty>}</div>
    <Warnings items={preview.result?.warnings} />
  </div>;
}

const styleGroups: Record<string, (keyof Style)[]> = {
  'Figure and labels': ['title', 'subtitle', 'caption', 'width_mm', 'height_mm', 'background', 'font_family', 'base_size', 'title_face', 'panel_spacing', 'plot_margin'],
  'Axes and facets': ['x_title', 'y_title', 'x_min', 'x_max', 'y_min', 'y_max', 'x_breaks_by', 'y_breaks_by', 'log_x', 'log_y', 'scientific_y',
    'axis_linewidth', 'tick_direction', 'x_label_angle', 'flip', 'facet', 'facet_scales', 'grid', 'grid_colour', 'border'],
  'Points and distributions': ['show_points', 'point_size', 'point_alpha', 'point_shape', 'point_stroke', 'jitter', 'violin_alpha', 'violin_trim',
    'violin_scale', 'violin_adjust', 'violin_width', 'box_width', 'box_linewidth', 'box_alpha', 'box_notch', 'box_outliers', 'bins'],
  'Lines and summaries': ['error', 'error_width', 'error_linewidth', 'bar_alpha', 'bar_width', 'line_width', 'line_type', 'ribbon', 'ribbon_alpha',
    'show_trajectories', 'trajectory_alpha', 'fit', 'fit_se', 'prediction_interval', 'show_equation', 'risk_table', 'conf_int'],
  'Legend and outlines': ['legend_position', 'legend_title', 'legend_ncol', 'outline'],
};
const labels: Partial<Record<keyof Style, string>> = { width_mm: 'Width (mm)', height_mm: 'Height (mm)', base_size: 'Base font size (pt)', error: 'Error summary',
  log_x: 'Log X axis', log_y: 'Log Y axis', y_breaks_by: 'Y tick interval', x_breaks_by: 'X tick interval', plot_margin: 'Margins (pt, comma-separated)' };
const styleChoices: Partial<Record<keyof Style, string[]>> = {
  grid: ['none', 'x', 'y', 'xy'], legend_position: ['auto', 'none', 'top', 'bottom', 'right', 'left'], outline: ['group', 'black'],
  violin_scale: ['width', 'area', 'count'], error: ['sd', 'se', 'ci95'], line_type: ['solid', 'dashed', 'dotted', 'dotdash', 'longdash', 'twodash'],
  fit: ['none', 'lm', 'loess'], tick_direction: ['out', 'in'], facet_scales: ['fixed', 'free_x', 'free_y', 'free'], title_face: ['plain', 'bold', 'italic', 'bold.italic'],
};
const optionalNumeric = new Set(['legend_ncol', 'x_min', 'x_max', 'y_min', 'y_max', 'x_breaks_by', 'y_breaks_by', 'axis_linewidth', 'panel_spacing']);

function StyleControl({ prop, style, columns, change }: { prop: keyof Style; style: Style; columns: string[]; change: (style: Style) => void }) {
  const label = labels[prop] ?? prop.replaceAll('_', ' ').replace(/^./, (first) => first.toUpperCase());
  const value = style[prop];
  const set = (next: unknown) => change({ ...style, [prop]: next });
  if (typeof DEFAULT_STYLE[prop] === 'boolean' || prop === 'show_equation') return <label className="check"><input type="checkbox" checked={Boolean(value)} onChange={(event) => set(event.target.checked)} />{label}</label>;
  const options = prop === 'facet' ? ['', ...columns] : styleChoices[prop];
  if (options) return <Field title={label}><select value={String(value ?? '')} onChange={(event) => set(event.target.value || null)}>
    {options.map((item) => <option key={item} value={item}>{item || 'None'}</option>)}</select></Field>;
  if (prop === 'point_shape') return <Field title={label}><select value={style.point_shape} onChange={(event) => set(Number(event.target.value))}>
    {POINT_SHAPES.map((shape) => <option key={shape.value} value={shape.value}>{shape.label}</option>)}</select></Field>;
  const numeric = typeof DEFAULT_STYLE[prop] === 'number' || optionalNumeric.has(prop);
  return <Field title={label}><input key={String(value ?? '')} type={numeric ? 'number' : 'text'} defaultValue={String(value ?? '')} step="any"
    onBlur={(event) => {
      const raw = event.target.value.trim();
      if (raw === String(value ?? '')) return;
      if (prop === 'plot_margin') { set(raw ? raw.split(',').map(Number) : null); return; }
      set(numeric ? raw ? Number(raw) : DEFAULT_STYLE[prop] ?? null : raw || DEFAULT_STYLE[prop] || null);
    }} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} /></Field>;
}

export function GraphInspector({ graph, dataset, project }: { graph: GraphRecord; dataset: DatasetRecord; project: ProjectFile }) {
  const spec = readSpec(graph);
  const def = chartDef(spec.chart);
  const columns = visibleColumns(dataset.current);
  const currentPresets = [...STYLE_PRESETS, ...project.stylePresets.map((item) => item as unknown as StylePreset)];
  const analyses = eligible(project, graph);
  const selectedAnalysis = analyses.find((item) => item.id === spec.annotation.analysisId);
  const patch = (change: Partial<GraphSpec>) => useStudio.getState().change((current) => ({ ...current, graphs: current.graphs.map((item) =>
    item.id === graph.id ? { ...item, spec: { ...readSpec(item), ...change } } : item) }));
  const setAnnotation = (change: Partial<Annotation>) => patch({ annotation: { ...spec.annotation, ...change } });
  const [presetId, setPresetId] = useState('');
  const [mapOrder, setMapOrder] = useState(false);
  const [manual, setManual] = useState(false);
  const [presetName, setPresetName] = useState('');
  const [savePreset, setSavePreset] = useState(false);
  const groupName = spec.mapping.colour || spec.mapping.x || '';
  const groups = levelsOf(dataset.current, groupName);
  const palette = PALETTES.find((item) => item.id === spec.style.palette) ?? PALETTES[0];

  return <aside className="inspector" aria-label="Graph properties">
    <h2>Graph properties</h2>
    <section>
      <Field title="Chart type"><select value={spec.chart} onChange={(event) => {
        const chart = event.target.value as ChartId;
        const valid = chartDef(chart).mappings.map((mapping) => mapping.key);
        const preserved = Object.fromEntries(Object.entries(spec.mapping).filter(([key]) => valid.includes(key as MappingKey)));
        patch({ chart, mapping: { ...autoMapping(dataset, chart), ...preserved }, levels: {}, annotation: DEFAULT_ANNOTATION });
      }}>{CHARTS.map((chart) => <option key={chart.id} value={chart.id}>{chart.label}</option>)}</select></Field>
      {def.mappings.map((mapping) => <Field title={mapping.label + (mapping.required ? ' *' : '')} key={mapping.key}>
        <select value={spec.mapping[mapping.key] ?? ''} onChange={(event) => patch({ mapping: { ...spec.mapping, [mapping.key]: event.target.value || undefined }, levels: {} })}>
          <option value="">Select column</option>{columns.filter((col) => !mapping.numeric || col.type === 'numeric').map((col) => <option key={col.name}>{col.name}</option>)}
        </select></Field>)}
      {def.needsVariables && <Field title="Numeric variables"><select multiple value={spec.variables ?? []} onChange={(event) => patch({ variables: Array.from(event.target.selectedOptions, (item) => item.value) })}>
        {columns.filter((col) => col.type === 'numeric').map((col) => <option key={col.name}>{col.name}</option>)}</select></Field>}
      {spec.chart === 'km' && <Field title="Event value"><input value={spec.event_value ?? '1'} onChange={(event) => patch({ event_value: event.target.value })} /></Field>}
      {spec.mapping.x && <button className="quiet" onClick={() => setMapOrder(!mapOrder)}>Level order</button>}
      {mapOrder && (['x', 'colour'] as const).filter((key) => spec.mapping[key]).map((key) => <Field key={key} title={key === 'x' ? 'X levels, one per line' : 'Color levels, one per line'}>
        <textarea key={spec.mapping[key]} rows={3} defaultValue={(spec.levels?.[key] ?? levelsOf(dataset.current, spec.mapping[key]!)).join('\n')}
          onBlur={(event) => {
            const values = event.target.value.split('\n').filter(Boolean);
            const available = levelsOf(dataset.current, spec.mapping[key]!);
            if (values.length !== available.length || new Set(values).size !== values.length || values.some((value) => !available.includes(value))) {
              report(new Error('Level order must include each observed level exactly once.'));
              return;
            }
            patch({ levels: { ...spec.levels, [key]: values } });
          }} /></Field>)}
    </section>
    <details open><summary>Publication style</summary>
      <Field title="Style preset"><select value={presetId} onChange={(event) => {
        const preset = currentPresets.find((item) => item.id === event.target.value);
        setPresetId(event.target.value);
        if (preset) patch({ style: { ...spec.style, ...preset.style } });
      }}><option value="">Custom</option>{currentPresets.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></Field>
      <div className="toolbar small-controls"><button onClick={() => setSavePreset(true)}>Save preset</button>
        <button onClick={() => void (async () => {
          const path = await window.sgs.openFile('preset');
          if (!path) return;
          const preset = presetFromJson(await window.sgs.readPreset(path));
          useStudio.getState().change((current) => ({ ...current, stylePresets: [...current.stylePresets.filter((item) => item.id !== preset.id), { ...preset }] }), 'Imported style preset');
          setPresetId(preset.id); patch({ style: { ...spec.style, ...preset.style } });
        })().catch(report)}>Import</button>
        <button onClick={() => void (async () => {
          const preset = currentPresets.find((item) => item.id === presetId) ?? { id: newId('preset'), label: graph.name, style: spec.style };
          const path = await window.sgs.saveFile('preset', fileStub(preset.label, 'style'));
          if (path) await window.sgs.writeText(path, 'preset', presetToJson(preset));
        })().catch(report)}>Export</button>
      </div>
      <Field title="Palette"><select value={spec.style.palette} onChange={(event) => patch({ style: { ...spec.style, palette: event.target.value } })}>
        {PALETTES.map((item) => <option value={item.id} key={item.id}>{item.label}</option>)}</select></Field>
      <div className="palette" aria-label={palette.label}>{palette.colors.map((color) => <span key={color} style={{ backgroundColor: color }} />)}</div>
      <details className="inner-details"><summary>Group colors</summary>{groups.map((group, index) => <Field title={group} key={group}><input type="color"
        value={spec.style.colors?.[group] ?? palette.colors[index % palette.colors.length]}
        onChange={(event) => patch({ style: { ...spec.style, colors: { ...spec.style.colors, [group]: event.target.value } } })} /></Field>)}</details>
    </details>
    {Object.entries(styleGroups).map(([title, props]) => <details key={title}><summary>{title}</summary>{props.map((prop) => <StyleControl key={prop} prop={prop} style={spec.style} columns={columns.map((col) => col.name)} change={(style) => patch({ style })} />)}</details>)}
    <details><summary>Annotations</summary>
      {def.annotations && <>
        <Field title="Analysis link"><select value={spec.annotation.analysisId ?? ''} onChange={(event) => {
          const id = event.target.value;
          setAnnotation({ analysisId: id || null, mode: id ? 'brackets' : 'none' });
        }}><option value="">No analysis</option>{analyses.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field>
        {!analyses.length && <p className="muted">Run an analysis with pairwise comparisons for this graph’s mapped groups and outcome.</p>}
        {selectedAnalysis && <>
          <Field title="Display"><select value={spec.annotation.mode} onChange={(event) => setAnnotation({ mode: event.target.value as Annotation['mode'] })}><option>none</option><option>brackets</option><option>letters</option></select></Field>
          <Field title="Bracket label"><select value={spec.annotation.label} onChange={(event) => setAnnotation({ label: event.target.value as Annotation['label'] })}>
            <option value="p">Exact p</option><option value="p.adj">Adjusted p</option><option value="stars">Stars</option><option value="both">p and stars</option></select></Field>
          <Field title="Comparison against"><select value={spec.annotation.vs ?? ''} onChange={(event) => setAnnotation({ vs: event.target.value || null })}>
            <option value="">All comparisons</option>{levelsOf(dataset.current, spec.mapping.x ?? '').map((level) => <option key={level}>{level}</option>)}</select></Field>
          {(['alpha', 'start', 'step', 'text_size', 'linewidth'] as const).map((key) => <Field key={key} title={key.replaceAll('_', ' ')}>
            <input type="number" step="any" key={spec.annotation[key]} defaultValue={spec.annotation[key]} onBlur={(event) => { if (event.target.value) setAnnotation({ [key]: Number(event.target.value) }); }} /></Field>)}
          <label className="check"><input type="checkbox" checked={spec.annotation.show_nonsignificant} onChange={(event) => setAnnotation({ show_nonsignificant: event.target.checked })} />Show nonsignificant comparisons</label>
          <label className="check"><input type="checkbox" checked={spec.annotation.require_omnibus} onChange={(event) => setAnnotation({ require_omnibus: event.target.checked })} />Require significant omnibus test</label>
        </>}
        <label className="check"><input type="checkbox" checked={Boolean(spec.show_n)} onChange={(event) => patch({ show_n: event.target.checked })} /> Show sample sizes</label>
      </>}
      <button onClick={() => setManual(true)}>Add manual annotation</button>
      {spec.manual_annotations.map((item, index) => <div className="toolbar annotation-row" key={index}><span>{item.label || item.type}</span>
        <button onClick={() => patch({ manual_annotations: spec.manual_annotations.filter((_, n) => n !== index) })}>Remove</button></div>)}
    </details>
    {manual && <ManualDialog close={() => setManual(false)} save={(item) => patch({ manual_annotations: [...spec.manual_annotations, item] })} />}
    {savePreset && <Modal title="Save style preset" close={() => setSavePreset(false)}><form onSubmit={(event) => {
      event.preventDefault();
      const preset = { id: newId('preset'), label: presetName.trim(), style: spec.style };
      useStudio.getState().change((current) => ({ ...current, stylePresets: [...current.stylePresets, preset] }), 'Saved style preset');
      setPresetId(preset.id); setSavePreset(false);
    }}><Field title="Preset name"><input required value={presetName} onChange={(event) => setPresetName(event.target.value)} /></Field>
      <footer><button className="primary" type="submit">Save preset</button></footer></form></Modal>}
  </aside>;
}

function ManualDialog({ close, save }: { close: () => void; save: (item: ManualAnnotation) => void }) {
  const [type, setType] = useState<ManualAnnotation['type']>('text');
  const [values, setValues] = useState<Record<string, string>>({});
  const keys = { text: ['x', 'y', 'label'], hline: ['value'], vline: ['value'], rect: ['xmin', 'xmax', 'ymin', 'ymax'], arrow: ['x', 'xend', 'y', 'yend'] }[type];
  return <Modal title="Manual annotation" close={close}><form onSubmit={(event) => {
    event.preventDefault();
    const args = Object.fromEntries(keys.map((key) => [key, key === 'label' || (type === 'text' && key === 'x' && !Number.isFinite(Number(values[key]))) ? values[key] : Number(values[key])]));
    save({ type, ...args }); close();
  }}><Field title="Annotation type"><select value={type} onChange={(event) => { setType(event.target.value as ManualAnnotation['type']); setValues({}); }}>
    <option value="text">Text</option><option value="hline">Horizontal reference</option><option value="vline">Vertical reference</option><option value="rect">Highlighted region</option><option value="arrow">Arrow</option>
  </select></Field>{keys.map((key) => <Field key={key} title={key}><input required value={values[key] ?? ''}
    type={key === 'label' || (key === 'x' && type === 'text') ? 'text' : 'number'} step="any" onChange={(event) => setValues({ ...values, [key]: event.target.value })} /></Field>)}
    <footer><button className="primary" type="submit">Add annotation</button></footer></form></Modal>;
}

type Exports = 'pdf' | 'tiff' | 'png' | 'svg' | 'jpeg' | 'eps';
export function ExportDialog({ name, initial, close, perform }: {
  name: string; initial: { width: number; height: number }; close: () => void;
  perform: (params: { width_mm: number; height_mm: number; dir: string; stem: string; formats: Exports[]; dpi: number }) => Promise<FigureExport>;
}) {
  const [width, setWidth] = useState(initial.width);
  const [height, setHeight] = useState(initial.height);
  const [dpi, setDpi] = useState(600);
  const [formats, setFormats] = useState<Exports[]>(['tiff', 'pdf', 'png']);
  const [stem, setStem] = useState(fileStub(name, 'figure'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<FigureExport>();
  async function submit() {
    setError(''); setBusy(true);
    try {
      const dir = await window.sgs.openFolder();
      if (dir) setResult(await perform({ dir, stem, formats, width_mm: width, height_mm: height, dpi }));
    } catch (failure) { setError(message(failure)); }
    finally { setBusy(false); }
  }
  return <Modal title="Export publication figure" close={close}><form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
    <Field title="File name"><input required value={stem} onChange={(event) => setStem(event.target.value)} /></Field>
    <Field title="Width preset"><select defaultValue="" onChange={(event) => { if (event.target.value) setWidth(Number(event.target.value)); }}>
      <option value="">Custom</option>{WIDTH_PRESETS().map((preset) => <option key={preset.id} value={preset.mm}>{preset.label}</option>)}</select></Field>
    <div className="two-fields"><Field title="Width (mm)"><input required type="number" min={1} max={600} step="any" value={width} onChange={(event) => setWidth(Number(event.target.value))} /></Field>
      <Field title="Height (mm)"><input required type="number" min={1} max={600} step="any" value={height} onChange={(event) => setHeight(Number(event.target.value))} /></Field></div>
    <Field title="Raster resolution"><select value={dpi} onChange={(event) => setDpi(Number(event.target.value))}>{[300, 600, 900, 1200].map((item) => <option key={item} value={item}>{item} DPI</option>)}</select></Field>
    <div className="checkbox-grid">{(['tiff', 'pdf', 'png', 'svg', 'jpeg', 'eps'] as const).map((format) => <label key={format} className="check"><input type="checkbox"
      checked={formats.includes(format)} onChange={(event) => setFormats(event.target.checked ? [...formats, format] : formats.filter((item) => item !== format))} /> {format.toUpperCase()}{format === 'tiff' ? ' · LZW' : ''}</label>)}</div>
    {error && <p className="error">{error}</p>}
    {result && <><ul className="export-results">{result.verified.map((item) => <li key={item.path}>
      <strong>{item.format.toUpperCase()} · {item.valid ? 'Verified' : 'Check failed'}</strong>
      <span>{item.widthPx ? item.widthPx + ' × ' + item.heightPx + ' px' : ''} {item.dpi ? ' · ' + Math.round(item.dpi) + ' DPI' : ''} {item.fonts?.join(', ')}</span>
      <small title={item.path}>{item.path}</small>{item.issues.map((issue) => <small key={issue}>{issue}</small>)}
    </li>)}</ul><Warnings items={result.warnings} /></>}
    <footer><button type="button" onClick={close}>{result ? 'Done' : 'Cancel'}</button><button type="submit" className="primary" disabled={busy || !formats.length}>{busy ? 'Exporting…' : 'Choose folder and export'}</button></footer>
  </form></Modal>;
}
