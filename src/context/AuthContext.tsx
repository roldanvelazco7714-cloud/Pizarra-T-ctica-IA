import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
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
  computeUnlinkQuota,
  DeviceSlot,
  subscribeUserDevices,
  unlinkDevice,
  UnlinkDeviceResult,
  UnlinkQuotaStatus,
  UserDevicesDoc,
  verifyAndRegisterDevice,
} from '../services/deviceLockService';
import {
  DeviceCategory,
  DeviceFingerprint,
  getDeviceFingerprint,
} from '../utils/deviceFingerprint';
import {
  QuotaFeatureKey,
  UserAccountDoc,
} from '../types/subscription';

export type DeviceLockStatus =
  | 'idle'
  | 'checking'
  | 'authorized'
  | 'blocked'
  | 'error';

interface AuthContextValue {
  user: User | null;
  account: UserAccountDoc | null;
  authLoading: boolean;
  authError: string | null;
  upgradeModalFeature: QuotaFeatureKey | null;
  deviceStatus: DeviceLockStatus;
  deviceFingerprint: DeviceFingerprint | null;
  userDevices: UserDevicesDoc | null;
  blockedByDevice: DeviceSlot | null;
  deviceError: string | null;
  deviceRetrying: boolean;
  unlinkQuotaStatus: UnlinkQuotaStatus;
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
  retryDeviceVerification: () => Promise<void>;
  unlinkDeviceSlot: (category: DeviceCategory) => Promise<UnlinkDeviceResult>;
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

  const [deviceStatus, setDeviceStatus] = useState<DeviceLockStatus>('idle');
  const [deviceFingerprint, setDeviceFingerprint] = useState<DeviceFingerprint | null>(null);
  const [userDevices, setUserDevices] = useState<UserDevicesDoc | null>(null);
  const [blockedByDevice, setBlockedByDevice] = useState<DeviceSlot | null>(null);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [deviceRetrying, setDeviceRetrying] = useState<boolean>(false);

  const authRunIdRef = useRef(0);
  const selfUnlinkingRef = useRef(false);
  const unsubscribeDevicesRef = useRef<(() => void) | null>(null);

  const runDeviceVerification = useCallback(
    async (targetUser: User, runId: number): Promise<void> => {
      unsubscribeDevicesRef.current?.();
      unsubscribeDevicesRef.current = null;

      try {
        const fingerprint = await getDeviceFingerprint();
        if (authRunIdRef.current !== runId) return;

        setDeviceFingerprint(fingerprint);
        const result = await verifyAndRegisterDevice(targetUser.uid, fingerprint);
        if (authRunIdRef.current !== runId) return;

        setUserDevices(result.devices);

        if (result.allowed) {
          setBlockedByDevice(null);
          setDeviceError(null);
          setDeviceStatus('authorized');

          unsubscribeDevicesRef.current = subscribeUserDevices(
            targetUser.uid,
            (liveDoc) => {
              if (authRunIdRef.current !== runId) return;
              setUserDevices(liveDoc);

              if (!liveDoc) {
                if (!selfUnlinkingRef.current && firebaseAuth) {
                  setAuthError(
                    'El registro de este dispositivo fue reiniciado. Inicia sesión nuevamente.'
                  );
                  void signOut(firebaseAuth);
                }
                return;
              }

              const liveSlot = liveDoc[fingerprint.deviceType];
              if (
                liveSlot !== null &&
                liveSlot.machineHash !== fingerprint.machineHash
              ) {
                setBlockedByDevice(liveSlot);
                setDeviceStatus('blocked');
                return;
              }

              if (
                liveSlot === null &&
                !selfUnlinkingRef.current &&
                firebaseAuth
              ) {
                setAuthError(
                  'Este dispositivo fue desvinculado desde otro equipo autorizado. Inicia sesión nuevamente si deseas volver a vincularlo.'
                );
                void signOut(firebaseAuth);
              }
            },
            () => {
              // Keep last known authorized state on transient snapshot errors
            }
          );
        } else {
          setBlockedByDevice(result.occupyingDevice);
          setDeviceError(null);
          setDeviceStatus('blocked');
        }
      } catch (err) {
        if (authRunIdRef.current !== runId) return;
        setBlockedByDevice(null);
        setDeviceStatus('error');
        setDeviceError(
          err instanceof Error
            ? `No se pudo verificar este dispositivo: ${err.message}`
            : 'No se pudo verificar si este dispositivo está autorizado.'
        );
      }
    },
    []
  );

