import '@fontsource-variable/hanken-grotesk';
import '@fontsource-variable/jetbrains-mono';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { APP_NAME, t } from '@wims/core';

function Hello() {
  const [text, setText] = useState(t('Loading…'));
  useEffect(() => {
    fetch('/health')
      .then((r) => r.json() as Promise<{ version: string }>)
      .then((h) => setText(t('Connected to server version {v}', { v: h.version })))
      .catch(() => setText(t('Can’t reach the server.')));
  }, []);
  return (
    <main>
      <h1>{APP_NAME}</h1>
      <p>{text}</p>
    </main>
  );
}
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Hello />
  </StrictMode>,
);
