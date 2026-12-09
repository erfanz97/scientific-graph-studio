# gg-figs integration

Scientific Graph Studio uses the gg-figs helper at commit `cb534d0f3671d216506d62543ba652c5238d65a4`. Its R adapter checks upstream function names and required arguments. The helper supplies the publication theme, layered graphs, palette, group comparisons, annotation geometry, and publication export.

The setup wizard downloads the pinned archive to the application’s local data directory. Development checkouts can set `SGS_GGFIGS_DIR` to an existing checkout, or use `vendor/gg-figs`. The full handover also supports `../ext/gg-figs`. The setup archive has a commit stamp for installations without Git metadata.

Generated graph scripts can rerun a linked analysis from a validated function and arguments. These scripts use the selected dataset and check that the analysis applies to the graph’s grouping and outcome. Density plots report small samples. Axis zoom uses ggplot2 coordinates.

The current pin has no redistribution license. The installer and repository use the R adapter and acquire gg-figs separately. An exported R project uses a matching local copy through `SGS_GGFIGS_DIR` or `R/gg_pub.R`. [Upstream source at the pinned revision](https://github.com/erfanz97/gg-figs/tree/cb534d0f3671d216506d62543ba652c5238d65a4)
