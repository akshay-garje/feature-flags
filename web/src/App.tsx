import { useEffect, useState } from 'react';
import { Audience } from './Audience.tsx';
import { FlagPanel } from './FlagPanel.tsx';
import { Shop } from './Shop.tsx';
import { PERSONAS } from './users.ts';
import { useSandbox } from './useSandbox.ts';

const REPO = 'https://github.com/akshay-garje/feature-flags';

export function App() {
  const box = useSandbox();
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<'shop' | 'audience'>('shop');
  const [viewer, setViewer] = useState(PERSONAS[0]);
  const [slow, setSlow] = useState(false);
  const loading = !box.sandbox || !box.client;

  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => setSlow(true), 4000);
    return () => clearTimeout(timer);
  }, [loading]);

  useEffect(() => {
    if (!box.error) return;
    const timer = setTimeout(box.dismissError, 5000);
    return () => clearTimeout(timer);
  }, [box.error, box.dismissError]);

  return (
    <div className="page">
      <header className="top">
        <div>
          <h1>Feature flags</h1>
          <p>
            Flip a flag on the left. The sample shop on the right picks it up
            over a live stream, with no reload.
          </p>
        </div>
        <div className="top-actions">
          <span className={box.updatedAt ? 'live on' : 'live'}>
            {box.updatedAt
              ? `Live · last update ${box.updatedAt.toLocaleTimeString()}`
              : 'Connecting'}
          </span>
          <button className="button ghost" onClick={box.reset}>
            Reset sandbox
          </button>
          <a className="button ghost" href={REPO}>
            Source
          </a>
        </div>
      </header>

      {box.error && (
        <p className="toast" role="alert">
          {box.error}
        </p>
      )}

      {!box.sandbox || !box.client ? (
        <div className="muted loading">
          {box.error ? (
            <button className="button" onClick={box.reset}>
              Try again
            </button>
          ) : (
            <>
              <p>Setting up your sandbox…</p>
              {slow && (
                <p>
                  The demo server sleeps when nobody is using it and takes up to
                  a minute to wake. It stays fast once it is up.
                </p>
              )}
            </>
          )}
        </div>
      ) : (
        <main className="columns">
          <FlagPanel
            flags={box.flags}
            adminKey={box.sandbox.adminKey}
            selected={selected}
            onSelect={setSelected}
            onSave={box.save}
            onCreate={box.create}
            onRemove={(key) => {
              setSelected(null);
              void box.remove(key);
            }}
          />

          <section className="panel">
            <header className="panel-head">
              <div role="tablist" className="tabs">
                <button
                  role="tab"
                  aria-selected={tab === 'shop'}
                  onClick={() => setTab('shop')}
                >
                  Sample shop
                </button>
                <button
                  role="tab"
                  aria-selected={tab === 'audience'}
                  onClick={() => setTab('audience')}
                >
                  Who gets it
                </button>
              </div>
            </header>
            {tab === 'shop' ? (
              <Shop client={box.client} user={viewer} onUser={setViewer} />
            ) : (
              <Audience
                client={box.client}
                flags={box.flags}
                flagKey={selected}
                onFlag={setSelected}
                viewer={viewer}
              />
            )}
          </section>
        </main>
      )}

      <footer className="foot">
        Your sandbox is private to this browser. Open this page in a second tab
        to see both update together.
      </footer>
    </div>
  );
}
