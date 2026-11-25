import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import App from './App';
import './i18n';
import './index.css';
import './styles/rtl.css';
import { enforceSessionOnlyLogin, startIdleWatch } from './lib/authSession';
import { applyUiVersionFromUrl } from './v2/uiVersion';

// "Remember me" unchecked → forget that sign-in once the browser has been closed.
// Runs before the first render so App's session check never sees the dropped token.
enforceSessionOnlyLogin();
// Use tracking: a sign in without "Remember me" ends after 30 minutes without use (lib/authSession.js)
startIdleWatch();
// ?ui=v2 / ?ui=v1 turns the hidden Dashboard 2.0 preview on or off for this browser.
applyUiVersionFromUrl();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <HelmetProvider>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </HelmetProvider>
  </React.StrictMode>
);
