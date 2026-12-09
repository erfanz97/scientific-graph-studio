import { expect, it } from 'vitest';
import { emptyProject, migrate, parseProject, serializeProject } from '../src';

it('preserves original and edited data with audit and column role metadata', () => {
  const project = emptyProject('Local project');
  const original = [{ name: 'Group', type: 'text' as const, values: ['001', 'NA', null] }];
  project.datasets.push({
    id: 'd1', name: 'Observations', tableType: 'column', original, current: [{ ...original[0], values: ['001', 'Treatment', null] }],
    steps: [{ op: 'set_cell', args: { column: 'Group', value: 'Treatment', row_id: 2 } }],
    import: { source: 'clipboard' }, meta: { Group: { role: 'group' } },
  });
  const result = parseProject(serializeProject(project));
  expect(result.datasets).toEqual(project.datasets);
  expect(result.name).toBe(project.name);
});

it('migrates older projects and rejects newer schema versions', () => {
  const { schemaVersion: _old, ...project } = emptyProject();
  expect(migrate(project).schemaVersion).toBe(1);
  expect(() => migrate({ ...project, schemaVersion: 999 })).toThrow(/newer version/);
});
