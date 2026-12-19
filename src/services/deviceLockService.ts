import {
  doc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  Unsubscribe,
} from 'firebase/firestore';
import { firebaseDb } from './firebaseClient';
import {
  DeviceCategory,
  DeviceFingerprint,
  getLegacyDeviceFingerprint,
} from '../utils/deviceFingerprint';

const USER_DEVICES_COLLECTION = 'user_devices';

export const MAX_UNLINKS_PER_WINDOW = 2;
export const UNLINK_WINDOW_DAYS = 30;
export const UNLINK_WINDOW_MS = UNLINK_WINDOW_DAYS * 24 * 60 * 60 * 1000;

export interface DeviceSlot {
  machineHash: string;
  deviceName: string;
  linkedAt: number;
  lastActive: number;
}

export interface UserDevicesDoc {
  desktop: DeviceSlot | null;
  tablet: DeviceSlot | null;
  mobile: DeviceSlot | null;
  unlinkHistory: number[];
}

export interface UnlinkQuotaStatus {
  usedInLast30Days: number;
  remaining: number;
  limit: number;
  canUnlink: boolean;
  nextAvailableAt: number | null;
}

export type DeviceVerificationResult =
  | {
      allowed: true;
      reason: 'registered' | 'matched';
      devices: UserDevicesDoc;
      fingerprint: DeviceFingerprint;
    }
  | {
      allowed: false;
      reason: 'slot_occupied';
      occupyingDevice: DeviceSlot;
      devices: UserDevicesDoc;
      fingerprint: DeviceFingerprint;
    };

export interface UnlinkDeviceResult {
  success: boolean;
  error?: string;
  devices?: UserDevicesDoc;
  quota: UnlinkQuotaStatus;
  unlinkedSelf?: boolean;
}

function sanitizeDeviceSlot(raw: unknown): DeviceSlot | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const machineHash =
    typeof obj.machineHash === 'string' ? obj.machineHash.trim() : '';
  const deviceName =
    typeof obj.deviceName === 'string' ? obj.deviceName.trim().slice(0, 80) : '';
  const linkedAt =
    typeof obj.linkedAt === 'number' && Number.isFinite(obj.linkedAt) && obj.linkedAt > 0
      ? Math.floor(obj.linkedAt)
      : 0;
  const lastActive =
    typeof obj.lastActive === 'number' &&
    Number.isFinite(obj.lastActive) &&
    obj.lastActive > 0
      ? Math.floor(obj.lastActive)
      : linkedAt;

  if (!machineHash || !deviceName || linkedAt <= 0) {
    return null;
  }

  return {
    machineHash,
    deviceName,
    linkedAt,
    lastActive: Math.max(linkedAt, lastActive),
  };
}

function sanitizeUnlinkHistory(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const clean: number[] = [];
  for (const item of raw) {
    if (typeof item === 'number' && Number.isFinite(item) && item > 0) {
      clean.push(Math.floor(item));
    }
  }
  return clean;
}

export function normalizeUserDevicesDoc(raw: unknown): UserDevicesDoc {
  const obj =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    desktop: sanitizeDeviceSlot(obj.desktop),
    tablet: sanitizeDeviceSlot(obj.tablet),
    mobile: sanitizeDeviceSlot(obj.mobile),
    unlinkHistory: sanitizeUnlinkHistory(obj.unlinkHistory),
  };
}

export function computeUnlinkQuota(
  unlinkHistory: number[],
  now = Date.now()
): UnlinkQuotaStatus {
  const cutoff = now - UNLINK_WINDOW_MS;
  const recent = unlinkHistory
    .filter((ts) => typeof ts === 'number' && Number.isFinite(ts) && ts >= cutoff)
    .sort((a, b) => a - b);

  const usedInLast30Days = recent.length;
  const remaining = Math.max(0, MAX_UNLINKS_PER_WINDOW - usedInLast30Days);
  const canUnlink = usedInLast30Days < MAX_UNLINKS_PER_WINDOW;
  const nextAvailableAt = !canUnlink
    ? recent[recent.length - MAX_UNLINKS_PER_WINDOW] + UNLINK_WINDOW_MS
    : null;

  return {
    usedInLast30Days,
    remaining,
    limit: MAX_UNLINKS_PER_WINDOW,
    canUnlink,
    nextAvailableAt,
  };
}

export type DeviceSlotTransitionOutcome =
  | { action: 'register'; slot: DeviceSlot; nextDevices: UserDevicesDoc }
  | { action: 'matched_stable'; slot: DeviceSlot; nextDevices: UserDevicesDoc }
  | { action: 'matched_legacy_migrate'; slot: DeviceSlot; nextDevices: UserDevicesDoc }
  | { action: 'blocked'; occupyingDevice: DeviceSlot };

