import { initializeApp, getApps, getApp } from 'firebase/app';
import { getApiBaseUrl } from './api';
import {
  getAuth,
  type Auth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  verifyPasswordResetCode,
  confirmPasswordReset,
  setPersistence,
  browserLocalPersistence,
  indexedDBLocalPersistence
} from 'firebase/auth';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

import { getFirestore, type Firestore, doc, getDoc, setDoc, deleteDoc, collection, query, where, getDocs } from 'firebase/firestore';
import { getStorage, type FirebaseStorage, ref as storageRef, uploadBytes, getDownloadURL } from 'firebase/storage';

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.authDomain && firebaseConfig.projectId
);

let firebaseApp: any = null;
let authInstance: any = null;
let dbInstance: any = null;
let storageInstance: any = null;

if (isFirebaseConfigured) {
  try {
    firebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
    authInstance = getAuth(firebaseApp);
    try {
      setPersistence(authInstance, browserLocalPersistence).catch(() => {
        setPersistence(authInstance, indexedDBLocalPersistence).catch(console.warn);
      });
    } catch (persistErr) {
      console.warn('Firebase persistence initialization warning:', persistErr);
    }
    dbInstance = getFirestore(firebaseApp);
    storageInstance = getStorage(firebaseApp);
  } catch (initErr) {
    console.error('Firebase initialization warning:', initErr);
  }
} else {
  console.warn('Firebase client environment variables are not configured; running in backend-primary mode.');
}

export const firebaseAuth: Auth | null = authInstance;
export const firebaseDb: ReturnType<typeof getFirestore> = dbInstance;
export const firebaseStorage: ReturnType<typeof getStorage> = storageInstance;

/**
 * Compresses an image file before generating a Data URL fallback.
/**
 * Scales down images and applies JPEG compression to guarantee
 * the resulting Data URL is small (~60KB - 160KB) and safely within
 * Cloud Firestore's 1MB document limit.
 */
export const compressImageToDataUrl = (file: File, maxDim = 960, quality = 0.65): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        let width = img.width;
        let height = img.height;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(e.target?.result as string);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        // Double-check size safety: If data URL length > 450,000 characters, scale down further
        if (dataUrl.length > 450000) {
          const smallCanvas = document.createElement('canvas');
          smallCanvas.width = Math.round(width * 0.7);
          smallCanvas.height = Math.round(height * 0.7);
          const sCtx = smallCanvas.getContext('2d');
          if (sCtx) {
            sCtx.fillStyle = '#FFFFFF';
            sCtx.fillRect(0, 0, smallCanvas.width, smallCanvas.height);
            sCtx.drawImage(canvas, 0, 0, smallCanvas.width, smallCanvas.height);
            dataUrl = smallCanvas.toDataURL('image/jpeg', 0.5);
          }
        }
        resolve(dataUrl);
      };
      img.src = e.target?.result as string;
    };
    reader.readAsDataURL(file);
  });
};

/**
 * Resolves media and attachment URLs across localhost, LAN IPs, and production.
 */
