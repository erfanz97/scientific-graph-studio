# Statistical methods

Choose the experimental design in **Analyze → New analysis**, then select the test and its input columns. The analysis wizard offers choices for the selected design. Normality and variance diagnostics appear in results for interpretation.

| Design | Supported analysis |
| --- | --- |
| Two independent groups | Welch or Student t-test, Mann–Whitney, permutation |
| Two matched conditions | Paired t-test or Wilcoxon signed-rank |
| Three or more independent groups | One-way or Welch ANOVA, Kruskal–Wallis, design-appropriate follow-up tests |
| Crossed or adjusted designs | Type II or III factorial ANOVA and ANCOVA |
| Repeated and longitudinal | Repeated-measures ANOVA, Friedman, linear or generalized mixed models |
| Association and prediction | Correlation, linear and logistic regression, contingency, survival, ROC, Bland–Altman |
| Specialized calculations | qPCR ΔΔCt, HOMA-IR, four-parameter dose–response |

R reports sample sizes, estimates, confidence intervals, numerical p-values, adjusted comparisons, effect sizes, and warnings wherever defined by the method. Review exclusions, missingness, diagnostics, and design assumptions before interpreting results.

Matched analyses require stable subject IDs and unique subject–condition observations. HOMA-IR requires confirmed glucose and insulin units. qPCR averages technical wells within biological samples and uses ΔCt for inference. Dose–response models report EC50 only when supported by the fit.

See [R analysis functions](../r-engine/statistics/sgs_stats.R) and [biomedical analysis functions](../r-engine/biomedical/sgs_biomed.R).
