import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './components/App';
import { ensureRandomUUID } from './utils/randomUuid';
import './index.css';

ensureRandomUUID();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
