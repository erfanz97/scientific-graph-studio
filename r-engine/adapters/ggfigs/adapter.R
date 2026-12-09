# adapter.R -- the only place that knows where gg-figs lives and what it exports.
#
# gg-figs (https://github.com/erfanz97/gg-figs) is not vendored into this
# repository because it has no license file yet (all rights reserved by
# default). The setup wizard downloads a pinned commit into the user's data
# folder, or the user points the app at a local clone. This adapter:
#   1. finds assets/gg_pub.R,
#   2. sources it (into the global environment, exactly as gg-figs documents),
#   3. checks every helper the app calls against a manifest of required
#      arguments, so an upstream change fails loudly with a clear message
#      instead of producing a wrong figure.
# Update MANIFEST when integrating a new gg-figs version.

GGFIGS_PINNED_COMMIT <- "cb534d0"

GGFIGS_MANIFEST <- list(
  pub_font = c("family", "fallback"),
  pub_family = character(),
  theme_pub = c("base_size", "base_family", "grid", "legend", "border"),
  pub_palette = c("levels", "colors"),
  pub_shapes = c("levels", "shapes"),
  pub_linetypes = c("levels", "linetypes"),
  pub_ordered = c("levels", "from", "to"),
  scale_color_pub = c("palette"),
  scale_fill_pub = c("palette"),
  scale_shape_pub = c("palette"),
  scale_linetype_pub = c("palette"),
  layers_violin_box = c("dodge", "violin_alpha", "box_width", "point_size", "point_alpha", "jitter", "violin", "points", "trim", "seed"),
  layers_raincloud = c("violin_nudge", "box_width", "point_size", "point_alpha", "jitter", "seed"),
  geom_half_violin = c("mapping", "data", "position", "trim", "scale", "side", "nudge"),
  layers_points_mean = c("error", "dodge", "point_size", "point_alpha", "jitter", "bar_width", "mean_width", "seed"),
  summarise_mean_error = c("data", "value", "by", "error"),
  compare_groups = c("data", "value", "group", "method", "p_adjust", "alpha"),
  pairwise_brackets = c("pairwise", "data", "x", "y", "facet", "omnibus_p", "alpha", "label", "start", "step", "tip", "p_col", "digits", "vs"),
  geom_brackets = c("brackets", "text_size", "linewidth"),
  cld_letters = c("pairwise", "group_levels", "p_col", "g1", "g2", "alpha"),
  format_p = c("p", "digits", "prefix"),
  p_stars = c("p", "ns"),
  annotation_y = c("data", "value", "by", "facet", "frac"),
  spread_labels = c("y", "gap"),
  save_pub = c("plot", "stem", "width", "height", "journal", "dir", "formats", "dpi", "aspect", "bg")
)

ggfigs_candidates <- function(extra = NULL) {
  c(extra,
    Sys.getenv("SGS_GGFIGS_DIR", unset = NA),
    file.path(Sys.getenv("SGS_ENGINE_DIR", unset = "."), "..", "vendor", "gg-figs"),
    file.path(Sys.getenv("SGS_ENGINE_DIR", unset = "."), "..", "..", "ext", "gg-figs"))
}

ggfigs_locate <- function(dir = NULL) {
  for (cand in ggfigs_candidates(dir)) {
    if (is.na(cand) || !nzchar(cand)) next
    f <- file.path(cand, "assets", "gg_pub.R")
    if (file.exists(f)) return(normalizePath(f, winslash = "/"))
    if (basename(cand) == "gg_pub.R" && file.exists(cand)) return(normalizePath(cand, winslash = "/"))
  }
  NULL
}

ggfigs_version <- function(path) {
  root <- dirname(dirname(path))
  head_file <- file.path(root, ".git", "HEAD")
  sha <- NA_character_
  if (file.exists(head_file)) {
    ref <- trimws(readLines(head_file, n = 1, warn = FALSE))
    if (startsWith(ref, "ref: ")) {
      rf <- file.path(root, ".git", sub("^ref: ", "", ref))
      if (file.exists(rf)) sha <- substr(trimws(readLines(rf, n = 1, warn = FALSE)), 1, 7)
      else {
        packed <- file.path(root, ".git", "packed-refs")
        if (file.exists(packed)) {
          pr <- readLines(packed, warn = FALSE)
          hit <- grep(sub("^ref: ", "", ref), pr, fixed = TRUE, value = TRUE)
          if (length(hit)) sha <- substr(hit[1], 1, 7)
        }
      }
    } else sha <- substr(ref, 1, 7)
  }
  stamp <- file.path(root, "SGS_GGFIGS_COMMIT")
  if (is.na(sha) && file.exists(stamp)) sha <- substr(trimws(readLines(stamp, n = 1, warn = FALSE)), 1, 7)
  md5 <- unname(tools::md5sum(path))
  list(commit = sha, md5 = md5, path = path, root = root)
}

ggfigs_verify <- function(envir = globalenv()) {
  problems <- character()
  for (fn in names(GGFIGS_MANIFEST)) {
    f <- get0(fn, envir = envir, mode = "function")
    if (is.null(f)) { problems <- c(problems, sprintf("%s() is missing", fn)); next }
    missing_args <- setdiff(GGFIGS_MANIFEST[[fn]], names(formals(f)))
    if (length(missing_args)) problems <- c(problems, sprintf("%s() lacks argument(s): %s", fn, paste(missing_args, collapse = ", ")))
  }
  problems
}

# Sources gg_pub.R once per session. Returns a status list (never throws when
# gg-figs is absent, so the environment report can explain what is missing).
ggfigs_load <- function(dir = NULL, font = "Times New Roman") {
  path <- ggfigs_locate(dir)
  if (is.null(path)) {
    return(list(loaded = FALSE, error = "gg-figs not found. Run the setup wizard to download it or choose a local gg-figs folder."))
  }
  options(ggpub.font.request = font)
  res <- tryCatch({
    suppressWarnings(sys.source(path, envir = globalenv(), keep.source = FALSE))
    NULL
  }, error = function(e) conditionMessage(e))
  if (!is.null(res)) return(list(loaded = FALSE, error = paste("Sourcing gg_pub.R failed:", res), path = path))
  problems <- ggfigs_verify()
  info <- ggfigs_version(path)
  list(loaded = length(problems) == 0, path = path, commit = info$commit, md5 = info$md5, root = info$root,
       pinned_commit = GGFIGS_PINNED_COMMIT, problems = problems,
       error = if (length(problems)) paste("gg-figs API mismatch:", paste(problems, collapse = "; ")) else NULL)
}

# The app always passes an explicit method: gg-figs' method = "auto" chooses the
# test from a Shapiro-Wilk result, which the app does not allow.
ggfigs_compare_groups <- function(data, value, group, method, p_adjust = "holm", alpha = 0.05) {
  if (missing(method) || identical(method, "auto")) stop("An explicit test must be chosen; automatic test selection from normality tests is disabled.", call. = FALSE)
  compare_groups(data, value, group, method = method, p_adjust = p_adjust, alpha = alpha)
}
