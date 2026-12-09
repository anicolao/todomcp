// Firebase web configuration is public. Authorization is enforced by Auth and Firestore rules.
export const firebaseConfig = {
  projectId: 'anicolao-todomcp',
  appId: '1:266841549335:web:262f0d15bedf822eff0a52',
  apiKey: 'AIzaSyAplqRMFTq-w-b5xGj9g0i67kIwTaozu2E',
  authDomain: 'anicolao-todomcp.firebaseapp.com'
};
export const apiBase =
  import.meta.env.VITE_API_URL || 'https://us-central1-anicolao-todomcp.cloudfunctions.net/api';
export const release = import.meta.env.VITE_RELEASE || 'development';
