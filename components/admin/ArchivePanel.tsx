'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

/** "Tidy up now": hides every listing that closed more than 14 days ago, without waiting for the nightly run. */
export default function ArchivePanel({ stale }: { stale: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [bad, setBad] = useState(false);

  async function run() {
    if (!window.confirm(`Hide ${stale} listings that closed more than 14 days ago? They stay saved and you can show them again.`)) return;
    setBusy(true);
    setBad(false);
    try {
      const res = await fetch('/api/admin/archive', { method: 'POST' });
      const data = (await res.json()) as { ok: boolean; error?: string; hidden?: number };
      if (data.ok) {
        setMsg(`${data.hidden ?? 0} listings hidden.`);
        router.refresh();
      } else {
        setBad(true);
        setMsg(data.error ?? 'Nothing was changed.');
      }
    } catch {
      setBad(true);
      setMsg('Could not reach the server.');
    }
    setBusy(false);
  }

  return (
    <div className="adm__stack">
      <p>
        <button type="button" className="adm__ghost adm__ghost--on" disabled={busy || stale === 0} onClick={() => void run()}>
          {stale === 0 ? 'Nothing to tidy right now' : `Tidy up now (${stale})`}
        </button>
      </p>
      {msg ? (
        <p className={`adm__notice${bad ? ' adm__notice--error' : ' adm__notice--ok'}`} role="status">
          {msg}
        </p>
      ) : null}
    </div>
  );
}
