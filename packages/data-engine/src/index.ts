// Data engine: column-oriented datasets, edit operations mirrored by the R
// runtime (sgs_step_*), clipboard parsing, profiling and undo history.

export type ColumnType = 'numeric' | 'text' | 'factor' | 'logical' | 'date';
export type CellValue = number | string | boolean | null;

export interface Column {
  name: string;
  type: ColumnType;
  values: CellValue[];
  levels?: string[];
}

export type ColumnRole =
  | 'group' | 'value' | 'subject' | 'time' | 'x' | 'y' | 'event' | 'covariate'
  | 'biological_replicate' | 'technical_replicate' | 'id' | 'none';

export interface ColumnMeta {
  role?: ColumnRole;
  unit?: string;
  unitConfirmed?: boolean;
  description?: string;
}

export interface TransformStep {
  op: string;
  args: Record<string, unknown>;
  at?: string; // ISO timestamp
  note?: string;
}

export interface ImportInfo {
  path?: string;
  format?: string;
  sheet?: string | null;
  header?: boolean;
  source?: 'file' | 'clipboard' | 'blank' | 'demo';
}

export const ROW_ID = '.row_id';

export function nRows(cols: Column[]): number {
  return cols.reduce((m, c) => Math.max(m, c.values.length), 0);
}

export function visibleColumns(cols: Column[]): Column[] {
  return cols.filter((c) => !c.name.startsWith('.'));
}

export function getColumn(cols: Column[], name: string): Column | undefined {
  return cols.find((c) => c.name === name);
}

export function cloneColumns(cols: Column[]): Column[] {
  return cols.map((c) => ({ ...c, values: c.values.slice(), levels: c.levels?.slice() }));
}

export function ensureRowId(cols: Column[]): Column[] {
  if (getColumn(cols, ROW_ID)) return cols;
  const n = nRows(cols);
  return [...cols, { name: ROW_ID, type: 'numeric', values: Array.from({ length: n }, (_, i) => i + 1) }];
}

/** Coerces user input to the column's type; throws on values that cannot be converted. */
export function coerceCell(col: Column, raw: string | null): CellValue {
  if (raw === null || raw === '') return null;
  if (col.type === 'text' || col.type === 'factor') return raw;
  if (raw.trim() === '' || raw.trim().toUpperCase() === 'NA') return null;
  const v = raw.trim();
  switch (col.type) {
    case 'numeric': {
      const n = Number(v.replace(/,(?=\d{3}\b)/g, ''));
      if (!Number.isFinite(n)) throw new Error(`'${raw}' is not a number; change the column type first.`);
      return n;
    }
    case 'logical': {
      const l = v.toLowerCase();
      if (['true', 't', 'yes', '1'].includes(l)) return true;
      if (['false', 'f', 'no', '0'].includes(l)) return false;
      throw new Error(`'${raw}' is not TRUE/FALSE.`);
    }
    case 'date':
      if (Number.isNaN(Date.parse(v))) throw new Error(`'${raw}' is not a date (use YYYY-MM-DD).`);
      return v;
    default:
      return v;
  }
}

// ---- edit operations (mirror sgs_step_* in r-engine/core/sgs_data.R) ----------

export function setCell(cols: Column[], rowId: number, column: string, raw: string | null): { cols: Column[]; step: TransformStep } {
  const ids = getColumn(cols, ROW_ID)!.values;
  const i = ids.indexOf(rowId);
  if (i < 0) throw new Error(`Row ${rowId} not found.`);
  const out = cloneColumns(cols);
  const col = getColumn(out, column);
  if (!col) throw new Error(`Column '${column}' not found.`);
  const value = coerceCell(col, raw);
  col.values[i] = value;
  if (col.type === 'factor' && typeof value === 'string' && !(col.levels ?? []).includes(value)) {
    col.levels = [...(col.levels ?? []), value];
  }
  return { cols: out, step: { op: 'set_cell', args: { row_id: rowId, column, value } } };
}

