// Dev-server-only fixture. Vite's production entry does not import or ship this module.
import { createRoot } from 'react-dom/client';
import { App } from '../../src/App';
import type { Client, Integration } from '../../src/client';
import '../../src/styles.css';
const items: Integration[] = ['Meal planner', 'Weekend projects', 'Reading companion'].map(
  (name, i) => ({
    id: `integration_storage_uid_${i}`,
    name,
    todoUid: `anonymous_todo_identity_${i}`,
    enabled: i < 2,
    createdAt: '2026-12-09T12:00:00Z',
    endpointBase: 'https://example.test/api'
  })
);
const client: Client = {
  onSession: (cb) => {
    cb({ uid: 'creator-test', name: 'Alex Example', email: 'alex@example.test' });
    return () => {};
  },
  signIn: async () => {},
  signOut: async () => {},
  request: async <T,>(path: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      if (new URLSearchParams(location.search).has('fail'))
        throw new Error(
          'Anonymous Todo sign-in is not enabled. Integration creation is waiting for Todo authentication setup.'
        );
      const body = JSON.parse(init.body as string);
      const integration = { ...items[0], id: 'new-integration-uid', name: body.name };
      return {
        integration,
        endpoint: 'https://example.test/api/mcp/test-login-id/test-secret-do-not-use'
      } as T;
    }
    if (init?.method === 'PATCH') {
      const id = path.split('/').at(-1);
      const i = items.find((x) => x.id === id)!;
      Object.assign(i, JSON.parse(init.body as string));
      return { integration: { ...i } } as T;
    }
    return { integrations: items, nextPageToken: null } as T;
  }
};
createRoot(document.getElementById('root')!).render(<App client={client} />);
