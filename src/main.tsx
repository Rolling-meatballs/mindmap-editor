import { createRoot } from 'react-dom/client';
import { App } from './App';
import { hostKind } from './host/hostBridge';
import { installMockHost } from './host/mockHost';
import './index.css';

// IDE hosts (window.vscode) and embedding web pages (iframe) drive import/save
// themselves. Only stand in with the mock when running standalone (browser dev).
if (hostKind() === 'self') {
  installMockHost();
}

createRoot(document.getElementById('root')!).render(<App />);
