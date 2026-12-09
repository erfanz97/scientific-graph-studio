import { expect, it } from 'vitest';
import { newGraphSpec, presetFromJson, presetToJson, validateGraph } from '../src';

it('requires subject IDs for paired plots and numeric outcomes', () => {
  const graph = newGraphSpec('paired');
  graph.mapping = { x: 'visit', y: 'outcome' };
  const problem = validateGraph(graph, { visit: 'numeric', outcome: 'text' });
  expect(problem).toHaveLength(2);
  expect(problem.join(' ')).toContain('Subject ID');
  graph.mapping.subject = 'subject';
  expect(validateGraph(graph, { visit: 'numeric', outcome: 'numeric', subject: 'text' })).toEqual([]);
});

it('round trips permitted style fields and discards unknown fields', () => {
  const preset = { id: 'my-style', label: 'My style', style: { point_size: 1.7, y_title: 'Value', plot_margin: [1, 2, 3, 4] } };
  expect(presetFromJson(presetToJson(preset))).toEqual(preset);
  const input = JSON.parse(presetToJson(preset));
  input.style.unrecognized = 'random';
  expect(presetFromJson(JSON.stringify(input)).style).toEqual(preset.style);
});