/**
 * Pure decision function for evaluating a device login against an existing Firestore
 * `UserDevicesDoc`:
 * 1. Empty slot -> register with `fingerprint.machineHash`.
 * 2. Fast path -> matches `fingerprint.machineHash` (stable v2).
 * 3. Silent 1-to-1 migration -> matches `legacyMachineHash` (pre-42441a15 v1) ->
 *    updates ONLY `[fingerprint.deviceType].machineHash` to `fingerprint.machineHash`
 *    without touching the other 2 slots or `unlinkHistory`.
 * 4. Otherwise -> blocked (`slot_occupied`).
 */
export function evaluateDeviceSlotTransition(
  current: UserDevicesDoc,
  fingerprint: DeviceFingerprint,
  legacyMachineHash: string | null,
  now = Date.now()
): DeviceSlotTransitionOutcome {
  const existingSlot = current[fingerprint.deviceType];

  if (existingSlot === null) {
    const newSlot: DeviceSlot = {
      machineHash: fingerprint.machineHash,
      deviceName: fingerprint.deviceName,
      linkedAt: now,
      lastActive: now,
    };
    return {
      action: 'register',
      slot: newSlot,
      nextDevices: {
        ...current,
        [fingerprint.deviceType]: newSlot,
      },
    };
  }

  // Fast path: matches new stable v2 fingerprint
  if (existingSlot.machineHash === fingerprint.machineHash) {
    const updatedSlot: DeviceSlot = {
      machineHash: existingSlot.machineHash,
      deviceName: existingSlot.deviceName || fingerprint.deviceName,
      linkedAt: existingSlot.linkedAt,
      lastActive: Math.max(existingSlot.lastActive, now),
    };
    return {
      action: 'matched_stable',
      slot: updatedSlot,
      nextDevices: {
        ...current,
        [fingerprint.deviceType]: updatedSlot,
      },
    };
  }

  // Silent 1-to-1 legacy migration: matches pre-42441a15 v1 fingerprint
  if (
    typeof legacyMachineHash === 'string' &&
    legacyMachineHash.trim().length > 0 &&
    existingSlot.machineHash === legacyMachineHash.trim()
  ) {
    const migratedSlot: DeviceSlot = {
      machineHash: fingerprint.machineHash,
      deviceName: existingSlot.deviceName || fingerprint.deviceName,
      linkedAt: existingSlot.linkedAt,
      lastActive: Math.max(existingSlot.lastActive, now),
    };
    return {
      action: 'matched_legacy_migrate',
      slot: migratedSlot,
      nextDevices: {
        ...current,
        [fingerprint.deviceType]: migratedSlot,
      },
    };
  }

  // Different physical device in the same category — maintain strict security block
  return {
    action: 'blocked',
    occupyingDevice: existingSlot,
  };
}

export async function verifyAndRegisterDevice(
  uid: string,
  fingerprint: DeviceFingerprint
): Promise<DeviceVerificationResult> {
  if (!firebaseDb) {
    throw new Error('Firestore no está configurado.');
  }

  const db = firebaseDb;
  const devicesRef = doc(db, USER_DEVICES_COLLECTION, uid);
  let cachedLegacyHash: string | null | undefined =
    fingerprint.legacyMachineHash !== undefined
      ? fingerprint.legacyMachineHash
      : undefined;
  let confirmedLegacyDoc: UserDevicesDoc | null = null;

  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(devicesRef);
      const now = Date.now();

      if (!snap.exists()) {
        const newSlot: DeviceSlot = {
          machineHash: fingerprint.machineHash,
          deviceName: fingerprint.deviceName,
          linkedAt: now,
          lastActive: now,
        };
        const initialDoc: UserDevicesDoc = {
          desktop: null,
          tablet: null,
          mobile: null,
          unlinkHistory: [],
          [fingerprint.deviceType]: newSlot,
        };

        tx.set(devicesRef, {
          ...initialDoc,
          updatedAt: serverTimestamp(),
        });

        return {
          allowed: true,
          reason: 'registered',
          devices: initialDoc,
          fingerprint,
        };
      }

      const current = normalizeUserDevicesDoc(snap.data());
      const existingSlot = current[fingerprint.deviceType];

      // Only compute legacy v1 hash lazily if slot is occupied and does NOT match stable v2
      let legacyHashForCheck: string | null = null;
      if (
        existingSlot !== null &&
        existingSlot.machineHash !== fingerprint.machineHash
      ) {
        if (cachedLegacyHash === undefined) {
          cachedLegacyHash = await getLegacyDeviceFingerprint();
        }
        legacyHashForCheck = cachedLegacyHash;
      }

      const transition = evaluateDeviceSlotTransition(
        current,
        fingerprint,
        legacyHashForCheck,
        now
      );

      if (transition.action === 'register') {
        tx.update(devicesRef, {
          [fingerprint.deviceType]: transition.slot,
          updatedAt: serverTimestamp(),
        });
        return {
          allowed: true,
          reason: 'registered',
          devices: transition.nextDevices,
          fingerprint,
        };
      }

      if (transition.action === 'matched_stable') {
        tx.update(devicesRef, {
          [fingerprint.deviceType]: transition.slot,
          updatedAt: serverTimestamp(),
        });
        return {
          allowed: true,
          reason: 'matched',
          devices: transition.nextDevices,
          fingerprint,
        };
      }

      if (transition.action === 'matched_legacy_migrate') {
        confirmedLegacyDoc = current;
        // Silently migrate ONLY this device category's hash to stable v2 (never touches other 2 slots or unlinkHistory)
        tx.update(devicesRef, {
          [fingerprint.deviceType]: transition.slot,
          updatedAt: serverTimestamp(),
        });
        return {
          allowed: true,
          reason: 'matched',
          devices: transition.nextDevices,
          fingerprint,
        };
      }

      return {
        allowed: false,
        reason: 'slot_occupied',
        occupyingDevice: transition.occupyingDevice,
        devices: current,
        fingerprint,
      };
    });
  } catch (err) {
    // If the device already matched via legacyHash and only the Firestore migration write failed
    // due to a transient network error, NEVER block the authorized user.
    if (confirmedLegacyDoc !== null) {
      return {
        allowed: true,
        reason: 'matched',
        devices: confirmedLegacyDoc,
        fingerprint,
      };
    }
    throw err;
  }
}

