import { execFileSync } from 'node:child_process';
const repo = process.env.GITHUB_REPOSITORY;
const pr = process.env.PR_NUMBER;
const marker = '<!-- todomcp-preview -->';
const body = [
  marker,
  '### Preview',
  '',
  '[Open the web interface](' + process.env.PREVIEW_URL + ')',
  '',
  'This PR has its own Cloud Function (' +
    String.fromCharCode(96) +
    'api_pr' +
    pr +
    String.fromCharCode(96) +
    '). The website is published under gh-pages/pr' +
    pr +
    '/ and refreshes on each update. It is removed when the PR closes.',
  '',
  'Commit: ' + String.fromCharCode(96) + process.env.RELEASE_SHA + String.fromCharCode(96),
  '',
  'Integration creation requires Todo anonymous authentication; item tools are outside this first PR.'
].join('\n');
const comments = JSON.parse(
  execFileSync('gh', ['api', 'repos/' + repo + '/issues/' + pr + '/comments'], { encoding: 'utf8' })
);
const prior = comments.find((c) => c.user.type === 'Bot' && c.body.includes(marker));
execFileSync(
  'gh',
  [
    'api',
    prior
      ? 'repos/' + repo + '/issues/comments/' + prior.id
      : 'repos/' + repo + '/issues/' + pr + '/comments',
    '--method',
    prior ? 'PATCH' : 'POST',
    '--input',
    '-'
  ],
  { input: JSON.stringify({ body }), stdio: ['pipe', 'ignore', 'inherit'] }
);
