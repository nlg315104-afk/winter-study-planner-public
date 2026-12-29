import {
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  addDoc,
  collection,
  getDocs,
  onSnapshot,
  serverTimestamp,
} from 'firebase/firestore';
import { getFirebaseServices } from '../services/firebase.js';

const ICE_SERVERS = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
};

async function clearSubcollection(db, pathSegments) {
  try {
    const colRef = collection(db, ...pathSegments);
    const snap = await getDocs(colRef);
    await Promise.all(snap.docs.map((d) => deleteDoc(d.ref).catch(() => {})));
  } catch {
    // ignore cleanup errors
  }
}

export async function publishLiveCamPresence(hostUid, info) {
  const services = getFirebaseServices();
  if (!services || !hostUid) return;
  const ref = doc(services.db, 'liveCams', hostUid);
  const payload = {
    uid: hostUid,
    publicHandle: String(info.publicHandle || '사용자').slice(0, 30),
    subjectName: String(info.subjectName || '공부 중').slice(0, 30),
    subjectColor: String(info.subjectColor || '#f29eb6'),
    todayMinutes: Number(info.todayMinutes) || 0,
    mirrored: Boolean(info.mirrored),
    active: true,
    updatedAt: Date.now(),
    serverUpdatedAt: serverTimestamp(),
  };
  if (typeof info.snapshot === 'string') {
    payload.snapshot = info.snapshot;
    payload.snapshotAt = Date.now();
  }
  await setDoc(ref, payload, { merge: true });
}

export async function clearLiveCamPresence(hostUid) {
  const services = getFirebaseServices();
  if (!services || !hostUid) return;
  try {
    const viewersCol = collection(services.db, 'liveCams', hostUid, 'viewers');
    const snap = await getDocs(viewersCol);
    await Promise.all(
      snap.docs.map(async (vDoc) => {
        await clearSubcollection(services.db, ['liveCams', hostUid, 'viewers', vDoc.id, 'offerCandidates']);
        await clearSubcollection(services.db, ['liveCams', hostUid, 'viewers', vDoc.id, 'answerCandidates']);
        await deleteDoc(vDoc.ref).catch(() => {});
      })
    );
  } catch {
    // ignore
  }
  await deleteDoc(doc(services.db, 'liveCams', hostUid)).catch(() => {});
}

