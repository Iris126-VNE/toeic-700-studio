export type FirebaseWebConfig = {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId: string;
};

/**
 * Optional baked-in public Firebase Web App config.
 * Leave as null to let users configure Firebase in Settings (stored in localStorage).
 */
export const BAKED_FIREBASE_CONFIG: FirebaseWebConfig | null = null;
