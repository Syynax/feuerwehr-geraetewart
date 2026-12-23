import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// Mitgebaut statt vom CDN – das Add-on läuft auch ohne Internet.
import '@fortawesome/fontawesome-free/css/fontawesome.min.css';
import '@fortawesome/fontawesome-free/css/solid.min.css';
import './index.css';
import { App } from './App';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
