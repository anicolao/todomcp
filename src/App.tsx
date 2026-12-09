import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Client, Integration, Person } from './client';
import { release } from './config';

const Arrow = () => <span aria-hidden="true">↗</span>;
function Mark() {
  return (
    <span className="mark" aria-hidden="true">
      <svg viewBox="0 0 32 32">
        <path d="m7 16 6 6L26 9" />
        <path d="M25 18v7H6V6h13" />
      </svg>
    </span>
  );
}
const date = (v: string) =>
  new Date(v).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
type Connection = { integration: Integration; endpoint: string };

export function App({ client }: { client: Client }) {
  const [person, setPerson] = useState<Person | null>(null),
    [authLoading, setAuthLoading] = useState(true);
  const [integrations, setIntegrations] = useState<Integration[]>([]),
    [loading, setLoading] = useState(false);
  const [error, setError] = useState(''),
    [toast, setToast] = useState(''),
    [creating, setCreating] = useState(false),
    [name, setName] = useState(''),
    [busy, setBusy] = useState(false);
  const [connection, setConnection] = useState<Connection | null>(null),
    [tab, setTab] = useState('Cursor'),
    [showSecret, setShowSecret] = useState(false);
  const [editing, setEditing] = useState<Integration | null>(null),
    [editName, setEditName] = useState('');
  const renameDialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const active = integrations.filter((i) => i.enabled).length;
  async function load() {
    setLoading(true);
    try {
      const r = await client.request<{ integrations: Integration[]; nextPageToken: string | null }>(
        '/integrations'
      );
      setIntegrations(r.integrations);
      if (r.nextPageToken)
        setError(
          'Showing the first 100 integrations. More are available; pagination will follow in a later release.'
        );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(
    () =>
      client.onSession((p) => {
        setPerson(p);
        setAuthLoading(false);
        setError('');
        if (p) void load();
        else {
          setIntegrations([]);
          setConnection(null);
        }
      }),
    [client]
  );
  useEffect(() => {
    if (creating) {
      dialog.current?.showModal();
      input.current?.focus();
    } else dialog.current?.close();
  }, [creating]);
  useEffect(() => {
    if (editing) renameDialog.current?.showModal();
  }, [editing]);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(''), 3500);
    return () => clearTimeout(id);
  }, [toast]);
  async function login() {
    setError('');
    try {
      await client.signIn();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function create(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await client.request<Connection>('/integrations', {
        method: 'POST',
        body: JSON.stringify({ name: name.trim(), requestId: crypto.randomUUID() })
      });
      setIntegrations((items) => [r.integration, ...items]);
      setConnection(r);
      setCreating(false);
      setName('');
      setToast('Integration created. Copy your connection URL.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function update(item: Integration, fields: { name?: string; enabled?: boolean }) {
    setBusy(true);
    setError('');
    try {
      const r = await client.request<{ integration: Integration }>(`/integrations/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify(fields)
      });
      setIntegrations((items) => items.map((i) => (i.id === item.id ? r.integration : i)));
      setEditing(null);
      setToast(
        fields.name
          ? 'Name updated.'
          : fields.enabled
            ? 'Integration enabled.'
            : 'Integration disabled.'
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setToast('Copied to clipboard.');
    } catch {
      setError('Clipboard is unavailable. Select the text and copy it manually.');
    }
  }
  function closeCreation() {
    if (!busy) {
      setCreating(false);
      setError('');
    }
  }
  const config = connection
    ? JSON.stringify(
        tab === 'VS Code'
          ? {
              servers: { [connection.integration.name]: { type: 'http', url: connection.endpoint } }
            }
          : { mcpServers: { [connection.integration.name]: { url: connection.endpoint } } },
        null,
        2
      )
    : '';
  return (
    <div className="shell">
      <header className="topbar">
        <a className="brand" href={import.meta.env.BASE_URL}>
          <Mark />
          <span>
            todo<span className="brand-light">mcp</span>
          </span>
        </a>
        <nav aria-label="Main navigation">
          <a href="https://github.com/anicolao/todomcp" target="_blank" rel="noreferrer">
            Source <Arrow />
          </a>
          {person ? (
            <button
              className="account"
              onClick={() => {
                setConnection(null);
                void client.signOut();
              }}
              title="Sign out"
            >
              <span className="avatar">{person.name[0]}</span>
              <span>{person.name.split(' ')[0]}</span>
              <span className="signout">Sign out</span>
            </button>
          ) : (
            <button
              className="button small outline"
              disabled={authLoading}
              onClick={() => void login()}
            >
              Sign in with Google <Arrow />
            </button>
          )}
        </nav>
      </header>
      <main>
        <section className="intro">
          <div>
            <div className="eyebrow">
              <span className="dot" /> YOUR LISTS. A LITTLE MORE CONNECTED.
            </div>
            <h1>
              A place for your AI
              <br />
              on your to-do list.
            </h1>
            <p>
              Give each assistant its own identity. Share the lists it needs,
              <br className="desktop" /> and keep every change connected to who made it.
            </p>
          </div>
          <div className="connection-art" aria-hidden="true">
            <div className="art-label">ONE IDENTITY. YOUR CHOICE OF AGENT.</div>
            <div className="art-row">
              <span className="art-node">✳</span>
              <i />
              <span className="art-center">
                <Mark />
              </span>
              <i />
              <span className="art-node check">✓</span>
            </div>
            <div className="art-captions">
              <span>Your assistant</span>
              <span>todomcp</span>
              <span>Your lists</span>
            </div>
          </div>
        </section>
        <section className="workspace" aria-labelledby="integrations-heading">
          <div className="section-heading">
            <div>
              <div className="eyebrow muted">YOUR WORKSPACE</div>
              <h2 id="integrations-heading">
                Integrations <span className="count">{integrations.length}</span>
              </h2>
            </div>
            {person ? (
              <button
                className="button primary"
                onClick={() => {
                  setError('');
                  setCreating(true);
                }}
              >
                ＋ New integration
              </button>
            ) : (
              <span className="private-note">
                <Lock /> Private to your Google account
              </span>
            )}
          </div>
          {error && !creating && (
            <div className="notice error" role="alert">
              {error}
              <button aria-label="Dismiss error" onClick={() => setError('')}>
                ×
              </button>
            </div>
          )}
          {connection && (
            <section className="connection-panel">
              <div className="connection-title">
                <span className="success-icon">✓</span>
                <div>
                  <h3>{connection.integration.name} is ready to connect</h3>
                  <p>This URL is shown once. Anyone with it can use this integration.</p>
                </div>
                <button
                  className="icon-button"
                  onClick={() => setConnection(null)}
                  aria-label="Close connection details"
                >
                  ×
                </button>
              </div>
              <label className="field-label" htmlFor="secret-url">
                Secret MCP URL
              </label>
              <div className="secret-row">
                <input
                  id="secret-url"
                  readOnly
                  type={showSecret ? 'text' : 'password'}
                  value={connection.endpoint}
                />
                <button className="button outline" onClick={() => setShowSecret(!showSecret)}>
                  {showSecret ? 'Hide' : 'Reveal'}
                </button>
                <button className="button primary" onClick={() => void copy(connection.endpoint)}>
                  Copy URL
                </button>
              </div>
              <div className="export-tabs" role="tablist" aria-label="Agent configuration">
                {['Cursor', 'VS Code', 'ChatGPT'].map((t) => (
                  <button role="tab" aria-selected={t === tab} key={t} onClick={() => setTab(t)}>
                    {t}
                  </button>
                ))}
              </div>
              {tab === 'ChatGPT' ? (
                <p className="setup-copy">
                  In your supported ChatGPT web workspace, add a custom MCP connection and paste
                  this URL. Choose no additional authentication: the URL contains the credential.
                  Availability varies by client and workspace; mobile support is not promised by
                  this first release.
                </p>
              ) : (
                <>
                  <p className="setup-copy">
                    Copy into your{' '}
                    {tab === 'Cursor' ? 'MCP configuration' : 'MCP servers configuration'}. Your
                    secret URL is included.
                  </p>
                  <details>
                    <summary>View configuration JSON</summary>
                    <pre>{config}</pre>
                  </details>
                  <button className="text-button" onClick={() => void copy(config)}>
                    Copy {tab} JSON <Arrow />
                  </button>
                </>
              )}
              <div className="share-instruction">
                <span>1</span>
                <p>
                  <strong>Next, share a list in Todo.</strong> This integration's identity is{' '}
                  <code>{connection.integration.todoUid}</code>. Named anonymous sharing requires
                  the companion Todo sharing update.
                </p>
              </div>
            </section>
          )}
          {!person ? (
            <div className="empty-state">
              <div className="empty-symbol">
                <Mark />
                <span>＋</span>
              </div>
              <h3>A separate identity for every assistant.</h3>
              <p>
                Sign in to create your first integration.
                <br />
                Your Google login manages connections; your assistants get their own Todo
                identities.
              </p>
              <button
                className="button primary"
                onClick={() => void login()}
                disabled={authLoading}
              >
                {authLoading ? (
                  'Loading…'
                ) : (
                  <>
                    <GoogleIcon /> Continue with Google
                  </>
                )}
              </button>
              <span className="empty-footnote">
                No local server. No personal Todo credentials to share.
              </span>
            </div>
          ) : loading ? (
            <div className="empty-state" aria-live="polite">
              <div className="spinner" />
              Loading your integrations…
            </div>
          ) : integrations.length === 0 ? (
            <div className="empty-state">
              <div className="empty-symbol">
                <Mark />
                <span>＋</span>
              </div>
              <h3>Your next assistant starts here.</h3>
              <p>
                Create a named integration, then share a Todo list with it.
                <br />
                We'll give you a hosted MCP URL to connect your agent.
              </p>
              <button className="button primary" onClick={() => setCreating(true)}>
                ＋ Create your first integration
              </button>
            </div>
          ) : (
            <>
              <div className="integration-grid">
                {integrations.map((item, index) => (
                  <article className="integration-card" key={item.id}>
                    <div className="card-top">
                      <div className={`integration-symbol color-${index % 3}`}>
                        {item.name[0].toUpperCase()}
                      </div>
                      <span className={`status ${item.enabled ? '' : 'disabled'}`}>
                        <span className="dot" />
                        {item.enabled ? 'Enabled' : 'Disabled'}
                      </span>
                    </div>
                    <h3>{item.name}</h3>
                    <p className="card-kind">Hosted MCP integration</p>
                    <div className="identity">
                      <span>TODO IDENTITY</span>
                      <code title={item.todoUid}>{item.todoUid}</code>
                      <button
                        aria-label={`Copy ${item.name} Todo identity`}
                        onClick={() => void copy(item.todoUid)}
                      >
                        ⧉
                      </button>
                    </div>
                    <div className="card-bottom">
                      <span>Created {date(item.createdAt)}</span>
                      <div>
                        <button
                          className="text-button"
                          disabled={busy}
                          onClick={() => {
                            setEditing(item);
                            setEditName(item.name);
                          }}
                        >
                          Rename
                        </button>
                        <button
                          className="text-button"
                          disabled={busy}
                          onClick={() => void update(item, { enabled: !item.enabled })}
                        >
                          {item.enabled ? 'Disable' : 'Enable'}
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
              <div className="workspace-caption">
                <span className="dot" />
                {active} enabled · Every integration has its own Todo identity
              </div>
            </>
          )}
        </section>
        <section className="how-section" aria-labelledby="how-heading">
          <div>
            <div className="eyebrow muted">A SIMPLE HANDOFF</div>
            <h2 id="how-heading">From a name to a connection.</h2>
          </div>
          <div className="steps">
            {[
              {
                n: '01',
                title: 'Give it a name',
                text: 'Create an identity for a specific assistant or workflow.'
              },
              {
                n: '02',
                title: 'Share your lists',
                text: 'In Todo, share only the lists this integration should use.'
              },
              {
                n: '03',
                title: 'Connect your agent',
                text: 'Paste the hosted URL or copy a client configuration.'
              }
            ].map((s) => (
              <div className="step" key={s.n}>
                <span>{s.n}</span>
                <h3>{s.title}</h3>
                <p>{s.text}</p>
              </div>
            ))}
          </div>
        </section>
        <aside className="release-note">
          <span>FIRST RELEASE</span>
          <p>
            Integration setup, management, and the hosted identity tool. Item inspection and editing
            tools are the next step.
          </p>
          <a href="https://github.com/anicolao/todomcp" target="_blank" rel="noreferrer">
            Follow development <Arrow />
          </a>
        </aside>
      </main>
      <footer>
        <span>
          todomcp <span className="footer-dot">·</span> A small bridge to getting things done.
        </span>
        <div>
          <span className="release">{release}</span>
          <a
            href="https://github.com/anicolao/todomcp/blob/main/LICENSE"
            target="_blank"
            rel="noreferrer"
          >
            GPLv3
          </a>
          <a href="https://todo-firebase-1a740.web.app" target="_blank" rel="noreferrer">
            Open Todo <Arrow />
          </a>
        </div>
      </footer>
      <dialog
        ref={dialog}
        className="modal"
        onCancel={(e) => {
          e.preventDefault();
          closeCreation();
        }}
      >
        <form onSubmit={create}>
          <div className="modal-heading">
            <Mark />
            <button
              type="button"
              className="icon-button"
              disabled={busy}
              onClick={closeCreation}
              aria-label="Close new integration"
            >
              ×
            </button>
          </div>
          <div className="eyebrow muted">A NEW CONNECTION</div>
          <h2>Name your integration.</h2>
          <p>
            Choose a name you'll recognize in Todo's history.
            <br />
            Each integration gets a separate anonymous Todo identity.
          </p>
          <label className="field-label" htmlFor="integration-name">
            Integration name
          </label>
          <input
            ref={input}
            id="integration-name"
            placeholder="e.g. Meal planner"
            maxLength={80}
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={busy}
          />
          <span className="field-hint">Something specific to this assistant or workflow.</span>
          {error && (
            <div className="notice error" role="alert">
              {error}
            </div>
          )}
          <div className="modal-actions">
            <button
              type="button"
              className="button outline"
              onClick={closeCreation}
              disabled={busy}
            >
              Cancel
            </button>
            <button className="button primary" type="submit" disabled={busy || !name.trim()}>
              {busy ? 'Creating identity…' : 'Create integration'} {!busy && <Arrow />}
            </button>
          </div>
        </form>
      </dialog>
      {editing && (
        <dialog
          ref={renameDialog}
          aria-labelledby="rename-heading"
          className="modal rename-modal"
          onCancel={() => setEditing(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void update(editing, { name: editName });
            }}
          >
            <h2 id="rename-heading">Rename integration</h2>
            <label className="field-label" htmlFor="rename-name">
              Integration name
            </label>
            <input
              id="rename-name"
              autoFocus
              maxLength={80}
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              required
            />
            {error && <p role="alert">{error}</p>}
            <div className="modal-actions">
              <button type="button" className="button outline" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button className="button primary" disabled={busy || !editName.trim()}>
                Save name
              </button>
            </div>
          </form>
        </dialog>
      )}
      {toast && (
        <div className="toast" role="status">
          ✓ {toast}
        </div>
      )}
    </div>
  );
}
function GoogleIcon() {
  return (
    <svg className="google-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M21.6 12.23c0-.71-.06-1.39-.18-2.05H12v3.88h5.38a4.6 4.6 0 0 1-2 3.02v2.51h3.24c1.9-1.75 2.98-4.33 2.98-7.36ZM12 22c2.7 0 4.96-.9 6.62-2.41l-3.24-2.51c-.9.6-2.05.97-3.38.97-2.6 0-4.8-1.76-5.6-4.12H3.04v2.59A10 10 0 0 0 12 22ZM6.4 13.93A6 6 0 0 1 6.08 12c0-.67.11-1.32.32-1.93V7.48H3.04A10 10 0 0 0 2 12c0 1.61.39 3.14 1.04 4.52l3.36-2.59ZM12 5.95c1.47 0 2.79.51 3.82 1.5l2.87-2.87A9.6 9.6 0 0 0 12 2a10 10 0 0 0-8.96 5.48L6.4 10.07C7.2 7.71 9.4 5.95 12 5.95Z"
      />
    </svg>
  );
}
function Lock() {
  return (
    <svg width="13" height="15" viewBox="0 0 16 18" fill="none" aria-hidden="true">
      <rect x="2" y="7" width="12" height="9" rx="2" stroke="currentColor" />
      <path d="M5 7V4a3 3 0 0 1 6 0v3" stroke="currentColor" />
    </svg>
  );
}
