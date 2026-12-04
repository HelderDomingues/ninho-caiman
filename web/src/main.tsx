import React from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { App } from './App';
import { AuthGate } from './auth';
import './style.css';
import { installFonts } from './fonts';
installFonts();

createRoot(document.getElementById('root')!).render(
  <HashRouter>
    <AuthGate>{(session) => <App session={session} />}</AuthGate>
  </HashRouter>,
);
