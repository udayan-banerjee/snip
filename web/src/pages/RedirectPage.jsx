import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { resolveShortCode } from '../api';
import NotFoundPage from './NotFoundPage';
import { LoadingCard } from '../components';

export default function RedirectPage() {
  const { code } = useParams();
  const [status, setStatus] = useState('loading'); // loading | notfound | error
  const started = useRef(false);

  useEffect(() => {
    // Strict Mode mounts twice in dev; without this guard every visit counts twice.
    if (started.current) return;
    started.current = true;
    resolveShortCode(code)
      .then((record) => {
        const { protocol } = new URL(record.url);
        if (protocol !== 'http:' && protocol !== 'https:') throw new Error('unsafe protocol');
        window.location.replace(record.url);
      })
      .catch((err) => setStatus(err.status === 404 ? 'notfound' : 'error'));
  }, [code]);

  if (status === 'notfound') return <NotFoundPage message="This short link doesn't exist." />;
  if (status === 'error')
    return <NotFoundPage title="Something went wrong" message="We couldn't open this link." />;
  return <LoadingCard text="Taking you there…" />;
}
