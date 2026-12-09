# install_packages.R -- used by the setup wizard. Invoked with an argument vector:
#   Rscript install_packages.R --lib=<dir> --repo=<cran url> pkg1 pkg2 ...
# Package names are validated by the Electron main process against a fixed list
# and validated again here; nothing is evaluated from the arguments.
`%||%` <- function(a, b) if (is.null(a)) b else a
args <- commandArgs(trailingOnly = TRUE)
opt <- function(name, default = NULL) { h <- grep(paste0("^--", name, "="), args, value = TRUE); if (length(h)) sub(paste0("^--", name, "="), "", h[1]) else default }
lib <- opt("lib"); repo <- opt("repo", "https://cloud.r-project.org")
pkgs <- args[!startsWith(args, "--")]
if (!all(grepl("^[A-Za-z][A-Za-z0-9.]*$", pkgs))) stop("Invalid package name.")
if (!grepl("^https://", repo)) stop("Only https repositories are allowed.")
if (!is.null(lib)) { dir.create(lib, recursive = TRUE, showWarnings = FALSE); .libPaths(c(lib, .libPaths())) }
options(repos = c(CRAN = repo), timeout = max(600, getOption("timeout")))
type <- if (.Platform$OS.type == "windows" || Sys.info()[["sysname"]] == "Darwin") "binary" else "source"
todo <- pkgs[!vapply(pkgs, requireNamespace, logical(1), quietly = TRUE)]
cat(sprintf("@@SETUP@@{\"stage\":\"start\",\"todo\":%d}\n", length(todo)))
for (i in seq_along(todo)) {
  p <- todo[i]
  cat(sprintf("@@SETUP@@{\"stage\":\"package\",\"name\":\"%s\",\"i\":%d,\"n\":%d}\n", p, i, length(todo)))
  target <- lib %||% .libPaths()[1]
  ok <- tryCatch({
    utils::install.packages(p, lib = target, type = type, dependencies = c("Depends", "Imports", "LinkingTo"), quiet = TRUE)
    requireNamespace(p, quietly = TRUE)
  }, error = function(e) { message(conditionMessage(e)); FALSE })
  if (!isTRUE(ok) && type == "binary") ok <- tryCatch({ utils::install.packages(p, lib = target, type = "source", quiet = TRUE); requireNamespace(p, quietly = TRUE) }, error = function(e) FALSE)
  cat(sprintf("@@SETUP@@{\"stage\":\"done\",\"name\":\"%s\",\"ok\":%s}\n", p, if (isTRUE(ok)) "true" else "false"))
}
cat("@@SETUP@@{\"stage\":\"finished\"}\n")
