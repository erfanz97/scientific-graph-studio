# Statistical results are validated against independent base-R / reference
# package calculations on known datasets.

set.seed(2024)
three <- data.frame(group = factor(rep(c("Ctrl", "Low", "High"), each = 8), levels = c("Ctrl", "Low", "High")),
                    value = c(rnorm(8, 10, 1), rnorm(8, 11, 1.5), rnorm(8, 13.5, 2.5)))
two <- droplevels(three[three$group != "High", ])

test_that("gg-figs loads and passes the adapter manifest", {
  expect_true(isTRUE(GGFIGS$loaded), info = GGFIGS$error)
  expect_length(ggfigs_verify(), 0)
})

test_that("automatic test selection from normality is refused", {
  expect_error(ggfigs_compare_groups(three, "value", "group", method = "auto"), "explicit test")
})

test_that("descriptives match base R", {
  r <- sgs_descriptives(three, "value", "group")
  tab <- r$tables$descriptives
  ctrl <- three$value[three$group == "Ctrl"]
  expect_equal(tab$mean[1], mean(ctrl))
  expect_equal(tab$sd[1], sd(ctrl))
  expect_equal(tab$se[1], sd(ctrl) / sqrt(8))
  expect_equal(tab$median[1], median(ctrl))
  expect_equal(tab$iqr[1], IQR(ctrl))
  expect_equal(c(tab$ci_low[1], tab$ci_high[1]), as.numeric(t.test(ctrl)$conf.int))
  expect_equal(tab$geometric_mean[1], exp(mean(log(ctrl))))
})

test_that("Welch and Student t-tests match t.test; Cohen's d matches the pooled-SD formula", {
  x <- two$value[two$group == "Ctrl"]; y <- two$value[two$group == "Low"]
  w <- sgs_two_groups(two, "value", "group", method = "welch")
  ref <- t.test(x, y)
  expect_equal(w$tests$p, ref$p.value)
  expect_equal(w$tests$statistic, unname(ref$statistic))
  expect_equal(c(w$estimates$ci_low[1], w$estimates$ci_high[1]), as.numeric(ref$conf.int))
  s <- sgs_two_groups(two, "value", "group", method = "student")
  expect_equal(s$tests$p, t.test(x, y, var.equal = TRUE)$p.value)
  sp <- sqrt(((8 - 1) * var(x) + (8 - 1) * var(y)) / 14)
  expect_equal(s$effect_sizes$value[1], (mean(x) - mean(y)) / sp, tolerance = 1e-8)
  expect_equal(s$effect_sizes$value[2], (mean(x) - mean(y)) / sp * (1 - 3 / (4 * 14 - 1)), tolerance = 1e-3)
})

test_that("Mann-Whitney and exact permutation tests are correct", {
  m <- sgs_two_groups(two, "value", "group", method = "mann_whitney")
  x <- two$value[two$group == "Ctrl"]; y <- two$value[two$group == "Low"]
  expect_equal(m$tests$p, wilcox.test(x, y, exact = TRUE)$p.value)
  # rank-biserial = 2 * U / (n1 n2) - 1
  U <- unname(wilcox.test(x, y)$statistic)
  expect_equal(m$effect_sizes$value[1], 2 * U / 64 - 1, tolerance = 1e-8)
  tiny <- data.frame(g = rep(c("a", "b"), each = 3), v = c(1, 2, 3, 4, 5, 6))
  p <- sgs_two_groups(tiny, "v", "g", method = "permutation")
  expect_equal(p$tests$p, 2 / 20)
  expect_match(p$tests$test, "exact")
})

test_that("paired tests pair by subject ID, not by row order", {
  set.seed(3)
  d <- data.frame(id = rep(sprintf("s%d", 1:10), 2), cond = rep(c("pre", "post"), each = 10), y = c(rnorm(10, 5), rnorm(10, 6)))
  shuffled <- d[sample(nrow(d)), ]
  r <- sgs_paired(shuffled, "y", "cond", "id", levels = c("pre", "post"))
  pre <- d$y[d$cond == "pre"]; post <- d$y[d$cond == "post"]
  ref <- t.test(pre, post, paired = TRUE)
  expect_equal(r$tests$p, ref$p.value)
  expect_equal(r$effect_sizes$value[1], mean(pre - post) / sd(pre - post), tolerance = 1e-8)
  w <- sgs_paired(shuffled, "y", "cond", "id", method = "wilcoxon", levels = c("pre", "post"))
  expect_equal(w$tests$p, wilcox.test(pre, post, paired = TRUE)$p.value)
  # incomplete subject is excluded and reported
  r2 <- sgs_paired(d[-1, ], "y", "cond", "id", levels = c("pre", "post"))
  expect_equal(r2$n$n[3], 9)
  expect_true(any(grepl("lack a value", r2$warnings)))
  expect_error(sgs_paired(d, "y", "cond", subject = "", levels = c("pre", "post")), "subject")
})

