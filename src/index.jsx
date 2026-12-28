// Browser entry point. Jest tests import `App` directly instead.

// Pico.css goes first so any app styles can override it. The bare specifier
// resolves to the package's `main` field, css/pico.min.css.
import '@picocss/pico';

// App styles. Imported after Pico so its :root variables take precedence.
import './index.css';

import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './components/App';

const container = document.getElementById('root');
const root = createRoot(container);
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);