import { useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDownUp, ChartNoAxesCombined, ClipboardPaste, Columns3, Filter, FlaskConical, History as HistoryIcon, Plus, Redo2, Trash2, Undo2 } from 'lucide-react';
import { columnsFromGrid, describeStep, filterRowIndices, getColumn, insertColumn, insertRows, nRows, ROW_ID, visibleColumns, type Column, type TransformStep } from '@sgs/data-engine';
import type { DatasetRecord } from '@sgs/project-manager';
import { Field, Modal } from './components';
import { clipboardRows, clipboardText, pasteCells, unusedColumnName } from './grid-clipboard';
import { addDataset, asWarnings, editDataset, historyEdit, message, report, run, useStudio } from './state';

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
      else editDataset(dataset, dataset.current, [], 'Updated column metadata', meta);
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


type Cell = { row: number; column: number };
type GridActions = { onImport: () => void; onNewSheet: () => void; onTransform: () => void; onAnalyze: () => void; onGraph: () => void };

export function DataView({ dataset, onDatasetCreated, ...actions }: { dataset?: DatasetRecord; onDatasetCreated: () => void } & GridActions) {
  return dataset ? <DatasetGrid key={dataset.id} dataset={dataset} {...actions} />
    : <BlankGrid onImport={actions.onImport} onDatasetCreated={onDatasetCreated} />;
}

function BlankGrid({ onImport, onDatasetCreated }: Pick<GridActions, 'onImport'> & { onDatasetCreated: () => void }) {
  const [headers, setHeaders] = useState(false);
  function populate(block: string[][], row: number, col: number, header: boolean, source: 'clipboard' | 'blank') {
    if (!block.some((cells) => cells.some((value) => value !== ''))) return;
    const pad = (cells: string[]) => [...Array<string>(col).fill(''), ...cells];
    const leading = Array.from({ length: row }, (): string[] => []);
    const grid = header ? [pad(block[0]), ...leading, ...block.slice(1).map(pad)] : [...leading, ...block.map(pad)];
    const datasets = useStudio.getState().project.datasets;
    let index = 1;
    while (datasets.some((item) => item.name === 'Data ' + index)) index++;
    addDataset('Data ' + index, columnsFromGrid(grid, header), { source, header });
    onDatasetCreated();
  }
  return <div className="view grid-view">
    <div className="view-heading"><div><h1>Data grid</h1><p>Click a cell to type or paste from Excel (Ctrl+V).</p></div>
      <button onClick={onImport}>Import file</button></div>
    <div className="toolbar grid-toolbar"><label className="check"><input type="checkbox" checked={headers}
      onChange={(event) => setHeaders(event.target.checked)} />Pasted data has column headers</label></div>
    <div className="grid-scroll">
      <table className="data-grid draft-grid"><colgroup><col style={{ width: 52 }} />{Array.from({ length: 6 }, (_, index) => <col key={index} />)}</colgroup>
        <thead><tr><th scope="col">#</th>{Array.from({ length: 6 }, (_, index) => <th key={index} scope="col">{String.fromCharCode(65 + index)}</th>)}</tr></thead>
        <tbody>{Array.from({ length: 10 }, (_, row) => <tr key={row}><th scope="row">{row + 1}</th>
          {Array.from({ length: 6 }, (_, col) => <td key={col}>
            <input autoFocus={!row && !col} className="cell" aria-label={String.fromCharCode(65 + col) + (row + 1)}
              onPaste={(event) => {
                event.preventDefault();
                try { populate(clipboardRows(event.clipboardData.getData('text/plain')), row, col, headers, 'clipboard'); }
                catch (error) { report(error); }
              }}
              onBlur={(event) => { if (event.target.value) populate([[event.target.value]], row, col, false, 'blank'); }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur();
                if (event.key === 'Escape') { event.currentTarget.value = ''; event.currentTarget.blur(); }
              }} />
          </td>)}</tr>)}</tbody>
      </table>
    </div>
  </div>;
}

