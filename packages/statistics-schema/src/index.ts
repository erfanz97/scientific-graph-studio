// Analysis catalogue, result types and the design-based recommendation engine.
// Recommendations follow the study design; normality tests are never used to
// switch tests automatically.

export interface Row { [k: string]: string | number | boolean | null }

export interface SgsResult {
  analysis: string;
  test: string;
  design: string;
  n?: Row[] | null;
  estimates?: Row[] | null;
  tests?: Row[] | null;
  pairwise?: Row[] | null;
  effect_sizes?: Row[] | null;
  assumptions?: Row[] | null;
  tables?: Record<string, Row[] | null>;
  warnings: string[];
  notes: string[];
  methods: string;
  code?: string;
  omnibus_p?: number | null;
  group_col?: string | null;
  value_col?: string | null;
  levels?: string[];
}

export type Design =
  | 'independent_2' | 'independent_k' | 'paired_2' | 'repeated_k' | 'longitudinal' | 'factorial'
  | 'ancova' | 'correlation' | 'regression' | 'logistic' | 'survival' | 'roc' | 'agreement'
  | 'contingency' | 'dose_response' | 'qpcr' | 'descriptive' | 'correlation_matrix';

export const DESIGN_LABELS: Record<Design, string> = {
  descriptive: 'Describe data (no comparison)',
  independent_2: 'Two independent groups',
  independent_k: 'Three or more independent groups',
  paired_2: 'Two paired/matched conditions (same subjects)',
  repeated_k: 'Three or more repeated conditions (same subjects)',
  longitudinal: 'Longitudinal: groups measured over time',
  factorial: 'Two or three crossed factors (independent)',
  ancova: 'Groups adjusted for a covariate (ANCOVA)',
  correlation: 'Association between two continuous variables',
  correlation_matrix: 'Correlation matrix of several variables',
  regression: 'Linear / multiple regression',
  logistic: 'Binary outcome (logistic regression)',
  survival: 'Time-to-event (survival)',
  roc: 'Diagnostic accuracy (ROC)',
  agreement: 'Method agreement (Bland–Altman)',
  contingency: 'Categorical association (contingency table)',
  dose_response: 'Dose–response (IC50/EC50)',
  qpcr: 'qPCR relative expression (ΔΔCt)',
};

export type FieldKind = 'column' | 'columns' | 'level' | 'choice' | 'number' | 'boolean' | 'text' | 'levels';

export interface FieldDef {
  arg: string;
  label: string;
  kind: FieldKind;
  role?: string;          // suggested column role
  numeric?: boolean;      // column must be numeric
  required?: boolean;
  choices?: { value: string; label: string }[];
  default?: unknown;
  levelOf?: string;       // for kind 'level': which arg's column supplies levels
  help?: string;
}

export interface AnalysisDef {
  id: string;
  fn: string;
  label: string;
  designs: Design[];
  fields: FieldDef[];
  description: string;
  recommended?: Design[];  // shown first for these designs
}

const P_ADJUST = [
  { value: 'holm', label: 'Holm' }, { value: 'bonferroni', label: 'Bonferroni' }, { value: 'sidak', label: 'Šidák' },
  { value: 'fdr', label: 'Benjamini–Hochberg (FDR)' }, { value: 'hochberg', label: 'Hochberg' }, { value: 'none', label: 'None' },
];
const CONF = { arg: 'conf', label: 'Confidence level', kind: 'number' as const, default: 0.95 };
const ALPHA = { arg: 'alpha', label: 'Significance threshold (α)', kind: 'number' as const, default: 0.05 };

