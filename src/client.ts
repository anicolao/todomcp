import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut
} from 'firebase/auth';
import { apiBase, firebaseConfig } from './config';
export interface Person {
  uid: string;
  name: string;
  email: string;
  photo?: string;
}
export interface Integration {
  id: string;
  name: string;
  todoUid: string;
  enabled: boolean;
  createdAt: string;
  endpointBase: string;
}
export interface Client {
  onSession: (cb: (person: Person | null) => void) => () => void;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  request: <T>(path: string, options?: RequestInit) => Promise<T>;
}
export function createCloudClient(): Client {
  const auth = getAuth(initializeApp(firebaseConfig));
  return {
    onSession: (cb) =>
      onAuthStateChanged(auth, (u) =>
        cb(
          u
            ? {
                uid: u.uid,
                name: u.displayName || 'Your account',
                email: u.email || '',
                photo: u.photoURL || undefined
              }
            : null
        )
      ),
    signIn: async () => {
      await signInWithPopup(auth, new GoogleAuthProvider());
    },
    signOut: () => signOut(auth),
    request: async <T>(path: string, options: RequestInit = {}) => {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Sign in with Google to continue.');
      const response = await fetch(`${apiBase}${path}`, {
        ...options,
        headers: {
          ...options.headers,
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        }
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok)
        throw new Error(body.error?.message || 'The request could not be completed.');
      return body as T;
    }
  };
}
