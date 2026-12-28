import { initializeApp, getApps, deleteApp } from 'firebase/app';
import {
  getAuth,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  sendPasswordResetEmail,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  setDoc,
  getDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  collection,
  getDocs,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  serverTimestamp,
} from 'firebase/firestore';

const CONFIG_STORAGE_KEY = 'wsp_firebase_config_v1';
const LOCAL_STATE_KEY = 'wsp_planner_state_v1';
const LOCAL_USERS_KEY = 'wsp_local_accounts_v1';

let cachedApp = null;
let cachedAuth = null;
let cachedDb = null;
let cachedConfigKey = '';

export function getEnvFirebaseConfig() {
  const apiKey = import.meta.env.VITE_FIREBASE_API_KEY;
  const authDomain = import.meta.env.VITE_FIREBASE_AUTH_DOMAIN;
  const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID;
  const storageBucket = import.meta.env.VITE_FIREBASE_STORAGE_BUCKET;
  const messagingSenderId = import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID;
  const appId = import.meta.env.VITE_FIREBASE_APP_ID;

  if (apiKey && projectId && appId) {
    return { apiKey, authDomain, projectId, storageBucket, messagingSenderId, appId };
  }
  return null;
}

export function getStoredFirebaseConfig() {
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.apiKey && parsed.projectId && parsed.appId) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

// 배포용 서버 전용 Firebase 설정 (개인용 study-planner-5cf67와 완전히 분리됨)
const DEFAULT_FIREBASE_CONFIG = {
  apiKey: 'AIzaSyArO3dWzq6BhG8apzniuNuQgwG1poDrspQ',
  authDomain: 'studygg-fdf21.firebaseapp.com',
  projectId: 'studygg-fdf21',
  storageBucket: 'studygg-fdf21.firebasestorage.app',
  messagingSenderId: '827088022540',
  appId: '1:827088022540:web:a2f42c138fa1da06f45229',
};

export function getActiveFirebaseConfig() {
  return getEnvFirebaseConfig() || getStoredFirebaseConfig() || DEFAULT_FIREBASE_CONFIG;
}

export function saveFirebaseConfig(configObj) {
  if (!configObj || !configObj.apiKey || !configObj.projectId || !configObj.appId) {
    throw new Error('apiKey, projectId, appId 항목이 모두 필요합니다.');
  }
  localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(configObj));
  resetFirebaseInstance();
}

export function clearFirebaseConfig() {
  localStorage.removeItem(CONFIG_STORAGE_KEY);
  resetFirebaseInstance();
}

export function resetFirebaseInstance() {
  if (cachedApp) {
    deleteApp(cachedApp).catch(() => {});
  }
  cachedApp = null;
  cachedAuth = null;
  cachedDb = null;
  cachedConfigKey = '';
}

export function isFirebaseConfigured() {
  return Boolean(getActiveFirebaseConfig());
}

export function getFirebaseServices() {
  const config = getActiveFirebaseConfig();
  if (!config) return null;

  const key = `${config.projectId}:${config.appId}:${config.apiKey}`;
  if (cachedApp && cachedConfigKey === key) {
    return { app: cachedApp, auth: cachedAuth, db: cachedDb, config };
  }

  const existing = getApps();
  if (existing.length > 0 && cachedConfigKey !== key) {
    // Re-use if matches default
    cachedApp = existing[0];
  } else {
    cachedApp = initializeApp(config);
  }
  cachedAuth = getAuth(cachedApp);
  cachedDb = getFirestore(cachedApp);
  cachedConfigKey = key;

  return { app: cachedApp, auth: cachedAuth, db: cachedDb, config };
}

/**
 * 일반 아이디(예: student01)도 Firebase Email/Password Auth에서 그대로 사용할 수 있도록 변환
 */
export function normalizeIdentifierToEmail(idOrEmail) {
  const trimmed = String(idOrEmail || '').trim().toLowerCase();
  if (!trimmed) return '';
  if (trimmed.includes('@')) return trimmed;
  const safeId = trimmed.replace(/[^a-z0-9._-]/g, '');
  if (!safeId) return '';
  return `${safeId}@planner.winter.local`;
}

export function displayIdFromEmail(email) {
  if (!email) return '로컬 사용자';
  if (email.endsWith('@planner.winter.local')) {
    return email.replace('@planner.winter.local', '');
  }
  return email;
}

