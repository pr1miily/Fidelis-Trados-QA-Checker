import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { APP_VERSION } from './config/app';
import { SidebarPane } from './layout/SidebarPane';
import { services } from './services';
import { installGlobalErrorHandlers, logInfo, setLogTransport } from './services/diagnostics/logger';
import './styles/tokens.css';
import './styles/themes.css';
import './styles/base.css';
import './styles/components.css';
import './styles/layout.css';
import './styles/screens.css';

// The Trados plug-in also shows the sidebar on its own in the navigation pane; that copy has no bridge and logs nothing.
const sidebarOnly = new URLSearchParams(window.location.search).get('pane') === 'sidebar';
if (!sidebarOnly) {
  setLogTransport(services.platform.diagnostics);
  installGlobalErrorHandlers();
  logInfo('startup', `Fidelis UI ${APP_VERSION} started`, { context: { host: services.platform.host, data: services.mode } });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>{sidebarOnly ? <SidebarPane /> : <App />}</ErrorBoundary>
  </StrictMode>,
);
