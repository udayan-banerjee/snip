import { Link } from 'react-router-dom';
import { Header } from '../components';

export default function NotFoundPage({ title = 'Link not found', message = 'Page not found.' }) {
  return (
    <main className="page">
      <Header />
      <div className="card center-card">
        <h1>{title}</h1>
        <p className="muted">{message}</p>
        <Link to="/" className="btn btn-primary">Make a new link</Link>
      </div>
    </main>
  );
}
