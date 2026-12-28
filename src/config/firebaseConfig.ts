export type FirebaseWebConfig = {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId: string;
};

/**
 * Baked-in public Firebase Web App config for TOEIC 700 Studio.
 * Firebase web config fields are public by design; per-account access control
 * is enforced server-side via Firestore Security Rules (request.auth.uid == userId).
 */
export const BAKED_FIREBASE_CONFIG: FirebaseWebConfig | null = {
  apiKey: 'AIzaSyBlXI5tDc9UcWcv_CaXgMBabpC_PJTU7Z4',
  authDomain: 'toeic-700-studio.firebaseapp.com',
  projectId: 'toeic-700-studio',
  storageBucket: 'toeic-700-studio.firebasestorage.app',
  messagingSenderId: '686893168090',
  appId: '1:686893168090:web:fc99b00d6662ac40fd7ce3',
};
