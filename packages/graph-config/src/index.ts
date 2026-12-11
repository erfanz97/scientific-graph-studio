// Graph specification shared by the renderer and the R code generator
// (r-engine/plots/codegen_plot.R). Field names match the R side exactly.

export type ChartId =
  | 'violin_box_points' | 'violin_box' | 'violin' | 'raincloud' | 'half_violin' | 'box_points' | 'box' | 'points_mean_error'
  | 'beeswarm' | 'quasirandom' | 'strip' | 'half_eye' | 'bar_points' | 'bar' | 'mean_error' | 'median_iqr'
  | 'histogram' | 'density' | 'ecdf' | 'ridgeline' | 'qq'
  | 'paired' | 'paired_box' | 'paired_violin' | 'change_score' | 'dumbbell'
  | 'line_error' | 'line_ribbon' | 'line' | 'spaghetti' | 'trajectories'
  | 'scatter' | 'bland_altman' | 'km' | 'roc' | 'dose_response' | 'heatmap' | 'forest' | 'volcano' | 'waterfall' | 'pca'
  | 'stacked' | 'stacked_percent' | 'grouped_bar_counts' | 'category_counts';

export type MappingKey = 'x' | 'y' | 'colour' | 'subject' | 'event' | 'y2' | 'label' | 'size';

export interface ChartDef {
  id: ChartId;
  label: string;
  category: 'Distribution' | 'Group comparison' | 'Paired' | 'Longitudinal' | 'Regression' | 'Biomedical' | 'Proportions';
  mappings: { key: MappingKey; label: string; required?: boolean; numeric?: boolean }[];
  needsVariables?: boolean;
  smallNWarning?: boolean; // density-based: unstable for small n
  annotations?: boolean;   // supports significance brackets / letters
}

const X = (label = 'X (group)', required = true) => ({ key: 'x' as const, label, required });
const Y = (label = 'Y (value)') => ({ key: 'y' as const, label, required: true, numeric: true });
const C = (label = 'Colour / second factor') => ({ key: 'colour' as const, label });
const S = (required = false) => ({ key: 'subject' as const, label: 'Subject ID', required });