export function subscribeUserDevices(
  uid: string,
  onData: (devices: UserDevicesDoc | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!firebaseDb) {
    return () => undefined;
  }

  const devicesRef = doc(firebaseDb, USER_DEVICES_COLLECTION, uid);
  return onSnapshot(
    devicesRef,
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(normalizeUserDevicesDoc(snap.data()));
    },
    (err) => {
      onError?.(err instanceof Error ? err : new Error(String(err)));
    }
  );
}

export async function unlinkDevice(
  uid: string,
  category: DeviceCategory,
  currentFingerprint: DeviceFingerprint | null
): Promise<UnlinkDeviceResult> {
  if (!firebaseDb) {
    return {
      success: false,
      error: 'Firestore no está configurado.',
      quota: computeUnlinkQuota([]),
    };
  }

  const db = firebaseDb;
  const devicesRef = doc(db, USER_DEVICES_COLLECTION, uid);

  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(devicesRef);
      const now = Date.now();

      if (!snap.exists()) {
        return {
          success: false,
          error: 'No se encontró registro de dispositivos para esta cuenta.',
          quota: computeUnlinkQuota([], now),
        };
      }

      const current = normalizeUserDevicesDoc(snap.data());
      const callerSlotHash = currentFingerprint
        ? current[currentFingerprint.deviceType]?.machineHash
        : undefined;
      let callerAuthorized =
        currentFingerprint !== null &&
        callerSlotHash === currentFingerprint.machineHash;
      if (!callerAuthorized && currentFingerprint !== null && callerSlotHash) {
        const legacyHash =
          currentFingerprint.legacyMachineHash !== undefined
            ? currentFingerprint.legacyMachineHash
            : await getLegacyDeviceFingerprint();
        if (legacyHash && callerSlotHash === legacyHash) {
          callerAuthorized = true;
        }
      }

      if (!callerAuthorized || !currentFingerprint) {
        return {
          success: false,
          error:
            'Solo un dispositivo autorizado puede desvincular equipos de esta cuenta.',
          devices: current,
          quota: computeUnlinkQuota(current.unlinkHistory, now),
        };
      }

      if (current[category] === null) {
        return {
          success: false,
          error: 'Ese espacio ya se encuentra disponible.',
          devices: current,
          quota: computeUnlinkQuota(current.unlinkHistory, now),
        };
      }

      const quota = computeUnlinkQuota(current.unlinkHistory, now);
      if (!quota.canUnlink) {
        return {
          success: false,
          error:
            'Alcanzaste el límite de 2 desvinculaciones cada 30 días.',
          devices: current,
          quota,
        };
      }

      const nextHistory = [...current.unlinkHistory, now];
      const nextDoc: UserDevicesDoc = {
        ...current,
        [category]: null,
        unlinkHistory: nextHistory,
      };

      tx.update(devicesRef, {
        [category]: null,
        unlinkHistory: nextHistory,
        updatedAt: serverTimestamp(),
      });

      return {
        success: true,
        devices: nextDoc,
        quota: computeUnlinkQuota(nextHistory, now),
        unlinkedSelf: currentFingerprint.deviceType === category,
      };
    });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code || '';
    if (code === 'permission-denied') {
      return {
        success: false,
        error:
          'No se pudo desvincular el dispositivo: verifica el límite de 2 desvinculaciones cada 30 días o tus permisos.',
        quota: computeUnlinkQuota([]),
      };
    }
    return {
      success: false,
      error:
        err instanceof Error
          ? `No se pudo desvincular el dispositivo: ${err.message}`
          : 'Ocurrió un error al desvincular el dispositivo.',
      quota: computeUnlinkQuota([]),
    };
  }
}
