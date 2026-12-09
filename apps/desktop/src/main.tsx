import React from 'react';
import { createRoot } from 'react-dom/client';
import type { SgsApi } from '../electron/ipc/contract';
import { App } from './app';
import './style.css';

declare global {
  interface Window { sgs: SgsApi }
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
