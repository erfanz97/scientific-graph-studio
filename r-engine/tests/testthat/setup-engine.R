engine <- Sys.getenv("SGS_ENGINE_DIR", unset = normalizePath(file.path(testthat::test_path(), "..", "..")))
Sys.setenv(SGS_ENGINE_DIR = engine)
source(file.path(engine, "adapters", "ggfigs", "adapter.R"), local = globalenv())
GGFIGS <- ggfigs_load()
assign("GGFIGS", GGFIGS, envir = globalenv())
for (f in c("core/sgs_data.R", "statistics/sgs_stats.R", "biomedical/sgs_biomed.R", "plots/sgs_plots.R", "plots/codegen_plot.R",
            "plots/gallery.R", "statistics/codegen_analysis.R", "exports/sgs_export.R")) {
  source(file.path(engine, f), local = globalenv())
}
test_out <- file.path(engine, "tests", "output")
dir.create(test_out, showWarnings = FALSE, recursive = TRUE)
