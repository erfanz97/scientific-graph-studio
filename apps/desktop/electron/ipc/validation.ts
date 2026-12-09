import { z } from 'zod';
import { CHARTS, DEFAULT_STYLE } from '@sgs/graph-config';
import { ANALYSES } from '@sgs/statistics-schema';

const text = z.string();
const number = z.number().finite();
const boolean = z.boolean();
const texts = z.array(text);
const path = text.min(1).refine((value) => !value.includes('\0'), 'Invalid path.');
export const id = text.regex(/^[A-Za-z0-9._-]{1,120}$/).refine((value) => value !== '__ready__');
const stem = text.regex(/^[A-Za-z0-9_-][A-Za-z0-9_ .-]{0,99}$/)
  .refine((value) => !/[. ]$/.test(value) && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(value), 'Invalid filename.');
const dimensions = number.positive().max(600);
const dpi = z.number().int().min(36).max(1200);
const formats = z.array(z.enum(['pdf', 'tiff', 'png', 'svg', 'jpeg', 'eps'])).min(1).max(6)
  .refine((values) => new Set(values).size === values.length, 'Duplicate export formats.');
const cell = z.union([number, text, boolean, z.null()]);
const columnType = z.enum(['numeric', 'text', 'factor', 'logical', 'date']);
const columns = z.array(z.object({ name: text.min(1), type: columnType, values: z.array(cell), levels: texts.optional() }));
const data = z.object({ columns }).strict();
const scalarArg = z.union([text, number, boolean]);
const argument = z.union([scalarArg, z.array(scalarArg), z.null()]);
const argKey = text.regex(/^[A-Za-z][A-Za-z0-9_]*$/);
const functions = new Set([...ANALYSES.map((item) => item.fn), 'sgs_homa_ir']);
const analysis = z.object({ fn: text.refine((value) => functions.has(value), 'Unknown analysis function.'), args: z.record(argKey, argument) }).strict();
const steps = z.array(z.object({
  op: z.enum(['rename_column', 'set_type', 'set_cell', 'insert_rows', 'delete_rows', 'insert_column', 'delete_column',
    'sort', 'wide_to_long', 'long_to_wide', 'calculated', 'log', 'normalize', 'baseline', 'percent_change', 'derived', 'homa_ir']),
  args: z.record(argKey, z.union([argument, z.array(cell), z.record(argKey, argument)])),
  at: text.optional(),
  note: text.optional(),
}).strict());
const optionalNumber = number.nullish();
const optionalText = text.nullish();
const styleFields: Record<string, z.ZodTypeAny> = Object.fromEntries(
  Object.entries(DEFAULT_STYLE).map(([key, value]) => [key, typeof value === 'string' ? text.optional() : typeof value === 'number' ? number.optional() : boolean.optional()]),
);
const style = z.object({
  ...styleFields,
  width_mm: dimensions.optional(), height_mm: dimensions.optional(), colors: z.record(text, text).nullish(),
  legend_title: optionalText, legend_ncol: optionalNumber, x_title: optionalText, y_title: optionalText,
  title: optionalText, subtitle: optionalText, caption: optionalText, y_min: optionalNumber, y_max: optionalNumber,
  x_min: optionalNumber, x_max: optionalNumber, y_breaks_by: optionalNumber, x_breaks_by: optionalNumber,
  axis_linewidth: optionalNumber, facet: optionalText, grid_colour: optionalText, panel_spacing: optionalNumber,
  plot_margin: z.array(number).min(1).max(4).nullish(), title_face: optionalText,
  show_equation: boolean.optional(), beeswarm_cex: optionalNumber, trajectory_colour: optionalText,
  show_mean_line: boolean.optional(), error_width_time: optionalNumber, auc_shading: boolean.optional(),
});
const annotation = z.object({
  mode: z.enum(['none', 'brackets', 'letters']),
  analysisId: optionalText, analysisSpec: analysis.optional(),
  label: z.enum(['p', 'p.adj', 'stars', 'both']).optional(), show_nonsignificant: boolean.optional(),
  require_omnibus: boolean.optional(), alpha: number.optional(), vs: optionalText, by_value: optionalText,
  start: number.optional(), step: number.optional(), text_size: number.optional(), linewidth: number.optional(),
}).strict().superRefine((item, ctx) => {
  if (item.mode !== 'none' && (!item.analysisId || !item.analysisSpec)) {
    ctx.addIssue({ code: 'custom', message: 'Link a completed analysis to the graph annotation.' });
  }
});
const graph = z.object({
  name: text.max(512).optional(),
  chart: text.refine((value) => CHARTS.some((chart) => chart.id === value) || value === 'trajectories'),
  mapping: z.object({ x: optionalText, y: optionalText, colour: optionalText, subject: optionalText, event: optionalText,
    y2: optionalText, label: optionalText, size: optionalText }).strict(),
  levels: z.object({ x: texts.optional(), colour: texts.optional() }).optional(), variables: texts.optional(),
  style: style.optional(), annotation: annotation.optional(), show_n: boolean.optional(), event_value: optionalText,
  method: text.optional(), fc_threshold: optionalNumber, p_threshold: optionalNumber,
  manual_annotations: z.array(z.object({
    type: z.enum(['text', 'hline', 'vline', 'rect', 'arrow']),
    value: optionalNumber, x: z.union([number, text]).optional(), y: optionalNumber,
    xend: optionalNumber, yend: optionalNumber, xmin: optionalNumber, xmax: optionalNumber, ymin: optionalNumber, ymax: optionalNumber,
    label: optionalText, size: optionalNumber, colour: optionalText, linetype: optionalText, linewidth: optionalNumber, alpha: optionalNumber,
  }).strict()).optional(),
}).strict();
const options = z.object({ formats: formats.optional(), width_mm: dimensions.optional(), height_mm: dimensions.optional(), dpi: dpi.optional() });
const exportTarget = z.object({ dir: path, stem, formats, dpi: dpi.optional() }).strict();
const exportStub = text.regex(/^[a-z0-9_]{1,60}$/);
const reproducible = z.object({
  name: text,
  datasets: z.array(z.object({ id, name: text, original: data, steps, file_stub: exportStub }).strict()),
  analyses: z.array(z.object({ id, name: text, dataset_id: id, spec: analysis, file_stub: exportStub }).strict()),
  graphs: z.array(z.object({ id, name: text, dataset_id: id, spec: graph, export: options.optional(), file_stub: exportStub }).strict()),
}).strict();

