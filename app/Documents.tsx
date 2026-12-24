import { useEffect, useRef, useState } from 'react';
import { Box, Download, FileUp, Info } from 'lucide-react';
import { issuesText, parseOneLine, type OneLine } from '@openline3d/core';
import type { ImportResult } from '@openline3d/import';
import { layoutSheet } from '@openline3d/layout';
import { useSession } from '@openline3d/session';
import { SheetEditor } from '@openline3d/sheet';
import { Dialog } from './Dialog';

function download(filename: string, type: string, data: BlobPart) {
  const a = document.createElement('a');
  const url = URL.createObjectURL(new Blob([data], { type }));
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

const formats = {
  json: ['One-line document', 'application/json'],
  pdf: ['Vector drawing', 'application/pdf'],
  dxf: ['CAD drawing', 'application/dxf'],
  csv: ['Equipment schedule', 'text/csv'],
} as const;
type Format = keyof typeof formats;
const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error);

export function Export({ close }: { close(): void }) {
  const model = useSession((s) => s.model);
  const [error, report] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (format: Format) => {
    setBusy(true);
    report('');
    try {
      const { doc } = model;
      let data: BlobPart;
      if (format === 'json') data = JSON.stringify(doc, null, 2);
      else {
        const writer = await import('@openline3d/import');
        if (format === 'csv') data = writer.exportCsv(doc);
        else if (format === 'pdf') data = writer.exportPdf(doc, layoutSheet(model));
        else data = writer.exportDxf(doc, layoutSheet(model));
      }
      download(doc.id + '.' + format, formats[format][1], data);
      close();
    } catch (error) {
      report(messageOf(error));
      setBusy(false);
    }
  };
  return (
    <Dialog title="Export diagram" close={close}>
      <p className="note">Exports use the document’s initial settings. Simulation events and changes to device states stay in this session.</p>
      <div className="entries">
        {(Object.keys(formats) as Format[]).map((format) => (
          <button key={format} disabled={busy} onClick={() => save(format)}>
            <b>{format.toUpperCase()}</b><span>{formats[format][0]}</span><Download />
          </button>
        ))}
      </div>
      {error && <p className="problem" role="alert">{error}</p>}
    </Dialog>
  );
}

type OpenProps = { initial?: OneLine; close(): void; build(doc: OneLine): void };

export function OpenDocument({ initial, close, build }: OpenProps) {
  const input = useRef<HTMLInputElement>(null);
  const controller = useRef<AbortController | null>(null);
  const [progress, update] = useState<{ done: number; text: string }>();
  const [error, report] = useState('');
  const [result, setResult] = useState<ImportResult>();
  const [doc, change] = useState(initial);
  const [dragging, setDragging] = useState(false);

  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => () => {
    if (result?.underlay) URL.revokeObjectURL(result.underlay.url);
  }, [result]);

  const read = async (file: File) => {
    controller.current?.abort();
    controller.current = new AbortController();
    const { signal } = controller.current;
    report('');
    update({ done: 0, text: 'Opening ' + file.name });
    try {
      const { importFile, LIMITS } = await import('@openline3d/import');
      if (file.size > LIMITS.file) throw new Error('Choose a file smaller than ' + LIMITS.file / 1048576 + ' MB.');
      const data = await file.arrayBuffer();
      if (signal.aborted) return;
      const imported = await importFile({ name: file.name, data }, {
        signal,
        onProgress: (done, text) => { if (!signal.aborted) update({ done, text }); },
      });
      if (signal.aborted) {
        if (imported.underlay) URL.revokeObjectURL(imported.underlay.url);
        return;
      }
      setResult(imported);
      change(imported.doc);
    } catch (error) {
      if (!signal.aborted) report(messageOf(error));
    } finally {
      if (!signal.aborted) update(undefined);
    }
  };
  const template = async () => {
    try {
      const { csvTemplate } = await import('@openline3d/import');
      download('equipment.csv', 'text/csv', csvTemplate());
    } catch (error) {
      report(messageOf(error));
    }
  };
  if (!doc) return (
    <Dialog title="Import a one-line" close={close}>
      {progress ? (
        <div className="progress">
          <span role="status">{progress.text}</span>
          <progress max={1} value={progress.done} />
          <button className="tool outline" onClick={close}>Cancel import</button>
        </div>
      ) : (
        <>
          <input type="file" accept=".json,.pdf,.dxf,.csv" aria-label="Drawing or schedule" ref={input} hidden
            onChange={(e) => { const file = e.target.files?.[0]; if (file) read(file); e.target.value = ''; }} />
          <button
            className={'drop' + (dragging ? ' over' : '')}
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const file = e.dataTransfer.files[0];
              if (file) read(file);
            }}
            onClick={() => input.current?.click()}
          >
            <FileUp />
            <strong>Choose a file or drop it here</strong>
            <span>JSON · Vector PDF · DXF · CSV</span>
          </button>
          {error && <p className="problem" role="alert">{error}</p>}
          <p className="note">Files are processed in this browser. Check the diagram before building the room.</p>
          <button className="tool link" onClick={template}><Download />Download CSV template</button>
        </>
      )}
    </Dialog>
  );

  const commit = () => {
    try {
      const checked = parseOneLine(doc);
      if (!checked.ok) return report(issuesText(checked.issues));
      build(checked.doc);
    } catch (error) {
      report(messageOf(error));
    }
  };
  return (
    <Dialog title={(initial ? 'Edit diagram · ' : 'Review import · ') + doc.name} close={close} wide>
      <div className="review-tools">
        {result && (
          <details>
            <summary><Info /> Import report {result.page && '(page ' + result.page + ')'}</summary>
            <div>
              {result.notes.map((n, i) => <p key={i}>{n}</p>)}
              {result.issues.map((issue, i) => <p key={'issue-' + i}>{issue.text}</p>)}
            </div>
          </details>
        )}
        <span>{doc.nodes.length} items · {doc.edges.length} connections</span>
        <button className="tool" onClick={close}>Cancel</button>
        <button className="tool primary" onClick={commit}><Box />Build room</button>
      </div>
      {error && <p className="problem" role="alert">{error}</p>}
      <SheetEditor doc={doc} underlay={result?.underlay} onChange={(next) => { change(next); report(''); }} />
      <p className="review-note"><Info />{result ? 'Check all symbols and connections against the source. ' : ''}Building starts a new simulation. Export the document to keep your changes.</p>
    </Dialog>
  );
}