  useEffect(() => {
    if (!isFirebaseConfigured || !firebaseAuth) {
      setAuthLoading(false);
      return;
    }

    const auth = firebaseAuth;
    let unsubscribeDoc: (() => void) | null = null;

    void getRedirectResult(auth).catch((err) => {
      setAuthError(mapFirebaseAuthError(err));
    });

    const unsubscribeAuth = onAuthStateChanged(auth, (nextUser) => {
      const runId = ++authRunIdRef.current;
      unsubscribeDoc?.();
      unsubscribeDoc = null;
      unsubscribeDevicesRef.current?.();
      unsubscribeDevicesRef.current = null;

      if (!nextUser) {
        setUser(null);
        setAccount(null);
        setDeviceStatus('idle');
        setUserDevices(null);
        setBlockedByDevice(null);
        setDeviceError(null);
        setDeviceRetrying(false);
        setAuthLoading(false);
        return;
      }

      setUser(nextUser);
      setDeviceStatus('checking');
      setBlockedByDevice(null);
      setDeviceError(null);
      setAuthError(null);

      const accountPromise = ensureUserAccountDoc(nextUser)
        .then((docData) => {
          if (authRunIdRef.current !== runId) return;
          setAccount(docData);
          unsubscribeDoc = subscribeUserAccount(
            nextUser,
            (liveDoc) => {
              if (authRunIdRef.current === runId) {
                setAccount(liveDoc);
              }
            },
            () => {
              // Keep last known account snapshot on transient listener errors
            }
          );
        })
        .catch((err) => {
          if (authRunIdRef.current !== runId) return;
          setAuthError(
            err instanceof Error
              ? `No se pudo cargar tu perfil de cuenta: ${err.message}`
              : 'No se pudo cargar tu perfil de cuenta.'
          );
        });

      const devicePromise = runDeviceVerification(nextUser, runId);

      void Promise.allSettled([accountPromise, devicePromise]).then(() => {
        if (authRunIdRef.current === runId) {
          setAuthLoading(false);
        }
      });
    });

    return () => {
      authRunIdRef.current += 1;
      unsubscribeAuth();
      unsubscribeDoc?.();
      unsubscribeDevicesRef.current?.();
      unsubscribeDevicesRef.current = null;
    };
  }, [runDeviceVerification]);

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
    unsubscribeDevicesRef.current?.();
    unsubscribeDevicesRef.current = null;
    setAuthError(null);
    await signOut(firebaseAuth);
    setAccount(null);
    setUser(null);
    setDeviceStatus('idle');
    setUserDevices(null);
    setBlockedByDevice(null);
    setDeviceError(null);
    setDeviceRetrying(false);
    setUpgradeModalFeature(null);
  }, []);

  const retryDeviceVerification = useCallback(async () => {
    if (!user) return;
    const runId = authRunIdRef.current;
    setDeviceRetrying(true);
    setDeviceError(null);
    try {
      await runDeviceVerification(user, runId);
    } finally {
      if (authRunIdRef.current === runId) {
        setDeviceRetrying(false);
      }
    }
  }, [user, runDeviceVerification]);

  const unlinkDeviceSlot = useCallback(
    async (category: DeviceCategory): Promise<UnlinkDeviceResult> => {
      if (!user || !deviceFingerprint || deviceStatus !== 'authorized') {
        return {
          success: false,
          error:
            'Solo un dispositivo autorizado puede desvincular equipos de esta cuenta.',
          quota: computeUnlinkQuota(userDevices?.unlinkHistory ?? []),
        };
      }

      const isSelf = category === deviceFingerprint.deviceType;
      selfUnlinkingRef.current = isSelf;
      try {
        const result = await unlinkDevice(
          user.uid,
          category,
          deviceFingerprint
        );
        if (result.devices) {
          setUserDevices(result.devices);
        }
        if (result.success && result.unlinkedSelf) {
          await signOutUser();
        }
        return result;
      } finally {
        selfUnlinkingRef.current = false;
      }
    },
    [user, deviceFingerprint, deviceStatus, userDevices, signOutUser]
  );

  const unlinkQuotaStatus = useMemo(
    () => computeUnlinkQuota(userDevices?.unlinkHistory ?? []),
    [userDevices]
  );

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
        deviceStatus,
        deviceFingerprint,
        userDevices,
        blockedByDevice,
        deviceError,
        deviceRetrying,
        unlinkQuotaStatus,
        clearAuthError,
        signInWithEmail,
        registerWithEmail,
        signInWithGoogle,
        resetPassword,
        signOutUser,
        retryDeviceVerification,
        unlinkDeviceSlot,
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