const empty = z.object({}).strict();
const file = z.object({ path }).strict();
const delimiter = text.length(1);
export const methods = {
  ping: empty, env_status: empty, list_fonts: empty, list_sheets: file, list_rdata: file,
  import: file.extend({
    format: z.enum(['xls', 'xlsx', 'xlsm', 'csv', 'tsv', 'txt', 'sav', 'por', 'rds', 'rdata']).optional(),
    sheet: z.union([text, z.number().int().positive()]).optional(), header: boolean.optional(), delim: delimiter.optional(),
    decimal: z.enum(['.', ',']).optional(), skip: z.number().int().nonnegative().optional(), object: text.optional(),
  }),
  parse_text: z.object({ text, header: boolean.optional(), delim: delimiter.optional(), decimal: z.enum(['.', ',']).optional() }).strict(),
  apply_steps: z.object({ data, steps }).strict(), step_code: z.object({ steps }).strict(),
  profile: z.object({ data }).strict(),
  analysis: z.object({ data, spec: analysis }).strict(), analysis_code: z.object({ spec: analysis }).strict(),
  plot_code: z.object({ spec: graph }).strict(),
  render: z.object({ data, spec: graph, format: z.enum(['png', 'svg']).optional(), dpi: dpi.optional() }).strict(),
  export_figure: exportTarget.extend({ data, spec: graph, width_mm: dimensions.optional(), height_mm: dimensions.optional() }),
  gallery_list: empty, gallery_render: z.object({ index: z.number().int().positive(), dpi: dpi.optional() }).strict(),
  layout: z.object({
    panels: z.array(z.object({ data, spec: graph, dataset_id: id }).strict()).min(1).max(36),
    ncol: z.number().int().positive().max(36).optional(), nrow: z.number().int().positive().max(36).optional(),
    tags: z.enum(['A', 'a', '1', 'fa', 'none']).optional(), custom_tags: texts.optional(),
    collect_legends: boolean.optional(), widths: z.array(number.positive()).optional(), heights: z.array(number.positive()).optional(),
    tag_size: number.positive().optional(), width_mm: dimensions.optional(), height_mm: dimensions.optional(),
    dpi: dpi.optional(), export: exportTarget.optional(),
  }).strict(),
  write_report: z.discriminatedUnion('format', [
    z.object({ format: z.literal('xlsx'), path, sheets: z.record(text, data) }).strict(),
    z.object({ format: z.literal('docx'), path, title: text.optional(), blocks: z.array(z.discriminatedUnion('type', [
      z.object({ type: z.literal('heading'), text, level: number.optional() }).strict(),
      z.object({ type: z.literal('paragraph'), text }).strict(),
      z.object({ type: z.literal('table'), rows: z.array(z.record(text, cell)) }).strict(),
      z.object({ type: z.literal('image'), path, width_mm: dimensions.optional(), height_mm: dimensions.optional() }).strict(),
    ])) }).strict(),
  ]),
  export_rproject: z.object({ dir: path, project: reproducible, include_ggfigs: boolean.optional() }).strict(),
  run_code: z.object({ code: text, data: data.optional(), width_mm: dimensions.optional(), height_mm: dimensions.optional(), dpi: dpi.optional() }).strict(),
};

export const callEnvelope = z.object({
  id, method: text.refine((key) => Object.hasOwn(methods, key), 'Unknown R method.'), params: z.unknown(),
  timeoutMs: z.number().int().min(1000).max(30 * 60_000).optional(),
}).strict();