export const ANALYSES: AnalysisDef[] = [
  { id: 'descriptives', fn: 'sgs_descriptives', label: 'Descriptive statistics', designs: ['descriptive', 'independent_2', 'independent_k', 'paired_2', 'repeated_k', 'longitudinal'],
    recommended: ['descriptive'], description: 'n, missing, mean, SD, SEM, variance, 95% CI, median, quartiles, IQR, min/max, geometric mean, CV.',
    fields: [{ arg: 'value', label: 'Value', kind: 'column', numeric: true, required: true, role: 'value' },
      { arg: 'group', label: 'Group (optional)', kind: 'column', role: 'group' }, CONF] },
  { id: 'assumptions', fn: 'sgs_assumptions', label: 'Assumption diagnostics', designs: ['independent_2', 'independent_k', 'descriptive'],
    description: 'Shapiro–Wilk, Levene, Brown–Forsythe, variance ratio, Cook\'s distance, Q-Q data. Informational only.',
    fields: [{ arg: 'value', label: 'Value', kind: 'column', numeric: true, required: true, role: 'value' }, { arg: 'group', label: 'Group', kind: 'column', role: 'group' }] },
  { id: 'two_groups', fn: 'sgs_two_groups', label: 'Two independent groups', designs: ['independent_2'], recommended: ['independent_2'],
    description: 'Welch t-test (default; robust to unequal variances), Student t, Mann–Whitney U, or exact permutation test, with mean difference, CI, Cohen\'s d / Hedges\' g or rank-biserial / Cliff\'s delta.',
    fields: [{ arg: 'value', label: 'Value', kind: 'column', numeric: true, required: true, role: 'value' },
      { arg: 'group', label: 'Group', kind: 'column', required: true, role: 'group' },
      { arg: 'method', label: 'Test', kind: 'choice', default: 'welch', choices: [{ value: 'welch', label: "Welch's t-test" }, { value: 'student', label: "Student's t-test" }, { value: 'mann_whitney', label: 'Mann–Whitney U' }, { value: 'permutation', label: 'Permutation test' }] },
      { arg: 'levels', label: 'Group order', kind: 'levels', levelOf: 'group' },
      { arg: 'alternative', label: 'Alternative', kind: 'choice', default: 'two.sided', choices: [{ value: 'two.sided', label: 'Two-sided' }, { value: 'greater', label: 'Greater' }, { value: 'less', label: 'Less' }] },
      { arg: 'bootstrap', label: 'Add bootstrap CI', kind: 'boolean', default: false }, CONF] },
  { id: 'paired', fn: 'sgs_paired', label: 'Paired two conditions', designs: ['paired_2'], recommended: ['paired_2'],
    description: 'Paired t-test or Wilcoxon signed-rank. Pairs are matched by subject ID only.',
    fields: [{ arg: 'value', label: 'Value', kind: 'column', numeric: true, required: true, role: 'value' },
      { arg: 'condition', label: 'Condition', kind: 'column', required: true, role: 'time' },
      { arg: 'subject', label: 'Subject ID', kind: 'column', required: true, role: 'subject' },
      { arg: 'method', label: 'Test', kind: 'choice', default: 'paired_t', choices: [{ value: 'paired_t', label: 'Paired t-test' }, { value: 'wilcoxon', label: 'Wilcoxon signed-rank' }] },
      { arg: 'levels', label: 'Condition order', kind: 'levels', levelOf: 'condition' }, CONF] },
  { id: 'oneway', fn: 'sgs_oneway', label: 'One-way comparison (k groups)', designs: ['independent_k'], recommended: ['independent_k'],
    description: 'Welch ANOVA + Games–Howell (robust default), one-way ANOVA + Tukey/Dunnett/Holm/…, or Kruskal–Wallis + Dunn. Uses gg-figs compare_groups().',
    fields: [{ arg: 'value', label: 'Value', kind: 'column', numeric: true, required: true, role: 'value' },
      { arg: 'group', label: 'Group', kind: 'column', required: true, role: 'group' },
      { arg: 'method', label: 'Omnibus test', kind: 'choice', default: 'welch', choices: [{ value: 'welch', label: "Welch's ANOVA (+ Games–Howell)" }, { value: 'anova', label: 'One-way ANOVA' }, { value: 'kruskal', label: 'Kruskal–Wallis (+ Dunn)' }] },
      { arg: 'posthoc', label: 'Post-hoc (ANOVA only)', kind: 'choice', default: 'tukey', choices: [{ value: 'tukey', label: 'Tukey HSD' }, { value: 'dunnett', label: 'Dunnett vs control' }, ...P_ADJUST.filter((p) => p.value !== 'none')] },
      { arg: 'control', label: 'Control group (Dunnett)', kind: 'level', levelOf: 'group' },
      { arg: 'p_adjust', label: 'Dunn adjustment (Kruskal only)', kind: 'choice', default: 'holm', choices: P_ADJUST },
      { arg: 'levels', label: 'Group order', kind: 'levels', levelOf: 'group' }, ALPHA, CONF] },
  { id: 'factorial', fn: 'sgs_factorial_anova', label: 'Two-/three-way ANOVA', designs: ['factorial'], recommended: ['factorial'],
    description: 'Factorial ANOVA (Type III, sum-to-zero contrasts) with partial η² and emmeans simple-effect contrasts.',
    fields: [{ arg: 'value', label: 'Value', kind: 'column', numeric: true, required: true, role: 'value' },
      { arg: 'factors', label: 'Factors (2–3)', kind: 'columns', required: true, role: 'group' },
      { arg: 'posthoc_by', label: 'Compare within levels of', kind: 'column' },
      { arg: 'type', label: 'Sums of squares', kind: 'choice', default: '3', choices: [{ value: '2', label: 'Type II' }, { value: '3', label: 'Type III' }] },
      { arg: 'p_adjust', label: 'Post-hoc adjustment', kind: 'choice', default: 'tukey', choices: [{ value: 'tukey', label: 'Tukey' }, ...P_ADJUST] }, ALPHA, CONF] },
  { id: 'ancova', fn: 'sgs_factorial_anova', label: 'ANCOVA', designs: ['ancova'], recommended: ['ancova'],
    description: 'Group comparison adjusted for covariates; checks homogeneity of regression slopes; adjusted means via emmeans.',
    fields: [{ arg: 'value', label: 'Value', kind: 'column', numeric: true, required: true, role: 'value' },
      { arg: 'factors', label: 'Group factor', kind: 'columns', required: true, role: 'group' },
      { arg: 'covariates', label: 'Covariate(s)', kind: 'columns', required: true, role: 'covariate' },
      { arg: 'type', label: 'Sums of squares', kind: 'choice', default: '2', choices: [{ value: '2', label: 'Type II' }, { value: '3', label: 'Type III' }] },
      { arg: 'p_adjust', label: 'Post-hoc adjustment', kind: 'choice', default: 'tukey', choices: [{ value: 'tukey', label: 'Tukey' }, ...P_ADJUST] }, ALPHA, CONF] },
  { id: 'rm_anova', fn: 'sgs_rm_anova', label: 'Repeated-measures ANOVA', designs: ['repeated_k', 'longitudinal'],
    description: 'Within-subject ANOVA (complete cases) with Mauchly sphericity test, Greenhouse–Geisser/Huynh–Feldt corrections and adjusted paired post-hoc tests.',
    fields: [{ arg: 'value', label: 'Value', kind: 'column', numeric: true, required: true, role: 'value' },
      { arg: 'within', label: 'Within-subject factor', kind: 'column', required: true, role: 'time' },
      { arg: 'subject', label: 'Subject ID', kind: 'column', required: true, role: 'subject' },
      { arg: 'between', label: 'Between-subject factor (optional)', kind: 'column', role: 'group' },
      { arg: 'levels', label: 'Level order', kind: 'levels', levelOf: 'within' },
      { arg: 'p_adjust', label: 'Post-hoc adjustment', kind: 'choice', default: 'holm', choices: P_ADJUST }, ALPHA, CONF] },
  { id: 'friedman', fn: 'sgs_friedman', label: 'Friedman test', designs: ['repeated_k'],
    description: 'Rank-based repeated-measures test with Kendall\'s W and adjusted Wilcoxon signed-rank post-hoc tests.',
    fields: [{ arg: 'value', label: 'Value', kind: 'column', numeric: true, required: true, role: 'value' },
      { arg: 'within', label: 'Within-subject factor', kind: 'column', required: true, role: 'time' },
      { arg: 'subject', label: 'Subject ID', kind: 'column', required: true, role: 'subject' },
      { arg: 'levels', label: 'Level order', kind: 'levels', levelOf: 'within' },
      { arg: 'p_adjust', label: 'Post-hoc adjustment', kind: 'choice', default: 'holm', choices: P_ADJUST }, ALPHA] },
  { id: 'mixed', fn: 'sgs_mixed_model', label: 'Linear / generalized mixed model', designs: ['longitudinal', 'repeated_k'], recommended: ['longitudinal', 'repeated_k'],
    description: 'lme4/lmerTest mixed model (group × time) using all available observations; Type III F-tests (Satterthwaite) and estimated marginal means contrasts.',
    fields: [{ arg: 'value', label: 'Outcome', kind: 'column', required: true, role: 'value' },
      { arg: 'subject', label: 'Subject ID', kind: 'column', required: true, role: 'subject' },
      { arg: 'time', label: 'Time', kind: 'column', role: 'time' },
      { arg: 'group', label: 'Group', kind: 'column', role: 'group' },
      { arg: 'covariates', label: 'Covariates', kind: 'columns', role: 'covariate' },
      { arg: 'time_as', label: 'Time as', kind: 'choice', default: 'factor', choices: [{ value: 'factor', label: 'Categorical (visit)' }, { value: 'numeric', label: 'Continuous' }] },
      { arg: 'random', label: 'Random effects', kind: 'choice', default: 'intercept', choices: [{ value: 'intercept', label: 'Random intercept per subject' }, { value: 'slope', label: 'Random intercept + slope (numeric time)' }] },
      { arg: 'family', label: 'Outcome family', kind: 'choice', default: 'gaussian', choices: [{ value: 'gaussian', label: 'Continuous (LMM)' }, { value: 'binomial', label: 'Binary (GLMM)' }, { value: 'poisson', label: 'Counts (GLMM)' }] },
      { arg: 'p_adjust', label: 'Contrast adjustment', kind: 'choice', default: 'holm', choices: P_ADJUST }, ALPHA, CONF] },
  { id: 'correlation', fn: 'sgs_correlation', label: 'Correlation (Pearson/Spearman/partial)', designs: ['correlation'], recommended: ['correlation'],
    description: 'Correlation coefficient with CI; optional partial correlation controlling for covariates.',
    fields: [{ arg: 'x', label: 'X', kind: 'column', numeric: true, required: true, role: 'x' }, { arg: 'y', label: 'Y', kind: 'column', numeric: true, required: true, role: 'y' },
      { arg: 'method', label: 'Method', kind: 'choice', default: 'pearson', choices: [{ value: 'pearson', label: 'Pearson' }, { value: 'spearman', label: 'Spearman' }, { value: 'kendall', label: 'Kendall' }] },
      { arg: 'covariates', label: 'Control for (partial)', kind: 'columns', role: 'covariate' }, CONF] },
  { id: 'correlation_matrix', fn: 'sgs_correlation_matrix', label: 'Correlation matrix', designs: ['correlation_matrix'], recommended: ['correlation_matrix'],
    description: 'Pairwise correlations with adjusted p-values.',
    fields: [{ arg: 'vars', label: 'Variables', kind: 'columns', required: true },
      { arg: 'method', label: 'Method', kind: 'choice', default: 'pearson', choices: [{ value: 'pearson', label: 'Pearson' }, { value: 'spearman', label: 'Spearman' }] },
      { arg: 'p_adjust', label: 'Adjustment', kind: 'choice', default: 'holm', choices: P_ADJUST }] },
  { id: 'regression', fn: 'sgs_regression', label: 'Linear / multiple regression', designs: ['regression', 'correlation'], recommended: ['regression'],
    description: 'OLS regression with CIs, R², residual diagnostics, VIF.',
    fields: [{ arg: 'y', label: 'Outcome', kind: 'column', numeric: true, required: true, role: 'y' }, { arg: 'x', label: 'Predictor(s)', kind: 'columns', required: true, role: 'x' }, CONF] },
  { id: 'logistic', fn: 'sgs_regression', label: 'Logistic regression', designs: ['logistic'], recommended: ['logistic'],
    description: 'Binary outcome; odds ratios with profile-likelihood CIs.',
    fields: [{ arg: 'y', label: 'Binary outcome', kind: 'column', required: true, role: 'y' }, { arg: 'x', label: 'Predictor(s)', kind: 'columns', required: true, role: 'x' },
      { arg: 'type', label: 'Model', kind: 'choice', default: 'logistic', choices: [{ value: 'logistic', label: 'Logistic' }] },
      { arg: 'event_level', label: 'Event level', kind: 'level', levelOf: 'y' }, CONF] },
  { id: 'survival', fn: 'sgs_survival', label: 'Kaplan–Meier / log-rank / Cox', designs: ['survival'], recommended: ['survival'],
    description: 'Kaplan–Meier with median survival, log-rank test, Cox hazard ratios and the PH assumption check.',
    fields: [{ arg: 'time', label: 'Time', kind: 'column', numeric: true, required: true, role: 'time' }, { arg: 'event', label: 'Event indicator', kind: 'column', required: true, role: 'event' },
      { arg: 'event_value', label: 'Value meaning "event"', kind: 'level', levelOf: 'event', default: '1' },
      { arg: 'group', label: 'Group', kind: 'column', role: 'group' }, { arg: 'covariates', label: 'Cox covariates', kind: 'columns', role: 'covariate' }, CONF] },
  { id: 'roc', fn: 'sgs_roc', label: 'ROC curve / AUC', designs: ['roc'], recommended: ['roc'],
    description: 'AUC with DeLong CI, Youden threshold; optional DeLong comparison of two markers.',
    fields: [{ arg: 'outcome', label: 'Outcome (binary)', kind: 'column', required: true, role: 'group' }, { arg: 'predictor', label: 'Marker', kind: 'column', numeric: true, required: true, role: 'value' },
      { arg: 'case_level', label: 'Case level', kind: 'level', levelOf: 'outcome' }, { arg: 'predictor2', label: 'Second marker (compare)', kind: 'column', numeric: true }, CONF] },
  { id: 'bland_altman', fn: 'sgs_bland_altman', label: 'Bland–Altman', designs: ['agreement'], recommended: ['agreement'],
    description: 'Bias and limits of agreement with CIs; proportional bias test.',
    fields: [{ arg: 'method1', label: 'Method 1', kind: 'column', numeric: true, required: true }, { arg: 'method2', label: 'Method 2', kind: 'column', numeric: true, required: true }, CONF] },
  { id: 'contingency', fn: 'sgs_contingency', label: 'Chi-squared / Fisher exact', designs: ['contingency'], recommended: ['contingency'],
    description: 'Association test; odds and risk ratios for 2×2 tables.',
    fields: [{ arg: 'row', label: 'Row variable', kind: 'column', required: true }, { arg: 'col', label: 'Column variable', kind: 'column', required: true }, CONF] },
  { id: 'dose_response', fn: 'sgs_dose_response', label: 'Dose–response 4PL (IC50/EC50)', designs: ['dose_response'], recommended: ['dose_response'],
    description: '4-parameter log-logistic fit; IC50/EC50 reported only when estimable.',
    fields: [{ arg: 'dose', label: 'Dose / concentration', kind: 'column', numeric: true, required: true, role: 'x' }, { arg: 'response', label: 'Response', kind: 'column', numeric: true, required: true, role: 'value' },
      { arg: 'group', label: 'Compound / group', kind: 'column', role: 'group' }, { arg: 'max_ci_fold', label: 'Max CI width (fold)', kind: 'number', default: 100 }, CONF] },
  { id: 'qpcr', fn: 'sgs_qpcr', label: 'qPCR ΔΔCt', designs: ['qpcr'], recommended: ['qpcr'],
    description: 'Technical wells averaged per biological sample; ΔCt, ΔΔCt, 2^−ΔΔCt; statistics on ΔCt.',
    fields: [{ arg: 'sample', label: 'Biological sample ID', kind: 'column', required: true, role: 'biological_replicate' }, { arg: 'gene', label: 'Gene', kind: 'column', required: true },
      { arg: 'ct', label: 'Ct', kind: 'column', required: true, role: 'value' }, { arg: 'group', label: 'Group', kind: 'column', required: true, role: 'group' },
      { arg: 'reference_genes', label: 'Reference gene(s)', kind: 'levels', levelOf: 'gene', required: true }, { arg: 'control_group', label: 'Control group', kind: 'level', levelOf: 'group', required: true },
      { arg: 'tech_sd_threshold', label: 'Technical SD flag (Ct)', kind: 'number', default: 0.5 },
      { arg: 'test', label: 'Test on ΔCt', kind: 'choice', default: 'welch', choices: [{ value: 'welch', label: 'Welch t / Welch ANOVA' }, { value: 'anova', label: 'Student t / ANOVA' }, { value: 'kruskal', label: 'Mann–Whitney / Kruskal' }, { value: 'none', label: 'No test' }] },
      { arg: 'p_adjust', label: 'Adjustment', kind: 'choice', default: 'holm', choices: P_ADJUST }] },
];