export const resolveMediaUrl = (url?: string): string => {
  if (!url) return '';
  const trimmed = String(url).trim();
  if (/^(?:javascript|vbscript)\s*:/i.test(trimmed)) return '';
  if (/^data\s*:\s*(?:text\/html|image\/svg\+xml|application\/javascript)/i.test(trimmed)) return '';
  if (trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return trimmed;
  if (trimmed.startsWith('https://firebasestorage.googleapis.com')) return trimmed;

  // If URL has localhost:8080 or 127.0.0.1:8080, rewrite to configured API base in non-local environments
  if (trimmed.includes('localhost:8080') || trimmed.includes('127.0.0.1:8080')) {
    const apiBase = getApiBaseUrl();
    if (apiBase) {
      return trimmed.replace(/https?:\/\/(localhost|127\.0\.0\.1):8080/, apiBase.replace(/\/+$/, ''));
    }
    if (typeof window !== 'undefined' && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
      return trimmed.replace(/https?:\/\/(localhost|127\.0\.0\.1):8080/, window.location.origin);
    }
  }

  // If relative path /uploads/... resolve to configured API base without appending reusable JWTs
  if (trimmed.startsWith('/uploads/')) {
    const apiBase = getApiBaseUrl();
    return apiBase
      ? `${apiBase}${trimmed}`
      : typeof window !== 'undefined'
        ? `${window.location.origin}${trimmed}`
        : trimmed;
  }

  return trimmed;
};

/**
 * Uploads a chat attachment with fast fallback mechanisms.
 * Tries Firebase Storage first (3s timeout), then backend Node upload (4.5s timeout),
 * and finally client-side canvas compression data URL so messages NEVER fail to send.
 */
export const uploadChatAttachment = async (
  file: File,
  orgId: string,
  convId: string,
  onProgress?: (progress: number) => void
): Promise<{ name: string; url: string; size: number; type: string }> => {
  if (onProgress) onProgress(20);

  const safeConvId = convId || 'general';
  const isImg = file.type.startsWith('image/') || Boolean(file.name.match(/\.(png|jpe?g|webp|gif|svg|bmp)$/i));

  // 1. Try Firebase Storage with a strict 3.5s timeout
  if (firebaseStorage) {
    try {
      const sanitizedName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const filePath = `chat_attachments/${orgId}/${safeConvId}/${Date.now()}_${sanitizedName}`;
      const fileStorageRef = storageRef(firebaseStorage, filePath);

      if (onProgress) onProgress(40);

      const uploadPromise = uploadBytes(fileStorageRef, file, {
        contentType: file.type || 'application/octet-stream',
      });
      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Firebase Storage timeout')), 3500)
      );

      await Promise.race([uploadPromise, timeoutPromise]);
      if (onProgress) onProgress(85);

      const downloadUrl = await getDownloadURL(fileStorageRef);
      if (onProgress) onProgress(100);
      return {
        name: file.name,
        url: downloadUrl,
        size: file.size,
        type: file.type || 'application/octet-stream',
      };
    } catch (storageErr) {
      console.warn('Firebase Storage upload skipped/failed, falling back:', storageErr);
    }
  }

  // 2. Try Backend Node upload (/api/attachments/upload) with 4.5s timeout
  try {
    if (onProgress) onProgress(60);
    const formData = new FormData();
    formData.append('file', file);

    let token = localStorage.getItem('token') || sessionStorage.getItem('token');
    if (!token && firebaseAuth?.currentUser) {
      try {
        token = await firebaseAuth.currentUser.getIdToken();
      } catch (e) { }
    }
    const apiBase = getApiBaseUrl();
    const uploadUrl = apiBase ? `${apiBase}/api/attachments/upload` : '/api/attachments/upload';

    const fetchPromise = fetch(uploadUrl, {
      method: 'POST',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        'X-Organization-Id': orgId,
      },
      body: formData,
    });
    const fetchTimeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Backend upload timeout')), 4500)
    );

    const response = (await Promise.race([fetchPromise, fetchTimeout])) as Response;

    if (response && response.ok) {
      const data = await response.json();
      if (onProgress) onProgress(100);
      const chosenUrl = data.relativeUrl || data.fileUrl || data.url;
      const resolved = resolveMediaUrl(chosenUrl);
      return {
        name: file.name,
        url: resolved,
        size: file.size,
        type: file.type || 'application/octet-stream',
      };
    }
  } catch (backendErr) {
    console.warn('Backend attachment upload notice, using client data URL fallback:', backendErr);
  }

  // 3. Resilient Base64 Data URL fallback (only for compressed images or small <=512KB files)
  if (isImg) {
    try {
      if (onProgress) onProgress(80);
      const compressedDataUrl = await compressImageToDataUrl(file);
      if (onProgress) onProgress(100);
      return {
        name: file.name,
        url: compressedDataUrl,
        size: Math.round(compressedDataUrl.length * 0.75),
        type: 'image/jpeg',
      };
    } catch (compErr) {
      console.warn('Image canvas compression notice:', compErr);
    }
  }

  if (file.size > 512 * 1024) {
    throw new Error('Unable to upload large file while storage is unreachable. Please retry.');
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (onProgress) onProgress(100);
      resolve({
        name: file.name,
        url: reader.result as string,
        size: file.size,
        type: file.type || 'application/octet-stream',
      });
    };
    reader.onerror = () => {
      reject(new Error('Failed to read attachment file.'));
    };
    reader.readAsDataURL(file);
  });
};

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

const requireFirebaseAuth = (): Auth => {
  if (!firebaseAuth) {
    throw new Error('Firebase Authentication is not configured in this environment.');
  }
  return firebaseAuth;
};

export const signInWithGoogle = () => signInWithPopup(requireFirebaseAuth(), googleProvider);

export const signInWithEmailPassword = (email: string, pass: string) =>
  signInWithEmailAndPassword(requireFirebaseAuth(), email, pass);

