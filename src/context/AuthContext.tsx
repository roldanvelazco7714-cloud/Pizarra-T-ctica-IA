import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  getRedirectResult,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import {
  firebaseAuth,
  googleAuthProvider,
  isFirebaseConfigured,
} from '../services/firebaseClient';
import {
  consumeFeatureQuota,
  ensureUserAccountDoc,
  getRemainingFeatureQuota,
  hasFeatureQuota,
  subscribeUserAccount,
} from '../services/usageService';
import {
  QuotaFeatureKey,
  UserAccountDoc,
} from '../types/subscription';

interface AuthContextValue {
  user: User | null;
  account: UserAccountDoc | null;
  authLoading: boolean;
  authError: string | null;
  upgradeModalFeature: QuotaFeatureKey | null;
  clearAuthError: () => void;
  signInWithEmail: (email: string, password: string) => Promise<boolean>;
  registerWithEmail: (
    email: string,
    password: string,
    displayName?: string
  ) => Promise<boolean>;
  signInWithGoogle: () => Promise<boolean>;
  resetPassword: (email: string) => Promise<boolean>;
  signOutUser: () => Promise<void>;
  getIdToken: (forceRefresh?: boolean) => Promise<string>;
  canUseFeature: (feature: QuotaFeatureKey) => boolean;
  consumeFeature: (feature: QuotaFeatureKey) => Promise<boolean>;
  getRemainingQuota: (feature: QuotaFeatureKey) => number | null;
  openUpgradeModal: (feature: QuotaFeatureKey) => void;
  closeUpgradeModal: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function mapFirebaseAuthError(err: unknown): string {
  const maybe = err as { code?: string; message?: string } | null;
  const code = maybe?.code || '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Correo o contraseña incorrectos. Verifica tus datos e intenta nuevamente.';
    case 'auth/invalid-email':
      return 'El formato del correo electrónico no es válido.';
    case 'auth/email-already-in-use':
      return 'Este correo ya está registrado. Inicia sesión para acceder a tu cuenta.';
    case 'auth/weak-password':
      return 'La contraseña debe tener al menos 6 caracteres.';
    case 'auth/too-many-requests':
      return 'Demasiados intentos fallidos. Espera unos minutos antes de reintentar.';
    case 'auth/popup-closed-by-user':
      return 'Se cerró la ventana de Google antes de completar el ingreso.';
    case 'auth/network-request-failed':
      return 'Sin conexión para verificar tu cuenta. Comprueba tu internet e intenta nuevamente.';
    case 'auth/operation-not-allowed':
      return 'Este método de acceso no está habilitado en Firebase Authentication.';
    default:
      return maybe?.message || 'Ocurrió un error al autenticar tu cuenta.';
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [account, setAccount] = useState<UserAccountDoc | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(isFirebaseConfigured);
  const [authError, setAuthError] = useState<string | null>(null);
  const [upgradeModalFeature, setUpgradeModalFeature] = useState<QuotaFeatureKey | null>(null);

  useEffect(() => {
    if (!isFirebaseConfigured || !firebaseAuth) {
      setAuthLoading(false);
      return;
    }

    const auth = firebaseAuth;
    let unsubscribeDoc: (() => void) | null = null;
    let cancelled = false;

    void getRedirectResult(auth).catch((err) => {
      if (!cancelled) {
        setAuthError(mapFirebaseAuthError(err));
      }
    });

    const unsubscribeAuth = onAuthStateChanged(auth, (nextUser) => {
      unsubscribeDoc?.();
      unsubscribeDoc = null;

      if (!nextUser) {
        setUser(null);
        setAccount(null);
        setAuthLoading(false);
        return;
      }

      setUser(nextUser);
      setAuthError(null);

      void ensureUserAccountDoc(nextUser)
        .then((docData) => {
          if (cancelled) return;
          setAccount(docData);
          setAuthLoading(false);
          unsubscribeDoc = subscribeUserAccount(
            nextUser,
            (liveDoc) => {
              if (!cancelled) setAccount(liveDoc);
            },
            () => {
              // Keep last known account snapshot on transient listener errors
            }
          );
        })
        .catch((err) => {
          if (cancelled) return;
          setAuthLoading(false);
          setAuthError(
            err instanceof Error
              ? `No se pudo cargar tu perfil de cuenta: ${err.message}`
              : 'No se pudo cargar tu perfil de cuenta.'
          );
        });
    });

    return () => {
      cancelled = true;
      unsubscribeAuth();
      unsubscribeDoc?.();
    };
  }, []);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    if (!firebaseAuth) return false;
    setAuthError(null);
    try {
      await signInWithEmailAndPassword(firebaseAuth, email.trim(), password);
      return true;
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err));
      return false;
    }
  }, []);

  const registerWithEmail = useCallback(
    async (email: string, password: string, displayName?: string) => {
      if (!firebaseAuth) return false;
      setAuthError(null);
      try {
        const cred = await createUserWithEmailAndPassword(
          firebaseAuth,
          email.trim(),
          password
        );
        const cleanName = displayName?.trim();
        if (cleanName) {
          await updateProfile(cred.user, { displayName: cleanName });
        }
        await ensureUserAccountDoc(cred.user);
        return true;
      } catch (err) {
        setAuthError(mapFirebaseAuthError(err));
        return false;
      }
    },
    []
  );

  const signInWithGoogle = useCallback(async () => {
    if (!firebaseAuth || !googleAuthProvider) return false;
    setAuthError(null);
    try {
      await signInWithPopup(firebaseAuth, googleAuthProvider);
      return true;
    } catch (err) {
      const code = (err as { code?: string } | null)?.code || '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/cancelled-popup-request' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        try {
          await signInWithRedirect(firebaseAuth, googleAuthProvider);
          return true;
        } catch (redirectErr) {
          setAuthError(mapFirebaseAuthError(redirectErr));
          return false;
        }
      }
      setAuthError(mapFirebaseAuthError(err));
      return false;
    }
  }, []);

  const resetPassword = useCallback(async (email: string) => {
    if (!firebaseAuth) return false;
    setAuthError(null);
    try {
      await sendPasswordResetEmail(firebaseAuth, email.trim());
      return true;
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err));
      return false;
    }
  }, []);

  const signOutUser = useCallback(async () => {
    if (!firebaseAuth) return;
    setAuthError(null);
    await signOut(firebaseAuth);
    setAccount(null);
    setUser(null);
    setUpgradeModalFeature(null);
  }, []);

  const getIdToken = useCallback(
    async (forceRefresh = false) => {
      if (!user) {
        throw new Error('Debes iniciar sesión para continuar.');
      }
      return user.getIdToken(forceRefresh);
    },
    [user]
  );

  const canUseFeature = useCallback(
    (feature: QuotaFeatureKey) => hasFeatureQuota(account, feature),
    [account]
  );

  const getRemainingQuota = useCallback(
    (feature: QuotaFeatureKey) => getRemainingFeatureQuota(account, feature),
    [account]
  );

  const openUpgradeModal = useCallback((feature: QuotaFeatureKey) => {
    setUpgradeModalFeature(feature);
  }, []);

  const closeUpgradeModal = useCallback(() => {
    setUpgradeModalFeature(null);
  }, []);

  const consumeFeature = useCallback(
    async (feature: QuotaFeatureKey): Promise<boolean> => {
      if (!user) return false;
      if (!hasFeatureQuota(account, feature)) {
        setUpgradeModalFeature(feature);
        return false;
      }

      const res = await consumeFeatureQuota(user.uid, feature);
      if (!res.allowed) {
        setAccount((prev) =>
          prev ? { ...prev, plan: res.plan, usage: res.usage } : prev
        );
        setUpgradeModalFeature(feature);
        return false;
      }

      setAccount((prev) =>
        prev ? { ...prev, plan: res.plan, usage: res.usage } : prev
      );
      return true;
    },
    [user, account]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        account,
        authLoading,
        authError,
        upgradeModalFeature,
        clearAuthError,
        signInWithEmail,
        registerWithEmail,
        signInWithGoogle,
        resetPassword,
        signOutUser,
        getIdToken,
        canUseFeature,
        consumeFeature,
        getRemainingQuota,
        openUpgradeModal,
        closeUpgradeModal,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth debe utilizarse dentro de AuthProvider.');
  }
  return ctx;
}
