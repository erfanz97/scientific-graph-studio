import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { asWarnings } from './state';
import type { ImageData } from '../electron/ipc/contract';
import type { Row } from '@sgs/statistics-schema';

export function Modal({ title, children, close, description }: { title: string; children: ReactNode; close: () => void; description?: string }) {
  return <Dialog.Root open onOpenChange={(open) => { if (!open) close(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="dialog-overlay" />
      <Dialog.Content className="dialog-content" aria-describedby={description ? 'dialog-description' : undefined}>
        <header><Dialog.Title>{title}</Dialog.Title><Dialog.Close asChild><button className="icon-btn" aria-label="Close"><X size={17} /></button></Dialog.Close></header>
        {description && <Dialog.Description id="dialog-description" className="muted">{description}</Dialog.Description>}
        {children}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}

export function Field({ title, children }: { title: ReactNode; children: ReactNode }) {
  return <label className="field"><span>{title}</span>{children}</label>;
}

export function Empty({ title, children, icon }: { title: string; children?: ReactNode; icon?: ReactNode }) {
  return <div className="empty"><div className="empty-icon">{icon}</div><h2>{title}</h2>{children}</div>;
}

export function Warnings({ items }: { items?: string[] | string | null }) {
  const values = asWarnings(items);
  return values.length ? <ul className="warnings">{values.map((item, index) => <li key={index}>{item}</li>)}</ul> : null;
}

export function ResultsTable({ rows }: { rows: Row[] }) {
  const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  return <div className="table-scroll"><table className="results-table"><thead><tr>{keys.map((key) => <th key={key}>{key.replaceAll('_', ' ')}</th>)}</tr></thead>
    <tbody>{rows.map((row, i) => <tr key={i}>{keys.map((key) => <td key={key}>{row[key] == null ? '—' : String(row[key])}</td>)}</tr>)}</tbody>
  </table></div>;
}

export function Figure({ image, alt }: { image: ImageData; alt: string }) {
  return <img className="r-figure" src={'data:image/png;base64,' + image.base64} alt={alt} draggable={false} />;
}

export const fileName = (path: string) => path.split(/[/\\]/).at(-1) ?? path;
export const withoutExtension = (path: string) => fileName(path).replace(/\.[^.]+$/, '');