export function renameColumn(cols: Column[], from: string, to: string): { cols: Column[]; step: TransformStep } {
  if (!to.trim() || to === ROW_ID) throw new Error('Invalid column name.');
  if (getColumn(cols, to)) throw new Error(`A column named '${to}' already exists.`);
  const out = cloneColumns(cols);
  const c = getColumn(out, from);
  if (!c) throw new Error(`Column '${from}' not found.`);
  c.name = to;
  return { cols: out, step: { op: 'rename_column', args: { from, to } } };
}

export function insertRows(cols: Column[], n: number, afterRowId: number | null): { cols: Column[]; step: TransformStep } {
  const out = cloneColumns(cols);
  const ids = getColumn(out, ROW_ID)!.values as number[];
  const maxId = ids.reduce((m, v) => Math.max(m, v), 0);
  const pos = afterRowId == null ? ids.length : ids.indexOf(afterRowId) + 1;
  for (const c of out) {
    const fill: CellValue[] = c.name === ROW_ID ? Array.from({ length: n }, (_, k) => maxId + k + 1) : Array(n).fill(null);
    c.values.splice(pos, 0, ...fill);
  }
  return { cols: out, step: { op: 'insert_rows', args: afterRowId == null ? { n } : { n, after_row_id: afterRowId } } };
}

export function deleteRows(cols: Column[], rowIds: number[]): { cols: Column[]; step: TransformStep } {
  const ids = getColumn(cols, ROW_ID)!.values as number[];
  const drop = new Set(rowIds);
  const keep = ids.map((id) => !drop.has(id));
  const out = cols.map((c) => ({ ...c, values: c.values.filter((_, i) => keep[i]) }));
  return { cols: out, step: { op: 'delete_rows', args: { row_ids: rowIds } } };
}

export function insertColumn(cols: Column[], name: string, type: ColumnType, after?: string): { cols: Column[]; step: TransformStep } {
  if (getColumn(cols, name)) throw new Error(`A column named '${name}' already exists.`);
  if (!name.trim()) throw new Error('Column name is empty.');
  const n = nRows(cols);
  const col: Column = { name, type, values: Array(n).fill(null), ...(type === 'factor' ? { levels: [] } : {}) };
  const out = cloneColumns(cols);
  const idx = after ? out.findIndex((c) => c.name === after) : -1;
  if (idx >= 0) out.splice(idx + 1, 0, col);
  else out.splice(out.findIndex((c) => c.name === ROW_ID), 0, col);
  return { cols: out, step: { op: 'insert_column', args: after ? { name, type, after } : { name, type } } };
}

export function deleteColumn(cols: Column[], name: string): { cols: Column[]; step: TransformStep } {
  if (name === ROW_ID) throw new Error('The row identifier cannot be deleted.');
  if (!getColumn(cols, name)) throw new Error(`Column '${name}' not found.`);
  return { cols: cols.filter((c) => c.name !== name), step: { op: 'delete_column', args: { name } } };
}

function compareValues(a: CellValue, b: CellValue): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), 'en', { numeric: false });
}

export function sortRows(cols: Column[], by: string[], descending: boolean[]): { cols: Column[]; step: TransformStep } {
  const keys = by.map((b) => getColumn(cols, b)!);
  const n = nRows(cols);
  const order = Array.from({ length: n }, (_, i) => i);
  order.sort((i, j) => {
    for (let k = 0; k < keys.length; k++) {
      const a = keys[k].values[i];
      const b = keys[k].values[j];
      if (a === null || b === null) {
        const c = compareValues(a, b);
        if (c !== 0) return c; // missing values last regardless of direction
        continue;
      }
      const c = compareValues(a, b) * (descending[k] ? -1 : 1);
      if (c !== 0) return c;
    }
    return i - j;
  });
  const out = cols.map((c) => ({ ...c, values: order.map((i) => c.values[i]) }));
  return { cols: out, step: { op: 'sort', args: { by, descending } } };
}

// ---- clipboard ----------------------------------------------------------------

