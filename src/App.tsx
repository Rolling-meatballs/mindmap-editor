import { useEffect, useRef, useState } from 'react';
import { MindCanvas } from './canvas/MindCanvas';
import type { IMindEngine, KMJson } from './engine/types';
import { disposeWorkbook, readXmind, writeXmind, type XmindWorkbook } from './format/xmind';
import { getHost, onHostMessage } from './host/hostBridge';
import { type EngineStore } from './store/engineStore';
import { SheetTabs } from './ui/SheetTabs';
import { TitleEditor, type TitleEditorHandle } from './ui/TitleEditor';
import { Toolbar } from './ui/Toolbar';

// An open .xmind: the parsed workbook plus the edited .km of each sheet the
// user has visited (undefined = untouched, written back byte-for-byte).
interface OpenWorkbook {
  wb: XmindWorkbook;
  edits: (KMJson | undefined)[];
  active: number;
}

export function App() {
  const [engine, setEngine] = useState<IMindEngine | null>(null);
  const [store, setStore] = useState<EngineStore | null>(null);
  const [savedLabel, setSavedLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [book, setBook] = useState<OpenWorkbook | null>(null);
  // Mirror for event handlers that must see the latest workbook synchronously.
  const bookRef = useRef<OpenWorkbook | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  const titleEditor = useRef<TitleEditorHandle>(null);
  const host = getHost();

  const replaceBook = (next: OpenWorkbook | null) => {
    if (bookRef.current && bookRef.current.wb !== next?.wb) disposeWorkbook(bookRef.current.wb);
    bookRef.current = next;
    setBook(next);
  };

  useEffect(() => {
    if (!engine) return;
    return onHostMessage((m) => {
      if (m.command !== 'import') return;
      try {
        if (m.fileData && m.extName?.toLowerCase() === '.xmind') {
          const wb = readXmind(new Uint8Array(m.fileData));
          if (!wb.sheets.length) throw new Error('XMind 文件里没有画布');
          replaceBook({ wb, edits: wb.sheets.map(() => undefined), active: 0 });
          engine.importJson(wb.sheets[0].doc);
        } else {
          replaceBook(null);
          engine.importJson(JSON.parse(m.importData ?? '{}'));
        }
        setError(null);
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error('[mindmap] import failed', err);
        setError(`打开失败：${err instanceof Error ? err.message : String(err)}`);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine]);

  const onReady = (e: IMindEngine, s: EngineStore) => {
    setEngine(e);
    setStore(s);
    // Kick the protocol handshake once listeners are wired.
    setTimeout(() => host.post({ command: 'loaded' }), 0);
  };

  /** Fold the canvas into the active sheet's edits. */
  const captureActive = (b: OpenWorkbook): OpenWorkbook => {
    const edits = b.edits.slice();
    edits[b.active] = engine!.exportJson();
    return { ...b, edits };
  };

  const switchSheet = (i: number) => {
    const b = bookRef.current;
    if (!engine || !b || i === b.active) return;
    const captured = captureActive(b);
    const next = { ...captured, active: i };
    replaceBook(next);
    engine.importJson(next.edits[i] ?? b.wb.sheets[i].doc);
  };

  const doSave = () => {
    if (!engine) return;
    const json = engine.exportJson();
    const exportData = JSON.stringify(json ?? {});
    const b = bookRef.current;
    if (!b) {
      host.post({ command: 'save', exportData });
      setSavedLabel(`${(exportData.length / 1024).toFixed(0)}KB`);
      return;
    }
    try {
      const captured = captureActive(b);
      replaceBook(captured);
      const bytes = writeXmind(b.wb, captured.edits);
      const fileData = new Uint8Array(bytes).buffer; // own copy, transferable
      host.post({ command: 'save', exportData, extName: '.xmind', fileData });
      setSavedLabel(`${(bytes.byteLength / 1024).toFixed(0)}KB`);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const readOnly = book?.wb.format === 'xml';

  return (
    <div className="absolute inset-0 flex flex-col bg-white font-sans text-slate-800">
      {engine && store ? (
        <Toolbar
          engine={engine}
          store={store}
          onSave={doSave}
          savedLabel={savedLabel}
          onInserted={() => setTimeout(() => titleEditor.current?.start(), 0)}
          saveDisabledReason={readOnly ? 'XMind 8 格式只能查看，请先用 XMind 另存为新版本格式' : undefined}
        />
      ) : (
        <div className="flex h-11 shrink-0 items-center border-b border-slate-200 bg-slate-50 px-3 text-sm text-slate-500">
          {error ? `引擎初始化失败：${error}` : '加载中…'}
        </div>
      )}
      {engine && error ? (
        <div role="alert" className="border-b border-red-200 bg-red-50 px-3 py-1.5 text-xs text-red-700">
          {error}
        </div>
      ) : null}
      <main ref={mainRef} className="relative flex-1">
        <MindCanvas onReady={onReady} onError={(e) => setError(String(e))} />
        {engine ? <TitleEditor ref={titleEditor} engine={engine} container={mainRef} /> : null}
      </main>
      {book && book.wb.sheets.length > 1 ? (
        <SheetTabs titles={book.wb.sheets.map((s) => s.title)} active={book.active} onSelect={switchSheet} />
      ) : null}
    </div>
  );
}
