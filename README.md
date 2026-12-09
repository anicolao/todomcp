# todomcp

A hosted bridge between Todo and AI agents. Public source, licensed under GPLv3.

GitHub Pages hosts the setup UI. A separate Firebase project (`anicolao-todomcp`) runs HTTP
Cloud Functions and stores integration credentials. Application code uses Firebase Auth and
rule-checked Firestore REST calls. It imports no Admin SDK and the runtime service account has
no database IAM access. Deployment permissions are separate, using GitHub OIDC without stored keys.

## First PR

- Google sign-in, integration dashboard, naming, enable/disable controls.
- Cloud Function routes for creation and management, scoped Firestore rules.
- One-time secret URL and Cursor/VS Code JSON exports; ChatGPT setup instructions.
- Hosted MCP initialization, tool discovery and `todo_identity`.
- A GitHub Pages preview **and a separately named backend function for each PR**.

Todo item tools, persisted action replay and the companion Todo sharing UI are subsequent work.
The interface states this explicitly. Todo anonymous sign-in is currently disabled; creation
returns an actionable setup error until Todo is prepared for anonymous integration identities.
This repository does not change Todo's project, authentication policy, rules or notifications.

## Development

Use Node 22 and Java 21 (for Firestore emulator tests).

```sh
npm ci
npm run dev
npm run check
npm run test:rules
npx playwright install chromium
npm run test:ui
```

The checked-in Firebase web config is public; database rules enforce permissions. No deployment
key or runtime login secret belongs in Git. The browser talks to `VITE_API_URL`; a PR build sets
it to that PR's function. The deployed GitHub Pages site uses `/todomcp/` as its base path.

## Backend

`GET /health`, `GET /capabilities`, authenticated `GET/POST /integrations`, authenticated
`PATCH /integrations/:id`, and `POST /mcp/:login/:secret`.

Creation validates the dashboard's Google token with Firebase Auth, creates the anonymous Todo
identity, creates an ordinary per-integration storage login, registers creator approval, and saves
the Todo refresh credential privately. The URL secret is that storage account's generated password.
The secret is returned once, held only in the current browser view, and never saved in dashboard
metadata or logs. Disabling an integration denies its private Firestore reads even if it signs in.
API instances use request-scoped tokens, never shared authenticated client state.

The request URL is a credential. Platform HTTP access logs can contain URLs even though this app
does not log them. Restrict access/retention for platform logs before wider use. No analytics run
on the setup UI; secrets are not routed through Pages or included in referrers.

Google-login management and ordinary integration-password sessions are distinct. Firestore rules
restrict the creator to name/status changes and exclude them from runtime credential documents.
Creation requests are claimed before account creation to prevent duplicate identities after a lost
response. A repeated request returns a conflict directing the caller to refresh the dashboard.
Partial failures attempt account cleanup using the accounts' own Firebase tokens.

## Deployment

- `pr-preview.yml` deploys same-repository PRs to `https://anicolao.github.io/todomcp/prN/`
  and `api_prN` functions. Like `../food`, each website goes into its own `prN` directory on
  `gh-pages`, built with `/todomcp/prN/` as its base path.
  Fork PRs get checks but no deployment identity. Preview rules are tested, not deployed over the
  shared project's rules. Preview data shares the project with the dashboard and is account-scoped.
- `pages.yml` deploys the merged backend/rules/Auth configuration and publishes the UI at
  `https://anicolao.github.io/todomcp/`, retaining the open PR directories.
- `checks.yml` builds, runs API and emulator security tests, then desktop/mobile browser tests.

Repository variables: `GCP_WORKLOAD_IDENTITY_PROVIDER` and `GCP_DEPLOY_SERVICE_ACCOUNT`. The
federation provider restricts both numeric repository ID and owner ID. The deploy service account
has deployment roles; `todomcp-runtime` has only logging permissions. The cleanup workflow removes
the `prN` directory and `api_prN` function on PR closure. All Pages publishers share one concurrency
group and explicitly deploy the aggregate tree, preserving production and other PRs. Firebase
Hosting is not used for the website or previews.

Preview URLs appear in a bot comment on each PR. See [the design](docs/TODO_MCP_DESIGN.md).
