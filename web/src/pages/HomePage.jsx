import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { checkAlias, createShortUrl } from '../api';
import { checkAliasFormat } from '../alias-format';
import { Header } from '../components';

const RECENT_KEY = 'snip:recent';

function loadRecent() {
  try { return JSON.parse(localStorage.getItem(RECENT_KEY)) ?? []; } catch { return []; }
}

function saveRecent(list) {
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch { /* storage unavailable */ }
}

const STATUS_TEXT = { checking: 'Checking…', available: '✓ available', taken: '✗ already taken' };

export default function HomePage() {
  const [url, setUrl] = useState('');
  const [alias, setAlias] = useState('');
  const [remote, setRemote] = useState({ alias: null }); // last server answer for a name
  const [errors, setErrors] = useState([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [copied, setCopied] = useState(false);
  const [recent, setRecent] = useState(loadRecent);

  // Local rules are checked on every render; the server is asked once per typing pause.
  const local = alias.trim() ? checkAliasFormat(alias) : null;
  const lowered = local?.ok && local.alias !== alias.trim() ? `Will be saved as “${local.alias}”. ` : '';
  const name = !local ? { status: 'empty', message: '' }
    : !local.ok ? { status: 'invalid', message: local.error }
    : remote.alias === local.alias ? { status: remote.status, message: lowered + remote.message }
    : { status: 'checking', message: lowered + STATUS_TEXT.checking };
  const checkFor = local?.ok ? local.alias : null;

  useEffect(() => {
    if (!checkFor) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const { available } = await checkAlias(checkFor, controller.signal);
        const status = available ? 'available' : 'taken';
        setRemote({ alias: checkFor, status, message: STATUS_TEXT[status] });
      } catch (err) {
        if (err.name === 'AbortError') return;
        setRemote({ alias: checkFor, status: 'invalid', message: err.errors?.join(', ') ?? 'Could not check name' });
      }
    }, 400);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [checkFor]);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setErrors([]);
    setResult(null);
    try {
      const record = await createShortUrl(url, alias.trim() || undefined);
      setResult(record);
      setUrl('');
      setAlias('');
      const next = [record, ...recent.filter((r) => r.shortCode !== record.shortCode)].slice(0, 10);
      setRecent(next);
      saveRecent(next);
    } catch (err) {
      if (err.status === 409) setRemote({ alias: checkFor, status: 'taken', message: err.errors.join(', ') });
      else setErrors(err.errors ?? ['Something went wrong']);
    } finally {
      setBusy(false);
    }
  }

  async function copy(text) {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  const shortLink = result && `${location.origin}/${result.shortCode}`;
  const blocked = name.status === 'invalid' || name.status === 'taken';

  const hintClass = name.status === 'available' ? 'hint-success'
    : name.status === 'invalid' || name.status === 'taken' ? 'hint-error' : '';

  return (
    <main className="page">
      <Header home />

      <form className="card form" onSubmit={submit}>
        <div className="field">
          <label htmlFor="url">Long URL</label>
          <input id="url" className="input" type="url" required placeholder="https://example.com/very/long/link"
            value={url} onChange={(e) => setUrl(e.target.value)} />
        </div>

        <div className="field">
          <label htmlFor="alias">Custom name (optional)</label>
          <div className="field-prefix">
            <span aria-hidden="true">{location.host}/</span>
            <input id="alias" value={alias} onChange={(e) => setAlias(e.target.value)}
              aria-describedby="alias-status" placeholder="summer-sale" />
          </div>
          <p id="alias-status" className={`hint ${hintClass}`} aria-live="polite">{name.message}</p>
        </div>

        {errors.length > 0 && (
          <ul className="error-list" role="alert">{errors.map((m) => <li key={m}>{m}</li>)}</ul>
        )}
        <button className="btn btn-primary btn-block" disabled={busy || blocked}>
          {busy ? 'Shortening…' : 'Shorten'}
        </button>
      </form>

      {result && (
        <section className="panel-highlight result" aria-labelledby="result-label">
          <div className="result-text">
            <p id="result-label" className="eyebrow">Your short link</p>
            <a className="result-link" href={shortLink}>{shortLink}</a>
          </div>
          <div className="result-actions">
            <button type="button" className="btn btn-dark btn-copy" onClick={() => copy(shortLink)}>
              {copied ? 'Copied!' : 'Copy'}
            </button>
            <Link className="btn btn-secondary" to={`/stats/${result.shortCode}`}>View stats</Link>
          </div>
          <span className="visually-hidden" aria-live="polite">{copied && 'Copied!'}</span>
        </section>
      )}

      {recent.length > 0 && (
        <section className="section">
          <h2>Your recent links</h2>
          <ul className="list-rows">
            {recent.map((r) => (
              <li key={r.shortCode}>
                <div className="row-main">
                  <Link className="row-title" to={`/stats/${r.shortCode}`}>/{r.shortCode}</Link>
                  <span className="row-sub" title={r.url}>{r.url}</span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
