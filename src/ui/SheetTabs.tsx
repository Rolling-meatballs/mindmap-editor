interface SheetTabsProps {
  titles: string[];
  active: number;
  onSelect: (index: number) => void;
}

/** Bottom tab strip for multi-sheet XMind workbooks. */
export function SheetTabs({ titles, active, onSelect }: SheetTabsProps) {
  return (
    <nav
      aria-label="画布"
      className="flex h-9 shrink-0 items-stretch gap-0.5 overflow-x-auto border-t border-slate-200 bg-slate-50 px-2"
    >
      {titles.map((title, i) => (
        <button
          key={i}
          type="button"
          onClick={() => onSelect(i)}
          aria-current={i === active ? 'page' : undefined}
          className={
            'max-w-48 shrink-0 truncate border-t-2 px-3 text-xs transition-colors ' +
            (i === active
              ? 'border-slate-800 bg-white font-medium text-slate-900'
              : 'border-transparent text-slate-500 hover:bg-white hover:text-slate-800')
          }
          title={title}
        >
          {title}
        </button>
      ))}
    </nav>
  );
}
