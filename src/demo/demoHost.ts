// Reference web host for the iframe-embedded editor. This is the whole
// integration a web app needs: wait for `loaded`, send `import`, handle `save`.
import type { HostMessage } from '../host/hostBridge';

const iframe = document.getElementById('editor') as HTMLIFrameElement;
const input = document.getElementById('file') as HTMLInputElement;
const status = document.getElementById('status')!;
const editorOrigin = new URL(iframe.src, location.href).origin;

let file: { name: string; ext: string; data: ArrayBuffer } | null = null;
let editorReady = false;

function send(msg: HostMessage) {
  const transfer = 'fileData' in msg && msg.fileData ? [msg.fileData] : [];
  iframe.contentWindow!.postMessage(msg, editorOrigin, transfer);
}

function pushFile() {
  if (!file || !editorReady) return;
  if (file.ext === '.xmind') {
    // Send a copy: the buffer is transferred and we may need it again.
    send({ command: 'import', extName: '.xmind', fileData: file.data.slice(0) });
  } else {
    send({ command: 'import', extName: '.km', importData: new TextDecoder().decode(file.data) });
  }
  status.textContent = `已打开 ${file.name}`;
}

input.addEventListener('change', async () => {
  const f = input.files?.[0];
  if (!f) return;
  const ext = f.name.slice(f.name.lastIndexOf('.')).toLowerCase();
  file = { name: f.name, ext, data: await f.arrayBuffer() };
  pushFile();
});

window.addEventListener('message', (e: MessageEvent<HostMessage>) => {
  if (e.source !== iframe.contentWindow || e.origin !== editorOrigin) return;
  const m = e.data;
  if (m.command === 'loaded') {
    editorReady = true;
    pushFile();
  } else if (m.command === 'save') {
    const name = file?.name ?? 'mindmap.km';
    const blob = m.fileData
      ? new Blob([m.fileData], { type: 'application/vnd.xmind.workbook' })
      : new Blob([m.exportData], { type: 'application/json' });
    const outName = m.fileData ? name : name.replace(/\.xmind$/i, '.km');
    // Keep the saved bytes so a reload re-opens the edited version.
    if (m.fileData && file) file = { ...file, data: m.fileData.slice(0) };
    (window as unknown as { __lastSave?: { name: string; blob: Blob } }).__lastSave = { name: outName, blob };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = outName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    status.textContent = `已保存 ${outName}（${(blob.size / 1024).toFixed(0)}KB）`;
  }
});
