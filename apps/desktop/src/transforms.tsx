import { useState } from 'react';
import { levelsOf, visibleColumns, type TransformStep } from '@sgs/data-engine';
import type { DatasetRecord } from '@sgs/project-manager';
import { Field, Modal } from './components';
import { apply } from './data';
import { message } from './state';

const names = {
  wide_to_long: 'Wide to long', long_to_wide: 'Long to wide', calculated: 'Calculated column', log: 'Log transformation',
  normalize: 'Normalize', baseline: 'Baseline correction', percent_change: 'Percentage change', homa_ir: 'HOMA-IR',
};
type Operation = keyof typeof names;
const normalizeMethods = ['zscore', 'minmax', 'percent_of_max', 'percent_of_control', 'fold_of_control'];

export function Transforms({ dataset, close }: { dataset: DatasetRecord; close: () => void }) {
  const [op, setOp] = useState<Operation>('wide_to_long');
  const [args, setArgs] = useState<Record<string, string | number | string[]>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const columns = visibleColumns(dataset.current);
  const write = (key: string, value: string | number | string[]) => setArgs((current) => ({ ...current, [key]: value }));
  const input = (key: string, label: string, required = false, initial = '') => <Field title={label}><input required={required}
    value={String(args[key] ?? initial)} onChange={(event) => write(key, event.target.value)} /></Field>;
  const pick = (key: string, label: string, opts: string[], first = '', required = true) => <Field title={label}>
    <select required={required} value={String(args[key] ?? first)} onChange={(event) => write(key, event.target.value)}>
      {!first && <option value="">Select…</option>}{opts.map((item) => <option key={item}>{item}</option>)}
    </select></Field>;
  const col = (key: string, label: string, numeric = false, required = true) => pick(key, label, columns.filter((item) => !numeric || item.type === 'numeric').map((item) => item.name), '', required);
  const multi = (key: string, label: string) => <Field title={label}><select multiple required size={Math.min(6, Math.max(2, columns.length))}
    value={args[key] as string[] ?? []} onChange={(event) => write(key, Array.from(event.target.selectedOptions, (item) => item.value))}>
    {columns.map((item) => <option key={item.name}>{item.name}</option>)}</select></Field>;
  const glucose = dataset.meta[String(args.glucose)] ?? {};
  const insulin = dataset.meta[String(args.insulin)] ?? {};
  const unitsOk = Boolean(glucose.unit && glucose.unitConfirmed && insulin.unit && insulin.unitConfirmed);
  const method = String(args.method ?? 'zscore');

  async function submit() {
    setBusy(true); setError('');
    try {
      const clean = Object.fromEntries(Object.entries(args).filter(([, value]) => value !== ''));
      if (op === 'log' && clean.base !== undefined) clean.base = Number(clean.base);
      const step: TransformStep = { op, args: clean };
      if (op === 'normalize') step.args.method = method;
      if (op === 'homa_ir') step.args = { ...clean, glucose_unit: glucose.unit, insulin_unit: insulin.unit, units_confirmed: unitsOk };
      await apply(dataset, [step], names[op]);
      close();
    } catch (failure) { setError(message(failure)); }
    finally { setBusy(false); }
  }

  return <Modal title="Transform working data" close={close} description="Each transformation is recorded in the dataset’s audit trail.">
    <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <Field title="Transformation"><select value={op} onChange={(event) => { setOp(event.target.value as Operation); setArgs({}); }}>
        {Object.entries(names).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
      {op === 'wide_to_long' && <>{multi('value_columns', 'Measurement columns')}{input('names_to', 'Condition column', false, 'condition')}{input('values_to', 'Value column', false, 'value')}</>}
      {op === 'long_to_wide' && <>{multi('id_columns', 'Identifier columns')}{col('names_from', 'Names from')}{col('values_from', 'Values from')}</>}
      {op === 'calculated' && <>{input('name', 'New column name', true)}{input('expression', 'Arithmetic expression', true)}</>}
      {op === 'log' && <>{col('column', 'Measurement', true)}{input('base', 'Base', false, '10')}</>}
      {op === 'normalize' && <>{col('column', 'Measurement', true)}{pick('method', 'Method', normalizeMethods, 'zscore')}{col('by', 'Within strata', false, false)}
        {method.endsWith('_control') && <>{col('group', 'Group')}{pick('control', 'Control group', levelsOf(dataset.current, String(args.group)))}</>}</>}
      {op === 'baseline' && <>{col('value', 'Measurement', true)}{col('subject', 'Subject ID')}{col('time', 'Time / visit')}
        {pick('baseline', 'Baseline level', levelsOf(dataset.current, String(args.time)))}{pick('mode', 'Calculate', ['difference', 'percent_change', 'ratio'], 'difference')}</>}
      {op === 'percent_change' && <>{col('from', 'Baseline measurement', true)}{col('to', 'Follow-up measurement', true)}</>}
      {op === 'homa_ir' && <>{col('glucose', 'Fasting glucose', true)}{col('insulin', 'Fasting insulin', true)}{col('subject', 'Subject ID')}
        <p className="muted">{unitsOk ? 'Confirmed units: ' + glucose.unit + ' and ' + insulin.unit : 'Confirm glucose and insulin units in Column properties before calculating.'}</p></>}
      {!['calculated', 'wide_to_long', 'long_to_wide'].includes(op) && input(op === 'homa_ir' ? 'name' : 'new_name', 'New column name (optional)')}
      {error && <p className="error">{error}</p>}
      <footer><button type="button" onClick={close}>Cancel</button><button className="primary" type="submit" disabled={busy || (op === 'homa_ir' && !unitsOk)}>{busy ? 'Applying…' : 'Apply transformation'}</button></footer>
    </form>
  </Modal>;
}
