import { Link } from 'react-router-dom';

function ScissorsIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="6" cy="6" r="3" />
      <circle cx="6" cy="18" r="3" />
      <path d="M20 4 8.12 15.88M14.47 14.48 20 20M8.12 8.12 12 12" />
    </svg>
  );
}

// Home page: "Snip" is the h1 plus tagline. Other pages: "Snip" links home and the page has its own h1.
export function Header({ home = false }) {
  return (
    <header className="site-header">
      {home ? (
        <>
          <h1 className="brand"><ScissorsIcon />Snip</h1>
          <p className="tagline">Long links in, short links out. Pick your own name if you like.</p>
        </>
      ) : (
        <Link to="/" className="brand brand-link"><ScissorsIcon />Snip</Link>
      )}
    </header>
  );
}

export function LoadingCard({ text }) {
  return (
    <main className="page">
      <Header />
      <div className="card center-card" role="status" aria-live="polite">
        <span className="spinner" aria-hidden="true" />
        <p>{text}</p>
      </div>
    </main>
  );
}