export function subscribeActiveLiveCams(onData, onError) {
  const services = getFirebaseServices();
  if (!services) return () => {};
  const colRef = collection(services.db, 'liveCams');
  return onSnapshot(
    colRef,
    (snap) => {
      const now = Date.now();
      const list = snap.docs
        .map((d) => ({ uid: d.id, ...d.data() }))
        // Filter out stale sessions whose tab closed abruptly (> 2 min without heartbeat)
        .filter((item) => item.active && now - (item.updatedAt || 0) < 120000)
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

/**
 * Broadcaster side: listens for incoming viewer docs and establishes a
 * send-only WebRTC video connection per viewer (with ICE candidate queuing
 * and sessionId tracking so re-connections always work).
 */
export function startHostWebRTC(hostUid, stream, onViewerCountChange) {
  const services = getFirebaseServices();
  if (!services || !hostUid || !stream) return () => {};
  const db = services.db;

  const peers = new Map(); // viewerUid -> { sessionId, pc, unsubDoc, unsubAnswerCands }
  const viewersCol = collection(db, 'liveCams', hostUid, 'viewers');

  const cleanupPeer = (viewerUid) => {
    const entry = peers.get(viewerUid);
    if (!entry) return;
    entry.unsubDoc?.();
    entry.unsubAnswerCands?.();
    try {
      entry.pc.close();
    } catch {
      // ignore
    }
    peers.delete(viewerUid);
    if (onViewerCountChange) onViewerCountChange(peers.size);
  };

  const unsubViewers = onSnapshot(viewersCol, (snap) => {
    const activeIds = new Set(snap.docs.map((d) => d.id));

    // Remove peers whose viewer doc was deleted
    for (const viewerUid of Array.from(peers.keys())) {
      if (!activeIds.has(viewerUid)) {
        cleanupPeer(viewerUid);
      }
    }

    snap.docs.forEach(async (vDoc) => {
      const viewerUid = vDoc.id;
      const data = vDoc.data() || {};
      const sessionId = String(data.sessionId || data.createdAt || '');

      const existing = peers.get(viewerUid);
      if (existing) {
        // Same session already handled
        if (existing.sessionId === sessionId) return;
        // Viewer reconnected with a brand-new sessionId: tear down old peer
        cleanupPeer(viewerUid);
      }

      // Skip docs that already have an offer for this session (e.g. page reload)
      if (data.offer) return;

      const pc = new RTCPeerConnection(ICE_SERVERS);
      const viewerRef = doc(db, 'liveCams', hostUid, 'viewers', viewerUid);
      const offerCandidatesCol = collection(db, 'liveCams', hostUid, 'viewers', viewerUid, 'offerCandidates');
      const answerCandidatesCol = collection(db, 'liveCams', hostUid, 'viewers', viewerUid, 'answerCandidates');

      const pendingIce = [];
      let remoteDescSet = false;

      const entry = { sessionId, pc, unsubDoc: null, unsubAnswerCands: null };
      peers.set(viewerUid, entry);
      if (onViewerCountChange) onViewerCountChange(peers.size);

      const flushPendingIce = async () => {
        while (pendingIce.length > 0) {
          const cand = pendingIce.shift();
          try {
            await pc.addIceCandidate(new RTCIceCandidate(cand));
          } catch {
            // ignore stale candidate
          }
        }
      };

      // Add only video tracks (no audio)
      stream.getVideoTracks().forEach((track) => {
        pc.addTrack(track, stream);
      });

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          addDoc(offerCandidatesCol, event.candidate.toJSON()).catch(() => {});
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          cleanupPeer(viewerUid);
        }
      };

      // Listen for viewer's SDP answer
      entry.unsubDoc = onSnapshot(viewerRef, async (docSnap) => {
        if (!docSnap.exists()) {
          cleanupPeer(viewerUid);
          return;
        }
        const vData = docSnap.data();
        if (vData?.sessionId && String(vData.sessionId) !== sessionId) return;
        if (vData?.answer && !remoteDescSet) {
          remoteDescSet = true;
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(vData.answer));
            await flushPendingIce();
          } catch {
            remoteDescSet = false;
          }
        }
      });

      // Listen for viewer's ICE candidates (queued until remoteDesc is set!)
      entry.unsubAnswerCands = onSnapshot(answerCandidatesCol, (candSnap) => {
        candSnap.docChanges().forEach((change) => {
          if (change.type === 'added') {
            const cand = change.doc.data();
            if (remoteDescSet) {
              pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
            } else {
              pendingIce.push(cand);
            }
          }
        });
      });

      try {
        // Clear any leftover offer candidates from an older session
        await clearSubcollection(db, ['liveCams', hostUid, 'viewers', viewerUid, 'offerCandidates']);
        const offer = await pc.createOffer({ offerToReceiveAudio: false, offerToReceiveVideo: false });
        await pc.setLocalDescription(offer);
        await updateDoc(viewerRef, {
          offer: { type: offer.type, sdp: offer.sdp },
          offeredAt: Date.now(),
        });
      } catch {
        cleanupPeer(viewerUid);
      }
    });
  });

  return () => {
    unsubViewers();
    for (const viewerUid of Array.from(peers.keys())) {
      cleanupPeer(viewerUid);
    }
  };
}

/**
 * Viewer side: creates a viewer request with a unique sessionId under the host's
 * liveCam doc and receives the broadcaster's live video stream via WebRTC.
 */
