/**
 * Connecting Claude (Traseallo MCP, Nov 29 2026): on the sign in and sign up pages while an AI app's request waits in this tab
 * (lib/mcpConnect.js pendingConnect). Says what happens next and keeps the other way one tap away: sign in ↔ sign up.
 * After either, App.jsx ConnectResume opens the Allow screen again. Shows nothing when no request waits.
 */
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import ClaudeMark from './ClaudeMark';
import { pendingConnect } from '../../lib/mcpConnect';
import './ConnectBanner.css';

export default function ConnectBanner({ mode = 'signup' }) {
  const { t } = useTranslation();
  if (!pendingConnect()) return null;
  const login = mode === 'login';
  return (
    <div className="cbn" role="note">
      <span className="cbn-mark"><ClaudeMark size={20} /></span>
      <span className="cbn-text">
        <b>{t('connectBanner.title', 'Connecting Claude to Traseallo')}</b>
        <small>{login
          ? t('connectBanner.text_login', 'Sign in, then press Allow. Claude comes back ready to answer.')
          : t('connectBanner.text_signup', 'Start your free trial, then press Allow. Claude comes back ready to answer.')}</small>
      </span>
      <Link className="cbn-switch" to={login ? '/signup' : '/login'}>
        {login ? t('connectBanner.new_here', 'New to Traseallo? Sign up') : t('connectBanner.have_account', 'Have an account? Sign in')}
      </Link>
    </div>
  );
}
