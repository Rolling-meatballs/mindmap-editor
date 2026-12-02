# mindmap-editor

A web mind map editor for `.km` and `.xmind` files, built with React on top of the
BSD-licensed [kityminder-core](https://github.com/fex-team/kityminder-core) engine.
It runs standalone, inside IDE webviews (VS Code / JetBrains JCEF), or embedded in any
web page through an `<iframe>`.

网页脑图编辑器：React 编写，引擎是 BSD 许可的 kityminder-core。支持 `.km` 和 `.xmind`，
可以单独运行、跑在 IDE 的 webview 里，也可以用 iframe 嵌进任何网页。

## Features

- Edit topics in place (double click, F2, or right after Tab/Enter insertion; IME-safe), notes, links, priority, images; templates and zoom.
- **XMind read/write inside the editor.** Opens XMind 2020+ (`content.json`, all sheets)
  and XMind 8 (`content.xml`, read-only). Saving patches the original workbook instead of
  regenerating it: titles, notes, links, priority, fold state and tree shape are written
  back; styles, themes, images, summaries, floating topics, other sheets and every other
  file in the archive are kept as they were.
- Host-agnostic: the editor never touches the file system; the host sends bytes in and
  gets bytes back.

## Develop

```bash
npm install
npm run dev        # http://127.0.0.1:5188/  (standalone, sample document)
                   # http://127.0.0.1:5188/demo.html  (iframe host demo)
npm run build      # dist/  — static files, serve them from any path-agnostic origin root
```

## Embedding protocol

The editor talks to its host with `postMessage`. In an iframe it only sends to and accepts
from `window.parent`, pinned to the parent's origin, taken from the `?parentOrigin=` query
parameter or, failing that, from `document.referrer`. If neither is available it sends
nothing.

| Direction | Message | Notes |
|---|---|---|
| editor → host | `{ command: 'loaded' }` | Editor is ready; send the document now. |
| host → editor | `{ command: 'import', extName: '.xmind', fileData: ArrayBuffer }` | XMind bytes. |
| host → editor | `{ command: 'import', extName: '.km', importData: string }` | `.km` JSON text. |
| editor → host | `{ command: 'save', exportData: string, extName?: '.xmind', fileData?: ArrayBuffer }` | `exportData` is always the `.km` JSON of the current sheet; for XMind `fileData` holds the full workbook. |

A complete host is about 60 lines; see [`demo.html`](demo.html) and
[`src/demo/demoHost.ts`](src/demo/demoHost.ts).

```html
<iframe id="editor" src="/mindmap-editor/index.html?parentOrigin=https://your.app"></iframe>
<script>
  const editor = document.getElementById('editor');
  addEventListener('message', (e) => {
    if (e.source !== editor.contentWindow) return;
    if (e.data.command === 'loaded') {
      editor.contentWindow.postMessage(
        { command: 'import', extName: '.xmind', fileData: bytes }, location.origin);
    }
    if (e.data.command === 'save' && e.data.fileData) upload(e.data.fileData);
  });
</script>
```

## Architecture

- `src/engine/` — `IMindEngine`, the only seam between React and the engine. The
  kityminder adapter is the only file that reads the engine globals.
- `src/store/` — a version counter over engine events, consumed with `useSyncExternalStore`.
- `src/format/xmind.ts` — XMind ⇄ `.km`.
- `src/host/` — host bridge (IDE / iframe / standalone).
- `src/ui/` — toolbar and dialogs (Radix UI + Tailwind).

## License

MIT. The bundled engine files in `public/vendor/` are BSD-3-Clause (Baidu FEX); see
[`LICENSE`](LICENSE).