export function analysesForDesign(design: Design): AnalysisDef[] {
  const list = ANALYSES.filter((a) => a.designs.includes(design));
  return list.sort((a, b) => Number(b.recommended?.includes(design) ?? false) - Number(a.recommended?.includes(design) ?? false));
}

export interface DesignHints {
  hasSubject: boolean;
  nGroups: number;
  nTimepoints: number;
  minPerGroup: number;
}

/** Explanatory notes for a design choice (never selects a test from normality tests). */
export function designGuidance(design: Design, h: DesignHints): string[] {
  const notes: string[] = [];
  if (['paired_2', 'repeated_k', 'longitudinal'].includes(design) && !h.hasSubject) {
    notes.push('This design needs a subject ID column. Rows are never paired by position: assign a Subject ID role first.');
  }
  if (design === 'independent_2' && h.nGroups !== 2) notes.push(`The selected group column has ${h.nGroups} groups; this design needs exactly 2.`);
  if (design === 'independent_k' && h.nGroups < 3) notes.push('With two groups use the two-group design.');
  if (h.minPerGroup > 0 && h.minPerGroup < 6) notes.push(`Smallest group has n = ${h.minPerGroup}. Show individual points; distribution checks have very little power at this size.`);
  if (design === 'independent_2') notes.push("Welch's t-test is the default: it does not assume equal variances and loses little power when they are equal.");
  if (design === 'independent_k') notes.push("Welch's ANOVA with Games–Howell is the robust default. Choose ordinary ANOVA when equal variances are justified by design, or Kruskal–Wallis for ordinal outcomes.");
  if (design === 'longitudinal') notes.push('A mixed model uses all observations (subjects with missing visits are kept). RM-ANOVA drops incomplete subjects.');
  notes.push('Choose the test from the design and the measurement scale. Assumption diagnostics are reported for information and do not switch the test.');
  return notes;
}

export function formatP(p: number | null | undefined, digits = 3): string {
  if (p === null || p === undefined || Number.isNaN(p)) return '—';
  const t = 10 ** -digits;
  if (p < t) return `< ${t.toFixed(digits)}`;
  return p.toFixed(digits);
}

export function formatNum(v: unknown, digits = 4): string {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return String(v);
    if (Number.isInteger(v)) return String(v);
    const a = Math.abs(v);
    if (a !== 0 && (a < 1e-3 || a >= 1e6)) return v.toExponential(3);
    return Number(v.toPrecision(digits)).toString();
  }
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  return String(v);
}
