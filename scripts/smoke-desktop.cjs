const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { join, resolve } = require('node:path');
const { tmpdir } = require('node:os');
const { execFileSync } = require('node:child_process');
const { _electron } = require('playwright-core');

async function main() {
  const temp = await fs.mkdtemp(join(tmpdir(), 'sgs-live-'));
  const rscript = process.env.SGS_RSCRIPT || 'Rscript';
  let ggfigs = process.env.SGS_GGFIGS_DIR || (
    await fs.access(resolve('vendor/gg-figs/assets/gg_pub.R')).then(() => true, () => false)
      ? resolve('vendor/gg-figs') : resolve('../ext/gg-figs')
  );
  const workbook = join(temp, 'observations.xlsx');
  const setup = join(temp, 'fixture.R');
  await fs.writeFile(setup, [
    'group <- rep(c("Control", "Treatment"), each = 8)',
    'group_data <- data.frame(Group = group, Value = c(1,2,2,3,4,4,5,6,9,10,10,11,11,12,12,13))',
    'long_data <- data.frame(Subject = rep(paste0("S",1:8), each=2), Time = rep(0:1, 8), Group = rep(c("Control", "Treatment"), each=8), Value = c(1,2,2,4,3,6,4,6,7,9,8,11,9,12,11,13))',
    'openxlsx::write.xlsx(list(Groups = group_data, Visits = long_data), commandArgs(TRUE)[1])',
  ].join('\n'));
  execFileSync(rscript, [setup, workbook], { windowsHide: true });
  const packaged = process.env.SGS_DESKTOP_EXE;
  const firstRun = process.env.SGS_SMOKE_SETUP === '1';
  const environment = { ...process.env, SGS_GGFIGS_DIR: ggfigs };
  if (firstRun) delete environment.SGS_GGFIGS_DIR;
  const app = await _electron.launch({
    executablePath: packaged || resolve('node_modules/electron/dist', process.platform === 'win32' ? 'electron.exe' : 'electron'),
    args: [...(packaged ? [] : [resolve('apps/desktop')]), '--user-data-dir=' + join(temp, 'profile')],
    env: environment, timeout: 45_000,
  });
  const failures = [];
  const page = await app.firstWindow();
  page.setDefaultTimeout(16_000);
  try {
    page.on('pageerror', (error) => failures.push(error.message));
    page.on('console', (event) => { if (event.type() === 'error') console.error('Renderer:', event.text()); });
    if (firstRun) {
      const setup = page.getByRole('dialog', { name: 'R environment' });
      await setup.getByRole('button', { name: 'Check and configure R' }).click({ timeout: 45_000 });
      await setup.getByText('R completed a test analysis and rendered a test figure.').waitFor({ timeout: 140_000 });
      await setup.getByRole('button', { name: 'Close', exact: true }).last().click();
      const userData = await app.evaluate(({ app }) => app.getPath('userData'));
      ({ ggfigs } = JSON.parse(await fs.readFile(join(userData, 'settings.json'), 'utf8')));
      assert.ok(ggfigs);
    }
    await page.getByText('R connected', { exact: true }).waitFor({ timeout: 45_000 });
    await page.screenshot({ path: join(temp, 'home.png') });
    const output = join(temp, 'publication');
    await fs.mkdir(output);
    const projectPath = join(temp, 'Validation.sgsproj');
    await app.evaluate(({ dialog }, choices) => {
      dialog.showOpenDialog = (_window, options) => Promise.resolve({ canceled: false, filePaths: [
        options.properties.includes('openDirectory') ? choices.output : options.filters[0].extensions.includes('sgsproj') ? choices.projectPath : choices.workbook,
      ] });
      dialog.showSaveDialog = () => Promise.resolve({ canceled: false, filePath: choices.projectPath });
      dialog.showMessageBoxSync = () => 1;
    }, { workbook, output, projectPath });

    const dialog = page.getByRole('dialog');
    const ws = (name) => page.getByRole('navigation', { name: 'Workspaces' }).getByRole('button', { name, exact: true });
    const inspector = page.getByRole('complementary', { name: 'Graph properties' });
    const importSheet = async (sheet) => {
      await page.getByRole('complementary').filter({ has: page.getByText('Untitled project', { exact: true }) }).getByRole('button', { name: 'Import data', exact: true }).click();
      await dialog.getByRole('button', { name: 'Browse files' }).click();
      await dialog.getByRole('option', { name: sheet, exact: true }).waitFor({ state: 'attached' });
      await dialog.getByLabel('Worksheet').selectOption(sheet);
      await dialog.getByRole('button', { name: 'Preview import' }).click();
      await dialog.getByRole('button', { name: 'Import dataset' }).click();
      await dialog.waitFor({ state: 'hidden' });
    };

    await importSheet('Groups');
    await page.getByRole('button', { name: 'Group text', exact: true }).click();
    await dialog.getByLabel('Scientific role').selectOption('group');
    await dialog.getByRole('button', { name: 'Apply changes' }).click();
    await page.getByRole('button', { name: 'Value numeric', exact: true }).click();
    await dialog.getByLabel('Scientific role').selectOption('value');
    await dialog.getByRole('button', { name: 'Apply changes' }).click();
    const cell = page.getByRole('textbox', { name: 'Value, row 1', exact: true });
    await cell.fill('1.5');
    await cell.press('Enter');
    await page.getByRole('button', { name: 'Original', exact: true }).click();
    assert.equal(await cell.inputValue(), '1');
    await page.getByRole('button', { name: 'Working data', exact: true }).click();
    assert.equal(await cell.inputValue(), '1.5');

    await page.getByRole('button', { name: 'New analysis', exact: true }).click();
    await dialog.getByLabel('Experimental design').selectOption('independent_2');
    await dialog.getByRole('button', { name: 'Run analysis' }).click();
    await page.getByRole('heading', { name: 'Effect sizes', exact: true }).waitFor();
    assert.match(await page.getByText('Welch', { exact: false }).first().innerText(), /Welch/i);
    await page.getByRole('button', { name: 'New graph', exact: true }).click();
    await page.getByAltText('Violin + box + points', { exact: true }).waitFor({ timeout: 40_000 });
    await inspector.getByLabel('Style preset').selectOption('gg-figs');
    await inspector.getByText('Annotations', { exact: true }).click();
    await inspector.getByLabel('Analysis link').selectOption({ label: 'Two independent groups' });
    await page.getByAltText('Violin + box + points', { exact: true }).waitFor({ timeout: 40_000 });
    await page.screenshot({ path: join(temp, 'graph.png') });
    await page.getByRole('button', { name: 'Export', exact: true }).filter({ has: page.locator('svg') }).first().click();
    await dialog.getByRole('button', { name: 'Choose folder and export' }).click();
    await dialog.getByText('TIFF · Verified').waitFor({ timeout: 40_000 });
    await dialog.getByText('PDF · Verified').waitFor();
    await dialog.getByRole('button', { name: 'Done' }).click();

    await ws('R code').click();
    await page.locator('.r-code code').getByText('annotation_result', { exact: false }).first().waitFor();
    await page.getByRole('button', { name: 'Export R project', exact: true }).click();
    await page.getByText('R project saved to', { exact: false }).waitFor({ timeout: 40_000 });
    const exported = (await fs.readdir(output)).find((name) => name.startsWith('SGS-R-project-'));
    assert.ok(exported);
    const exportedPath = join(output, exported);
    execFileSync(rscript, ['run_all.R'], { cwd: exportedPath, env: { ...process.env, SGS_GGFIGS_DIR: ggfigs },
      windowsHide: true, stdio: 'pipe', timeout: 60_000 });
    assert.ok((await fs.readdir(join(exportedPath, 'figures'))).some((name) => name.endsWith('.tiff')));

    await importSheet('Visits');
    await page.getByRole('button', { name: 'New graph', exact: true }).click();
    await inspector.getByLabel('Chart type').selectOption('paired');
    await inspector.getByLabel('Condition *').selectOption('Time');
    await inspector.getByLabel('Y (value) *').selectOption('Value');
    await inspector.getByLabel('Subject ID *').selectOption('Subject');
    await page.getByAltText('Violin + box + points', { exact: true }).waitFor({ timeout: 40_000 });
    await inspector.getByLabel('Chart type').selectOption('line_error');
    await inspector.getByLabel('Time *').selectOption('Time');
    await inspector.locator('label:has(> span:text-is("Group")) select').selectOption('Group');
    await page.getByAltText('Violin + box + points', { exact: true }).waitFor({ timeout: 40_000 });
    await page.getByRole('button', { name: 'Save project', exact: true }).first().click();
    await page.getByText('Unsaved changes', { exact: true }).waitFor({ state: 'hidden' });
    const saved = JSON.parse(await fs.readFile(projectPath, 'utf8'));
    assert.equal(saved.datasets.length, 2);
    assert.equal(saved.datasets[0].original.find((column) => column.name === 'Value').values[0], 1);
    assert.equal(saved.datasets[0].current.find((column) => column.name === 'Value').values[0], 1.5);
    assert.equal(saved.graphs[0].spec.annotation.mode, 'brackets');
    await page.getByRole('button', { name: 'Open project', exact: true }).click();
    await page.getByRole('heading', { name: 'observations · Groups' }).waitFor();
    assert.deepEqual(failures, []);
    console.log(JSON.stringify({ passed: true, temp, projectPath, exportedPath }));
  } catch (error) {
    console.error(await page.locator('main').innerText());
    await page.screenshot({ path: join(temp, 'failure.png') });
    console.error('Screenshot:', join(temp, 'failure.png'));
    throw error;
  } finally { await app.close(); }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
