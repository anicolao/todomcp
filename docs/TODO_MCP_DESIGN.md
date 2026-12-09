# todomcp design

Proposal for review · 2026-12-09.

## Product

Create a new `todomcp` GitHub repository and Firebase project. GitHub Pages hosts a setup and
management website. Cloud Functions provide a hosted MCP endpoint; the new project's Firestore
stores integration credentials and derived Todo state.

A user signs in with Google, names an integration, and receives a secret MCP URL plus connection
instructions for their AI agent. Each integration acts as a separate anonymous Todo user.
Any editor of a Todo list can share that list with the integration, just as they can add any
other editor. There is no new list-owner role.

The new code uses Firebase client authentication and rule-checked database access, with no Admin
SDK or project-wide database credential. Todo's existing notification mechanism stays unchanged.

## Setup: what the user sees

1. Visit the `todomcp` website on GitHub Pages and sign in with Google.
2. Choose **Create integration** and enter a name, for example “Meal planner”.
3. The website calls a todomcp creation function with the signed-in user's Firebase token.
4. The function creates an anonymous account in the **Todo project** and saves the credentials
   needed to restore that exact identity. It also creates the integration's private storage
   account in the **todomcp project**.
5. The website shows the integration's name, Todo UID and **Share lists in Todo** instructions.
   The user shares lists through their normal Todo account; creation alone grants no list access.
   Todo's sharing UI needs to accept this named anonymous identity without requiring an email.
6. The website returns an HTTPS MCP URL containing a secret, and offers copyable configuration
   for supported agents. Clients with an importable configuration get their exact JSON format;
   clients with a setup form get the endpoint and the fields to enter.
7. The integration appears in the user's todomcp dashboard, where they can rename or disable it.

Google sign-in identifies the person managing integrations in todomcp. It is not the identity
used to change Todo items. The setup page does not need to stay open after configuration.

The secret URL is the credential: anyone possessing it can invoke that integration. Show it
explicitly, keep it out of analytics and application logs, and do not send it through GitHub Pages
redirects. Serve the function endpoint directly, for example:

```text
https://<todomcp-function-host>/mcp/<integration-id>/<secret>
```

The Pages site serves static setup code; it does not execute the MCP server.
See [GitHub Pages hosting](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages).

## Runtime: adding an item from an agent

For “Add lemons to Shopping”:

1. The agent connects to the configured remote MCP URL and discovers the item tools.
2. A todomcp Cloud Function uses the URL credential to open that integration's private records.
3. It restores the integration's saved anonymous Todo session, refreshing its ID token if needed.
4. It resolves Shopping from the integration's known shared lists and appends a `create_item`
   action to Todo as that anonymous UID.
5. It applies the committed action to the derived item documents in todomcp Firestore and returns
   the result to the agent.

Todo's normal permissions apply to the write. Its existing notification code sees a normal item
action, and its history identifies the integration's Todo UID. The phone or agent machine runs no
local server. The deployed functions handle the requests.

## Credentials without the Admin SDK

There are three separate identities:

| Identity                                   | Purpose                                                           |
| ------------------------------------------ | ----------------------------------------------------------------- |
| User's Google login in todomcp             | Create and manage their integrations                              |
| Integration's private todomcp Auth account | Read/write that integration's saved credentials and derived state |
| Integration's anonymous Todo Auth account  | Read shared-list history and append Todo actions                  |

The creation function validates the user's todomcp Firebase ID token through the Firebase Auth
REST API. It uses ordinary account sign-up/sign-in operations to create the integration accounts.
It does not mint custom tokens or use the main user's Todo session.

A concrete storage-login design is a generated email/password account in todomcp for each
integration. The generated email is an internal login identifier derived from the integration ID;
the randomly generated password is the URL secret. Thus a function can authenticate to todomcp
Firestore from the URL alone, retrieve the saved anonymous Todo refresh credential, and act within
that integration's rules. No shared database credential or public credential-lookup collection is
needed. These internal accounts require no email delivery.

Store private runtime records separately from the dashboard metadata. Rules let the creator manage
the name and enabled status, and let the integration account access only its runtime records while
enabled. Bind the creator and integration UIDs through rule-validated registration writes; neither
the caller nor a second integration may substitute another creator or integration ID.

