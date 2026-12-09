import { useState } from 'react';
import { FlaskConical } from 'lucide-react';
import { ANALYSES, DESIGN_LABELS, analysesForDesign, designGuidance, type AnalysisDef, type Design, type FieldDef, type Row, type SgsResult } from '@sgs/statistics-schema';
import { levelsOf, visibleColumns } from '@sgs/data-engine';
import { newId, type AnalysisRecord, type DatasetRecord } from '@sgs/project-manager';
import { Empty, Field, Modal, ResultsTable, Warnings } from './components';
import { message, run, useStudio } from './state';

function defaults(def: AnalysisDef, dataset: DatasetRecord) {
  return Object.fromEntries(def.fields.flatMap((field) => {
    const columns = visibleColumns(dataset.current).filter((column) => field.role && dataset.meta[column.name]?.role === field.role &&
      (!field.numeric || column.type === 'numeric'));
    if (field.kind === 'column' && columns.length === 1) return [[field.arg, columns[0].name]];
    if (field.kind === 'columns' && columns.length) return [[field.arg, columns.map((column) => column.name)]];
    return field.default !== undefined ? [[field.arg, field.default]] : [];
  }));
}

function Inputs({ field, args, dataset, set }: { field: FieldDef; args: Record<string, unknown>; dataset: DatasetRecord; set: (value: unknown) => void }) {
  const value = args[field.arg];
  const multi = ['columns', 'levels'].includes(field.kind);
  const choices = field.kind === 'choice' ? field.choices ?? [] : field.kind === 'level' || field.kind === 'levels'
    ? levelsOf(dataset.current, String(args[field.levelOf ?? ''] ?? '')).map((label) => ({ value: label, label }))
    : visibleColumns(dataset.current).filter((col) => !field.numeric || col.type === 'numeric').map((col) => ({ value: col.name, label: col.name }));
  if (field.kind === 'boolean') return <label className="check"><input type="checkbox" checked={Boolean(value)} onChange={(event) => set(event.target.checked)} />{field.label}</label>;
  return <Field title={field.label + (field.required ? ' *' : '')}>
    {field.kind === 'number' || field.kind === 'text'
      ? <input required={field.required} type={field.kind} step={field.kind === 'number' ? 'any' : undefined} value={String(value ?? '')}
        onChange={(event) => set(event.target.value === '' ? undefined : field.kind === 'number' ? Number(event.target.value) : event.target.value)} />
      : multi
        ? <select multiple size={Math.min(5, Math.max(2, choices.length))} required={field.required} value={Array.isArray(value) ? value : []}
          onChange={(event) => set(Array.from(event.target.selectedOptions, (option) => option.value))}>{choices.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select>
        : <select required={field.required} value={String(value ?? '')} onChange={(event) => set(event.target.value || undefined)}>
          <option value="">Select…</option>{choices.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select>}
  </Field>;
}

export function AnalysisWizard({ dataset, close, existing }: { dataset: DatasetRecord; close: () => void; existing?: AnalysisRecord }) {
  const initialDesign = (existing?.design ?? 'descriptive') as Design;
  const [design, setDesign] = useState(initialDesign);
  const [def, setDef] = useState(() => ANALYSES.find((item) => item.id === existing?.defId) ?? analysesForDesign(initialDesign)[0]);
  const [args, setArgs] = useState<Record<string, unknown>>(() => existing?.spec.args ?? defaults(def, dataset));
  const [name, setName] = useState(existing?.name ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const group = String(args.group ?? '');
  const values = dataset.current.find((col) => col.name === group)?.values ?? [];
  const levels = levelsOf(dataset.current, group);
  const guidance = designGuidance(design, {
    hasSubject: Boolean(args.subject || args.sample), nGroups: levels.length, nTimepoints: levelsOf(dataset.current, String(args.time ?? args.within ?? '')).length,
    minPerGroup: levels.length ? Math.min(...levels.map((level) => values.filter((value) => String(value) === level).length)) : 0,
  });

  function selectDef(next: AnalysisDef) { setDef(next); setArgs(defaults(next, dataset)); }

  async function submit() {
    setBusy(true);
    setError('');
    try {
      const spec = { fn: def.fn, args: Object.fromEntries(Object.entries(args).filter(([, value]) => value !== undefined && (!Array.isArray(value) || value.length))) };
      const { result, warnings } = await run('analysis', { data: { columns: dataset.current }, spec });
      const studio = useStudio.getState();
      if (studio.project.datasets.find((item) => item.id === dataset.id)?.current !== dataset.current) {
        throw new Error('The dataset changed during analysis. Run the analysis on the current data.');
      }
      const record: AnalysisRecord = { id: existing?.id ?? newId('analysis'), name: name.trim() || def.label, datasetId: dataset.id, defId: def.id,
        design, spec, result: { ...result, warnings: [...new Set([...(result.warnings ?? []), ...warnings])] }, code: result.code,
        ranAt: new Date().toISOString(), stale: false };
      studio.change((project) => ({ ...project, analyses: existing ? project.analyses.map((item) => item.id === record.id ? record : item) : [...project.analyses, record] }),
        'Ran ' + def.label, record.id);
      studio.select('analyses', record.id, 'Results');
      close();
    } catch (failure) { setError(message(failure)); }
    finally { setBusy(false); }
  }
  return <Modal title={existing ? 'Edit and rerun analysis' : 'New statistical analysis'} close={close}><form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
    <Field title="Experimental design"><select value={design} onChange={(event) => {
      const next = event.target.value as Design;
      setDesign(next); selectDef(analysesForDesign(next)[0]);
    }}>{Object.entries(DESIGN_LABELS).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></Field>
    <Field title="Analysis"><select value={def.id} onChange={(event) => selectDef(ANALYSES.find((item) => item.id === event.target.value)!)}>
      {analysesForDesign(design).map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></Field>
    <p className="muted">{def.description}</p>
    <div className="two-fields">{def.fields.map((field) => <Inputs key={def.id + field.arg} field={field} args={args} dataset={dataset}
      set={(value) => setArgs((current) => ({ ...current, [field.arg]: value }))} />)}</div>
    <Field title="Analysis name"><input value={name} onChange={(event) => setName(event.target.value)} placeholder={def.label} /></Field>
    <details className="guidance"><summary>Design guidance</summary><ul>{guidance.map((line) => <li key={line}>{line}</li>)}</ul></details>
    {error && <p className="error">{error}</p>}
    <footer><button type="button" onClick={close}>Cancel</button><button type="submit" className="primary" disabled={busy}>{busy ? 'Running…' : 'Run analysis'}</button></footer>
  </form></Modal>;
}

export function resultSections(result: SgsResult): [string, Row[]][] {
  const sections: [string, Row[] | null | undefined][] = [
    ['Sample sizes', result.n], ['Estimates and confidence intervals', result.estimates], ['Statistical tests', result.tests],
    ['Post-hoc comparisons', result.pairwise], ['Effect sizes', result.effect_sizes], ['Assumption diagnostics', result.assumptions],
    ...Object.entries(result.tables ?? {}),
  ];
  return sections.filter((item): item is [string, Row[]] => Array.isArray(item[1]) && item[1].length > 0);
}

export function ResultsView({ analysis, create, rerun }: { analysis?: AnalysisRecord; create: () => void; rerun: () => void }) {
  const result = analysis?.result as SgsResult | undefined;
  if (!analysis || !result) return <Empty icon={<FlaskConical size={26} />} title="Run an analysis"><p>Choose the experimental design and the variables to analyze.</p><button className="primary" onClick={create}>New analysis</button></Empty>;
  return <div className="view scroll-view"><div className="view-heading"><div><h1>{analysis.name}</h1><p>{result.test} · {result.design}</p></div><button onClick={rerun}>Edit and rerun</button></div>
    {analysis.stale && <Warnings items="The working dataset changed after this analysis ran. Rerun it before using the results or linked annotations." />}
    <Warnings items={result.warnings} />
    <section className="result-section"><h2>Methods</h2><p>{result.methods}</p>{result.notes?.map((note) => <p className="muted" key={note}>{note}</p>)}</section>
    {resultSections(result).map(([title, rows]) => <section key={title} className="result-section"><h2>{title.replaceAll('_', ' ')}</h2><ResultsTable rows={rows} /></section>)}
  </div>;
}
