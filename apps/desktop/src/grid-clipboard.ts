import { inferType, insertColumn, parseDelimited, pasteBlock, visibleColumns, type Column, type TransformStep } from '@sgs/data-engine';

export function clipboardRows(text: string): string[][] {
  return parseDelimited(text, '\t', true);
}

export function unusedColumnName(columns: Column[], preferred: string): string {
  const names = new Set(columns.map((column) => column.name));
  let name = preferred;
  for (let suffix = 2; names.has(name); suffix++) name = preferred + ' ' + suffix;
  return name;
}

export function pasteCells(columns: Column[], row: number, column: number, block: string[][]) {
  let current = columns;
  const steps: TransformStep[] = [];
  const visible = visibleColumns(columns);
  const width = block.reduce((size, cells) => Math.max(size, cells.length), 0);
  for (let index = column; index < column + width; index++) {
    const incoming = block.map((cells) => cells[index - column] ?? '');
    const existing = visible[index];
    if (!existing) {
      const name = unusedColumnName(current, 'V' + (index + 1));
      const next = insertColumn(current, name, inferType(incoming), visible.at(-1)?.name);
      visible.push(next.cols.find((item) => item.name === name)!);
      current = next.cols;
      steps.push(next.step);
    } else if (existing.type === 'numeric' && existing.values.every((value) => value == null) && inferType(incoming) !== 'numeric') {
      const type = inferType(incoming);
      current = current.map((item) => item.name === existing.name ? { ...item, type } : item);
      steps.push({ op: 'set_type', args: { column: existing.name, type } });
    }
  }
  if (!width || !visible[column]) return { cols: current, steps };
  const changed = pasteBlock(current, row, visible[column].name, block);
  return { cols: changed.cols, steps: [...steps, ...changed.steps] };
}

export function clipboardText(values: (string | number | boolean | null | undefined)[][]) {
  return values.map((row) => row.map((value) => {
    const text = value == null ? '' : String(value);
    return /[\t\r\n"]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
  }).join('\t')).join('\r\n');
}
