import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, type RefObject } from 'react';
import type { IMindEngine } from '../engine/types';

export interface TitleEditorHandle {
  /** Open the editor on the single selected node. */
  start(): void;
}

interface Editing {
  left: number;
  top: number;
  minWidth: number;
  height: number;
  value: string;
}

/**
 * In-place title editing: a textarea laid over the selected node. Opens on
 * double click, F2, and right after a node is inserted (Tab / Enter / toolbar).
 * Enter commits, Shift+Enter adds a line break, Esc cancels, clicking away
 * commits. Composition (Chinese IME) is respected: Enter while composing only
 * confirms the candidate.
 */
export const TitleEditor = forwardRef<TitleEditorHandle, { engine: IMindEngine; container: RefObject<HTMLElement | null> }>(
  function TitleEditor({ engine, container }, ref) {
    const [editing, setEditing] = useState<Editing | null>(null);
    const area = useRef<HTMLTextAreaElement>(null);
    // The value at open time, to skip a no-op commit (keeps the file untouched).
    const original = useRef('');

    const start = useCallback(() => {
      const rect = engine.getSelectedNodeRect();
      const box = container.current?.getBoundingClientRect();
      if (!rect || !box) return;
      const value = engine.getSelectedText();
      original.current = value;
      setEditing({
        left: rect.left - box.left,
        top: rect.top - box.top,
        minWidth: Math.max(rect.width, 80),
        height: Math.max(rect.height, 28),
        value,
      });
    }, [engine, container]);

    useImperativeHandle(ref, () => ({ start }), [start]);

    useEffect(() => {
      const offDbl = engine.on('dblclick', () => {
        if (engine.getSelectedNodeRect()) start();
      });
      const offKey = engine.on('keydown', (e) => {
        const key = (e as { originEvent?: KeyboardEvent }).originEvent?.key;
        if (key === 'F2') start();
        // The engine inserts a node on Tab (child) / Enter (sibling) and selects
        // it; open the editor once that has rendered.
        if (key === 'Tab' || key === 'Enter') setTimeout(start, 0);
      });
      return () => {
        offDbl();
        offKey();
      };
    }, [engine, start]);

    useEffect(() => {
      if (!editing) return;
      const el = area.current;
      el?.focus();
      el?.select();
      // Only on open; typing must not re-select.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [editing === null]);

    const close = (commit: boolean) => {
      if (!editing) return;
      const text = editing.value.trim();
      setEditing(null);
      if (commit && text && text !== original.current) engine.setSelectedText(text);
      engine.focus();
    };

    if (!editing) return null;
    return (
      <textarea
        ref={area}
        aria-label="节点标题"
        value={editing.value}
        rows={Math.max(1, editing.value.split('\n').length)}
        onChange={(e) => setEditing({ ...editing, value: e.target.value })}
        onBlur={() => close(true)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            close(true);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            close(false);
          }
        }}
        style={{ left: editing.left, top: editing.top, minWidth: editing.minWidth, minHeight: editing.height }}
        className="absolute z-20 resize-none rounded-md border-2 border-sky-500 bg-white px-2 py-1 text-sm leading-snug text-slate-900 shadow-lg outline-none [field-sizing:content]"
      />
    );
  },
);
