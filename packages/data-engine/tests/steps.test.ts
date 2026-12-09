import { describe, expect, it } from 'vitest';
import { History, columnsFromGrid, deleteRows, filterRowIndices, getColumn, parseDelimited, pasteBlock, ROW_ID, setCell, sortRows } from '../src';

describe('dataset edits', () => {
  const start = () => columnsFromGrid([['Group', 'Value'], ['A', '4'], ['B', '2'], ['C', '6']]);

  it('updates and deletes by stable row IDs after sorting', () => {
    const original = start();
    const sorted = sortRows(original, ['Value'], [false]).cols;
    expect(getColumn(sorted, ROW_ID)?.values).toEqual([2, 1, 3]);
    const edit = setCell(sorted, 2, 'Value', '7');
    expect(edit.step).toEqual({ op: 'set_cell', args: { row_id: 2, column: 'Value', value: 7 } });
    expect(getColumn(edit.cols, 'Value')?.values).toEqual([7, 4, 6]);
    expect(getColumn(original, 'Value')?.values).toEqual([4, 2, 6]);
    expect(getColumn(deleteRows(edit.cols, [1]).cols, ROW_ID)?.values).toEqual([2, 3]);
  });

  it('records a paste as reproducible insert and cell steps', () => {
    const parsed = parseDelimited('"A\tB"\t5\r\nD\t8\r\n');
    const changed = pasteBlock(start(), 2, 'Group', parsed);
    expect(changed.steps.map(({ op }) => op)).toEqual(['insert_rows', 'set_cell', 'set_cell', 'set_cell', 'set_cell']);
    expect(getColumn(changed.cols, 'Group')?.values).toEqual(['A', 'B', 'A\tB', 'D']);
    expect(getColumn(changed.cols, 'Value')?.values).toEqual([4, 2, 5, 8]);
  });

  it('preserves filtered observations and supports undo and redo', () => {
    const columns = start();
    const edit = setCell(columns, 1, 'Value', '12');
    const history = new History();
    const before = { columns, steps: [], label: 'Before editing' };
    const after = { columns: edit.cols, steps: [edit.step], label: 'After editing' };
    history.push(before);
    expect(filterRowIndices(after.columns, { Value: '>= 6' })).toEqual([0, 2]);
    expect(after.columns[0].values).toHaveLength(3);
    expect(history.undo(after)).toEqual(before);
    expect(history.redo(before)).toEqual(after);
  });
});
