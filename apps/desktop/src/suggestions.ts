import { visibleColumns, type Column } from '@sgs/data-engine';
import type { ChartId, GraphSpec } from '@sgs/graph-config';
import type { DatasetRecord } from '@sgs/project-manager';
import type { Design } from '@sgs/statistics-schema';

function inspect(dataset: DatasetRecord) {
  const role = (column: Column) => dataset.meta[column.name]?.role;
  const columns = visibleColumns(dataset.current).filter((column) => column.values.some((value) => value != null));
  const byRole = (name: string) => columns.find((column) => role(column) === name);
  const numbers = columns.filter((column) => column.type === 'numeric' &&
    !['group', 'subject', 'id', 'event', 'time', 'technical_replicate', 'biological_replicate'].includes(role(column) ?? ''));
  const y = numbers.find((column) => ['y', 'value'].includes(role(column) ?? '')) ?? numbers.find((column) => role(column) !== 'x') ?? numbers[0];
  const x = numbers.find((column) => column !== y && role(column) === 'x') ?? numbers.find((column) => column !== y);
  const group = byRole('group');
  const categories = columns.filter((column) => {
    if (role(column) === 'group') return true;
    if (role(column) && role(column) !== 'none') return false;
    if (!['text', 'factor', 'logical'].includes(column.type)) return false;
    const values = column.values.filter((value) => value != null);
    const distinct = new Set(values).size;
    return distinct >= 2 && distinct < values.length;
  });
  const time = byRole('time');
  const subject = byRole('subject');
  const event = byRole('event');
  const visits = new Map<string, Set<string>>();
  const timeLevels = new Set<string>();
  let duplicateVisit = false;
  const observedSubjects = new Set<string>();
  let repeated = false;
  if (subject) subject.values.forEach((value, i) => {
    if (value == null || value === '') return;
    const key = String(value);
    if (observedSubjects.has(key)) repeated = true;
    observedSubjects.add(key);
    const visit = time?.values[i];
    if (visit == null || visit === '' || y?.values[i] == null) return;
    const observed = visits.get(key) ?? new Set<string>();
    const label = String(visit);
    if (observed.has(label)) duplicateVisit = true;
    observed.add(label);
    timeLevels.add(label);
    visits.set(key, observed);
  });
  const matchedSubjects = duplicateVisit ? 0 : [...visits.values()].filter((observed) => observed.size >= 2).length;
  const eventCodes = new Set(event?.values.filter((value) => value != null).map(String));
  const survival = time?.type === 'numeric' && event && eventCodes.size === 2 && eventCodes.has('0') && eventCodes.has('1')
    ? { time, event } : undefined;
  return { x, y, group, categories, time, timeLevels, subject, matchedSubjects, repeated, survival };
}

interface AnalysisSuggestion {
  design: Design;
  analysis: string;
  why: string;
  columns: Record<string, string>;
}

export function suggestAnalyses(dataset: DatasetRecord): AnalysisSuggestion[] {
  const { x, y, group, categories, time, timeLevels, subject, matchedSubjects, repeated, survival } = inspect(dataset);
  const choices: AnalysisSuggestion[] = [];
  if (survival) {
    choices.push({ design: 'survival', analysis: 'survival', why: 'Numeric time and an event column coded 0/1.',
      columns: { time: survival.time.name, event: survival.event.name } });
  }
  if (y && subject && time && matchedSubjects >= 2) {
    const paired = timeLevels.size === 2;
    choices.push({ design: paired ? 'paired_2' : 'longitudinal', analysis: paired ? 'paired' : 'mixed',
      why: paired ? 'The same subject IDs have measurements in two conditions.' : 'Subject IDs repeat across visits.',
      columns: { value: y.name, subject: subject.name, [paired ? 'condition' : 'time']: time.name } });
  }
  const grouping = group ?? categories[0];
  if (y && grouping && !repeated) {
    const counts = new Map<string, number>();
    y.values.forEach((value, index) => {
      const label = grouping.values[index];
      if (value != null && label != null && label !== '') counts.set(String(label), (counts.get(String(label)) ?? 0) + 1);
    });
    if (counts.size >= 2 && [...counts.values()].every((count) => count >= 2)) {
      choices.push({ design: counts.size === 2 ? 'independent_2' : 'independent_k', analysis: counts.size === 2 ? 'two_groups' : 'oneway',
        why: y.name + ' is numeric and ' + grouping.name + ' has ' + counts.size + ' groups with measurements.',
        columns: { value: y.name, group: grouping.name } });
    }
  }
  if (x && y && !repeated && y.values.filter((value, i) => value != null && x.values[i] != null).length >= 3) {
    choices.push({ design: 'correlation', analysis: 'correlation', why: 'Two numeric columns with values in the same rows.',
      columns: { x: x.name, y: y.name } });
  }
  if (categories.length >= 2 && !repeated && categories.slice(0, 2).every((column) => new Set(column.values.filter((v) => v != null)).size >= 2)) {
    choices.push({ design: 'contingency', analysis: 'contingency', why: 'Two categorical columns.',
      columns: { row: categories[0].name, col: categories[1].name } });
  }
  if (y) choices.push({ design: 'descriptive', analysis: 'descriptives', why: 'Summarize a numeric column.',
    columns: { value: y.name, ...(group ? { group: group.name } : {}) } });
  return choices;
}

interface ChartSuggestion {
  chart: ChartId;
  mapping: GraphSpec['mapping'];
  why: string;
}

export function suggestCharts(dataset: DatasetRecord): ChartSuggestion[] {
  const { x, y, group, categories, time, timeLevels, subject, matchedSubjects, survival } = inspect(dataset);
  const choices: ChartSuggestion[] = [];
  if (survival) {
    choices.push({ chart: 'km', mapping: { x: survival.time.name, event: survival.event.name }, why: 'Numeric time and an event column coded 0/1.' });
  }
  if (y && time && subject && matchedSubjects) {
    const paired = timeLevels.size === 2;
    choices.push({ chart: paired ? 'paired' : 'spaghetti', mapping: { x: time.name, y: y.name, subject: subject.name, colour: group?.name },
      why: 'Show measurements linked by subject ID.' });
  }
  const grouping = group ?? categories[0];
  if (y && grouping) choices.push({ chart: 'box_points', mapping: { x: grouping.name, y: y.name },
    why: 'Show the distribution of ' + y.name + ' by ' + grouping.name + '.' });
  if (x && y) choices.push({ chart: 'scatter', mapping: { x: x.name, y: y.name }, why: 'Compare two numeric columns.' });
  if (y) choices.push({ chart: 'histogram', mapping: { y: y.name }, why: 'Show the distribution of ' + y.name + '.' });
  if (categories.length >= 2) choices.push({ chart: 'grouped_bar_counts', mapping: { x: categories[0].name, colour: categories[1].name },
    why: 'Show counts for two categorical columns.' });
  else if (grouping) choices.push({ chart: 'category_counts', mapping: { x: grouping.name },
    why: 'Show the number of rows in each category.' });
  return choices;
}