test_that("one-way ANOVA / Welch / Kruskal match base R and reference post-hoc tests", {
  a <- sgs_oneway(three, "value", "group", method = "anova")
  fit <- aov(value ~ group, data = three)
  expect_equal(a$tests$p, summary(fit)[[1]][["Pr(>F)"]][1])
  tk <- TukeyHSD(fit)$group
  expect_equal(sort(a$pairwise$p_adj), sort(unname(tk[, "p adj"])), tolerance = 1e-10)
  expect_false(any(is.na(a$pairwise$ci_low)))
  w <- sgs_oneway(three, "value", "group", method = "welch")
  expect_equal(w$tests$p, oneway.test(value ~ group, data = three)$p.value)
  gh <- rstatix::games_howell_test(three, value ~ group)
  expect_equal(sort(w$pairwise$p_adj), sort(gh$p.adj), tolerance = 1e-3)
  k <- sgs_oneway(three, "value", "group", method = "kruskal")
  expect_equal(k$tests$p, kruskal.test(value ~ group, data = three)$p.value)
  dn <- rstatix::dunn_test(three, value ~ group, p.adjust.method = "holm")
  expect_equal(sort(k$pairwise$p_adj), sort(dn$p.adj), tolerance = 1e-6)
  d <- sgs_oneway(three, "value", "group", method = "anova", posthoc = "dunnett", control = "Ctrl")
  expect_equal(nrow(d$pairwise), 2)
  b <- sgs_oneway(three, "value", "group", method = "anova", posthoc = "bonferroni")
  expect_equal(b$pairwise$p_adj, pmin(1, b$pairwise$p * 3))
  s <- sgs_oneway(three, "value", "group", method = "anova", posthoc = "sidak")
  expect_equal(s$pairwise$p_adj, 1 - (1 - s$pairwise$p)^3)
})

test_that("two-way ANOVA matches car::Anova type III", {
  set.seed(5)
  d <- expand.grid(drug = c("A", "B"), dose = c("lo", "mid", "hi"), rep = 1:6)
  d$y <- rnorm(nrow(d), 10 + (d$drug == "B") * 2 + (d$dose == "hi") * 1.5)
  r <- sgs_factorial_anova(d, "y", c("drug", "dose"), type = 3)
  op <- options(contrasts = c("contr.sum", "contr.poly")); on.exit(options(op))
  ref <- car::Anova(lm(y ~ drug * dose, data = d), type = 3)
  expect_equal(r$tests$p, ref$`Pr(>F)`[2:4], tolerance = 1e-10)
})

test_that("RM-ANOVA, Friedman and mixed models match references", {
  set.seed(7)
  d <- expand.grid(id = sprintf("s%02d", 1:12), time = c("t0", "t1", "t2"), stringsAsFactors = FALSE)
  d$y <- rnorm(nrow(d), 10 + (d$time == "t2") * 2) + rep(rnorm(12, 0, 2), 3)
  r <- sgs_rm_anova(d, "y", "time", "id", levels = c("t0", "t1", "t2"))
  ref <- summary(aov(y ~ factor(time) + Error(factor(id) / factor(time)), data = d))
  expect_equal(r$tests$p[1], ref[[2]][[1]][["Pr(>F)"]][1], tolerance = 1e-10)
  expect_true(!is.null(r$assumptions) && grepl("Mauchly", r$assumptions$check[1]))
  f <- sgs_friedman(d, "y", "time", "id", levels = c("t0", "t1", "t2"))
  Y <- matrix(d$y[order(d$time, d$id)], ncol = 3)
  expect_equal(f$tests$p, friedman.test(Y)$p.value)
  d$group <- ifelse(as.integer(sub("s", "", d$id)) <= 6, "ctrl", "trt")
  mm <- sgs_mixed_model(d, "y", subject = "id", time = "time", group = "group")
  op <- options(contrasts = c("contr.sum", "contr.poly")); on.exit(options(op))
  ref_m <- anova(lmerTest::lmer(y ~ group * time + (1 | id), data = d), type = 3)
  expect_equal(mm$tests$p, ref_m$`Pr(>F)`, tolerance = 1e-8)
  expect_true(nrow(mm$pairwise) == 3)  # group contrast at each of 3 time points
})

