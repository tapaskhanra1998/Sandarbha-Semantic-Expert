import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };
import {
  ADMIN_EMAILS,
  isAuthorizedAdminEmail,
  PRIMARY_ADMIN_EMAIL,
} from '../../shared/adminConfig.js';

export const ADMIN_EMAIL = PRIMARY_ADMIN_EMAIL;
export { ADMIN_EMAILS };

let cachedAuth: Auth | null | undefined;

export function getFirebaseAdminAuth(): Auth | null {
  if (cachedAuth !== undefined) return cachedAuth;
  try {
    const projectId = firebaseConfig?.projectId;
    if (!projectId || projectId === 'remixed-project-id') {
      cachedAuth = null;
      return null;
    }
    const app = getApps().length ? getApp() : initializeApp({ projectId });
    cachedAuth = getAuth(app);
    return cachedAuth;
  } catch (err) {
    console.warn('Firebase Admin Auth initialization skipped:', err);
    cachedAuth = null;
    return null;
  }
}

export type AdminAuthResult =
  | { ok: true; uid: string; email: string }
  | { ok: false; status: number; error: string };

export async function verifyAdminAuthorizationHeader(
  authorizationHeader: string | undefined
): Promise<AdminAuthResult> {
  const adminAuth = getFirebaseAdminAuth();
  if (!adminAuth) {
    return {
      ok: false,
      status: 503,
      error: 'Authentication service is not initialized.',
    };
  }

  if (!authorizationHeader || !authorizationHeader.startsWith('Bearer ')) {
    return {
      ok: false,
      status: 401,
      error: 'Sign in with an authorized admin Google account.',
    };
  }

  const token = authorizationHeader.slice('Bearer '.length).trim();
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded.email_verified || !decoded.email || !isAuthorizedAdminEmail(decoded.email)) {
      return {
        ok: false,
        status: 403,
        error: 'Dataset Admin access is restricted to authorized administrators.',
      };
    }
    return {
      ok: true,
      uid: decoded.uid,
      email: decoded.email,
    };
  } catch {
    return {
      ok: false,
      status: 401,
      error: 'Invalid or expired authentication session.',
    };
  }
}

export function toGoogleSheetsCsvExportUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return null;
    if (parsed.hostname !== 'docs.google.com') return null;
    const match = parsed.pathname.match(/^\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    if (!match) return null;
    const gid = parsed.searchParams.get('gid') || parsed.hash.replace('#gid=', '') || '0';
    if (!/^\d+$/.test(gid)) return null;
    return `https://docs.google.com/spreadsheets/d/${match[1]}/export?format=csv&gid=${gid}`;
  } catch {
    return null;
  }
}
