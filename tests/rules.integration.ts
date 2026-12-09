import { beforeAll, afterAll, beforeEach, expect, it } from 'vitest';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment
} from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { readFileSync } from 'node:fs';
let env: RulesTestEnvironment;
const owner = 'google-creator',
  other = 'other-google-user',
  integration = 'integration-storage-uid';
const google = { firebase: { sign_in_provider: 'google.com' } };
beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-todomcp',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') }
  });
});
afterAll(async () => env?.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    await setDoc(doc(db, `integrations/${integration}`), {
      creatorUid: owner,
      name: 'Planner',
      todoUid: 'source-uid',
      enabled: true,
      createdAt: new Date(),
      endpointBase: 'https://example.test/api'
    });
    await setDoc(doc(db, `integrations/${integration}/private/todo`), {
      refreshToken: 'private-fixture-token'
    });
  });
});
it('denies anonymous users and unrelated creators', async () => {
  await assertFails(
    getDoc(doc(env.unauthenticatedContext().firestore(), `integrations/${integration}`))
  );
  await assertFails(
    getDoc(doc(env.authenticatedContext(other, google).firestore(), `integrations/${integration}`))
  );
});
it('allows creator metadata reads but denies runtime credential reads', async () => {
  const db = env.authenticatedContext(owner, google).firestore();
  await assertSucceeds(getDoc(doc(db, `integrations/${integration}`)));
  await assertFails(getDoc(doc(db, `integrations/${integration}/private/todo`)));
});
it('allows the integration to read its own private session only while enabled', async () => {
  const db = env
    .authenticatedContext(integration, { firebase: { sign_in_provider: 'password' } })
    .firestore();
  await assertSucceeds(getDoc(doc(db, `integrations/${integration}/private/todo`)));
  await updateDoc(
    doc(env.authenticatedContext(owner, google).firestore(), `integrations/${integration}`),
    { enabled: false }
  );
  await assertFails(getDoc(doc(db, `integrations/${integration}/private/todo`)));
});
it('permits creator name/status changes, not identity substitution', async () => {
  const db = env.authenticatedContext(owner, google).firestore();
  await assertSucceeds(
    updateDoc(doc(db, `integrations/${integration}`), { name: 'Dinner planner' })
  );
  await assertFails(updateDoc(doc(db, `integrations/${integration}`), { creatorUid: other }));
  await assertFails(updateDoc(doc(db, `integrations/${integration}`), { todoUid: 'forged' }));
});
it('denies self-enrollment without creator approval', async () => {
  const id = 'new-storage-uid',
    db = env.authenticatedContext(id).firestore();
  await assertFails(
    setDoc(doc(db, `integrations/${id}`), {
      creatorUid: owner,
      name: 'Spoofed',
      todoUid: 'source',
      enabled: true,
      createdAt: serverTimestamp(),
      endpointBase: 'https://example.test'
    })
  );
});
it('registers only after a Google creator approves the exact storage UID', async () => {
  const id = 'new-storage-uid';
  await assertSucceeds(
    setDoc(
      doc(env.authenticatedContext(owner, google).firestore(), `users/${owner}/integrations/${id}`),
      { integrationUid: id, createdAt: serverTimestamp() }
    )
  );
  await assertSucceeds(
    setDoc(
      doc(
        env.authenticatedContext(id, { firebase: { sign_in_provider: 'password' } }).firestore(),
        `integrations/${id}`
      ),
      {
        creatorUid: owner,
        name: 'New integration',
        todoUid: 'source',
        enabled: true,
        createdAt: serverTimestamp(),
        endpointBase: 'https://example.test'
      }
    )
  );
});
it('blocks cross-integration reads and disabling other accounts', async () => {
  const db = env.authenticatedContext('another-integration').firestore();
  await assertFails(getDoc(doc(db, `integrations/${integration}/private/todo`)));
  await assertFails(updateDoc(doc(db, `integrations/${integration}`), { enabled: false }));
});
it('does not allow a password-authenticated integration to approve registrations', async () => {
  const db = env
    .authenticatedContext(integration, { firebase: { sign_in_provider: 'password' } })
    .firestore();
  await assertFails(
    setDoc(doc(db, `users/${integration}/integrations/another`), {
      integrationUid: 'another',
      createdAt: serverTimestamp()
    })
  );
});