Persist the anonymous Todo refresh credential, not merely its short-lived ID token. Save any
replacement refresh credential returned by Firebase so later function invocations restore the
same UID. Firestore rules protect the credential record; it is never returned as tool output.
Ensure automatic anonymous-account cleanup does not remove these Todo identities.
See [Firebase Auth REST operations](https://firebase.google.com/docs/reference/rest/auth) and
[anonymous authentication](https://firebase.google.com/docs/auth/web/anonymous-auth).

Each request uses isolated Firebase sessions. A warm function instance must never reuse one
integration's authenticated client for another. Renaming an integration preserves its Todo UID.
If a URL is lost, the dashboard can disable it and provision a replacement integration; seamless
secret replacement while preserving the Todo identity needs a separately specified recovery flow.

## Independent Firestore storage

All new runtime storage is in the todomcp project:

```text
users/{creatorUid}/integrations/{integrationId}       # dashboard metadata
integrations/{integrationUid}                        # registration and enabled state
integrations/{integrationUid}/private/todo            # Todo UID and refresh credential
integrations/{integrationUid}/lists/{listId}          # replay checkpoint and active snapshot
integrations/{integrationUid}/lists/{listId}/snapshots/{snapshotId}/items/{itemId}
```

Todo retains authoritative actions and sharing permissions. Its database gains no MCP caches,
credential records or jobs. The two Firebase projects have separate configuration, rules and
sessions. The todomcp repository deploys Pages and Functions independently of Todo.

Functions replay Todo actions using the existing action types and reducers. They store queryable
items and checkpoints in todomcp, so no invocation has to keep an account-wide projection alive
in memory. Each invocation catches up the history needed for its operation; shared-list discovery
and replay checkpoints survive cold starts. Temporary per-list replay memory is acceptable.

Publish complete rebuilds atomically within todomcp and coordinate concurrent requests for the
same integration. Preserve recurrence, description merges, ordering and timestamp-boundary behavior.
Do not advance a checkpoint past unapplied actions. An unbuilt or failed replay reports its status
instead of appearing as an empty list. Store source time so callers can assess freshness.

Todo writes and todomcp cache updates are separate commits. If adding “Lemon” succeeds but the
response is lost, repeating that request must not add another lemon. Assign a stable request ID
that identifies the same source action on repeated attempts. Report “saved, cache updating”
separately from “unable to confirm whether saved”.

## Permissions and sharing

All Todo editors retain the ability to change sharing, including adding their MCP integration.
Security changes must preserve that model:

- A new list can establish its initial editor through validated creation.
- An existing editor can invite or grant access to another identity.
- An unrelated user cannot self-enroll by knowing a list ID.
- Revoking an editor removes actual permission; it does not depend on their acknowledgement.
- New source actions record the authenticated UID as `creator`, validate payloads and timestamps,
  and cannot be rewritten or deleted.
- Private user/token records are not a global sharing directory. Show only the collaborator
  information needed to share, including named anonymous integrations.

Implement the necessary Todo sharing UI and rule changes without replacing its notification
mechanism. Do not introduce owners or change editors' sharing authority.

Once access is granted, assume it persists. Do not check permissions before serving stored state,
poll for revocation or create a revocation watcher. If normal Todo reads or writes reveal lost
access, stop using that list and clean up its derived state. Temporary authentication or network
failures are not proof of revoked sharing.

## MCP tools and agent configuration

Expose identity, list discovery, item inspection, add, edit, complete/reopen and action-history
tools over **remote Streamable HTTP**. No stdio transport is planned.

The setup UI exports tested configuration per supported client, rather than one supposedly
universal JSON format. The secret URL supplies integration access; clients that support this
configuration need no separate Todo login. If a particular client requires OAuth or a different
plugin connection flow, its adapter must implement that flow without changing the Todo identity.

The desired acceptance scenario is configuring the integration once and then adding an item from
ChatGPT on a phone. Verify both the connection flow and mobile tool availability for the chosen
ChatGPT surface. Current [ChatGPT custom-MCP documentation](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)
describes that connection feature as web-only; a copied configuration alone cannot establish
mobile support. Keep phone use as an explicit integration test and resolve the supported plugin
route before promising it.

## Implementation order

1. Create the independent repository/project, Pages UI, Google login and integration creation function.
2. Implement per-integration credentials, secret URLs, dashboard controls and isolated function sessions.
3. Add Todo sharing support for named anonymous identities and tighten rules while preserving editors'
   sharing authority and existing notifications.
4. Implement persisted replay, remote MCP tools and client-specific configuration exports.
5. Test two integrations, cold starts, concurrent requests, lost-response duplicate prevention,
   disabled URLs and cleanup when normal operations encounter revoked list access.
6. Validate the complete setup-to-phone workflow on the actual target agent/plugin surface.