export async function watchHostWebRTC(hostUid, viewerUid, viewerHandle, onRemoteStream, onStatus) {
  const services = getFirebaseServices();
  if (!services || !hostUid || !viewerUid) {
    throw new Error('로그인이 필요합니다.');
  }
  const db = services.db;
  const viewerRef = doc(db, 'liveCams', hostUid, 'viewers', viewerUid);
  const offerCandidatesCol = collection(db, 'liveCams', hostUid, 'viewers', viewerUid, 'offerCandidates');
  const answerCandidatesCol = collection(db, 'liveCams', hostUid, 'viewers', viewerUid, 'answerCandidates');

  const sessionId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  // Clear stale candidates before starting fresh session
  await clearSubcollection(db, ['liveCams', hostUid, 'viewers', viewerUid, 'offerCandidates']);
  await clearSubcollection(db, ['liveCams', hostUid, 'viewers', viewerUid, 'answerCandidates']);

  const pc = new RTCPeerConnection(ICE_SERVERS);
  // Explicitly request receive-only video transceiver (fixes Safari/iPadOS)
  try {
    pc.addTransceiver('video', { direction: 'recvonly' });
  } catch {
    // ignore on older browsers
  }

  const pendingIce = [];
  let remoteDescSet = false;
  let stopped = false;

  const flushPendingIce = async () => {
    while (pendingIce.length > 0) {
      const cand = pendingIce.shift();
      try {
        await pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch {
        // ignore stale candidate
      }
    }
  };

  pc.ontrack = (event) => {
    if (stopped) return;
    // Always pass a fresh MediaStream instance so React/Safari reliably re-binds srcObject
    const nextStream = event.streams && event.streams[0]
      ? new MediaStream(event.streams[0].getVideoTracks())
      : new MediaStream([event.track]);
    if (onRemoteStream) onRemoteStream(nextStream);
    if (onStatus) onStatus('connected');
  };

  pc.onicecandidate = (event) => {
    if (event.candidate && !stopped) {
      addDoc(answerCandidatesCol, event.candidate.toJSON()).catch(() => {});
    }
  };

  const updateState = () => {
    if (stopped) return;
    const state = pc.connectionState || pc.iceConnectionState;
    if (state === 'connected' || state === 'completed') {
      if (onStatus) onStatus('connected');
    } else if (state === 'failed' || state === 'disconnected') {
      if (onStatus) onStatus('fallback');
    }
  };

  pc.onconnectionstatechange = updateState;
  pc.oniceconnectionstatechange = updateState;

  if (onStatus) onStatus('connecting');

  // Remove old doc first so host's onSnapshot reliably sees a clean fresh request
  await deleteDoc(viewerRef).catch(() => {});
  await setDoc(viewerRef, {
    viewerUid,
    viewerHandle: String(viewerHandle || '시청자').slice(0, 30),
    sessionId,
    createdAt: Date.now(),
  });

  let answered = false;
  const unsubDoc = onSnapshot(viewerRef, async (snap) => {
    if (stopped) return;
    if (!snap.exists()) {
      if (onStatus) onStatus('ended');
      return;
    }
    const data = snap.data();
    if (data?.sessionId && String(data.sessionId) !== sessionId) return;
    if (data?.offer && !answered) {
      answered = true;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(data.offer));
        remoteDescSet = true;
        await flushPendingIce();
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await updateDoc(viewerRef, {
          answer: { type: answer.type, sdp: answer.sdp },
          answeredAt: Date.now(),
        });
      } catch {
        if (onStatus) onStatus('fallback');
      }
    }
  });

  const unsubOfferCands = onSnapshot(offerCandidatesCol, (candSnap) => {
    if (stopped) return;
    candSnap.docChanges().forEach((change) => {
      if (change.type === 'added') {
        const cand = change.doc.data();
        if (remoteDescSet) {
          pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
        } else {
          pendingIce.push(cand);
        }
      }
    });
  });

  return async () => {
    stopped = true;
    unsubDoc();
    unsubOfferCands();
    try {
      pc.close();
    } catch {
      // ignore
    }
    await clearSubcollection(db, ['liveCams', hostUid, 'viewers', viewerUid, 'offerCandidates']);
    await clearSubcollection(db, ['liveCams', hostUid, 'viewers', viewerUid, 'answerCandidates']);
    await deleteDoc(viewerRef).catch(() => {});
  };
}

/**
 * Capture a lightweight JPEG snapshot (~8-15KB) from a video element as an
 * automatic fallback when strict Wi-Fi/LTE NAT blocks P2P WebRTC video.
 */
export function captureVideoSnapshot(videoEl, maxWidth = 360, quality = 0.5) {
  if (!videoEl || !videoEl.videoWidth || !videoEl.videoHeight) return '';
  try {
    const ratio = Math.min(1, maxWidth / videoEl.videoWidth);
    const width = Math.max(1, Math.round(videoEl.videoWidth * ratio));
    const height = Math.max(1, Math.round(videoEl.videoHeight * ratio));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(videoEl, 0, 0, width, height);
    return canvas.toDataURL('image/jpeg', quality);
  } catch {
    return '';
  }
}
