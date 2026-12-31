import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { BezelOverlayHost } from './components/BezelOverlay.tsx';
import './index.css';

const isOverlayView =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('view') === 'overlay';

if (isOverlayView) {
  document.documentElement.classList.add('tara-overlay-root');
  document.body.classList.add('tara-overlay-root');
  createRoot(document.getElementById('root')!).render(<BezelOverlayHost />);
} else {
  createRoot(document.getElementById('root')!).render(<App />);
}