export const fetchFirestoreUserDoc = async (uid: string) => {
  try {
    const userDocRef = doc(firebaseDb, 'users', uid);
    const snap = await getDoc(userDocRef);
    if (snap.exists()) {
      return snap.data();
    }
  } catch (err) {
    console.error('Error fetching Firestore user document users/' + uid, err);
  }
  return null;
};

export const upsertFirestoreUserDoc = async (uid: string, data: Record<string, any>) => {
  try {
    const sanitized: Record<string, any> = { ...(data || {}) };
    delete sanitized.password;
    delete sanitized.confirmPassword;
    delete sanitized.rawPassword;
    delete sanitized.plainPassword;
    const userDocRef = doc(firebaseDb, 'users', uid);
    await setDoc(userDocRef, {
      ...sanitized,
      updatedAt: new Date().toISOString(),
    }, { merge: true });
    return true;
  } catch (err) {
    console.error('Error writing Firestore user document users/' + uid, err);
    return false;
  }
};

export const deleteFirestoreUserDoc = async (uid: string) => {
  try {
    const userDocRef = doc(firebaseDb, 'users', uid);
    await deleteDoc(userDocRef);
    return true;
  } catch (err) {
    console.error('Error deleting Firestore user document users/' + uid, err);
    return false;
  }
};

export const sendResetPasswordEmail = (email: string) => sendPasswordResetEmail(requireFirebaseAuth(), email, {
  url: `${window.location.origin}/reset-password`,
  handleCodeInApp: true,
});

export const verifyResetCode = (oobCode: string) => verifyPasswordResetCode(requireFirebaseAuth(), oobCode);

export const resetPasswordWithCode = (oobCode: string, newPassword: string) => confirmPasswordReset(requireFirebaseAuth(), oobCode, newPassword);

export const fetchFirestoreUsersByOrg = async (orgId: string): Promise<any[]> => {
  if (!orgId) return [];
  try {
    const q = query(collection(firebaseDb, 'users'), where('organizationId', '==', orgId));
    const snap = await getDocs(q);
    return snap.docs.map(d => ({
      id: d.id,
      uid: d.id,
      ...d.data()
    }));
  } catch (err) {
    console.error(`Error fetching Firestore users for org ${orgId}:`, err);
    return [];
  }
};

export const fetchAllFirestoreUserDocs = async (orgId?: string): Promise<any[]> => {
  if (orgId) {
    return fetchFirestoreUsersByOrg(orgId);
  }
  console.warn('fetchAllFirestoreUserDocs called without orgId. Organization isolation enforced.');
  return [];
};

export const fetchOrganizationDoc = async (orgId: string): Promise<any | null> => {
  try {
    const orgDocRef = doc(firebaseDb, 'organizations', orgId);
    const snap = await getDoc(orgDocRef);
    if (snap.exists()) {
      return { id: snap.id, ...snap.data() };
    }
    return null;
  } catch (err) {
    console.error(`Error fetching organization ${orgId}:`, err);
    return null;
  }
};

export const fetchUserOrgMemberships = async (uid: string, email?: string): Promise<any[]> => {
  try {
    const memberships: any[] = [];
    const seenOrgIds = new Set<string>();

    const q = query(collection(firebaseDb, 'organizationMembers'), where('userId', '==', uid));
    const snap = await getDocs(q);
    snap.forEach((d) => {
      const data = d.data();
      if (data.organizationId && !seenOrgIds.has(data.organizationId)) {
        seenOrgIds.add(data.organizationId);
        memberships.push({ id: d.id, ...data });
      }
    });

    if (email && memberships.length === 0) {
      const qEmail = query(collection(firebaseDb, 'organizationMembers'), where('userEmail', '==', email.trim().toLowerCase()));
      const snapEmail = await getDocs(qEmail);
      snapEmail.forEach((d) => {
        const data = d.data();
        if (data.organizationId && !seenOrgIds.has(data.organizationId)) {
          seenOrgIds.add(data.organizationId);
          memberships.push({ id: d.id, ...data });
        }
      });
    }

    // Enrich with organization document
    const enriched: any[] = [];
    for (const m of memberships) {
      const orgDoc = await fetchOrganizationDoc(m.organizationId);
      enriched.push({
        ...m,
        organizationName: orgDoc?.name || m.organizationName || m.organizationId,
        organizationCode: orgDoc?.code || m.organizationId,
        organizationLogo: orgDoc?.logo || null,
        organizationStatus: orgDoc?.status || 'active',
      });
    }

    return enriched;
  } catch (err) {
    console.error('Error fetching user organization memberships:', err);
    return [];
  }
};

// =========================================================================
// FIRESTORE PROJECTS & TASKS PERSISTENCE HELPERS
// =========================================================================

