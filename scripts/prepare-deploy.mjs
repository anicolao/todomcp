import { readFile, writeFile } from 'node:fs/promises';
const project = 'anicolao-todomcp';
const pr = process.env.PR_NUMBER;
if (pr && !/^[1-9]\d*$/.test(pr)) throw new Error('Invalid PR_NUMBER');
const functionName = pr ? `api_pr${pr}` : 'api';
const endpoint = `https://us-central1-${project}.cloudfunctions.net/${functionName}`;
const config = JSON.parse(await readFile('firebase.json', 'utf8'));
config.functions[0].codebase = pr ? `pr-${pr}` : 'production';
await writeFile('firebase.preview.json', JSON.stringify(config, null, 2));
const entry = await readFile('functions/lib/index.js', 'utf8');
if (!entry.includes('exports.api ='))
  throw new Error('Build functions before preparing deployment');
await writeFile(
  'functions/lib/index.js',
  entry.replaceAll('exports.api', `exports.${functionName}`)
);
const origins = [
  'https://anicolao.github.io',
  'https://anicolao-todomcp.web.app',
  'http://localhost:5173'
];
if (process.env.PREVIEW_URL) origins.push(new URL(process.env.PREVIEW_URL).origin);
await writeFile(
  `functions/.env.${project}`,
  [
    `MCP_PROJECT_ID=${project}`,
    'MCP_API_KEY=AIzaSyAplqRMFTq-w-b5xGj9g0i67kIwTaozu2E',
    'TODO_PROJECT_ID=todo-firebase-1a740',
    'TODO_API_KEY=AIzaSyC7mMXhf0noyZ-0LTJwyRJLpJlX6b-7MqQ',
    `ENDPOINT_BASE=${endpoint}`,
    `ALLOWED_ORIGINS=${origins.join(',')}`,
    `RELEASE_SHA=${process.env.RELEASE_SHA || 'development'}`,
    ''
  ].join('\n')
);
console.log(`Prepared ${functionName}: ${endpoint}`);
