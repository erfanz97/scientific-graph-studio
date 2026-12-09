# Build on Windows

Use Node.js 22.12 or later, Git, and an x64 Windows build host. Install R for development and end-to-end checks.

~~~powershell
npm ci
$env:CSC_IDENTITY_AUTO_DISCOVERY = 'false'
npm run dist:win
~~~

The build writes `ScientificGraphStudio-Setup.exe` and `ScientificGraphStudio-Portable.exe` to `apps/desktop/release/`. The NSIS installer uses the current user’s account, offers a destination folder, creates shortcuts, and associates `.sgsproj` files.

The artifacts are unsigned. Windows may show an unsigned-app or SmartScreen prompt. Signed distribution requires a project-provided Windows code-signing credential and a signing-enabled build. Keep credentials outside the checkout.

R and gg-figs are separate installations. The R environment wizard detects R, reports package and font status, and verifies a test analysis and render. Core workflows work offline after setup. Run the package smoke test using `SGS_DESKTOP_EXE` to point to a packaged executable. [Testing](TESTING.md)

A fresh Windows VM is the remaining compatibility check. Testing a packaged executable with an isolated user-data directory helps verify its resources, startup, and R integration on the current system.
