import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { deleteShortUrl, getStats, updateShortUrl } from '../api';
import NotFoundPage from './NotFoundPage';
import { Header, LoadingCard } from '../components';

export default function StatsPage() {
  const { code } = useParams();
  const navigate = useNavigate();
  const [record, setRecord] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [newUrl, setNewUrl] = useState('');
  const [errors, setErrors] = useState([]);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    let active = true;
    getStats(code)
      .then((r) => { if (active) { setRecord(r); setNewUrl(r.url); } })
      .catch((err) => { if (active) setLoadError(err); });
    return () => { active = false; };
  }, [code]);

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    setErrors([]);
    try {
      const updated = await updateShortUrl(code, newUrl);
      setRecord((r) => ({ ...r, ...updated }));
    } catch (err) {
      setErrors(err.errors ?? ['Something went wrong']);
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!confirming) return setConfirming(true);
    try {
      await deleteShortUrl(code);
      navigate('/');
    } catch (err) {
      setErrors(err.errors ?? ['Something went wrong']);
      setConfirming(false);
    }
  }

  if (loadError?.status === 404)
    return <NotFoundPage message="This link doesn't exist (or was deleted)." />;
  if (loadError) return <NotFoundPage title="Something went wrong" message="Couldn't load stats." />;
  if (!record) return <LoadingCard text="Loading…" />;

  const shortLink = `${location.origin}/${record.shortCode}`;
  return (
    <main className="page">
      <Header />
      <div className="page-title">
        <h1><a href={shortLink}>{shortLink}</a></h1>
        <a className="muted-link" href={record.url}>{record.url}</a>
      </div>

      <dl className="card stats-grid">
        <div className="stat">
          <dt>Visits</dt>
          <dd className="stat-number">{record.accessCount}</dd>
        </div>
        <div className="stat">
          <dt>Created</dt>
          <dd>{new Date(record.createdAt).toLocaleString()}</dd>
        </div>
        <div className="stat">
          <dt>Last updated</dt>
          <dd>{new Date(record.updatedAt).toLocaleString()}</dd>
        </div>
      </dl>

      <form className="card form" onSubmit={save}>
        <h2>Edit destination</h2>
        <div className="field">
          <label htmlFor="edit-url">Destination URL</label>
          <input id="edit-url" className="input" type="url" required value={newUrl}
            onChange={(e) => setNewUrl(e.target.value)} />
        </div>
        {errors.length > 0 && (
          <ul className="error-list" role="alert">{errors.map((m) => <li key={m}>{m}</li>)}</ul>
        )}
        <button className="btn btn-primary btn-block" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
      </form>

      <section className="danger-zone">
        <button type="button" className={`btn btn-danger${confirming ? ' is-confirming' : ''}`} onClick={remove}>
          {confirming ? 'Are you sure? Click again to delete' : 'Delete link'}
        </button>
      </section>

      <Link to="/" className="footer-link">← Shorten another</Link>
    </main>
  );
}
