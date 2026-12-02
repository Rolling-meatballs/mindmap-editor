// Host <-> editor protocol, mirroring the existing extension (loaded/import/
// save/exportToImage). Three kinds of host:
//
//   ide    — VS Code / JetBrains inject window.vscode (acquireVsCodeApi() or
//            the JCEF scheme-handler shim).
//   iframe — a web page embeds the editor in an <iframe>. Messages go to
//            window.parent and are accepted only from it, pinned to the
//            parent's origin (?parentOrigin=… or, failing that, the referrer).
//   self   — standalone dev page; messages loop back to this window and the
//            mock host answers them.
//
// .xmind travels as raw bytes in `fileData` (ArrayBuffer, structured-cloned by
// postMessage). Text formats keep using `importData` / `exportData` strings,
// so older hosts that only know .km are unaffected.
export type HostMessage =
  | { command: 'loaded' }
  | { command: 'import'; importData?: string; extName?: string; fileData?: ArrayBuffer }
  | { command: 'save'; exportData: string; extName?: string; fileData?: ArrayBuffer }
  | { command: 'exportToImage'; exportData: string };

export type HostKind = 'ide' | 'iframe' | 'self';

export interface Host {
  kind: HostKind;
  post(msg: HostMessage): void;
}

function inIframe(): boolean {
  try {
    return window.parent !== window;
  } catch {
    return true;
  }
}

/** Origin of the embedding page, or null if it cannot be determined. */
export function parentOrigin(): string | null {
  const fromQuery = new URLSearchParams(location.search).get('parentOrigin');
  const candidate = fromQuery || document.referrer;
  if (!candidate) return null;
  try {
    return new URL(candidate).origin;
  } catch {
    return null;
  }
}

export function hostKind(): HostKind {
  if (window.vscode?.postMessage) return 'ide';
  return inIframe() ? 'iframe' : 'self';
}

export function getHost(): Host {
  const kind = hostKind();
  if (kind === 'ide') {
    const vscode = window.vscode!;
    return { kind, post: (m) => vscode.postMessage(m) };
  }
  if (kind === 'iframe') {
    const origin = parentOrigin();
    return {
      kind,
      post: (m) => {
        // Never broadcast document content with '*': an unknown embedder
        // gets nothing.
        if (!origin) {
          // eslint-disable-next-line no-console
          console.error('[mindmap] 无法确定宿主页面的 origin，消息未发送', m.command);
          return;
        }
        const transfer = 'fileData' in m && m.fileData ? [m.fileData] : [];
        window.parent.postMessage(m, origin, transfer);
      },
    };
  }
  return { kind, post: (m) => window.postMessage(m, '*') };
}

export function onHostMessage(handler: (m: HostMessage) => void): () => void {
  const kind = hostKind();
  const origin = kind === 'iframe' ? parentOrigin() : null;
  const fn = (e: MessageEvent) => {
    if (kind === 'iframe' && (e.source !== window.parent || e.origin !== origin)) return;
    if (e.data && typeof e.data === 'object' && 'command' in e.data) {
      handler(e.data as HostMessage);
    }
  };
  window.addEventListener('message', fn);
  return () => window.removeEventListener('message', fn);
}
