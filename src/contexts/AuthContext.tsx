import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  ADMIN_EMAIL,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../firebase.js';

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  isAdmin: boolean;
  authError: string | null;
  signingIn: boolean;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);

      if (!nextUser) {
        setIsAdmin(false);
        setAuthReady(true);
        return;
      }

      const verifiedEmail = nextUser.emailVerified && nextUser.email;
      const isBootstrappedAdmin =
        Boolean(verifiedEmail) &&
        nextUser.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase();

      let adminAllowed = isBootstrappedAdmin;

      try {
        // Sync private user profile in Firestore (/users/{uid})
        if (nextUser.emailVerified && nextUser.email) {
          const userRef = doc(db, 'users', nextUser.uid);
          let existingSnap;
          try {
            existingSnap = await getDoc(userRef);
          } catch (err) {
            handleFirestoreError(err, OperationType.GET, `users/${nextUser.uid}`);
          }

          const displayName = (nextUser.displayName || nextUser.email.split('@')[0] || 'Learner').slice(0, 120);
          const photoURL = nextUser.photoURL ? nextUser.photoURL.slice(0, 500) : undefined;

          if (!existingSnap.exists()) {
            const payload: Record<string, unknown> = {
              uid: nextUser.uid,
              email: nextUser.email.slice(0, 254),
              displayName,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
            if (photoURL) payload.photoURL = photoURL;
            try {
              await setDoc(userRef, payload);
            } catch (err) {
              handleFirestoreError(err, OperationType.CREATE, `users/${nextUser.uid}`);
            }
          } else {
            const updatePayload: Record<string, unknown> = {
              email: nextUser.email.slice(0, 254),
              displayName,
              updatedAt: serverTimestamp(),
            };
            if (photoURL) updatePayload.photoURL = photoURL;
            try {
              await updateDoc(userRef, updatePayload);
            } catch (err) {
              handleFirestoreError(err, OperationType.UPDATE, `users/${nextUser.uid}`);
            }
          }

          // Check or bootstrap /admins/{uid}
          const adminRef = doc(db, 'admins', nextUser.uid);
          try {
            const adminSnap = await getDoc(adminRef);
            if (adminSnap.exists()) {
              adminAllowed = true;
            } else if (isBootstrappedAdmin) {
              await setDoc(adminRef, {
                uid: nextUser.uid,
                email: nextUser.email.slice(0, 254),
                createdAt: serverTimestamp(),
              });
              adminAllowed = true;
            }
          } catch {
            // Non-admin users will get permission check cleanly; keep isBootstrappedAdmin check
          }
        }
      } catch (err) {
        console.error('Profile sync error:', err);
      } finally {
        setIsAdmin(adminAllowed);
        setAuthReady(true);
      }
    });

    return unsubscribe;
  }, []);

  const signInWithGoogle = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return;
      }
      if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setAuthError(
          `Domain "${host}" is not authorized for Google Sign-In yet. Add "${host}" in Firebase Console → Authentication → Settings → Authorized domains.`
        );
      } else if (code === 'auth/popup-blocked') {
        setAuthError(
          'Your browser blocked the Google sign-in popup. Please allow popups for this site and try again.'
        );
      } else {
        setAuthError(msg);
      }
    } finally {
      setSigningIn(false);
    }
  };

  const signOutUser = async () => {
    setAuthError(null);
    await signOut(auth);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        isAdmin,
        authError,
        signingIn,
        signInWithGoogle,
        signOutUser,
        clearAuthError: () => setAuthError(null),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
