import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { createCloudClient } from './client';
import './styles.css';
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App client={createCloudClient()} />
  </StrictMode>
);