export async function firebaseSignUp(idOrEmail, password, rememberMe = true) {
  const services = getFirebaseServices();
  if (!services) throw new Error('Firebase가 아직 연결되지 않았습니다.');
  const email = normalizeIdentifierToEmail(idOrEmail);
  if (!email) throw new Error('올바른 아이디 또는 이메일을 입력해주세요.');
  if (!password || password.length < 6) throw new Error('비밀번호는 6자 이상이어야 합니다.');

  await setPersistence(
    services.auth,
    rememberMe ? browserLocalPersistence : browserSessionPersistence
  );
  const cred = await createUserWithEmailAndPassword(services.auth, email, password);
  return cred.user;
}

export async function firebaseSignIn(idOrEmail, password, rememberMe = true) {
  const services = getFirebaseServices();
  if (!services) throw new Error('Firebase가 아직 연결되지 않았습니다.');
  const email = normalizeIdentifierToEmail(idOrEmail);
  if (!email) throw new Error('올바른 아이디 또는 이메일을 입력해주세요.');

  await setPersistence(
    services.auth,
    rememberMe ? browserLocalPersistence : browserSessionPersistence
  );
  const cred = await signInWithEmailAndPassword(services.auth, email, password);
  return cred.user;
}

export async function firebaseSignOut() {
  const services = getFirebaseServices();
  if (!services) return;
  await signOut(services.auth);
}

export function subscribeAuth(callback) {
  const services = getFirebaseServices();
  if (!services) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(services.auth, callback);
}

export async function fetchUserPlanner(uid) {
  const services = getFirebaseServices();
  if (!services || !uid) return null;
  const ref = doc(services.db, 'planners', uid);
  const snap = await getDoc(ref);
  return snap.exists() ? snap.data()?.state || null : null;
}

export async function syncUserAccountMeta(uid, email) {
  const services = getFirebaseServices();
  if (!services || !uid || !email) return;
  const ref = doc(services.db, 'planners', uid);
  await setDoc(
    ref,
    {
      ownerId: uid,
      loginId: displayIdFromEmail(email),
      loginEmail: String(email).trim(),
      accountMetaUpdatedAt: Date.now(),
    },
    { merge: true }
  );
}

export async function saveUserPlanner(uid, state, email = '') {
  const services = getFirebaseServices();
  if (!services || !uid) return;
  const ref = doc(services.db, 'planners', uid);
  const payload = {
    ownerId: uid,
    state,
    updatedAt: Date.now(),
    serverUpdatedAt: serverTimestamp(),
  };
  if (email) {
    payload.loginId = displayIdFromEmail(email);
    payload.loginEmail = String(email).trim();
  }
  await setDoc(ref, payload, { merge: true });
}

