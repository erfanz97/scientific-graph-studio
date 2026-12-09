import { useMemo, useRef, useState } from 'react';
import { createColumnHelper, flexRender, getCoreRowModel, useReactTable } from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDownUp, ClipboardPaste, Columns3, Filter, History as HistoryIcon, Plus, Redo2, Table2, Trash2, Undo2 } from 'lucide-react';
import { describeStep, filterRowIndices, getColumn, parseDelimited, pasteBlock, profile, ROW_ID, setCell, visibleColumns, type Column, type TransformStep } from '@sgs/data-engine';
import type { DatasetRecord } from '@sgs/project-manager';
import { Empty, Field, Modal } from './components';
import { asWarnings, editDataset, historyEdit, message, report, run, useStudio } from './state';

const types = ['numeric', 'text', 'factor', 'logical', 'date'] as const;
const roles = ['none', 'group', 'value', 'subject', 'time', 'x', 'y', 'event', 'covariate', 'biological_replicate', 'technical_replicate', 'id'];
const roleLabels: Record<string, string> = { subject: 'Subject ID', value: 'Outcome / value', group: 'Group', time: 'Time / visit', id: 'Identifier' };

export async function apply(dataset: DatasetRecord, steps: TransformStep[], label: string, meta?: DatasetRecord['meta']) {
  const { result, warnings } = await run('apply_steps', { data: { columns: dataset.current }, steps });
  editDataset(dataset, result.columns, steps, label, meta);
  const notices = [...warnings, ...asWarnings(result.step_warnings)];
  if (notices.length) useStudio.setState({ warning: notices.join('\n') });
}

export function ColumnOptions({ dataset, column, close }: { dataset: DatasetRecord; column: Column; close: () => void }) {
  const existing = dataset.meta[column.name];
  const [name, setName] = useState(column.name);
  const [type, setType] = useState(column.type);
  const [role, setRole] = useState(existing?.role ?? 'none');
  const [unit, setUnit] = useState(existing?.unit ?? '');
  const [unitConfirmed, setConfirmed] = useState(existing?.unitConfirmed ?? false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setError('');
    try {
      const col = name.trim();
      if (!col || col.startsWith('.') || (col !== column.name && getColumn(dataset.current, col))) throw new Error('Choose a unique, visible column name.');
      const meta = { ...dataset.meta };
      delete meta[column.name];
      meta[col] = { ...existing, role, unit: unit.trim(), unitConfirmed: Boolean(unit.trim() && unitConfirmed) };
      const steps: TransformStep[] = [];
      if (col !== column.name) steps.push({ op: 'rename_column', args: { from: column.name, to: col } });
      if (type !== column.type) steps.push({ op: 'set_type', args: { column: col, type } });
      if (steps.length) await apply(dataset, steps, 'Changed column ' + column.name, meta);
      else useStudio.getState().change((project) => ({ ...project, datasets: project.datasets.map((item) => item.id === dataset.id ? { ...item, meta } : item) }), 'Updated column metadata', dataset.id);
      close();
    } catch (failure) { setError(message(failure)); }
    finally { setBusy(false); }
  }
  return <Modal title="Column properties" close={close}><form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
    <Field title="Column name"><input required value={name} onChange={(event) => setName(event.target.value)} /></Field>
    <div className="two-fields">
      <Field title="Type"><select value={type} onChange={(event) => setType(event.target.value as Column['type'])}>{types.map((item) => <option key={item}>{item}</option>)}</select></Field>
      <Field title="Scientific role"><select value={role} onChange={(event) => setRole(event.target.value)}>{roles.map((item) => <option key={item} value={item}>{roleLabels[item] ?? item.replaceAll('_', ' ')}</option>)}</select></Field>
    </div>
    <Field title="Measurement unit"><input value={unit} onChange={(event) => { setUnit(event.target.value); setConfirmed(false); }} placeholder="e.g. mmol/L" /></Field>
    <label className="check"><input type="checkbox" checked={unitConfirmed} disabled={!unit.trim()} onChange={(event) => setConfirmed(event.target.checked)} /> I confirmed this measurement unit</label>
    {error && <p className="error">{error}</p>}
    <footer><button type="button" onClick={close}>Cancel</button><button type="submit" className="primary" disabled={busy}>Apply changes</button></footer>
  </form></Modal>;
}

type GridRow = { index: number; id: number };
const columnHelper = createColumnHelper<GridRow>();
export function DataView({ dataset, onImport, onTransform }: { dataset?: DatasetRecord; onImport: () => void; onTransform: () => void }) {
  return dataset ? <DatasetGrid key={dataset.id} dataset={dataset} onTransform={onTransform} />
    : <Empty icon={<Table2 size={26} />} title="Add a dataset"><p>Import a workbook or paste observations to begin.</p><button className="primary" onClick={onImport}>Import data</button></Empty>;
}

