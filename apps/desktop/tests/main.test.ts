import { Buffer } from 'node:buffer';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { inspectExport } from '../electron/export/verify';
import { DialogPaths } from '../electron/ipc/paths';
import { callEnvelope, methods } from '../electron/ipc/validation';
import { compareVersions, parseRVersion } from '../electron/r-service/detect';

describe('R discovery', () => {
  it('parses Windows and Unix version messages', () => {
    expect(parseRVersion('R scripting front-end version 4.5.0 (2025-04-11)')).toBe('4.5.0');
    expect(parseRVersion('Rscript (R) version 4.4.1 (2024-06-14)')).toBe('4.4.1');
    expect(parseRVersion('Unavailable')).toBeNull();
    expect(compareVersions('4.10.0', '4.9.9')).toBeGreaterThan(0);
  });
});

describe('IPC boundaries', () => {
  it('grants named file operations for the selected path only', () => {
    const paths = new DialogPaths();
    const selected = resolve('selected', 'data.xlsx');
    paths.grant(selected, 'open:data');
    expect(() => paths.require(selected, 'open:data')).not.toThrow();
    expect(() => paths.require(selected, 'save:xlsx')).toThrow();
    expect(() => paths.require(join(selected, 'another.xlsx'), 'open:data')).toThrow();
  });

  it('validates methods, export names, and structured statistical annotations', () => {
    expect(callEnvelope.safeParse({ id: 'my-request', method: 'shutdown', params: {} }).success).toBe(false);
    expect(methods.export_figure.safeParse({ dir: '.', stem: '../plot', formats: ['png'], data: { columns: [] },
      spec: { chart: 'violin', mapping: {} } }).success).toBe(false);
    expect(methods.plot_code.safeParse({ spec: { chart: 'violin', mapping: {},
      annotation: { mode: 'brackets', analysisId: 'analysis', analysis_code: 'custom source' } } }).success).toBe(false);
    expect(methods.plot_code.safeParse({ spec: { chart: 'violin', mapping: {},
      annotation: { mode: 'brackets', analysisId: 'analysis', analysisSpec: { fn: 'sgs_two_groups', args: {} } } } }).success).toBe(true);
    expect(methods.apply_steps.safeParse({ data: { columns: [] }, steps: [{ op: 'set_cell', args: { row_id: 1, column: 'test', value: null } }] }).success).toBe(true);
  });
});

describe('independent export verification', () => {
  it('rejects incomplete raster files and detects embedded PDF fonts', () => {
    expect(inspectExport(Buffer.alloc(8), 'png').valid).toBe(false);
    expect(inspectExport(Buffer.from('II'), 'tiff').valid).toBe(false);
    expect(inspectExport(Buffer.from('%PDF-1.7\n/BaseFont /ABC+Arial /FontFile2 5 0 R\n%%EOF\n'), 'pdf'))
      .toMatchObject({ valid: true, fonts: ['ABC+Arial'], embeddedFontStreams: 1 });
  });
});
