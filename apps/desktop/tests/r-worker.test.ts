import { tmpdir } from 'node:os';
import { mkdtemp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { expect, test } from 'vitest';
import { detectR } from '../electron/r-service/detect';
import type { Environment } from '../electron/ipc/contract';
import { verifyExport } from '../electron/export/verify';
import { RService } from '../electron/r-service/pool';

const [installation] = await detectR();
test.skipIf(!installation)('real R worker starts, cancels and restarts, then exports verified R files (requires Rscript)', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'sgs-test-'));
  const r = new RService({ rscript: installation.rscript, engineDir: resolve('r-engine'), library: temp }, () => {});
  try {
    const first = await r.call('before', 'ping', {}, 20_000);
    expect(first.result).toMatchObject({ pong: true, protocol: 1 });
    const slow = r.call('cancel-this', 'run_code', { code: 'Sys.sleep(15)' }, 30_000);
    const rejected = expect(slow).rejects.toThrow('cancelled');
    expect(r.cancel('cancel-this')).toBe(true);
    await rejected;
    const second = await r.call('after', 'ping', {}, 20_000);
    expect(second.result).toMatchObject({ pong: true, protocol: 1 });
    expect(second.result).not.toEqual(first.result);

    const env = (await r.call('environment', 'env_status', {}, 30_000)).result as Environment;
    expect(env.ggfigs.loaded, env.ggfigs.error).toBe(true);
    expect(env.missing_required).toEqual([]);

    const data = { columns: [
      { name: 'Group', type: 'text', values: ['A', 'A', 'A', 'B', 'B', 'B'] },
      { name: 'Value', type: 'numeric', values: [1, 2, 4, 3, 5, 6] },
    ] };
    const style = { width_mm: 80, height_mm: 60 };
    const spec = { name: 'Integration figure', chart: 'box_points', mapping: { x: 'Group', y: 'Value' }, style };
    const reply = await r.call('publication', 'export_figure', {
      data, spec, dir: temp, stem: 'publication', formats: ['tiff', 'pdf', 'png'], dpi: 600,
    }, 40_000);
    expect(reply.result).toHaveProperty('files');
    for (const format of ['tiff', 'pdf', 'png']) {
      const result = await verifyExport(join(temp, 'publication.' + format), { widthMm: 80, heightMm: 60, dpi: 600 });
      expect(result.valid, JSON.stringify(result)).toBe(true);
    }
  } finally {
    r.close();
    await rm(temp, { recursive: true, force: true });
  }
}, 160_000);