function DatasetGrid({ dataset, onTransform }: { dataset: DatasetRecord; onTransform: () => void }) {
  const history = useStudio((state) => state.histories[dataset.id]);
  const [editingColumn, setEditingColumn] = useState<Column>();
  const [showFilter, setShowFilter] = useState(false);
  const [showAudit, setShowAudit] = useState(false);
  const [original, setOriginal] = useState(false);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [cell, setCellSelection] = useState<{ row: number; name: string }>();
  const [add, setAdd] = useState(false);
  const [name, setName] = useState('');
  const [newType, setNewType] = useState<Column['type']>('numeric');
  const [remove, setRemove] = useState<'row' | 'column'>();
  const root = useRef<HTMLDivElement>(null);
  const cols = original ? dataset.original : dataset.current;
  const shown = useMemo(() => visibleColumns(cols), [cols]);
  const rows = useMemo(() => {
    const ids = getColumn(cols, ROW_ID)?.values ?? [];
    return filterRowIndices(cols, filters).map((index) => ({ index, id: Number(ids[index]) }));
  }, [cols, filters]);
  const summary = useMemo(() => profile(cols), [cols]);
  const definitions = useMemo(() => [
    columnHelper.accessor('id', { header: '#', size: 52, cell: ({ row }) => row.original.id }),
    ...shown.map((column) => columnHelper.accessor((row) => column.values[row.index], {
      id: column.name, size: 154,
      header: () => <button className="column-heading" onClick={() => setEditingColumn(column)} disabled={original}>
        <span>{column.name}</span><small>{dataset.meta[column.name]?.role && dataset.meta[column.name].role !== 'none'
          ? dataset.meta[column.name].role?.replaceAll('_', ' ') : column.type}</small>
      </button>,
      cell: ({ row, getValue }) => {
        const value = getValue();
        const raw = value === null || value === undefined ? '' : String(value);
        return <input className="cell" aria-label={column.name + ', row ' + row.original.id} readOnly={original}
          key={raw} defaultValue={raw} placeholder="—" onFocus={() => setCellSelection({ row: row.original.id, name: column.name })}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
            if (event.key === 'Escape') { event.currentTarget.value = raw; event.currentTarget.blur(); }
          }}
          onBlur={(event) => {
            const next = event.target.value;
            if (original || next === raw) return;
            try {
              const changed = setCell(dataset.current, row.original.id, column.name, next);
              editDataset(dataset, changed.cols, [changed.step], 'Edited ' + column.name);
            } catch (failure) {
              event.target.value = raw;
              report(failure);
            }
          }}
          onPaste={(event) => {
            if (original) return;
            const text = event.clipboardData.getData('text');
            if (!/[\t\r\n]/.test(text)) return;
            event.preventDefault();
            try {
              if (Object.values(filters).some((filter) => filter.trim())) throw new Error('Clear view filters before pasting a block.');
              const block = parseDelimited(text);
              if (block.some((line) => line.length > shown.length - shown.indexOf(column))) throw new Error('Insert enough columns for the pasted block.');
              const changed = pasteBlock(dataset.current, row.original.index, column.name, block);
              editDataset(dataset, changed.cols, changed.steps, 'Pasted cells');
            } catch (failure) { report(failure); }
          }} />;
      },
    })),
  ], [shown, dataset, original, filters]);
  // TanStack exposes mutable table instances and is used without React Compiler memoization here.
  const table = useReactTable({ data: rows, columns: definitions, getCoreRowModel: getCoreRowModel(), getRowId: (row) => String(row.id) });
  const tableRows = table.getRowModel().rows;
  const virtual = useVirtualizer({ count: tableRows.length, getScrollElement: () => root.current, estimateSize: () => 34, overscan: 10 });
  const shownRows = virtual.getVirtualItems();
  const top = shownRows[0]?.start ?? 0;
  const bottom = Math.max(0, virtual.getTotalSize() - (shownRows.at(-1)?.end ?? 0));

  return <div className="view grid-view">
    <div className="view-heading"><div><h1>{dataset.name}</h1><p>{summary.nRows} rows · {shown.length} columns · {summary.nMissing} missing cells · {summary.duplicateRowIds.length} duplicate rows</p></div>
      <div className="segmented"><button className={!original ? 'chosen' : ''} onClick={() => setOriginal(false)}>Working data</button><button className={original ? 'chosen' : ''} onClick={() => setOriginal(true)}>Original</button></div>
    </div>
    <div className="toolbar grid-toolbar">
      <button title="Undo" aria-label="Undo" disabled={original || !history?.canUndo} onClick={() => historyEdit(dataset, 'undo')}><Undo2 size={16} /></button>
      <button title="Redo" aria-label="Redo" disabled={original || !history?.canRedo} onClick={() => historyEdit(dataset, 'redo')}><Redo2 size={16} /></button>
      <button disabled={original} onClick={() => void apply(dataset, [{ op: 'insert_rows', args: { n: 1, ...(cell ? { after_row_id: cell.row } : {}) } }], 'Inserted row').catch(report)}><Plus size={15} /> Row</button>
      <button disabled={original} onClick={() => { setName(''); setAdd(true); }}><Columns3 size={15} /> Column</button>
      <button disabled={original || !cell} onClick={() => void apply(dataset, [{ op: 'sort', args: { by: [cell!.name], descending: [false] } }], 'Sorted rows').catch(report)}><ArrowDownUp size={15} /> Sort</button>
      <button aria-pressed={showFilter} onClick={() => setShowFilter(!showFilter)}><Filter size={15} /> Filter view</button>
      <button disabled={original} onClick={onTransform}><ClipboardPaste size={15} /> Transform</button>
      <button aria-pressed={showAudit} onClick={() => setShowAudit(!showAudit)}><HistoryIcon size={15} /> Audit trail</button>
      <button disabled={original || !cell} onClick={() => setRemove('row')} title="Delete selected row or column"><Trash2 size={15} /></button>
    </div>
    <div className="grid-scroll" ref={root}>
      <table className="data-grid" style={{ minWidth: table.getTotalSize() }}><colgroup>{table.getAllLeafColumns().map((column) => <col key={column.id} style={{ width: column.getSize() }} />)}</colgroup>
        <thead>{table.getHeaderGroups().map((group) => <tr key={group.id}>{group.headers.map((header) => <th scope="col" key={header.id}>{flexRender(header.column.columnDef.header, header.getContext())}</th>)}</tr>)}
          {showFilter && <tr><th /><>{shown.map((column) => <th key={column.name}><input aria-label={'Filter ' + column.name} placeholder="Filter…" value={filters[column.name] ?? ''}
            onChange={(event) => setFilters({ ...filters, [column.name]: event.target.value })} /></th>)}</></tr>}
        </thead>
        <tbody>
          {top > 0 && <tr aria-hidden><td colSpan={definitions.length} style={{ height: top }} /></tr>}
          {shownRows.map((item) => {
            const row = tableRows[item.index];
            return <tr key={row.id}>{row.getVisibleCells().map((entry) => <td key={entry.id}>{flexRender(entry.column.columnDef.cell, entry.getContext())}</td>)}</tr>;
          })}
          {bottom > 0 && <tr aria-hidden><td colSpan={definitions.length} style={{ height: bottom }} /></tr>}
        </tbody>
      </table>
      {!rows.length && <div className="blank-grid">{summary.nRows ? 'No rows match the view filters.' : 'Insert a row to enter measurements.'}</div>}
    </div>
    {rows.length !== summary.nRows && <p className="muted filter-note">Showing {rows.length} of {summary.nRows} rows. Analyses use all working rows.</p>}
    {showAudit && <aside className="audit-panel"><h3>Transformation history</h3>{dataset.steps.length
      ? <ol>{dataset.steps.map((step, index) => <li key={index}><span>{describeStep(step)}</span><time>{step.at ? new Date(step.at).toLocaleString() : ''}</time></li>)}</ol>
      : <p>No transformations recorded.</p>}</aside>}
    {editingColumn && <ColumnOptions dataset={dataset} column={editingColumn} close={() => setEditingColumn(undefined)} />}
    {add && <Modal title="Insert column" close={() => setAdd(false)}><form onSubmit={(event) => {
      event.preventDefault();
      if (name.trim().startsWith('.')) { report(new Error('Choose a visible column name.')); return; }
      void apply(dataset, [{ op: 'insert_column', args: { name: name.trim(), type: newType } }], 'Inserted column').then(() => setAdd(false), report);
    }}><Field title="Column name"><input required value={name} onChange={(event) => setName(event.target.value)} /></Field>
      <Field title="Type"><select value={newType} onChange={(event) => setNewType(event.target.value as Column['type'])}>{types.map((type) => <option key={type}>{type}</option>)}</select></Field>
      <footer><button type="submit" className="primary">Insert column</button></footer></form></Modal>}
    {remove && cell && <Modal title="Delete from working data" close={() => setRemove(undefined)}>
      <Field title="Selection"><select value={remove} onChange={(event) => setRemove(event.target.value as 'row' | 'column')}><option value="row">Row {cell.row}</option><option value="column">Column {cell.name}</option></select></Field>
      <footer><button onClick={() => setRemove(undefined)}>Cancel</button><button className="danger" onClick={() => {
        const step = remove === 'row' ? { op: 'delete_rows', args: { row_ids: [cell.row] } } : { op: 'delete_column', args: { name: cell.name } };
        void apply(dataset, [step], 'Deleted ' + remove).then(() => { setRemove(undefined); setCellSelection(undefined); }, report);
      }}>Delete {remove}</button></footer>
    </Modal>}
  </div>;
}