export const CHARTS: ChartDef[] = [
  { id: 'violin_box_points', label: 'Violin + box + points', category: 'Distribution', mappings: [X(), Y(), C()], smallNWarning: true, annotations: true },
  { id: 'raincloud', label: 'Raincloud', category: 'Distribution', mappings: [X(), Y(), C()], smallNWarning: true, annotations: true },
  { id: 'violin_box', label: 'Violin + box', category: 'Distribution', mappings: [X(), Y(), C()], smallNWarning: true, annotations: true },
  { id: 'violin', label: 'Violin', category: 'Distribution', mappings: [X(), Y(), C()], smallNWarning: true, annotations: true },
  { id: 'half_violin', label: 'Half-violin', category: 'Distribution', mappings: [X(), Y()], smallNWarning: true, annotations: true },
  { id: 'half_eye', label: 'Half-eye', category: 'Distribution', mappings: [X(), Y()], smallNWarning: true, annotations: true },
  { id: 'box_points', label: 'Box + points', category: 'Distribution', mappings: [X(), Y(), C()], annotations: true },
  { id: 'box', label: 'Boxplot', category: 'Distribution', mappings: [X(), Y(), C()], annotations: true },
  { id: 'beeswarm', label: 'Beeswarm', category: 'Distribution', mappings: [X(), Y()], annotations: true },
  { id: 'quasirandom', label: 'Sina-style (quasirandom)', category: 'Distribution', mappings: [X(), Y()], annotations: true },
  { id: 'strip', label: 'Strip / jitter + mean', category: 'Distribution', mappings: [X(), Y(), C()], annotations: true },
  { id: 'histogram', label: 'Histogram', category: 'Distribution', mappings: [Y(), C()] },
  { id: 'density', label: 'Density', category: 'Distribution', mappings: [Y(), C()], smallNWarning: true },
  { id: 'ridgeline', label: 'Ridgeline', category: 'Distribution', mappings: [X('Group'), Y()], smallNWarning: true },
  { id: 'ecdf', label: 'ECDF', category: 'Distribution', mappings: [Y(), C()] },
  { id: 'qq', label: 'Q-Q plot', category: 'Distribution', mappings: [Y(), C()] },
  { id: 'points_mean_error', label: 'Individual values + mean ± error', category: 'Group comparison', mappings: [X(), Y(), C()], annotations: true },
  { id: 'bar_points', label: 'Bar (mean ± error) + points', category: 'Group comparison', mappings: [X(), Y(), C()], annotations: true },
  { id: 'bar', label: 'Bar (mean ± error)', category: 'Group comparison', mappings: [X(), Y(), C()], annotations: true },
  { id: 'mean_error', label: 'Mean ± SD / SEM / 95% CI', category: 'Group comparison', mappings: [X(), Y(), C()], annotations: true },
  { id: 'median_iqr', label: 'Median and IQR', category: 'Group comparison', mappings: [X(), Y()], annotations: true },
  { id: 'paired', label: 'Paired dot plot / before–after', category: 'Paired', mappings: [X('Condition'), Y(), S(true), C()], annotations: true },
  { id: 'paired_box', label: 'Paired boxplot', category: 'Paired', mappings: [X('Condition'), Y(), S(true)], annotations: true },
  { id: 'paired_violin', label: 'Paired violin', category: 'Paired', mappings: [X('Condition'), Y(), S(true)], smallNWarning: true, annotations: true },
  { id: 'change_score', label: 'Change-score plot', category: 'Paired', mappings: [X('Condition'), Y(), S(true)] },
  { id: 'dumbbell', label: 'Dumbbell', category: 'Paired', mappings: [X('Condition'), Y(), S(true)] },
  { id: 'line_error', label: 'Line + error bars', category: 'Longitudinal', mappings: [X('Time'), Y(), C('Group'), S()] },
  { id: 'line_ribbon', label: 'Line + ribbon', category: 'Longitudinal', mappings: [X('Time'), Y(), C('Group'), S()] },
  { id: 'line', label: 'Line (means)', category: 'Longitudinal', mappings: [X('Time'), Y(), C('Group'), S()] },
  { id: 'spaghetti', label: 'Spaghetti (individual trajectories)', category: 'Longitudinal', mappings: [X('Time'), Y(), C('Group'), S(true)] },
  { id: 'scatter', label: 'Scatter / regression', category: 'Regression', mappings: [{ key: 'x', label: 'X', required: true, numeric: true }, Y('Y'), C(), { key: 'size', label: 'Bubble size', numeric: true }] },
  { id: 'heatmap', label: 'Correlation matrix', category: 'Regression', mappings: [], needsVariables: true },
  { id: 'pca', label: 'PCA scores', category: 'Regression', mappings: [C('Group')], needsVariables: true },
  { id: 'km', label: 'Kaplan–Meier', category: 'Biomedical', mappings: [{ key: 'x', label: 'Time', required: true, numeric: true }, { key: 'event', label: 'Event', required: true }, C('Group')] },
  { id: 'roc', label: 'ROC curve', category: 'Biomedical', mappings: [{ key: 'x', label: 'Outcome (binary)', required: true }, Y('Marker'), { key: 'y2', label: 'Second marker', numeric: true }] },
  { id: 'dose_response', label: 'Dose–response (4PL)', category: 'Biomedical', mappings: [{ key: 'x', label: 'Dose', required: true, numeric: true }, Y('Response'), C('Compound')] },
  { id: 'bland_altman', label: 'Bland–Altman', category: 'Biomedical', mappings: [{ key: 'x', label: 'Method 1', required: true, numeric: true }, Y('Method 2')] },
  { id: 'volcano', label: 'Volcano', category: 'Biomedical', mappings: [{ key: 'x', label: 'log2 fold change', required: true, numeric: true }, Y('p-value'), { key: 'label', label: 'Label' }] },
  { id: 'waterfall', label: 'Waterfall', category: 'Biomedical', mappings: [Y('Change (%)'), C('Response')] },
  { id: 'stacked', label: 'Stacked bars (counts)', category: 'Proportions', mappings: [X('Category'), { key: 'colour', label: 'Fill', required: true }] },
  { id: 'stacked_percent', label: '100% stacked bars', category: 'Proportions', mappings: [X('Category'), { key: 'colour', label: 'Fill', required: true }] },
  { id: 'grouped_bar_counts', label: 'Grouped bars (counts)', category: 'Proportions', mappings: [X('Category'), { key: 'colour', label: 'Fill', required: true }] },
  { id: 'category_counts', label: 'Category counts', category: 'Proportions', mappings: [X('Category')] },
];