export function subscribeUserPlanner(uid, onData, onError) {
  const services = getFirebaseServices();
  if (!services || !uid) return () => {};
  const ref = doc(services.db, 'planners', uid);
  return onSnapshot(
    ref,
    (snap) => {
      if (snap.exists()) {
        onData(snap.data()?.state || null, snap.data()?.updatedAt || 0);
      }
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function publishPublicProfile(uid, email, state, summary) {
  const services = getFirebaseServices();
  if (!services || !uid) return;
  const publicHandle = String(state.settings?.publicHandle || '').trim();
  const handleLower = publicHandle.toLowerCase();
  const displayId = displayIdFromEmail(email);
  const ref = doc(services.db, 'publicProfiles', uid);
  await setDoc(
    ref,
    {
      uid,
      publicHandle,
      handleLower,
      // Keep displayId only if no publicHandle yet so AdminPanel still helps existing users
      displayId: publicHandle ? publicHandle : displayId,
      searchId: publicHandle ? handleLower : displayId.toLowerCase(),
      todayDateKey: summary.todayDateKey,
      todayMinutes: summary.todayMinutes,
      totalMinutes: summary.totalMinutes,
      totalXp: summary.totalXp,
      level: summary.level,
      streak: summary.streak,
      checklistCount: summary.checklistCount,
      subjects: state.subjects || [],
      days: state.days || {},
      checklist100: state.checklist100 || [],
      updatedAt: Date.now(),
      serverUpdatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

export async function isHandleTaken(handleLower, currentUid = '') {
  const services = getFirebaseServices();
  if (!services || !handleLower) return false;
  try {
    const colRef = collection(services.db, 'publicProfiles');
    const snap = await getDocs(colRef);
    return snap.docs.some((d) => {
      if (currentUid && d.id === currentUid) return false;
      const data = d.data();
      return String(data?.handleLower || data?.publicHandle || '').trim().toLowerCase() === handleLower;
    });
  } catch {
    return false;
  }
}

export async function fetchAllPublicProfiles() {
  const services = getFirebaseServices();
  if (!services) return [];
  const colRef = collection(services.db, 'publicProfiles');
  const snap = await getDocs(colRef);
  return snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
}

export function subscribePublicProfiles(onData, onError) {
  const services = getFirebaseServices();
  if (!services) return () => {};
  const colRef = collection(services.db, 'publicProfiles');
  return onSnapshot(
    colRef,
    (snap) => {
      const list = snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function sendResetEmail(idOrEmail) {
  const services = getFirebaseServices();
  if (!services) throw new Error('Firebase가 아직 연결되지 않았습니다.');
  const trimmed = String(idOrEmail || '').trim().toLowerCase();
  if (!trimmed.includes('@')) {
    throw new Error('재설정 메일은 실제 이메일 주소로 가입한 계정만 발송할 수 있습니다. 아래 [관리자에게 재설정 요청]을 이용해 주세요.');
  }
  await sendPasswordResetEmail(services.auth, trimmed);
}

export async function createPasswordResetRequest(idOrEmail, note = '') {
  const services = getFirebaseServices();
  if (!services) throw new Error('Firebase가 아직 연결되지 않았습니다.');
  const displayId = String(idOrEmail || '').trim();
  if (!displayId) throw new Error('아이디 또는 이메일을 입력해주세요.');
  const colRef = collection(services.db, 'resetRequests');
  await addDoc(colRef, {
    displayId,
    email: normalizeIdentifierToEmail(displayId),
    note: String(note || '').trim().slice(0, 200),
    status: 'pending',
    createdAt: Date.now(),
    serverCreatedAt: serverTimestamp(),
  });
}

export function subscribePasswordResetRequests(onData, onError) {
  const services = getFirebaseServices();
  if (!services) return () => {};
  const q = query(collection(services.db, 'resetRequests'), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function updatePasswordResetRequest(reqId, patch) {
  const services = getFirebaseServices();
  if (!services || !reqId) return;
  const ref = doc(services.db, 'resetRequests', reqId);
  await updateDoc(ref, { ...patch, updatedAt: Date.now() });
}

export async function deletePasswordResetRequest(reqId) {
  const services = getFirebaseServices();
  if (!services || !reqId) return;
  const ref = doc(services.db, 'resetRequests', reqId);
  await deleteDoc(ref);
}

/* ---------- 관리자 전역 설정 & 사용자 데이터 편집 ---------- */

export function subscribeAppConfig(onData, onError) {
  const services = getFirebaseServices();
  if (!services) return () => {};
  const ref = doc(services.db, 'appConfig', 'global');
  return onSnapshot(
    ref,
    (snap) => {
      onData(snap.exists() ? snap.data() : null);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function saveAppConfig(configPatch) {
  const services = getFirebaseServices();
  if (!services) throw new Error('Firebase가 연결되지 않았습니다.');
  const ref = doc(services.db, 'appConfig', 'global');
  await setDoc(
    ref,
    {
      ...configPatch,
      updatedAt: Date.now(),
      serverUpdatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

export async function adminUpdatePublicProfile(uid, patch) {
  const services = getFirebaseServices();
  if (!services || !uid) throw new Error('대상 사용자 UID가 없습니다.');
  const ref = doc(services.db, 'publicProfiles', uid);
  await setDoc(
    ref,
    {
      ...patch,
      updatedAt: Date.now(),
      serverUpdatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

export async function adminDeletePublicProfile(uid) {
  const services = getFirebaseServices();
  if (!services || !uid) return;
  const ref = doc(services.db, 'publicProfiles', uid);
  await deleteDoc(ref);
}

export async function adminFetchUserPlanner(uid) {
  const services = getFirebaseServices();
  if (!services || !uid) return null;
  const ref = doc(services.db, 'planners', uid);
  const snap = await getDoc(ref);
  return snap.exists() ? snap.data()?.state || null : null;
}

export async function adminUpdateUserPlanner(uid, nextState) {
  const services = getFirebaseServices();
  if (!services || !uid) throw new Error('대상 사용자 UID가 없습니다.');
  const ref = doc(services.db, 'planners', uid);
  await setDoc(
    ref,
    {
      ownerId: uid,
      state: { ...nextState, updatedAt: Date.now() },
      updatedAt: Date.now(),
      serverUpdatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

export async function adminFetchAllAccountMetas() {
  const services = getFirebaseServices();
  if (!services) return {};
  const colRef = collection(services.db, 'planners');
  const snap = await getDocs(colRef);
  const map = {};
  snap.docs.forEach((d) => {
    const data = d.data() || {};
    map[d.id] = {
      loginId: data.loginId || '',
      loginEmail: data.loginEmail || '',
      updatedAt: data.updatedAt || 0,
    };
  });
  return map;
}

/* ---------- 1:1 DM (쪽지 / 채팅) ---------- */

export function getDmThreadId(uidA, uidB) {
  return [String(uidA || ''), String(uidB || '')].sort().join('__');
}

export function subscribeUserDmThreads(uid, onData, onError) {
  const services = getFirebaseServices();
  if (!services || !uid) return () => {};
  const q = query(
    collection(services.db, 'dmThreads'),
    where('participants', 'array-contains', uid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.lastAt || b.updatedAt || 0) - (a.lastAt || a.updatedAt || 0));
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export function subscribeAllDmThreads(onData, onError) {
  const services = getFirebaseServices();
  if (!services) return () => {};
  const q = query(collection(services.db, 'dmThreads'), orderBy('lastAt', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export function subscribeDmMessages(threadId, onData, onError) {
  const services = getFirebaseServices();
  if (!services || !threadId) return () => {};
  const q = query(
    collection(services.db, 'dmThreads', threadId, 'messages'),
    orderBy('createdAt', 'asc'),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function ensureDmThread(myUid, myHandle, targetUid, targetHandle) {
  const services = getFirebaseServices();
  if (!services || !myUid || !targetUid || myUid === targetUid) return null;
  const threadId = getDmThreadId(myUid, targetUid);
  const participants = [myUid, targetUid].sort();
  const ref = doc(services.db, 'dmThreads', threadId);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    await setDoc(ref, {
      participants,
      participantHandles: {
        [myUid]: myHandle || '사용자',
        [targetUid]: targetHandle || '사용자',
      },
      lastMessage: '',
      lastSenderUid: '',
      lastAt: Date.now(),
      lastReadAt: {
        [myUid]: Date.now(),
      },
      updatedAt: Date.now(),
      serverUpdatedAt: serverTimestamp(),
    });
  }
  return threadId;
}

export async function sendDmMessage(myUid, myHandle, targetUid, targetHandle, rawText, attachment = null) {
  const services = getFirebaseServices();
  if (!services || !myUid || !targetUid) throw new Error('로그인이 필요합니다.');
  const trimmed = String(rawText || '').trim().slice(0, 1000);
  if (!trimmed && !attachment) return;

  const text = trimmed || `📎 ${attachment.name || '첨부파일'}`;

  const threadId = await ensureDmThread(myUid, myHandle, targetUid, targetHandle);
  if (!threadId) return;

  const now = Date.now();
  const msgCol = collection(services.db, 'dmThreads', threadId, 'messages');
  const payload = {
    senderUid: myUid,
    senderHandle: myHandle || '사용자',
    text,
    createdAt: now,
    serverCreatedAt: serverTimestamp(),
  };
  if (attachment && attachment.dataUrl) {
    payload.attachment = {
      name: String(attachment.name || '첨부파일').slice(0, 120),
      mimeType: String(attachment.mimeType || 'application/octet-stream'),
      size: Number(attachment.size) || 0,
      kind: attachment.kind === 'image' ? 'image' : 'file',
      dataUrl: attachment.dataUrl,
    };
  }
  await addDoc(msgCol, payload);

  const previewText = attachment
    ? (trimmed ? `📎 ${trimmed}` : `📎 ${attachment.name || '파일'}`)
    : text;

  const threadRef = doc(services.db, 'dmThreads', threadId);
  await setDoc(
    threadRef,
    {
      participantHandles: {
        [myUid]: myHandle || '사용자',
        [targetUid]: targetHandle || '사용자',
      },
      lastMessage: previewText.slice(0, 120),
      lastSenderUid: myUid,
      lastAt: now,
      lastReadAt: {
        [myUid]: now,
      },
      updatedAt: now,
      serverUpdatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

export async function markDmThreadRead(threadId, myUid) {
  const services = getFirebaseServices();
  if (!services || !threadId || !myUid) return;
  const ref = doc(services.db, 'dmThreads', threadId);
  await setDoc(
    ref,
    {
      lastReadAt: {
        [myUid]: Date.now(),
      },
    },
    { merge: true }
  );
}

export async function deleteDmMessage(threadId, msgId) {
  const services = getFirebaseServices();
  if (!services || !threadId || !msgId) return;
  await deleteDoc(doc(services.db, 'dmThreads', threadId, 'messages', msgId));
}

/* ---------- 개선 건의 / 피드백 ---------- */

export async function createFeedback({ uid = 'guest', publicHandle = '익명', loginId = '', category = 'feature', text = '' }) {
  const services = getFirebaseServices();
  if (!services) throw new Error('Firebase가 연결되지 않았습니다.');
  const trimmed = String(text || '').trim().slice(0, 1000);
  if (!trimmed) throw new Error('개선할 내용을 입력해주세요.');
  const colRef = collection(services.db, 'feedbacks');
  await addDoc(colRef, {
    uid: uid || 'guest',
    publicHandle: String(publicHandle || '익명').trim().slice(0, 30),
    loginId: String(loginId || '').trim().slice(0, 80),
    category,
    text: trimmed,
    status: 'open',
    adminReply: '',
    createdAt: Date.now(),
    serverCreatedAt: serverTimestamp(),
  });
}

export function subscribeMyFeedbacks(uid, onData, onError) {
  const services = getFirebaseServices();
  if (!services || !uid) return () => {};
  const q = query(
    collection(services.db, 'feedbacks'),
    where('uid', '==', uid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export function subscribeAllFeedbacks(onData, onError) {
  const services = getFirebaseServices();
  if (!services) return () => {};
  const q = query(collection(services.db, 'feedbacks'), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function updateFeedback(feedbackId, patch) {
  const services = getFirebaseServices();
  if (!services || !feedbackId) return;
  const ref = doc(services.db, 'feedbacks', feedbackId);
  await updateDoc(ref, { ...patch, updatedAt: Date.now() });
}

export async function deleteFeedback(feedbackId) {
  const services = getFirebaseServices();
  if (!services || !feedbackId) return;
  await deleteDoc(doc(services.db, 'feedbacks', feedbackId));
}

export function translateFirebaseAuthError(err) {
  const code = err?.code || '';
  switch (code) {
    case 'auth/email-already-in-use':
      return '이미 사용 중인 아이디(이메일)입니다.';
    case 'auth/invalid-email':
      return '아이디 또는 이메일 형식이 올바르지 않습니다.';
    case 'auth/weak-password':
      return '비밀번호는 6자 이상으로 설정해주세요.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return '아이디 또는 비밀번호가 일치하지 않습니다.';
    case 'auth/too-many-requests':
      return '시도 횟수가 너무 많습니다. 잠시 후 다시 시도해주세요.';
    case 'auth/network-request-failed':
      return '네트워크 연결을 확인해주세요.';
    default:
      return err?.message || '로그인 처리 중 오류가 발생했습니다.';
  }
}

/* ---------- 로컬 자동저장 (Firebase 미연결 시 즉시 사용 가능) ---------- */

export function loadLocalState() {
  try {
    const raw = localStorage.getItem(LOCAL_STATE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveLocalState(state) {
  try {
    localStorage.setItem(LOCAL_STATE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota issues
  }
}

export function loadLocalAccounts() {
  try {
    const raw = localStorage.getItem(LOCAL_USERS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveLocalAccount(id, data) {
  const all = loadLocalAccounts();
  all[id] = data;
  localStorage.setItem(LOCAL_USERS_KEY, JSON.stringify(all));
}