export function parseDelimited(text: string, delim = '\t', keepEmptyRows = false): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return keepEmptyRows ? rows : rows.filter((r) => r.some((c) => c !== ''));
}

export function inferType(values: string[]): ColumnType {
  const vals = values.filter((v) => v.trim() !== '' && v.trim().toUpperCase() !== 'NA');
  if (!vals.length) return 'numeric';
  if (vals.every((v) => Number.isFinite(Number(v)) && !/^[+-]?0\d/.test(v.trim()))) return 'numeric';
  if (vals.every((v) => /^(true|false)$/i.test(v))) return 'logical';
  return 'text';
}

export function columnsFromGrid(grid: string[][], header = true): Column[] {
  if (!grid.length) return ensureRowId([]);
  const width = grid.reduce((n, row) => Math.max(n, row.length), 0);
  const names = header ? grid[0].map((h, i) => h.trim().replace(/^\.+/, '') || `V${i + 1}`) : Array.from({ length: width }, (_, i) => `V${i + 1}`);
  const unique = makeUnique([...names, ...Array.from({ length: Math.max(0, width - names.length) }, (_, i) => `V${names.length + i + 1}`)]);
  const body = header ? grid.slice(1) : grid;
  const cols: Column[] = unique.map((name, j) => {
    const raw = body.map((r) => r[j] ?? '');
    const type = inferType(raw);
    const tmp: Column = { name, type, values: [] };
    tmp.values = raw.map((v) => coerceCell(tmp, v));
    return tmp;
  });
  return ensureRowId(cols);
}

/** Pastes a rectangular block into the grid starting at (rowIndex, colName). */
export function pasteBlock(cols: Column[], startRow: number, startCol: string, block: string[][]): { cols: Column[]; steps: TransformStep[] } {
  const vis = visibleColumns(cols);
  const c0 = vis.findIndex((c) => c.name === startCol);
  if (c0 < 0) throw new Error('Select a cell first.');
  let cur = cols;
  const steps: TransformStep[] = [];
  const needRows = startRow + block.length - nRows(cur);
  if (needRows > 0) {
    const r = insertRows(cur, needRows, null);
    cur = r.cols; steps.push(r.step);
  } else cur = cloneColumns(cur);
  const ids = getColumn(cur, ROW_ID)!.values as number[];
  const target = visibleColumns(cur);
  block.forEach((row, i) => row.forEach((val, j) => {
    const col = target[c0 + j];
    if (!col) return;
    const index = startRow + i;
    const value = coerceCell(col, val);
    if (col.values[index] === value) return;
    col.values[index] = value;
    if (col.type === 'factor' && typeof value === 'string' && !col.levels?.includes(value)) {
      (col.levels ??= []).push(value);
    }
    steps.push({ op: 'set_cell', args: { row_id: ids[index], column: col.name, value } });
  }));
  return { cols: cur, steps };
}

export function makeUnique(names: string[]): string[] {
  const seen = new Set<string>();
  return names.map((n) => {
    let name = n;
    for (let k = 1; seen.has(name); k++) name = `${n}.${k}`;
    seen.add(name);
    return name;
  });
}

// ---- profiling -----------------------------------------------------------------

export interface ColumnProfile { name: string; type: ColumnType; nMissing: number; nUnique: number; }

export function profile(cols: Column[]): { nRows: number; columns: ColumnProfile[]; duplicateRowIds: number[]; nMissing: number } {
  const vis = visibleColumns(cols);
  const n = nRows(cols);
  const ids = (getColumn(cols, ROW_ID)?.values ?? []) as number[];
  const keyCount = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    const key = JSON.stringify(vis.map((c) => c.values[i]));
    const matches = keyCount.get(key);
    if (matches) matches.push(ids[i]);
    else keyCount.set(key, [ids[i]]);
  }
  const dup = [...keyCount.values()].filter((v) => v.length > 1).flat();
  const columns = vis.map((c) => ({
    name: c.name, type: c.type,
    nMissing: c.values.filter((v) => v === null).length,
    nUnique: new Set(c.values.filter((v) => v !== null)).size,
  }));
  return { nRows: n, columns, duplicateRowIds: dup, nMissing: columns.reduce((s, c) => s + c.nMissing, 0) };
}