export function chartDef(id: ChartId): ChartDef {
  return CHARTS.find((c) => c.id === id) ?? CHARTS[0];
}

export interface Style {
  font_family: string; base_size: number; grid: 'y' | 'x' | 'xy' | 'none'; border: boolean;
  legend_position: 'auto' | 'none' | 'top' | 'bottom' | 'right' | 'left'; legend_title?: string | null; legend_ncol?: number | null;
  palette: string; colors?: Record<string, string>; outline: 'group' | 'black';
  width_mm: number; height_mm: number; background: string;
  point_size: number; point_alpha: number; point_shape: number; point_stroke: number; jitter: number;
  violin_alpha: number; violin_trim: boolean; violin_scale: 'width' | 'area' | 'count'; violin_adjust: number; violin_width: number;
  box_width: number; box_linewidth: number; box_alpha: number; box_notch: boolean; box_outliers: boolean;
  error: 'sd' | 'se' | 'ci95'; error_width: number; error_linewidth: number; bar_alpha: number; bar_width: number;
  line_width: number; line_type: string; ribbon: boolean; ribbon_alpha: number; trajectory_alpha: number;
  show_trajectories: boolean; show_points: boolean; fit: 'lm' | 'loess' | 'none'; fit_se: boolean; prediction_interval: boolean; show_equation?: boolean;
  bins: number; x_title?: string | null; y_title?: string | null; title?: string | null; subtitle?: string | null; caption?: string | null;
  y_min?: number | null; y_max?: number | null; x_min?: number | null; x_max?: number | null; log_y: boolean; log_x: boolean;
  y_breaks_by?: number | null; x_breaks_by?: number | null; scientific_y: boolean; axis_linewidth?: number | null;
  tick_direction: 'out' | 'in'; x_label_angle: number; flip: boolean; risk_table: boolean; conf_int: boolean;
  facet?: string | null; facet_scales: 'fixed' | 'free_y' | 'free_x' | 'free'; grid_colour?: string | null;
  panel_spacing?: number | null; plot_margin?: number[] | null; title_face?: 'plain' | 'bold' | 'italic' | 'bold.italic' | null;
}

export const DEFAULT_STYLE: Style = {
  font_family: 'Times New Roman', base_size: 8, grid: 'y', border: false, legend_position: 'auto', palette: 'gg-figs', outline: 'group',
  width_mm: 120, height_mm: 80, background: 'white', point_size: 1.2, point_alpha: 0.8, point_shape: 16, point_stroke: 0.5, jitter: 0.08,
  violin_alpha: 0.25, violin_trim: true, violin_scale: 'width', violin_adjust: 1, violin_width: 0.8,
  box_width: 0.16, box_linewidth: 0.35, box_alpha: 0.85, box_notch: false, box_outliers: false,
  error: 'sd', error_width: 0.22, error_linewidth: 0.4, bar_alpha: 0.7, bar_width: 0.6,
  line_width: 0.6, line_type: 'solid', ribbon: false, ribbon_alpha: 0.2, trajectory_alpha: 0.25, show_trajectories: false, show_points: true,
  fit: 'lm', fit_se: true, prediction_interval: false, bins: 30, log_y: false, log_x: false, scientific_y: false,
  tick_direction: 'out', x_label_angle: 0, flip: false, risk_table: true, conf_int: true, facet_scales: 'fixed', title_face: 'bold',
};