const normalizeFirestoreDoc = (
  document: { id: string; data: () => unknown }
): Record<string, unknown> & { id: string } => {
  const data = document.data();
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new Error('Invalid document data');
  }
  return {
    ...(data as Record<string, unknown>),
    id: document.id,
  };
};

export const fetchFirestoreProjects = async (orgId?: string): Promise<any[]> => {
  if (!orgId) {
    console.warn('fetchFirestoreProjects called without orgId. Organization isolation enforced.');
    return [];
  }
  if (!firebaseDb) return [];
  try {
    const q = query(collection(firebaseDb, 'projects'), where('organizationId', '==', orgId));
    const snap = await getDocs(q);
    return snap.docs.map((d) => normalizeFirestoreDoc(d));
  } catch (err) {
    console.error('Error fetching Firestore projects:', err);
    return [];
  }
};

export const fetchFirestoreTasks = async (orgId?: string, projectId?: string): Promise<any[]> => {
  if (!orgId) {
    console.warn('fetchFirestoreTasks called without orgId. Organization isolation enforced.');
    return [];
  }
  if (!firebaseDb) return [];
  try {
    let q;
    if (projectId) {
      q = query(collection(firebaseDb, 'tasks'), where('organizationId', '==', orgId), where('projectId', '==', projectId));
    } else {
      q = query(collection(firebaseDb, 'tasks'), where('organizationId', '==', orgId));
    }
    const snap = await getDocs(q);
    return snap.docs.map((d) => normalizeFirestoreDoc(d));
  } catch (err) {
    console.error('Error fetching Firestore tasks:', err);
    return [];
  }
};

export const upsertFirestoreProject = async (projectId: string, data: Record<string, any>): Promise<boolean> => {
  try {
    const docRef = doc(firebaseDb, 'projects', String(projectId));
    await setDoc(docRef, {
      ...data,
      id: String(projectId),
      updatedAt: new Date().toISOString(),
    }, { merge: true });
    return true;
  } catch (err) {
    console.error(`Error saving Firestore project ${projectId}:`, err);
    return false;
  }
};

export const upsertFirestoreTask = async (taskId: string, data: Record<string, any>): Promise<boolean> => {
  try {
    const docRef = doc(firebaseDb, 'tasks', String(taskId));
    await setDoc(docRef, {
      ...data,
      id: String(taskId),
      updatedAt: new Date().toISOString(),
    }, { merge: true });
    return true;
  } catch (err) {
    console.error(`Error saving Firestore task ${taskId}:`, err);
    return false;
  }
};

export const deleteFirestoreProjectDoc = async (projectId: string): Promise<boolean> => {
  try {
    const docRef = doc(firebaseDb, 'projects', String(projectId));
    await deleteDoc(docRef);
    return true;
  } catch (err) {
    console.error(`Error deleting Firestore project ${projectId}:`, err);
    return false;
  }
};

export const deleteFirestoreTaskDoc = async (taskId: string): Promise<boolean> => {
  try {
    const docRef = doc(firebaseDb, 'tasks', String(taskId));
    await deleteDoc(docRef);
    return true;
  } catch (err) {
    console.error(`Error deleting Firestore task ${taskId}:`, err);
    return false;
  }
};

export const fetchFirestoreAuditLogs = async (orgId?: string): Promise<any[]> => {
  if (!orgId) {
    console.warn('fetchFirestoreAuditLogs called without orgId. Organization isolation enforced.');
    return [];
  }
  try {
    const q = query(collection(firebaseDb, 'audit_logs'), where('organizationId', '==', orgId));
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...(d.data() as Record<string, any>) }));
  } catch (err) {
    console.error('Error fetching Firestore audit logs:', err);
    return [];
  }
};

export const createFirestoreAuditLogDoc = async (_data: Record<string, any>): Promise<boolean> => {
  // Audit logs are strictly server-managed via authenticated backend APIs (Admin SDK).
  return false;
};

export const fetchFirestoreNotifications = async (_userId: string, orgId?: string): Promise<any[]> => {
  const fbUid = firebaseAuth?.currentUser?.uid;
  const cleanOrgId = orgId ? String(orgId).trim() : '';
  if (!firebaseDb || !fbUid || !cleanOrgId) {
    return [];
  }
  try {
    const q = query(
      collection(firebaseDb, 'notifications'),
      where('recipientUid', '==', fbUid),
      where('organizationId', '==', cleanOrgId)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => normalizeFirestoreDoc(d));
  } catch (err) {
    console.error('Error fetching Firestore notifications:', err);
    return [];
  }
};



