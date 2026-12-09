import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp, type Services } from '../functions/src/app';
import { ApiError, decode, encode, Store, verifyGoogleToken } from '../functions/src/firebase-rest';
const creator = 'google-person',
  integration = 'storage_integration_123456',
  login = 'creation_request_123456789';
const config = {
  projectId: 'test-project',
  apiKey: 'test-key',
  todoApiKey: 'todo-key',
  todoProjectId: 'todo-source',
  endpointBase: 'https://backend.example/api',
  origins: ['https://setup.example'],
  release: 'test'
};
function setup() {
  const records = new Map<string, Record<string, unknown>>();
  let sourceSignups = 0;
  const makeStore = (token: string) =>
    ({
      get: vi.fn(async (path: string) => {
        const doc = records.get(path);
        if (!doc) throw new ApiError(404, 'NOT_FOUND', 'Missing');
        return doc;
      }),
      list: vi.fn(async () => ({ records: [{ id: integration }] })),
      write: vi.fn(async (path: string, fields: Record<string, unknown>, options: any = {}) => {
        if (options.create && records.has(path))
          throw new ApiError(409, 'ALREADY_EXISTS', 'Already submitted');
        records.set(path, options.patch ? { ...records.get(path), ...fields } : fields);
      }),
      remove: vi.fn(async (path: string) => {
        records.delete(path);
      })
    }) as unknown as Store;
  const services: Services = {
    store: makeStore,
    verify: vi.fn(async (token) => {
      if (token !== 'valid-google-token') throw new ApiError(401, 'SIGN_IN_REQUIRED', 'Sign in');
      return creator;
    }),
    signupTodo: vi.fn(async () => {
      sourceSignups++;
      return {
        localId: 'anonymous-todo-uid',
        idToken: 'todo-token',
        refreshToken: 'private-todo-refresh'
      };
    }),
    signupStorage: vi.fn(async () => ({
      localId: integration,
      idToken: 'storage-token',
      refreshToken: 'storage-refresh'
    })),
    deleteStorage: vi.fn(async () => {}),
    deleteTodo: vi.fn(async () => {}),
    loginStorage: vi.fn(async () => ({
      localId: integration,
      idToken: 'storage-token',
      refreshToken: 'storage-refresh'
    }))
  };
  return {
    app: createApp(config, services),
    services,
    records,
    sourceSignups: () => sourceSignups
  };
}
describe('integration API', () => {
  it('requires Google authentication before side effects', async () => {
    const s = setup();
    await request(s.app)
      .post('/integrations')
      .send({ name: 'Planner', requestId: login })
      .expect(401);
    expect(s.services.signupTodo).not.toHaveBeenCalled();
  });
  it('rejects disallowed browser origins', async () => {
    const s = setup();
    await request(s.app).get('/health').set('Origin', 'https://unrelated.example').expect(403);
  });
  it('validates names before creating identities', async () => {
    const s = setup();
    await request(s.app)
      .post('/integrations')
      .auth('valid-google-token', { type: 'bearer' })
      .send({ name: ' '.repeat(5), requestId: login })
      .expect(400);
    expect(s.services.signupTodo).not.toHaveBeenCalled();
  });
  it('persists Todo credentials privately and returns only the one-time URL', async () => {
    const s = setup();
    const r = await request(s.app)
      .post('/integrations')
      .auth('valid-google-token', { type: 'bearer' })
      .send({ name: ' Meal planner ', requestId: login })
      .expect(201);
    expect(r.body.integration.name).toBe('Meal planner');
    expect(r.body.endpoint).toMatch(new RegExp(`/mcp/${login}/[A-Za-z0-9_-]{43}$`));
    expect(JSON.stringify(r.body)).not.toContain('private-todo-refresh');
    expect(s.records.get(`integrations/${integration}/private/todo`)?.refreshToken).toBe(
      'private-todo-refresh'
    );
  });
  it('does not repeat source signup after a lost-response retry', async () => {
    const s = setup();
    const body = { name: 'Planner', requestId: login };
    await request(s.app)
      .post('/integrations')
      .auth('valid-google-token', { type: 'bearer' })
      .send(body)
      .expect(201);
    await request(s.app)
      .post('/integrations')
      .auth('valid-google-token', { type: 'bearer' })
      .send(body)
      .expect(409);
    expect(s.sourceSignups()).toBe(1);
  });
  it('cleans up both accounts when persistence fails', async () => {
    const s = setup();
    s.services.store = () =>
      ({
        write: async () => {
          throw new Error('not used');
        }
      }) as unknown as Store;
    const services = {
      ...s.services,
      store: (token: string) =>
        token === 'storage-token'
          ? ({
              write: async () => {
                throw new Error('persistence failed');
              }
            } as unknown as Store)
          : s.services.store(token)
    };
    const app = createApp(config, {
      ...services,
      store: (token) =>
        token === 'storage-token'
          ? ({
              write: async () => {
                throw new Error('persistence failed');
              }
            } as unknown as Store)
          : ({ write: async () => {}, remove: async () => {} } as unknown as Store)
    });
    await request(app)
      .post('/integrations')
      .auth('valid-google-token', { type: 'bearer' })
      .send({ name: 'Planner', requestId: login })
      .expect(500);
    expect(s.services.deleteTodo).toHaveBeenCalledWith('todo-token');
    expect(s.services.deleteStorage).toHaveBeenCalledWith('storage-token');
  });
  it('does not expose upstream credential-bearing errors', async () => {
    const s = setup();
    const app = createApp(config, {
      ...s.services,
      signupTodo: async () => {
        throw new Error('secret-token-response');
      }
    });
    const r = await request(app)
      .post('/integrations')
      .auth('valid-google-token', { type: 'bearer' })
      .send({ name: 'Planner', requestId: login })
      .expect(500);
    expect(JSON.stringify(r.body)).not.toContain('secret-token-response');
  });
  it('rejects management by a different creator', async () => {
    const s = setup();
    s.records.set(`integrations/${integration}`, { creatorUid: 'someone-else', name: 'Planner' });
    await request(s.app)
      .patch(`/integrations/${integration}`)
      .auth('valid-google-token', { type: 'bearer' })
      .send({ enabled: false })
      .expect(403);
  });
  it('rejects edits to immutable identity fields', async () => {
    const s = setup();
    s.records.set(`integrations/${integration}`, { creatorUid: creator, name: 'Planner' });
    await request(s.app)
      .patch(`/integrations/${integration}`)
      .auth('valid-google-token', { type: 'bearer' })
      .send({ todoUid: 'spoofed' })
      .expect(400);
  });
  it('serves MCP initialization and identity without disclosing source tokens', async () => {
    const s = setup();
    s.records.set(`integrations/${integration}`, {
      name: 'Planner',
      enabled: true,
      todoUid: 'source-uid'
    });
    const url = `/mcp/${login}/${'x'.repeat(43)}`;
    const init = await request(s.app)
      .post(url)
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-03-26' }
      })
      .expect(200);
    expect(init.body.result.serverInfo.name).toBe('todomcp');
    const r = await request(s.app)
      .post(url)
      .send({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'todo_identity', arguments: {} }
      })
      .expect(200);
    expect(JSON.parse(r.body.result.content[0].text)).toEqual({
      name: 'Planner',
      todoUid: 'source-uid',
      itemToolsAvailable: false
    });
  });
  it('blocks a disabled integration URL', async () => {
    const s = setup();
    s.records.set(`integrations/${integration}`, { enabled: false });
    await request(s.app)
      .post(`/mcp/${login}/${'x'.repeat(43)}`)
      .send({ jsonrpc: '2.0', id: 1, method: 'ping' })
      .expect(403);
  });
});
describe('Firebase token boundaries', () => {
  beforeEach(() => vi.restoreAllMocks());
  const token = (claims: unknown) =>
    `header.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.signature`;
  it('rejects foreign-project and non-Google tokens without lookup', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    await expect(
      verifyGoogleToken('key', 'expected', token({ aud: 'foreign' }))
    ).rejects.toMatchObject({ status: 401 });
    expect(fetch).not.toHaveBeenCalled();
  });
  it('requires lookup verification even when claims look valid', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: { message: 'INVALID_ID_TOKEN' } }), { status: 400 })
    );
    await expect(
      verifyGoogleToken(
        'key',
        'expected',
        token({
          aud: 'expected',
          iss: 'https://securetoken.google.com/expected',
          sub: 'uid',
          firebase: { sign_in_provider: 'google.com' }
        })
      )
    ).rejects.toMatchObject({ status: 401 });
  });
  it('round trips Firestore fields used in the dashboard', () => {
    const d = { creatorUid: 'google-user', enabled: false, count: 3, nested: { hello: 'world' } };
    expect(decode(encode(d))).toEqual(d);
  });
});
