import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './components/error-boundary';
import { installGlobalErrorHandlers } from './lib/error-report';
import './index.css';

const root = document.getElementById('root');
if (!root) throw new Error('Elemento #root não encontrado');
installGlobalErrorHandlers();

createRoot(root).render(
  <StrictMode>
    <ErrorBoundary onde="app">
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