test_that("correlations, regression and logistic regression match references", {
  set.seed(9)
  d <- data.frame(x = rnorm(30), z = rnorm(30)); d$y <- 0.6 * d$x + 0.3 * d$z + rnorm(30, 0, 0.5)
  c1 <- sgs_correlation(d, "x", "y")
  expect_equal(c1$tests$p, cor.test(d$x, d$y)$p.value)
  pc <- sgs_correlation(d, "x", "y", covariates = "z")
  rxy <- cor(d$x, d$y); rxz <- cor(d$x, d$z); ryz <- cor(d$y, d$z)
  expect_equal(pc$estimates$estimate, (rxy - rxz * ryz) / sqrt((1 - rxz^2) * (1 - ryz^2)), tolerance = 1e-10)
  sp <- sgs_correlation(d, "x", "y", method = "spearman")
  expect_equal(sp$estimates$estimate, cor(d$x, d$y, method = "spearman"))
  lr <- sgs_regression(d, "y", c("x", "z"))
  expect_equal(lr$estimates$estimate, unname(coef(lm(y ~ x + z, data = d))))
  d$event <- as.integer(d$y > median(d$y))
  lg <- sgs_regression(d, "event", "x", type = "logistic")
  expect_equal(lg$estimates$odds_ratio[2], unname(exp(coef(glm(event ~ x, data = d, family = binomial()))[2])))
})

test_that("survival analysis matches survival::survdiff and coxph", {
  d <- survival::lung
  d$status2 <- d$status - 1
  r <- sgs_survival(d, "time", "status2", group = "sex", event_value = 1)
  ref <- survival::survdiff(survival::Surv(time, status2) ~ sex, data = d)
  expect_equal(r$tests$p, pchisq(ref$chisq, 1, lower.tail = FALSE))
  cx <- survival::coxph(survival::Surv(time, status2) ~ factor(sex), data = d)
  expect_equal(r$effect_sizes$value, unname(exp(coef(cx))), tolerance = 1e-8)
})

test_that("ROC AUC equals the Mann-Whitney statistic; Bland-Altman and contingency are correct", {
  set.seed(11)
  d <- data.frame(y = rep(0:1, each = 25), m = c(rnorm(25), rnorm(25, 1)))
  r <- sgs_roc(d, "y", "m")
  U <- unname(wilcox.test(d$m[d$y == 1], d$m[d$y == 0])$statistic)
  expect_equal(r$estimates$estimate, U / (25 * 25), tolerance = 1e-10)
  ba <- sgs_bland_altman(data.frame(a = c(10, 12, 15, 11, 14), b = c(9, 12, 13, 12, 13)), "a", "b")
  diffs <- c(1, 0, 2, -1, 1)
  expect_equal(ba$estimates$estimate, c(mean(diffs), mean(diffs) - qnorm(0.975) * sd(diffs), mean(diffs) + qnorm(0.975) * sd(diffs)))
  ct <- data.frame(a = rep(c("x", "y"), c(40, 40)), b = c(rep(c("p", "q"), c(30, 10)), rep(c("p", "q"), c(15, 25))))
  cr <- sgs_contingency(ct, "a", "b")
  expect_equal(cr$tests$p, chisq.test(table(ct$a, ct$b))$p.value)
  expect_equal(cr$effect_sizes$value[1], (30 * 25) / (10 * 15))
})

test_that("Sidak and FDR adjustments", {
  p <- c(0.01, 0.02, 0.04)
  expect_equal(sgs_p_adjust(p, "sidak"), 1 - (1 - p)^3)
  expect_equal(sgs_p_adjust(p, "fdr"), p.adjust(p, "BH"))
})

test_that("analysis code generation is reproducible and rejects unknown functions", {
  spec <- list(fn = "sgs_oneway", args = list(value = "value", group = "group", method = "welch"))
  code <- sgs_analysis_code(spec)
  expect_equal(code, "sgs_oneway(data, value = \"value\", group = \"group\", method = \"welch\")")
  res <- sgs_run_analysis(three, spec)
  expect_equal(res$tests$p, oneway.test(value ~ group, data = three)$p.value)
  expect_error(sgs_analysis_code(list(fn = "system", args = list())), "Unknown analysis")
  expect_error(sgs_analysis_code(list(fn = "sgs_oneway", args = list(bogus = 1))), "no argument")
})