export interface Annotation {
  mode: 'none' | 'brackets' | 'letters';
  analysisId?: string | null;
  analysis_code?: string | null; // filled in from the linked analysis when sent to R
  label: 'p' | 'p.adj' | 'stars' | 'both';
  show_nonsignificant: boolean;
  require_omnibus: boolean;
  alpha: number;
  vs?: string | null;
  by_value?: string | null;
  start: number; step: number; text_size: number; linewidth: number;
}

export const DEFAULT_ANNOTATION: Annotation = {
  mode: 'none', label: 'p.adj', show_nonsignificant: false, require_omnibus: true, alpha: 0.05, start: 0.06, step: 0.13, text_size: 2.6, linewidth: 0.3,
};

export interface ManualAnnotation {
  type: 'text' | 'hline' | 'vline' | 'rect' | 'arrow';
  value?: number; x?: number | string; y?: number; xend?: number; yend?: number; xmin?: number; xmax?: number; ymin?: number; ymax?: number;
  label?: string; size?: number; colour?: string; linetype?: string; linewidth?: number; alpha?: number;
}

export interface GraphSpec {
  name: string;
  chart: ChartId;
  mapping: Partial<Record<MappingKey, string>>;
  levels?: { x?: string[]; colour?: string[] };
  variables?: string[];
  style: Style;
  annotation: Annotation;
  manual_annotations: ManualAnnotation[];
  show_n?: boolean;
  event_value?: string;
}

export function newGraphSpec(chart: ChartId, name = 'Graph'): GraphSpec {
  return { name, chart, mapping: {}, style: { ...DEFAULT_STYLE }, annotation: { ...DEFAULT_ANNOTATION }, manual_annotations: [] };
}

/** Validation done before sending to R. Returns blocking problems. */
export function validateGraph(spec: GraphSpec, columnTypes: Record<string, string>): string[] {
  const def = chartDef(spec.chart);
  const problems: string[] = [];
  for (const m of def.mappings) {
    const col = spec.mapping[m.key];
    if (m.required && !col) problems.push(`Choose a column for “${m.label}”.`);
    if (col && !(col in columnTypes)) problems.push(`Column '${col}' no longer exists.`);
    if (col && m.numeric && columnTypes[col] && columnTypes[col] !== 'numeric') problems.push(`“${m.label}” must be numeric ('${col}' is ${columnTypes[col]}).`);
  }
  if (def.needsVariables && (spec.variables?.length ?? 0) < 2) problems.push('Choose at least two numeric variables.');
  if (spec.style.log_y && spec.style.y_min !== undefined && spec.style.y_min !== null && spec.style.y_min <= 0) problems.push('Log axis needs a positive minimum.');
  return problems;
}

