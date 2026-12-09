import express, { type Request } from 'express';
import { randomBytes } from 'node:crypto';
import { ApiError, authRequest, Store, verifyGoogleToken, type AuthSession } from './firebase-rest';

export interface Config {
  projectId: string;
  apiKey: string;
  todoApiKey: string;
  todoProjectId: string;
  endpointBase: string;
  origins: string[];
  release: string;
}
export interface Services {
  store: (token: string) => Store;
  verify: (token: string) => Promise<string>;
  signupStorage: (id: string, secret: string) => Promise<AuthSession>;
  signupTodo: () => Promise<AuthSession>;
  deleteStorage: (token: string) => Promise<unknown>;
  deleteTodo: (token: string) => Promise<unknown>;
  loginStorage: (id: string, secret: string) => Promise<AuthSession>;
}
const nameOf = (v: unknown) => {
  if (typeof v !== 'string' || !v.trim() || v.trim().length > 80)
    throw new ApiError(400, 'INVALID_NAME', 'Use a name between 1 and 80 characters.');
  return v.trim();
};
const idOf = (v: unknown) => {
  if (typeof v !== 'string' || !/^[-a-zA-Z0-9_]{20,128}$/.test(v))
    throw new ApiError(400, 'INVALID_ID', 'The integration identifier is invalid.');
  return v;
};
const emailOf = (id: string) => `${id}@integrations.todomcp.invalid`;
const tokenOf = (req: Request) => req.get('authorization')?.replace(/^Bearer /i, '') || '';
const publicRecord = (id: string, record: Record<string, unknown>) => ({
  id,
  name: record.name,
  todoUid: record.todoUid,
  enabled: record.enabled,
  createdAt: record.createdAt,
  endpointBase: record.endpointBase
});

