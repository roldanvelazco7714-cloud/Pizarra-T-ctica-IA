import type { User } from 'firebase/auth';
import {
  doc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  Unsubscribe,
} from 'firebase/firestore';
import { firebaseDb } from './firebaseClient';
import {
  DEFAULT_USAGE_COUNTERS,
  FEATURE_USAGE_FIELD,
  FREE_PLAN_LIMITS,
  QuotaFeatureKey,
  UsageCounters,
  UserAccountDoc,
  UserPlan,
} from '../types/subscription';

const USERS_COLLECTION = 'users';

function readNonNegativeInt(obj: Record<string, unknown> | null, key: string): number {
  if (!obj) return 0;
  const val = obj[key];
  return typeof val === 'number' && Number.isFinite(val) ? Math.max(0, Math.floor(val)) : 0;
}

export function sanitizeUsageCounters(raw: unknown): UsageCounters {
  const obj =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  return {
    iaCount: readNonNegativeInt(obj, 'iaCount'),
    savedCount: readNonNegativeInt(obj, 'savedCount'),
    mp4Count: readNonNegativeInt(obj, 'mp4Count'),
    pdfCount: readNonNegativeInt(obj, 'pdfCount'),
    pngCount: readNonNegativeInt(obj, 'pngCount'),
    pptCount: readNonNegativeInt(obj, 'pptCount'),
    playerSheetDownloadCount: readNonNegativeInt(obj, 'playerSheetDownloadCount'),
  };
}

export function sanitizeUserPlan(raw: unknown): UserPlan {
  return raw === 'pro' ? 'pro' : 'free';
}

export function normalizeUserAccountDoc(user: User, raw: unknown): UserAccountDoc {
  const obj =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    uid: user.uid,
    email: typeof obj.email === 'string' && obj.email ? obj.email : user.email || '',
    displayName:
      typeof obj.displayName === 'string' && obj.displayName
        ? obj.displayName
        : user.displayName || '',
    photoURL:
      typeof obj.photoURL === 'string' && obj.photoURL
        ? obj.photoURL
        : user.photoURL || '',
    plan: sanitizeUserPlan(obj.plan),
    usage: sanitizeUsageCounters(obj.usage),
  };
}

export async function ensureUserAccountDoc(user: User): Promise<UserAccountDoc> {
  if (!firebaseDb) {
    throw new Error('Firestore no está configurado.');
  }

  const db = firebaseDb;
  const userRef = doc(db, USERS_COLLECTION, user.uid);

  return runTransaction(db, async (tx) => {
    const snap = await tx.get(userRef);
    if (snap.exists()) {
      return normalizeUserAccountDoc(user, snap.data());
    }

    const initialAccount: UserAccountDoc = {
      uid: user.uid,
      email: user.email || '',
      displayName: user.displayName || '',
      photoURL: user.photoURL || '',
      plan: 'free',
      usage: { ...DEFAULT_USAGE_COUNTERS },
    };

    tx.set(userRef, {
      ...initialAccount,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return initialAccount;
  });
}

export function subscribeUserAccount(
  user: User,
  onData: (account: UserAccountDoc) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!firebaseDb) {
    return () => undefined;
  }

  const userRef = doc(firebaseDb, USERS_COLLECTION, user.uid);
  return onSnapshot(
    userRef,
    (snap) => {
      if (snap.exists()) {
        onData(normalizeUserAccountDoc(user, snap.data()));
      } else {
        void ensureUserAccountDoc(user)
          .then(onData)
          .catch((err) => {
            onError?.(err instanceof Error ? err : new Error(String(err)));
          });
      }
    },
    (err) => {
      onError?.(err instanceof Error ? err : new Error(String(err)));
    }
  );
}

export function hasFeatureQuota(
  account: UserAccountDoc | null,
  feature: QuotaFeatureKey
): boolean {
  if (!account) return false;
  if (account.plan === 'pro') return true;
  const field = FEATURE_USAGE_FIELD[feature];
  return account.usage[field] < FREE_PLAN_LIMITS[feature];
}

export function getRemainingFeatureQuota(
  account: UserAccountDoc | null,
  feature: QuotaFeatureKey
): number | null {
  if (!account) return 0;
  if (account.plan === 'pro') return null;
  const field = FEATURE_USAGE_FIELD[feature];
  return Math.max(0, FREE_PLAN_LIMITS[feature] - account.usage[field]);
}

export async function consumeFeatureQuota(
  uid: string,
  feature: QuotaFeatureKey
): Promise<{ allowed: boolean; usage: UsageCounters; plan: UserPlan }> {
  if (!firebaseDb) {
    throw new Error('Firestore no está configurado.');
  }

  const db = firebaseDb;
  const userRef = doc(db, USERS_COLLECTION, uid);
  const field = FEATURE_USAGE_FIELD[feature];
  const limit = FREE_PLAN_LIMITS[feature];

  return runTransaction(db, async (tx) => {
    const snap = await tx.get(userRef);
    if (!snap.exists()) {
      return {
        allowed: false,
        usage: { ...DEFAULT_USAGE_COUNTERS },
        plan: 'free' as UserPlan,
      };
    }

    const raw = snap.data() as Record<string, unknown>;
    const plan = sanitizeUserPlan(raw.plan);
    const usage = sanitizeUsageCounters(raw.usage);
    const currentCount = usage[field];

    if (plan !== 'pro' && currentCount >= limit) {
      return { allowed: false, usage, plan };
    }

    const nextUsage: UsageCounters = {
      ...usage,
      [field]: currentCount + 1,
    };

    tx.update(userRef, {
      [`usage.${field}`]: currentCount + 1,
      updatedAt: serverTimestamp(),
    });

    return { allowed: true, usage: nextUsage, plan };
  });
}
