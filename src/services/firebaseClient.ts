import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';
import type { GmailUser } from './gmailService';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
const configuredDatabaseId = (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId;
export const db = configuredDatabaseId ? getFirestore(app, configuredDatabaseId) : getFirestore(app);
export const storage = getStorage(app);
storage.maxUploadRetryTime = 15_000;
storage.maxOperationRetryTime = 15_000;

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export type AuthAccountMethod = 'google' | 'email' | 'phone';

export interface RegisteredAccountResult {
  uid: string;
  displayName: string;
  identifier: string;
  method: AuthAccountMethod;
}

const UID_PATTERN = /^[a-zA-Z0-9_-]+$/;
const E164_PATTERN = /^\+[1-9][0-9]{6,14}$/;
const USERNAME_KEY_PATTERN = /^[a-z0-9_-]{3,32}$/;

function sanitizeDisplayName(rawName: string): string {
  const clean = (rawName || '').trim().slice(0, 100);
  return clean || 'Umukoresha';
}

export function normalizeUsernameKey(rawUsername: string): string {
  return String(rawUsername || '').trim().replace(/^@+/, '').toLowerCase();
}

export function isValidUsernameFormat(rawUsername: string): boolean {
  return USERNAME_KEY_PATTERN.test(normalizeUsernameKey(rawUsername));
}

export function phoneToAuthEmail(e164Phone: string): string {
  const digits = e164Phone.replace(/^\+/, '').replace(/\D/g, '');
  return `phone.${digits}@iziai.app`;
}

export async function isUsernameAvailable(rawUsername: string): Promise<boolean> {
  const usernameKey = normalizeUsernameKey(rawUsername);
  if (!USERNAME_KEY_PATTERN.test(usernameKey)) {
    return false;
  }
  const path = `usernames/${usernameKey}`;
  try {
    const snap = await getDoc(doc(db, 'usernames', usernameKey));
    return !snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

async function resolveUsernameEntry(rawUsername: string): Promise<{
  usernameKey: string;
  userId: string;
  method: 'email' | 'phone';
  authEmail: string;
} | null> {
  const usernameKey = normalizeUsernameKey(rawUsername);
  if (!USERNAME_KEY_PATTERN.test(usernameKey)) {
    return null;
  }
  const path = `usernames/${usernameKey}`;
  try {
    const snap = await getDoc(doc(db, 'usernames', usernameKey));
    if (!snap.exists()) {
      return null;
    }
    const data = snap.data() as {
      usernameKey?: string;
      userId?: string;
      method?: 'email' | 'phone';
      authEmail?: string;
    };
    if (!data?.authEmail) {
      return null;
    }
    return {
      usernameKey: data.usernameKey || usernameKey,
      userId: data.userId || '',
      method: data.method === 'phone' ? 'phone' : 'email',
      authEmail: data.authEmail,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

async function writeAtomicUserDocs(params: {
  user: User;
  method: AuthAccountMethod;
  displayName: string;
  identifier: string;
  authEmailForIndex?: string;
  usernameKey?: string;
  email?: string;
  phone?: string;
  photoURL?: string | null;
}): Promise<void> {
  const { user, method, displayName, identifier, authEmailForIndex, usernameKey, email, phone, photoURL } = params;
  const uid = user.uid;
  if (!UID_PATTERN.test(uid) || uid.length > 128) {
    throw new Error('Invalid user UID format.');
  }

  const safeDisplayName = sanitizeDisplayName(displayName);
  const safeIdentifier = identifier.trim().slice(0, 160);
  const profileRef = doc(db, 'users', uid);
  const privateRef = doc(db, 'users', uid, 'private', 'info');

  const profilePayload: Record<string, unknown> = {
    uid,
    displayName: safeDisplayName,
    method,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (usernameKey && USERNAME_KEY_PATTERN.test(usernameKey)) {
    profilePayload.username = usernameKey;
  }

  const privatePayload: Record<string, unknown> = {
    uid,
    method,
    identifier: safeIdentifier,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (email) {
    privatePayload.email = email.trim().slice(0, 160);
  }
  if (phone && E164_PATTERN.test(phone)) {
    privatePayload.phone = phone.slice(0, 32);
  }
  if (photoURL && photoURL.trim()) {
    privatePayload.photoURL = photoURL.trim().slice(0, 500);
  }

  const batch = writeBatch(db);
  batch.set(profileRef, profilePayload);
  batch.set(privateRef, privatePayload);

  if (usernameKey && USERNAME_KEY_PATTERN.test(usernameKey) && (method === 'email' || method === 'phone')) {
    const resolvedAuthEmail = (authEmailForIndex || user.email || safeIdentifier).trim().toLowerCase().slice(0, 160);
    const usernameRef = doc(db, 'usernames', usernameKey);
    batch.set(usernameRef, {
      usernameKey,
      userId: uid,
      method,
      authEmail: resolvedAuthEmail,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
  }
}

export async function createDatabaseAccount(params: {
  method: 'email' | 'phone';
  identifier: string;
  displayName: string;
  password: string;
  username?: string;
}): Promise<RegisteredAccountResult> {
  const { method, identifier, displayName, password, username } = params;
  const authEmail =
    method === 'phone' ? phoneToAuthEmail(identifier) : identifier.trim().toLowerCase();

  let cleanUsernameKey: string | undefined;
  if (username !== undefined && username.trim().length > 0) {
    cleanUsernameKey = normalizeUsernameKey(username);
    if (!USERNAME_KEY_PATTERN.test(cleanUsernameKey)) {
      const invalidUserErr: any = new Error('INVALID_USERNAME_FORMAT');
      invalidUserErr.code = 'izi/invalid-username';
      throw invalidUserErr;
    }
    const available = await isUsernameAvailable(cleanUsernameKey);
    if (!available) {
      const dupErr: any = new Error('USERNAME_ALREADY_EXISTS');
      dupErr.code = 'izi/username-already-exists';
      throw dupErr;
    }
  }

  const safeName = sanitizeDisplayName(displayName || cleanUsernameKey || 'Umukoresha');
  const credential = await createUserWithEmailAndPassword(auth, authEmail, password);
  const user = credential.user;

  try {
    await updateProfile(user, { displayName: safeName });
  } catch {
    // Non-fatal if displayName update fails
  }

  try {
    await writeAtomicUserDocs({
      user,
      method,
      displayName: safeName,
      identifier: method === 'phone' ? identifier : authEmail,
      authEmailForIndex: authEmail,
      usernameKey: cleanUsernameKey,
      email: method === 'email' ? authEmail : undefined,
      phone: method === 'phone' ? identifier : undefined,
    });
  } catch (dbErr) {
    // Roll back auth session/account so user cannot remain without a database record
    try {
      await user.delete();
    } catch {
      try {
        await signOut(auth);
      } catch {
        // ignore signOut failure
      }
    }
    if (cleanUsernameKey && dbErr instanceof Error && dbErr.message.includes('Missing or insufficient permissions')) {
      const stillAvailable = await isUsernameAvailable(cleanUsernameKey).catch(() => true);
      if (!stillAvailable) {
        const dupErr: any = new Error('USERNAME_ALREADY_EXISTS');
        dupErr.code = 'izi/username-already-exists';
        throw dupErr;
      }
    }
    throw dbErr;
  }

  return {
    uid: user.uid,
    displayName: safeName,
    identifier: method === 'phone' ? identifier : authEmail,
    method,
  };
}

export async function loginWithDatabaseAccount(params: {
  method: 'email' | 'phone';
  identifier: string;
  password: string;
  preferredDisplayName?: string;
}): Promise<RegisteredAccountResult> {
  const { method, identifier, password, preferredDisplayName } = params;
  let authEmail = '';

  if (method === 'phone') {
    authEmail = phoneToAuthEmail(identifier);
  } else {
    const trimmed = identifier.trim();
    if (trimmed.includes('@')) {
      authEmail = trimmed.toLowerCase();
    } else {
      const entry = await resolveUsernameEntry(trimmed);
      if (!entry?.authEmail) {
        const missingErr: any = new Error('ACCOUNT_NOT_IN_DATABASE');
        missingErr.code = 'izi/account-not-in-database';
        throw missingErr;
      }
      authEmail = entry.authEmail;
    }
  }

  const credential = await signInWithEmailAndPassword(auth, authEmail, password);
  const user = credential.user;

  const profilePath = `users/${user.uid}`;
  let profileSnap;
  try {
    profileSnap = await getDoc(doc(db, 'users', user.uid));
  } catch (error) {
    await signOut(auth).catch(() => undefined);
    handleFirestoreError(error, OperationType.GET, profilePath);
  }

  if (!profileSnap.exists()) {
    await signOut(auth).catch(() => undefined);
    const missingErr: any = new Error('ACCOUNT_NOT_IN_DATABASE');
    missingErr.code = 'izi/account-not-in-database';
    throw missingErr;
  }

  const profileData = profileSnap.data() as { displayName?: string; method?: AuthAccountMethod };
  let resolvedDisplayName = (profileData?.displayName || user.displayName || '').trim();
  const preferredClean = (preferredDisplayName || '').trim().slice(0, 100);

  if (preferredClean && preferredClean !== resolvedDisplayName) {
    try {
      await updateDoc(doc(db, 'users', user.uid), {
        displayName: preferredClean,
        updatedAt: serverTimestamp(),
      });
      resolvedDisplayName = preferredClean;
      await updateProfile(user, { displayName: preferredClean }).catch(() => undefined);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, profilePath);
    }
  }

  let resolvedIdentifier = method === 'phone' ? identifier : authEmail;

  try {
    const privateSnap = await getDoc(doc(db, 'users', user.uid, 'private', 'info'));
    if (privateSnap.exists()) {
      const priv = privateSnap.data() as { identifier?: string };
      if (priv?.identifier) {
        resolvedIdentifier = priv.identifier;
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${user.uid}/private/info`);
  }

  return {
    uid: user.uid,
    displayName: resolvedDisplayName || resolvedIdentifier,
    identifier: resolvedIdentifier,
    method: profileData?.method || method,
  };
}

export async function sendDatabasePasswordReset(identifierOrUsername: string): Promise<{ sentTo: string }> {
  const trimmed = identifierOrUsername.trim();
  if (!trimmed) {
    const emptyErr: any = new Error('EMPTY_IDENTIFIER');
    emptyErr.code = 'izi/empty-identifier';
    throw emptyErr;
  }

  let targetEmail = trimmed.toLowerCase();
  if (!trimmed.includes('@')) {
    const entry = await resolveUsernameEntry(trimmed);
    if (!entry) {
      const missingErr: any = new Error('ACCOUNT_NOT_IN_DATABASE');
      missingErr.code = 'izi/account-not-in-database';
      throw missingErr;
    }
    if (entry.method === 'phone' || entry.authEmail.endsWith('@iziai.app')) {
      const phoneResetErr: any = new Error('PHONE_RESET_UNSUPPORTED');
      phoneResetErr.code = 'izi/phone-password-reset-unsupported';
      throw phoneResetErr;
    }
    targetEmail = entry.authEmail;
  }

  await sendPasswordResetEmail(auth, targetEmail);
  return { sentTo: targetEmail };
}

export async function ensureGoogleUserInDatabase(googleUser: GmailUser): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    // Capacitor native OAuth mode may not populate Firebase Auth currentUser directly.
    return;
  }

  const uid = currentUser.uid;
  const profilePath = `users/${uid}`;
  let profileSnap;
  try {
    profileSnap = await getDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, profilePath);
  }

  const emailToStore = currentUser.email || googleUser.email || '';
  const displayName = sanitizeDisplayName(
    currentUser.displayName || googleUser.displayName || emailToStore || 'Umukoresha'
  );

  const hasGoogleProvider = Boolean(
    currentUser.providerData?.some((p) => p.providerId === 'google.com')
  );
  if (!profileSnap.exists() && emailToStore && (currentUser.emailVerified || hasGoogleProvider)) {
    await writeAtomicUserDocs({
      user: currentUser,
      method: 'google',
      displayName,
      identifier: emailToStore,
      email: emailToStore,
      photoURL: currentUser.photoURL || googleUser.photoURL || null,
    });
  }
}

export async function signOutFirebaseAuth(): Promise<void> {
  try {
    await signOut(auth);
  } catch {
    // ignore signOut errors
  }
}

export interface SavedDeviceAccount {
  uid: string;
  displayName: string;
  identifier: string;
  method: AuthAccountMethod;
  photoURL?: string | null;
  lastUsedAt: number;
}

const SAVED_ACCOUNTS_STORAGE_KEY = 'izi_saved_accounts_v1';
const MAX_SAVED_ACCOUNTS = 12;

export function getSavedDeviceAccounts(): SavedDeviceAccount[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SAVED_ACCOUNTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is SavedDeviceAccount =>
          Boolean(item) &&
          typeof item.uid === 'string' &&
          item.uid.trim().length > 0 &&
          typeof item.identifier === 'string' &&
          item.identifier.trim().length > 0 &&
          (item.method === 'google' || item.method === 'email' || item.method === 'phone')
      )
      .map((item) => ({
        uid: item.uid.trim().slice(0, 128),
        displayName: (item.displayName || item.identifier).trim().slice(0, 100),
        identifier: item.identifier.trim().slice(0, 160),
        method: item.method,
        photoURL: typeof item.photoURL === 'string' && item.photoURL.trim() ? item.photoURL.trim().slice(0, 500) : null,
        lastUsedAt: Number(item.lastUsedAt) || 0,
      }))
      .sort((a, b) => b.lastUsedAt - a.lastUsedAt)
      .slice(0, MAX_SAVED_ACCOUNTS);
  } catch {
    return [];
  }
}

function persistSavedDeviceAccounts(accounts: SavedDeviceAccount[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SAVED_ACCOUNTS_STORAGE_KEY, JSON.stringify(accounts.slice(0, MAX_SAVED_ACCOUNTS)));
  } catch {
    // ignore storage quota errors
  }
}

export function upsertSavedDeviceAccount(
  account: Omit<SavedDeviceAccount, 'lastUsedAt'>
): SavedDeviceAccount[] {
  const cleanUid = String(account.uid || '').trim().slice(0, 128);
  const cleanIdentifier = String(account.identifier || '').trim().slice(0, 160);
  if (!cleanUid || !cleanIdentifier) {
    return getSavedDeviceAccounts();
  }
  const cleanName = String(account.displayName || cleanIdentifier).trim().slice(0, 100) || cleanIdentifier;
  const normalizedIdLower = cleanIdentifier.toLowerCase();

  const existing = getSavedDeviceAccounts().filter(
    (item) =>
      item.uid !== cleanUid &&
      !(item.method === account.method && item.identifier.toLowerCase() === normalizedIdLower)
  );

  const nextEntry: SavedDeviceAccount = {
    uid: cleanUid,
    displayName: cleanName,
    identifier: cleanIdentifier,
    method: account.method,
    photoURL:
      typeof account.photoURL === 'string' && account.photoURL.trim()
        ? account.photoURL.trim().slice(0, 500)
        : null,
    lastUsedAt: Date.now(),
  };

  const nextList = [nextEntry, ...existing].slice(0, MAX_SAVED_ACCOUNTS);
  persistSavedDeviceAccounts(nextList);
  return nextList;
}

export function removeSavedDeviceAccount(uid: string): SavedDeviceAccount[] {
  const cleanUid = String(uid || '').trim();
  const nextList = getSavedDeviceAccounts().filter((item) => item.uid !== cleanUid);
  persistSavedDeviceAccounts(nextList);
  return nextList;
}