export function createApp(config: Config, injected?: Partial<Services>) {
  const services: Services = {
    store: (token) => new Store(config.projectId, token),
    verify: (token) => verifyGoogleToken(config.apiKey, config.projectId, token),
    signupStorage: (id, secret) =>
      authRequest(config.apiKey, 'signUp', {
        email: emailOf(id),
        password: secret,
        returnSecureToken: true
      }),
    signupTodo: () => authRequest(config.todoApiKey, 'signUp', { returnSecureToken: true }),
    deleteStorage: (token) => authRequest(config.apiKey, 'delete', { idToken: token }),
    deleteTodo: (token) => authRequest(config.todoApiKey, 'delete', { idToken: token }),
    loginStorage: (id, secret) =>
      authRequest(config.apiKey, 'signInWithPassword', {
        email: emailOf(id),
        password: secret,
        returnSecureToken: true
      }),
    ...injected
  };
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff'
    });
    const origin = req.get('origin');
    if (origin) {
      if (!config.origins.includes(origin)) {
        res
          .status(403)
          .json({ error: { code: 'ORIGIN_DENIED', message: 'This origin is not allowed.' } });
        return;
      }
      res.set({
        'Access-Control-Allow-Origin': origin,
        Vary: 'Origin',
        'Access-Control-Allow-Headers':
          'Authorization,Content-Type,MCP-Protocol-Version,Mcp-Session-Id',
        'Access-Control-Allow-Methods': 'GET,POST,PATCH,OPTIONS'
      });
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });
  app.use(express.json({ limit: '16kb' }));
  app.get('/health', (_req, res) =>
    res.json({ status: 'ok', service: 'todomcp', release: config.release })
  );
  app.get('/capabilities', (_req, res) =>
    res.json({ transport: 'streamable-http', tools: ['todo_identity'], itemTools: false })
  );
  app.get('/integrations', async (req, res) => {
    const token = tokenOf(req);
    const uid = await services.verify(token);
    const store = services.store(token);
    const index = await store.list(`users/${uid}/integrations`);
    const records = await Promise.all(
      index.records.map(async (ref) => {
        try {
          return publicRecord(ref.id, await store.get(`integrations/${ref.id}`));
        } catch (e) {
          if (e instanceof ApiError && e.status === 404) return null;
          throw e;
        }
      })
    );
    res.json({ integrations: records.filter(Boolean), nextPageToken: index.nextPageToken || null });
  });
  app.post('/integrations', async (req, res) => {
    const token = tokenOf(req);
    const creator = await services.verify(token);
    const name = nameOf(req.body.name);
    const requestId = idOf(req.body.requestId);
    const ownerStore = services.store(token);
    await ownerStore.write(
      `users/${creator}/creationRequests/${requestId}`,
      { state: 'started' },
      { create: true, serverTime: 'createdAt' }
    );
    let storage: AuthSession | undefined;
    let todo: AuthSession | undefined;
    let linked = false;
    const secret = randomBytes(32).toString('base64url');
    try {
      // Source auth first: a disabled Todo provider produces no orphan storage account.
      todo = await services.signupTodo();
      storage = await services.signupStorage(requestId, secret);
      await ownerStore.write(
        `users/${creator}/integrations/${storage.localId}`,
        { integrationUid: storage.localId },
        { create: true, serverTime: 'createdAt' }
      );
      linked = true;
      const store = services.store(storage.idToken);
      const record = {
        creatorUid: creator,
        name,
        todoUid: todo.localId,
        enabled: true,
        endpointBase: config.endpointBase
      };
      await store.write(`integrations/${storage.localId}`, record, {
        create: true,
        serverTime: 'createdAt'
      });
      await store.write(`integrations/${storage.localId}/private/todo`, {
        projectId: config.todoProjectId,
        uid: todo.localId,
        refreshToken: todo.refreshToken
      });
      // Login ID differs from storage UID; keep the generated login handle in the URL.
      const endpoint = `${config.endpointBase}/mcp/${requestId}/${secret}`;
      await store.write(`integrations/${storage.localId}/private/connection`, {
        loginId: requestId
      });
      res.status(201).json({
        integration: publicRecord(storage.localId, {
          ...record,
          createdAt: new Date().toISOString()
        }),
        endpoint
      });
    } catch (error) {
      // All cleanup uses the account's own client tokens, never project credentials.
      if (linked && storage)
        await ownerStore.remove(`users/${creator}/integrations/${storage.localId}`).catch(() => {});
      if (storage) await services.deleteStorage(storage.idToken).catch(() => {});
      if (todo) await services.deleteTodo(todo.idToken).catch(() => {});
      throw error;
    }
  });
  app.patch('/integrations/:id', async (req, res) => {
    const token = tokenOf(req);
    const uid = await services.verify(token);
    const id = idOf(req.params.id);
    const store = services.store(token);
    const old = await store.get(`integrations/${id}`);
    if (old.creatorUid !== uid)
      throw new ApiError(403, 'PERMISSION_DENIED', 'This integration belongs to another account.');
    const fields: Record<string, unknown> = {};
    if (req.body.name !== undefined) fields.name = nameOf(req.body.name);
    if (req.body.enabled !== undefined) {
      if (typeof req.body.enabled !== 'boolean')
        throw new ApiError(400, 'INVALID_INPUT', 'Enabled must be a boolean.');
      fields.enabled = req.body.enabled;
    }
    if (
      !Object.keys(fields).length ||
      Object.keys(req.body).some((k) => !['name', 'enabled'].includes(k))
    )
      throw new ApiError(400, 'INVALID_INPUT', 'Only the name and enabled status can be changed.');
    await store.write(`integrations/${id}`, fields, { patch: true });
    res.json({ integration: publicRecord(id, { ...old, ...fields }) });
  });
  app.post('/mcp/:login/:secret', async (req, res) => {
    const login = idOf(req.params.login);
    const secret = req.params.secret;
    if (!/^[A-Za-z0-9_-]{43}$/.test(secret))
      throw new ApiError(401, 'INVALID_CONNECTION', 'The integration URL is invalid.');
    const session = await services.loginStorage(login, secret);
    const record = await services.store(session.idToken).get(`integrations/${session.localId}`);
    if (!record.enabled)
      throw new ApiError(403, 'INTEGRATION_DISABLED', 'This integration is disabled.');
    const { id, method } = req.body;
    if (req.body.jsonrpc !== '2.0' || typeof method !== 'string') {
      res.status(400).json({
        jsonrpc: '2.0',
        id: id ?? null,
        error: { code: -32600, message: 'Invalid MCP request' }
      });
      return;
    }
    if (method.startsWith('notifications/')) {
      res.status(202).end();
      return;
    }
    let result: unknown;
    if (method === 'initialize')
      result = {
        protocolVersion: '2025-03-26',
        capabilities: { tools: {} },
        serverInfo: { name: 'todomcp', version: '0.1.0' },
        instructions:
          'Integration setup and identity inspection are available. Todo item tools are not implemented in this first release.'
      };
    else if (method === 'ping') result = {};
    else if (method === 'tools/list')
      result = {
        tools: [
          {
            name: 'todo_identity',
            description:
              'Inspect this Todo integration identity. Does not read or change any Todo items.',
            inputSchema: { type: 'object', properties: {}, additionalProperties: false },
            annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }
          }
        ]
      };
    else if (method === 'tools/call' && req.body.params?.name === 'todo_identity')
      result = {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              name: record.name,
              todoUid: record.todoUid,
              itemToolsAvailable: false
            })
          }
        ],
        isError: false
      };
    else {
      res.json({
        jsonrpc: '2.0',
        id: id ?? null,
        error: { code: -32601, message: 'Tool or method not implemented' }
      });
      return;
    }
    res.json({ jsonrpc: '2.0', id: id ?? null, result });
  });
  app.get('/mcp/:login/:secret', (_req, res) => res.status(405).set('Allow', 'POST').end());
  app.use(
    (error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      const safe =
        error instanceof ApiError
          ? error
          : new ApiError(500, 'INTERNAL_ERROR', 'The request could not be completed.');
      // Never log request URLs, headers, Firebase responses, tokens or secrets.
      res.status(safe.status).json({ error: { code: safe.code, message: safe.message } });
    }
  );
  return app;
}