function DatasetGrid({ dataset, onImport, onNewSheet, onTransform, onAnalyze, onGraph }: { dataset: DatasetRecord } & GridActions) {
  const history = useStudio((state) => state.histories[dataset.id]);
  const [editingColumn, setEditingColumn] = useState<Column>();
  const [showFilter, setShowFilter] = useState(false);
  const [showAudit, setShowAudit] = useState(false);
  const [original, setOriginal] = useState(false);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [anchor, setAnchor] = useState<Cell>();
  const [end, setEnd] = useState<Cell>();
  const [add, setAdd] = useState(false);
  const [name, setName] = useState('');
  const [newType, setNewType] = useState<Column['type']>('numeric');
  const [remove, setRemove] = useState<'row' | 'column'>();
  const [stack, setStack] = useState<string[]>();
  const [stackBusy, setStackBusy] = useState(false);
  const [groupText, setGroupText] = useState('');
  const [groupTarget, setGroupTarget] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const cols = original ? dataset.original : dataset.current;
  const shown = useMemo(() => visibleColumns(cols), [cols]);
  const count = nRows(cols);
  const rows = useMemo(() => filterRowIndices(cols, filters), [cols, filters]);
  const ids = getColumn(cols, ROW_ID)?.values ?? [];
  const filtered = Object.values(filters).some((filter) => filter.trim());
  const virtual = useVirtualizer({ count: rows.length, getScrollElement: () => root.current, estimateSize: () => 34, overscan: 10 });
  const visibleRows = virtual.getVirtualItems();
  const top = visibleRows[0]?.start ?? 0;
  const bottom = Math.max(0, virtual.getTotalSize() - (visibleRows.at(-1)?.end ?? 0));
  const groups = shown.filter((col) => dataset.meta[col.name]?.role === 'group');
  const group = groups.find((col) => col.name === groupTarget) ?? groups[0];
  const stackable = shown.filter((col) => col.type === 'numeric' &&
    !['subject', 'group', 'time', 'id', 'event', 'biological_replicate', 'technical_replicate'].includes(dataset.meta[col.name]?.role ?? ''));

  const edge = end ?? anchor;
  const left = Math.min(anchor?.column ?? -1, edge?.column ?? -1);
  const right = Math.max(anchor?.column ?? -1, edge?.column ?? -1);
  const first = Math.min(anchor?.row ?? -1, edge?.row ?? -1);
  const last = Math.max(anchor?.row ?? -1, edge?.row ?? -1);
  const selectedRows = first < 0 ? [] : rows.slice(first, last + 1);
  const selectedCol = anchor ? shown[anchor.column] : undefined;
  const selectedId = anchor ? ids[rows[anchor.row]] : undefined;

  function select(cell?: Cell) { setAnchor(cell); setEnd(undefined); }

  function applyBlock(row: number, column: number, block: string[][], action: string) {
    const current = useStudio.getState().project.datasets.find((item) => item.id === dataset.id);
    if (!current) return;
    const changed = pasteCells(current.current, row, column, block);
    if (changed.steps.length) editDataset(current, changed.cols, changed.steps, action);
  }

  function addGroup() {
    try {
      const col = unusedColumnName(dataset.current, 'Group');
      const inserted = insertColumn(dataset.current, col, 'text', shown.at(-1)?.name);
      editDataset(dataset, inserted.cols, [inserted.step], 'Added group column', { ...dataset.meta, [col]: { role: 'group' } });
      setGroupTarget(col);
    } catch (failure) { report(failure); }
  }

  async function stackGroups() {
    if (!stack || stack.length < 2) return;
    setStackBusy(true);
    try {
      const names = unusedColumnName(dataset.current, 'Group');
      const values = unusedColumnName(dataset.current, 'Value');
      const meta = Object.fromEntries(Object.entries(dataset.meta).filter(([column]) => !stack.includes(column)));
      await apply(dataset, [{ op: 'wide_to_long', args: { value_columns: stack, names_to: names, values_to: values } }],
        'Stacked columns as groups', { ...meta, [names]: { role: 'group' }, [values]: { role: 'value' } });
      select(); setStack(undefined); setGroupTarget(names);
    } catch (failure) { report(failure); }
    finally { setStackBusy(false); }
  }

  function fillGroups() {
    if (!group || !selectedRows.length || original || filtered) return;
    try {
      applyBlock(selectedRows[0], shown.indexOf(group), selectedRows.map(() => [groupText]), 'Assigned group to selected rows');
      setGroupText('');
    } catch (failure) { report(failure); }
  }

  function renderRow(display: number, index: number, append = false) {
    const id = ids[index];
    return <tr key={append ? 'append' : String(id)}><th scope="row">{display + 1}</th>
      {shown.map((column, offset) => {
        const value = column.values[index];
        const raw = value == null ? '' : String(value);
        const selected = display >= first && display <= last && offset >= left && offset <= right;
        return <td key={column.name} className={selected ? 'selected-cell' : undefined}>
          <textarea rows={1} className="cell" key={raw} defaultValue={raw} readOnly={original}
            aria-label={column.name + ', row ' + (id ?? index + 1)}
            data-grid-row={display} data-grid-column={offset}
            onFocus={() => select({ row: display, column: offset })}
            onMouseDown={(event) => {
              if (event.shiftKey && anchor) { event.preventDefault(); setEnd({ row: display, column: offset }); }
              else select({ row: display, column: offset });
            }}
            onMouseEnter={(event) => { if (anchor && event.buttons === 1) setEnd({ row: display, column: offset }); }}
            onBlur={(event) => {
              if (original || event.target.value === raw) return;
              try { applyBlock(index, offset, [[event.target.value]], 'Edited ' + column.name); }
              catch (failure) { event.target.value = raw; report(failure); }
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.currentTarget.value = raw; event.currentTarget.blur();
              }
              if (event.key === 'Enter' && !event.altKey) {
                event.preventDefault();
                event.currentTarget.blur();
                requestAnimationFrame(() => root.current?.querySelector<HTMLTextAreaElement>(
                  '[data-grid-row="' + (display + 1) + '"][data-grid-column="' + offset + '"]')?.focus());
              }
            }} />
        </td>;
      })}
    </tr>;
  }

  return <div className="view grid-view">
    <div className="view-heading"><div><h1>{dataset.name}</h1><p>{count} rows · {shown.length} columns</p></div>
      <div className="toolbar">
        <button onClick={onNewSheet}>New sheet</button>
        <button onClick={onImport}>Import file</button>
        <button onClick={onAnalyze} disabled={!count}><FlaskConical size={15} /> Analyze</button>
        <button onClick={onGraph} disabled={!count}><ChartNoAxesCombined size={15} /> Graph</button>
      </div>
    </div>
    <div className="toolbar grid-toolbar">
      <button title="Undo" aria-label="Undo" disabled={original || !history?.canUndo} onClick={() => { historyEdit(dataset, 'undo'); select(); }}><Undo2 size={16} /></button>
      <button title="Redo" aria-label="Redo" disabled={original || !history?.canRedo} onClick={() => { historyEdit(dataset, 'redo'); select(); }}><Redo2 size={16} /></button>
      <button disabled={original} onClick={() => {
        const inserted = insertRows(dataset.current, 1, typeof selectedId === 'number' ? selectedId : null);
        editDataset(dataset, inserted.cols, [inserted.step], 'Inserted row'); select();
      }}><Plus size={15} /> Row</button>
      <button disabled={original} onClick={() => { setName(''); setAdd(true); }}><Columns3 size={15} /> Column</button>
      <button disabled={original} onClick={addGroup}><Plus size={15} /> Group column</button>
      <button disabled={original || stackable.length < 2} onClick={() => setStack(stackable.map((col) => col.name))}>Columns are groups</button>
      <details className="grid-more"><summary>Table options</summary><div className="toolbar">
        <button disabled={original || !selectedCol} onClick={() => {
          if (selectedCol) void apply(dataset, [{ op: 'sort', args: { by: [selectedCol.name], descending: [false] } }], 'Sorted rows').then(() => select(), report);
        }}><ArrowDownUp size={15} /> Sort</button>
        <button aria-pressed={showFilter} onClick={() => setShowFilter(!showFilter)}><Filter size={15} /> Filter view</button>
        <button disabled={original} onClick={onTransform}><ClipboardPaste size={15} /> Transform</button>
        <button aria-pressed={showAudit} onClick={() => setShowAudit(!showAudit)}><HistoryIcon size={15} /> Audit trail</button>
        <button disabled={original || typeof selectedId !== 'number'} onClick={() => setRemove('row')}><Trash2 size={15} /> Delete</button>
        <button aria-pressed={original} onClick={() => { select(); setOriginal(!original); }}>{original ? 'Working data' : 'Original'}</button>
      </div></details>
    </div>
    {!original && groups.length > 0 && <form className="toolbar group-bar" onSubmit={(event) => { event.preventDefault(); fillGroups(); }}>
      <label htmlFor="group-target">Assign group</label>
      <select id="group-target" value={group?.name ?? ''} onChange={(event) => setGroupTarget(event.target.value)}>{groups.map((col) => <option key={col.name}>{col.name}</option>)}</select>
      <input aria-label="Group value" placeholder="Group value" value={groupText} onChange={(event) => setGroupText(event.target.value)} />
      <button type="submit" disabled={!selectedRows.length || filtered || !groupText.trim()}>Fill {selectedRows.length || ''} selected {selectedRows.length === 1 ? 'row' : 'rows'}</button>
    </form>}
    <div className="grid-scroll" tabIndex={0} aria-label="Spreadsheet" ref={root}
      onKeyDown={(event) => {
        if (!event.shiftKey || !edge || !rows.length ||
          !(event.target === root.current || event.target instanceof HTMLTextAreaElement)) return;
        const moves: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
        const move = moves[event.key];
        if (!move) return;
        event.preventDefault();
        const row = Math.max(0, Math.min(rows.length - 1, edge.row + move[0]));
        const col = Math.max(0, Math.min(shown.length - 1, edge.column + move[1]));
        root.current?.focus({ preventScroll: true });
        setEnd({ row, column: col });
        virtual.scrollToIndex(row, { align: 'auto' });
      }}
      onCopy={(event) => {
        if (!selectedRows.length || left < 0 || !event.target || !(event.target === root.current || event.target instanceof HTMLTextAreaElement)) return;
        if (selectedRows.length === 1 && left === right && event.target instanceof HTMLTextAreaElement &&
          event.target.selectionStart !== event.target.selectionEnd) return;
        event.preventDefault();
        event.clipboardData.setData('text/plain', clipboardText(selectedRows.map((index) =>
          shown.slice(left, right + 1).map((col) => col.values[index]))));
      }}
      onPaste={(event) => {
        const target = event.target;
        if (original || !(target === root.current || target instanceof HTMLTextAreaElement)) return;
        event.preventDefault();
        try {
          if (filtered) throw new Error('Clear view filters before pasting.');
          const block = clipboardRows(event.clipboardData.getData('text/plain'));
          const row = first < 0 ? 0 : rows[first] ?? count;
          applyBlock(row, Math.max(left, 0), block, 'Pasted cells');
        } catch (failure) { report(failure); }
      }}>
      <table className="data-grid" style={{ minWidth: 52 + shown.length * 145 }}>
        <colgroup><col style={{ width: 52 }} />{shown.map((col) => <col key={col.name} />)}</colgroup>
        <thead><tr><th scope="col">#</th>{shown.map((column) => <th key={column.name} scope="col">
          <div className="grid-column">
            <button className="column-heading" onClick={() => setEditingColumn(column)} disabled={original}><span>{column.name}</span><small>{column.type}</small></button>
            {!original && <select aria-label={'Role for ' + column.name} value={dataset.meta[column.name]?.role ?? 'none'} onChange={(event) => {
              editDataset(dataset, dataset.current, [], 'Set role for ' + column.name,
                { ...dataset.meta, [column.name]: { ...dataset.meta[column.name], role: event.target.value } });
            }}>{roles.map((role) => <option key={role} value={role}>{role === 'none' ? 'Column role…' : roleLabels[role] ?? role.replaceAll('_', ' ')}</option>)}</select>}
          </div>
        </th>)}</tr>
          {showFilter && <tr><th />{shown.map((column) => <th key={column.name}><input aria-label={'Filter ' + column.name} placeholder="Filter…" value={filters[column.name] ?? ''}
            onChange={(event) => { select(); setFilters({ ...filters, [column.name]: event.target.value }); }} /></th>)}</tr>}
        </thead>
        <tbody>
          {top > 0 && <tr aria-hidden><td colSpan={shown.length + 1} style={{ height: top }} /></tr>}
          {visibleRows.map((item) => renderRow(item.index, rows[item.index]))}
          {bottom > 0 && <tr aria-hidden><td colSpan={shown.length + 1} style={{ height: bottom }} /></tr>}
          {!filtered && !original && shown.length > 0 && renderRow(rows.length, count, true)}
        </tbody>
      </table>
      {filtered && !rows.length && <div className="blank-grid">No rows match the view filters.</div>}
    </div>
    <p className="muted filter-note">{filtered ? 'Showing ' + rows.length + ' of ' + count + ' rows. Analyses use all working rows.' :
      'Ctrl+C / Ctrl+V · Drag or use Shift+click to select a range.'}</p>
    {showAudit && <aside className="audit-panel"><h3>Transformation history</h3>{dataset.steps.length
      ? <ol>{dataset.steps.map((step, index) => <li key={index}><span>{describeStep(step)}</span><time>{step.at ? new Date(step.at).toLocaleString() : ''}</time></li>)}</ol>
      : <p>No transformations recorded.</p>}</aside>}
    {editingColumn && <ColumnOptions dataset={dataset} column={editingColumn} close={() => { select(); setEditingColumn(undefined); }} />}
    {add && <Modal title="Insert column" close={() => setAdd(false)}><form onSubmit={(event) => {
      event.preventDefault();
      try {
        if (name.trim().startsWith('.')) throw new Error('Choose a visible column name.');
        const added = insertColumn(dataset.current, name.trim(), newType, shown.at(-1)?.name);
        editDataset(dataset, added.cols, [added.step], 'Inserted column');
        setAdd(false);
      } catch (failure) { report(failure); }
    }}><Field title="Column name"><input required value={name} onChange={(event) => setName(event.target.value)} /></Field>
      <Field title="Type"><select value={newType} onChange={(event) => setNewType(event.target.value as Column['type'])}>{types.map((type) => <option key={type}>{type}</option>)}</select></Field>
      <footer><button type="submit" className="primary">Insert column</button></footer></form></Modal>}
    {stack && <Modal title="Use numeric columns as groups" description="Selected column names become group labels. Each measurement becomes a row." close={() => setStack(undefined)}>
      {stackable.map((col) => <label key={col.name} className="check"><input type="checkbox" checked={stack.includes(col.name)}
        onChange={(event) => setStack(event.target.checked ? [...stack, col.name] : stack.filter((item) => item !== col.name))} />{col.name}</label>)}
      <footer><button onClick={() => setStack(undefined)}>Cancel</button><button className="primary" disabled={stack.length < 2 || stackBusy}
        onClick={() => void stackGroups()}>{stackBusy ? 'Stacking…' : 'Stack as Group and Value'}</button></footer>
    </Modal>}
    {remove && selectedCol && typeof selectedId === 'number' && <Modal title="Delete from working data" close={() => setRemove(undefined)}>
      <Field title="Selection"><select value={remove} onChange={(event) => setRemove(event.target.value as 'row' | 'column')}><option value="row">Row {selectedId}</option><option value="column">Column {selectedCol.name}</option></select></Field>
      <footer><button onClick={() => setRemove(undefined)}>Cancel</button><button className="danger" onClick={() => {
        const step = remove === 'row' ? { op: 'delete_rows', args: { row_ids: [selectedId] } } : { op: 'delete_column', args: { name: selectedCol.name } };
        void apply(dataset, [step], 'Deleted ' + remove).then(() => { setRemove(undefined); select(); }, report);
      }}>Delete {remove}</button></footer>
    </Modal>}
  </div>;
}
