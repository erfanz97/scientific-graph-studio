# Runs the R engine test suite: Rscript r-engine/tests/run_tests.R
args <- commandArgs(trailingOnly = FALSE)
f <- sub("^--file=", "", grep("^--file=", args, value = TRUE)[1])
engine <- normalizePath(file.path(dirname(f), ".."), winslash = "/")
Sys.setenv(SGS_ENGINE_DIR = engine)
testthat::set_max_fails(Inf)
reporter <- "summary"
res <- testthat::test_dir(file.path(engine, "tests", "testthat"), reporter = reporter, stop_on_failure = FALSE)
df <- as.data.frame(res)
cat(sprintf("\nR engine tests: %d passed, %d failed, %d skipped, %d errors\n", sum(df$passed), sum(df$failed), sum(df$skipped), sum(df$error)))
if (sum(df$failed) > 0 || sum(df$error) > 0) quit(status = 1)
