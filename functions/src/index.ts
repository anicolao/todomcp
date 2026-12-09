import { onRequest } from 'firebase-functions/v2/https';
import { createApp } from './app';
const required = (name: string) => {
  const v = process.env[name];
  if (!v) throw new Error(`Missing configuration: ${name}`);
  return v;
};
// Lazy initialization allows the Firebase CLI to discover the function without runtime secrets.
let app: ReturnType<typeof createApp> | undefined;
export const api = onRequest(
  {
    region: 'us-central1',
    memory: '256MiB',
    timeoutSeconds: 120,
    maxInstances: 3,
    minInstances: 0,
    serviceAccount: 'todomcp-runtime@anicolao-todomcp.iam.gserviceaccount.com',
    invoker: 'public'
  },
  (req, res) => {
    app ??= createApp({
      projectId: required('MCP_PROJECT_ID'),
      apiKey: required('MCP_API_KEY'),
      todoProjectId: required('TODO_PROJECT_ID'),
      todoApiKey: required('TODO_API_KEY'),
      endpointBase: required('ENDPOINT_BASE'),
      origins: required('ALLOWED_ORIGINS').split(','),
      release: process.env.RELEASE_SHA || 'development'
    });
    app(req, res);
  }
);
