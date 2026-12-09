import { useEffect, useState } from 'react';
import type { Column, ImportInfo } from '@sgs/data-engine';
import { visibleColumns } from '@sgs/data-engine';
import { Upload } from 'lucide-react';
import { Field, Modal, withoutExtension } from './components';
import { addDataset, message, run } from './state';

export function ImportDialog({ close, initialPath, clipboard = false }: { close: () => void; initialPath?: string; clipboard?: boolean }) {
  const [path, setPath] = useState(initialPath ?? '');
  const [text, setText] = useState('');
  const [header, setHeader] = useState(true);
  const [delim, setDelim] = useState(clipboard ? '\t' : '');
  const [decimal, setDecimal] = useState('.');
  const [sheet, setSheet] = useState('');
  const [object, setObject] = useState('');
  const [choices, setChoices] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ columns: Column[]; info: ImportInfo }>();
  const excel = /\.(xlsx|xlsm|xls)$/i.test(path);
  const rdata = /\.rdata$/i.test(path);
  const delimited = clipboard || /\.(csv|tsv|txt)$/i.test(path);

  useEffect(() => {
    if (!excel && !rdata) return;
    let active = true;
    const listed = excel ? window.sgs.call('list_sheets', { path }).then(({ result }) => result.sheets)
      : window.sgs.call('list_rdata', { path }).then(({ result }) => result.objects);
    void listed.then((items) => {
      if (!active) return;
      setChoices(items);
      if (excel) setSheet(items[0] ?? '');
      else setObject(items[0] ?? '');
    }, (failure) => { if (active) setError(message(failure)); });
    return () => { active = false; };
  }, [path, excel, rdata]);

  async function pick() {
    try {
      const file = await window.sgs.openFile('data');
      if (file) { setError(''); setPath(file); setChoices([]); setSheet(''); setObject(''); setPreview(undefined); }
    } catch (failure) { setError(message(failure)); }
  }

  async function load() {
    setBusy(true);
    setError('');
    try {
      if (clipboard) {
        const { result } = await run('parse_text', { text, header, delim, decimal });
        setPreview({ columns: result.columns, info: { source: 'clipboard', header } });
      } else {
        const { result } = await run('import', { path, header, decimal, ...(sheet ? { sheet } : {}), ...(object ? { object } : {}), ...(delim ? { delim } : {}) });
        setPreview({ columns: result.columns, info: { ...result.import, source: 'file' } });
      }
    } catch (failure) {
      setError(message(failure));
    } finally { setBusy(false); }
  }

  const cols = visibleColumns(preview?.columns ?? []);
  return <Modal title={clipboard ? 'Import clipboard data' : 'Import data'} close={close}>
    <form onSubmit={(event) => {
      event.preventDefault();
      if (!preview) { void load(); return; }
      addDataset(clipboard ? 'Clipboard data' : withoutExtension(path) + (sheet && choices.length > 1 ? ' · ' + sheet : ''), preview.columns, preview.info);
      close();
    }}>
      {clipboard ? <Field title="Paste cells from a spreadsheet"><textarea rows={7} value={text} onChange={(event) => { setText(event.target.value); setPreview(undefined); }} /></Field>
        : <div className="toolbar"><button type="button" onClick={() => void pick()}><Upload size={15} /> Browse files</button><span className="truncate">{path || 'Select Excel, delimited text, SPSS, or R data'}</span></div>}
      {excel && <Field title="Worksheet"><select value={sheet} onChange={(event) => { setSheet(event.target.value); setPreview(undefined); }}>{choices.map((item) => <option key={item}>{item}</option>)}</select></Field>}
      {rdata && <Field title="Data object"><select value={object} onChange={(event) => { setObject(event.target.value); setPreview(undefined); }}>{choices.map((item) => <option key={item}>{item}</option>)}</select></Field>}
      {(excel || delimited) && <label className="check"><input type="checkbox" checked={header} onChange={(event) => { setHeader(event.target.checked); setPreview(undefined); }} /> First row contains column names</label>}
      {delimited && <div className="two-fields">
        <Field title="Delimiter"><select value={delim} onChange={(event) => { setDelim(event.target.value); setPreview(undefined); }}>
          {!clipboard && <option value="">From file format</option>}<option value={'\t'}>Tab</option><option value=",">Comma</option><option value=";">Semicolon</option>
        </select></Field>
        <Field title="Decimal mark"><select value={decimal} onChange={(event) => { setDecimal(event.target.value); setPreview(undefined); }}><option>.</option><option>,</option></select></Field>
      </div>}
      {error && <p className="error">{error}</p>}
      {preview && <div className="table-scroll preview-table"><table className="results-table"><thead><tr>{cols.map((col) => <th key={col.name}>{col.name}</th>)}</tr></thead>
        <tbody>{Array.from({ length: Math.min(cols[0]?.values.length ?? 0, 7) }, (_, index) => <tr key={index}>{cols.map((col) => <td key={col.name}>{String(col.values[index] ?? '—')}</td>)}</tr>)}</tbody></table>
        <p className="muted">{cols[0]?.values.length ?? 0} rows · {cols.length} columns</p></div>}
      <footer><button type="button" onClick={close}>Cancel</button><button type="submit" className="primary" disabled={busy || (clipboard ? !text.trim() : !path) || (excel && !sheet) || (rdata && !object)}>{busy ? 'Reading…' : preview ? 'Import dataset' : 'Preview import'}</button></footer>
    </form>
  </Modal>;
}