export const PALETTES: { id: string; label: string; colors: string[]; colorblindSafe: boolean }[] = [
  { id: 'gg-figs', label: 'gg-figs (Okabe–Ito based)', colors: ['#0072B2', '#D55E00', '#009E73', '#CC79A7', '#E69F00', '#56B4E9', '#4D4D4D', '#9467BD'], colorblindSafe: true },
  { id: 'okabe-ito', label: 'Okabe–Ito', colors: ['#E69F00', '#56B4E9', '#009E73', '#F0E442', '#0072B2', '#D55E00', '#CC79A7', '#000000'], colorblindSafe: true },
  { id: 'tol-bright', label: 'Tol bright', colors: ['#4477AA', '#EE6677', '#228833', '#CCBB44', '#66CCEE', '#AA3377', '#BBBBBB'], colorblindSafe: true },
  { id: 'tol-muted', label: 'Tol muted', colors: ['#332288', '#88CCEE', '#44AA99', '#117733', '#999933', '#DDCC77', '#CC6677', '#882255'], colorblindSafe: true },
  { id: 'viridis', label: 'Viridis', colors: ['#440154', '#3B528B', '#21908C', '#5DC863', '#FDE725'], colorblindSafe: true },
  { id: 'npg-inspired', label: 'NPG-inspired', colors: ['#E64B35', '#4DBBD5', '#00A087', '#3C5488', '#F39B7F', '#8491B4', '#91D1C2', '#DC0000'], colorblindSafe: false },
  { id: 'aaas-inspired', label: 'AAAS-inspired', colors: ['#3B4992', '#EE0000', '#008B45', '#631879', '#008280', '#BB0021', '#5F559B', '#A20056'], colorblindSafe: false },
  { id: 'lancet-inspired', label: 'Lancet-inspired', colors: ['#00468B', '#ED0000', '#42B540', '#0099B4', '#925E9F', '#FDAF91', '#AD002A', '#ADB6B6'], colorblindSafe: false },
  { id: 'jama-inspired', label: 'JAMA-inspired', colors: ['#374E55', '#DF8F44', '#00A1D5', '#B24745', '#79AF97', '#6A6599', '#80796B'], colorblindSafe: false },
  { id: 'nejm-inspired', label: 'NEJM-inspired', colors: ['#BC3C29', '#0072B5', '#E18727', '#20854E', '#7876B1', '#6F99AD', '#FFDC91', '#EE4C97'], colorblindSafe: false },
  { id: 'monochrome', label: 'Monochrome', colors: ['#000000', '#555555', '#888888', '#AAAAAA', '#CCCCCC', '#333333'], colorblindSafe: true },
  { id: 'greys', label: 'Greys', colors: ['#252525', '#636363', '#969696', '#BDBDBD', '#D9D9D9'], colorblindSafe: true },
];

// Visual styles inspired by journal conventions. They are NOT guarantees of
// compliance: always check the target journal's current author guidelines.
export interface StylePreset { id: string; label: string; journalWidths?: { single: number; onehalf: number; double: number }; style: Partial<Style>; builtIn?: boolean; }

export const STYLE_PRESETS: StylePreset[] = [
  { id: 'gg-figs', label: 'gg-figs Classic', builtIn: true, journalWidths: { single: 85, onehalf: 120, double: 175 }, style: { font_family: 'Times New Roman', base_size: 8, palette: 'gg-figs', grid: 'y', border: false } },
  { id: 'nature', label: 'Nature-style', builtIn: true, journalWidths: { single: 89, onehalf: 120, double: 183 }, style: { font_family: 'Arial', base_size: 7, palette: 'npg-inspired', grid: 'none' } },
  { id: 'science', label: 'Science-style', builtIn: true, journalWidths: { single: 55, onehalf: 120, double: 183 }, style: { font_family: 'Helvetica', base_size: 7, palette: 'aaas-inspired', grid: 'none' } },
  { id: 'cell', label: 'Cell-style', builtIn: true, journalWidths: { single: 85, onehalf: 114, double: 174 }, style: { font_family: 'Arial', base_size: 7, palette: 'gg-figs', grid: 'none' } },
  { id: 'elsevier', label: 'Elsevier-style', builtIn: true, journalWidths: { single: 90, onehalf: 140, double: 190 }, style: { font_family: 'Times New Roman', base_size: 8, palette: 'gg-figs', grid: 'y' } },
  { id: 'springer', label: 'Springer-style', builtIn: true, journalWidths: { single: 84, onehalf: 129, double: 174 }, style: { font_family: 'Helvetica', base_size: 8, palette: 'gg-figs', grid: 'y' } },
  { id: 'wiley', label: 'Wiley-style', builtIn: true, journalWidths: { single: 80, onehalf: 125, double: 170 }, style: { font_family: 'Arial', base_size: 8, palette: 'tol-bright', grid: 'y' } },
  { id: 'plos', label: 'PLOS-style', builtIn: true, journalWidths: { single: 132, onehalf: 132, double: 190.5 }, style: { font_family: 'Arial', base_size: 8, palette: 'okabe-ito', grid: 'y' } },
  { id: 'acs', label: 'ACS-style', builtIn: true, journalWidths: { single: 82.5, onehalf: 120, double: 178 }, style: { font_family: 'Arial', base_size: 7, palette: 'gg-figs', grid: 'none', border: true } },
  { id: 'nejm', label: 'NEJM-style', builtIn: true, journalWidths: { single: 86, onehalf: 120, double: 178 }, style: { font_family: 'Helvetica', base_size: 8, palette: 'nejm-inspired', grid: 'y' } },
  { id: 'lancet', label: 'Lancet-style', builtIn: true, journalWidths: { single: 75, onehalf: 120, double: 154 }, style: { font_family: 'Arial', base_size: 8, palette: 'lancet-inspired', grid: 'y' } },
  { id: 'jama', label: 'JAMA-style', builtIn: true, journalWidths: { single: 86, onehalf: 120, double: 178 }, style: { font_family: 'Arial', base_size: 8, palette: 'jama-inspired', grid: 'y' } },
  { id: 'graphpad', label: 'GraphPad-like classic', builtIn: true, style: { font_family: 'Arial', base_size: 10, palette: 'monochrome', grid: 'none', outline: 'black', axis_linewidth: 0.8 } },
  { id: 'minimal', label: 'Minimal scientific', builtIn: true, style: { font_family: 'Helvetica', base_size: 8, grid: 'none', palette: 'greys' } },
  { id: 'bw', label: 'Black and white', builtIn: true, style: { palette: 'monochrome', outline: 'black', grid: 'none' } },
  { id: 'colorblind', label: 'Colorblind safe', builtIn: true, style: { palette: 'okabe-ito' } },
  { id: 'thesis', label: 'Thesis', builtIn: true, journalWidths: { single: 150, onehalf: 150, double: 160 }, style: { font_family: 'Times New Roman', base_size: 11, grid: 'y', palette: 'gg-figs' } },
];