export function levelsOf(cols: Column[], name: string): string[] {
  const c = getColumn(cols, name);
  if (!c) return [];
  if (c.type === 'factor' && c.levels?.length) return c.levels.filter((l) => c.values.includes(l));
  const seen: string[] = [];
  for (const v of c.values) if (v !== null && !seen.includes(String(v))) seen.push(String(v));
  if (c.type === 'numeric') return seen.sort((a, b) => Number(a) - Number(b));
  return seen;
}

/** Rows hidden by a view filter. Filtering never removes data; analyses always use all rows. */
export function filterRowIndices(cols: Column[], filters: Record<string, string>): number[] {
  const n = nRows(cols);
  const active = Object.entries(filters).filter(([, q]) => q.trim() !== '');
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const ok = active.every(([name, q]) => {
      const c = getColumn(cols, name);
      if (!c) return true;
      const v = c.values[i];
      const query = q.trim();
      if (query === '∅' || query.toLowerCase() === 'is:missing') return v === null;
      const m = /^(<=|>=|<|>|=)\s*(-?[\d.eE+-]+)$/.exec(query);
      if (m && typeof v === 'number') {
        const t = Number(m[2]);
        return m[1] === '<' ? v < t : m[1] === '>' ? v > t : m[1] === '<=' ? v <= t : m[1] === '>=' ? v >= t : v === t;
      }
      return v !== null && String(v).toLowerCase().includes(query.toLowerCase());
    });
    if (ok) out.push(i);
  }
  return out;
}

// ---- undo history --------------------------------------------------------------

export interface Snapshot { columns: Column[]; steps: TransformStep[]; label: string; }

export class History<T extends Snapshot = Snapshot> {
  private past: T[] = [];
  private future: T[] = [];
  constructor(private limit = 100) {}
  push(s: T) {
    this.past.push(s);
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
  }
  undo(current: T): T | undefined {
    const prev = this.past.pop();
    if (prev) this.future.push(current);
    return prev;
  }
  redo(current: T): T | undefined {
    const next = this.future.pop();
    if (next) this.past.push(current);
    return next;
  }
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
  peekUndoLabel() { return this.past[this.past.length - 1]?.label; }
}

export function describeStep(s: TransformStep): string {
  const a = s.args as Record<string, unknown>;
  switch (s.op) {
    case 'set_cell': return `Edited row ${a.row_id}, '${a.column}' → ${a.value === null ? 'missing' : a.value}`;
    case 'rename_column': return `Renamed '${a.from}' to '${a.to}'`;
    case 'set_type': return `Converted '${a.column}' to ${a.type}`;
    case 'insert_rows': return `Inserted ${a.n} row(s)`;
    case 'delete_rows': return `Deleted ${(a.row_ids as unknown[]).length} row(s)`;
    case 'insert_column': return `Added column '${a.name}'`;
    case 'delete_column': return `Deleted column '${a.name}'`;
    case 'sort': return `Sorted by ${(a.by as string[]).join(', ')}`;
    case 'wide_to_long': return `Wide → long (${(a.value_columns as string[]).join(', ')})`;
    case 'long_to_wide': return `Long → wide by '${a.names_from}'`;
    case 'calculated': return `Calculated '${a.name}' = ${a.expression}`;
    case 'log': return `log${a.base === 2 ? '2' : a.base === 10 ? '10' : ''}('${a.column}'${a.offset ? ` + ${a.offset}` : ''})`;
    case 'normalize': return `Normalised '${a.column}' (${a.method})`;
    case 'baseline': return `Change from baseline of '${a.value}' (${a.mode})`;
    case 'percent_change': return `Percent change ${a.from} → ${a.to}`;
    case 'homa_ir': return `HOMA-IR from '${a.glucose}' (${a.glucose_unit}) and '${a.insulin}' (${a.insulin_unit})`;
    default: return s.op;
  }
}
