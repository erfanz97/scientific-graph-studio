# Scientific Graph Studio

Scientific Graph Studio is a local Windows application for editing experimental data, running R analyses, and producing publication figures. The same generated R code powers previews and exports.

## Get started

1. Install R and open Scientific Graph Studio.
2. Open **Tools → R environment** to verify R, install packages, and download the pinned gg-figs helper if needed.
3. Import a workbook, choose a worksheet, and open the column headings to assign scientific roles and measurement units.
4. Run an analysis, create a graph, and export the figure or a reproducible R project.

The Windows distribution includes an NSIS installer and a portable executable. Both use a local R installation. [Windows builds](docs/BUILD_WINDOWS.md) · [User guide](docs/USER_GUIDE.md)

## Development

Use Node.js 22.12 or later and R 4.5 or later for development. R detection accepts 4.2 and later, subject to package availability.

~~~powershell
npm ci
npx --no-install install-electron
npm run dev
~~~

See [Testing](docs/TESTING.md) for installing R packages, using the pinned helper, and running the end-to-end smoke test.

[Architecture](docs/ARCHITECTURE.md) · [Statistical methods](docs/STATISTICAL_METHODS.md) · [gg-figs integration](docs/GGFIGS_INTEGRATION.md) · [Project format](docs/PROJECT_FORMAT.md) · [Development plan](docs/DEVELOPMENT_PLAN.md) · [Security](SECURITY.md) · [Third-party notices](docs/THIRD_PARTY_LICENSES.md)
