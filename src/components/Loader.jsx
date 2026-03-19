import './Loader.css';

const logoSrc = '/assets/images/logos/logo-full-color@3x.png';

export default function Loader({ fullPage = true, size = 'md', message }) {
  const content = (
    <div className={`tl-loader tl-loader--${size}`}>
      <div className="tl-loader__logo-wrap">
        <img src={logoSrc} alt="Traseallo" className="tl-loader__logo" />
        <div className="tl-loader__ring" />
      </div>
      {message && <p className="tl-loader__msg">{message}</p>}
    </div>
  );

  if (!fullPage) return content;

  return <div className="tl-loader__page">{content}</div>;
}
