import React from 'react';
import { createRoot } from 'react-dom/client';
import { IconContext } from '@phosphor-icons/react';
import App from './App.tsx';
import '@fontsource-variable/inter';
import './styles/app.css';
import './styles/modern-themes.css';
import './styles/motion.css';
import './styles/workspace.css';
import './styles/compose.css';
import './styles/mail-workspace.css';
import { applyCachedAppearance } from './state/session.ts';

applyCachedAppearance();

const favicon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
function updateTabIcon() {
  if (favicon) favicon.href = document.hidden
    ? '/favicon-inactive.svg?v=envelope-216'
    : '/favicon.svg?v=envelope-216';
}
document.addEventListener('visibilitychange', updateTabIcon);
updateTabIcon();

if ('serviceWorker' in navigator && !import.meta.env.DEV) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js');
  });
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <IconContext.Provider value={{ weight: 'regular', size: 18 }}>
      <App />
    </IconContext.Provider>
  </React.StrictMode>,
);
