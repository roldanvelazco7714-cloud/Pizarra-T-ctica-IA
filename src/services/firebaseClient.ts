import { FirebaseApp, getApp, getApps, initializeApp } from 'firebase/app';
import { Auth, GoogleAuthProvider, getAuth } from 'firebase/auth';
import { Firestore, getFirestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: (import.meta.env.VITE_FIREBASE_API_KEY as string | undefined)?.trim() || '',
  authDomain: (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined)?.trim() || '',
  projectId: (import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined)?.trim() || '',
  storageBucket:
    (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined)?.trim() || '',
  messagingSenderId:
    (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined)?.trim() || '',
  appId: (import.meta.env.VITE_FIREBASE_APP_ID as string | undefined)?.trim() || '',
};

const ENV_KEY_CHECKLIST: Array<{ envKey: string; value: string }> = [
  { envKey: 'VITE_FIREBASE_API_KEY', value: firebaseConfig.apiKey },
  { envKey: 'VITE_FIREBASE_AUTH_DOMAIN', value: firebaseConfig.authDomain },
  { envKey: 'VITE_FIREBASE_PROJECT_ID', value: firebaseConfig.projectId },
  { envKey: 'VITE_FIREBASE_STORAGE_BUCKET', value: firebaseConfig.storageBucket },
  { envKey: 'VITE_FIREBASE_MESSAGING_SENDER_ID', value: firebaseConfig.messagingSenderId },
  { envKey: 'VITE_FIREBASE_APP_ID', value: firebaseConfig.appId },
];

export const missingFirebaseEnvVars: string[] = ENV_KEY_CHECKLIST.filter(
  (entry) => !entry.value
).map((entry) => entry.envKey);

export const isFirebaseConfigured = missingFirebaseEnvVars.length === 0;

let firebaseApp: FirebaseApp | null = null;
let firebaseAuth: Auth | null = null;
let firebaseDb: Firestore | null = null;
let googleAuthProvider: GoogleAuthProvider | null = null;

if (isFirebaseConfigured) {
  firebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  firebaseAuth = getAuth(firebaseApp);
  firebaseDb = getFirestore(firebaseApp);
  googleAuthProvider = new GoogleAuthProvider();
  googleAuthProvider.setCustomParameters({ prompt: 'select_account' });
}

export { firebaseApp, firebaseAuth, firebaseDb, googleAuthProvider };