export function applyPreset(style: Style, preset: StylePreset): Style {
  return { ...style, ...preset.style };
}

export function presetToJson(p: StylePreset): string {
  return JSON.stringify({ format: 'sgs-style-preset', version: 1, id: p.id, label: p.label, journalWidths: p.journalWidths, style: p.style }, null, 2);
}

export function presetFromJson(text: string): StylePreset {
  const o = JSON.parse(text);
  if (o.format !== 'sgs-style-preset') throw new Error('Not a Scientific Graph Studio style preset.');
  const allowed = new Set(Object.keys(DEFAULT_STYLE).concat(['colors', 'legend_title', 'legend_ncol', 'axis_linewidth', 'grid_colour', 'panel_spacing',
    'plot_margin', 'show_equation', 'x_title', 'y_title', 'title', 'subtitle', 'caption', 'x_min', 'x_max', 'y_min', 'y_max',
    'x_breaks_by', 'y_breaks_by', 'facet']));
  const style: Partial<Style> = {};
  for (const [k, v] of Object.entries(o.style ?? {})) if (allowed.has(k)) (style as Record<string, unknown>)[k] = v;
  return { id: String(o.id ?? `custom-${Date.now()}`), label: String(o.label ?? 'Custom'), journalWidths: o.journalWidths, style };
}

export const WIDTH_PRESETS = (p?: StylePreset) => {
  const w = p?.journalWidths ?? { single: 85, onehalf: 120, double: 175 };
  return [
    { id: 'single', label: `Single column (${w.single} mm)`, mm: w.single },
    { id: 'onehalf', label: `1.5 column (${w.onehalf} mm)`, mm: w.onehalf },
    { id: 'double', label: `Double column (${w.double} mm)`, mm: w.double },
  ];
};

export const POINT_SHAPES = [
  { value: 16, label: '● filled circle' }, { value: 17, label: '▲ filled triangle' }, { value: 15, label: '■ filled square' },
  { value: 18, label: '◆ filled diamond' }, { value: 21, label: '○ circle (fill + border)' }, { value: 1, label: '○ open circle' },
  { value: 2, label: '△ open triangle' }, { value: 0, label: '□ open square' }, { value: 3, label: '+ plus' }, { value: 4, label: '× cross' },
];
