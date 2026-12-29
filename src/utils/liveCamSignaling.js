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
  await setDoc(
    ref,
    {
      uid: hostUid,
      publicHandle: String(info.publicHandle || '사용자').slice(0, 30),
      subjectName: String(info.subjectName || '공부 중').slice(0, 30),
      subjectColor: String(info.subjectColor || '#f29eb6'),
      todayMinutes: Number(info.todayMinutes) || 0,
      mirrored: Boolean(info.mirrored),
      active: true,
      updatedAt: Date.now(),
      serverUpdatedAt: serverTimestamp(),
    },
    { merge: true }
  );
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
 * send-only WebRTC video connection per viewer.
 */
export function startHostWebRTC(hostUid, stream, onViewerCountChange) {
  const services = getFirebaseServices();
  if (!services || !hostUid || !stream) return () => {};
  const db = services.db;

  const peers = new Map(); // viewerUid -> { pc, unsubDoc, unsubAnswerCands }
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
      if (peers.has(viewerUid)) return;
      const data = vDoc.data() || {};
      // Only initiate offer for fresh viewer requests without an offer yet
      if (data.offer) return;

      const pc = new RTCPeerConnection(ICE_SERVERS);
      const viewerRef = doc(db, 'liveCams', hostUid, 'viewers', viewerUid);
      const offerCandidatesCol = collection(db, 'liveCams', hostUid, 'viewers', viewerUid, 'offerCandidates');
      const answerCandidatesCol = collection(db, 'liveCams', hostUid, 'viewers', viewerUid, 'answerCandidates');

      const entry = { pc, unsubDoc: null, unsubAnswerCands: null };
      peers.set(viewerUid, entry);
      if (onViewerCountChange) onViewerCountChange(peers.size);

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
      entry.unsubDoc = onSnapshot(viewerRef, (docSnap) => {
        if (!docSnap.exists()) {
          cleanupPeer(viewerUid);
          return;
        }
        const vData = docSnap.data();
        if (vData?.answer && !pc.currentRemoteDescription) {
          pc.setRemoteDescription(new RTCSessionDescription(vData.answer)).catch(() => {});
        }
      });

      // Listen for viewer's ICE candidates
      entry.unsubAnswerCands = onSnapshot(answerCandidatesCol, (candSnap) => {
        candSnap.docChanges().forEach((change) => {
          if (change.type === 'added') {
            pc.addIceCandidate(new RTCIceCandidate(change.doc.data())).catch(() => {});
          }
        });
      });

      try {
        const offer = await pc.createOffer();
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
 * Viewer side: creates a viewer request under the host's liveCam doc and
 * receives the broadcaster's live video stream via WebRTC.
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

  // Clear stale request if reconnecting
  await clearSubcollection(db, ['liveCams', hostUid, 'viewers', viewerUid, 'offerCandidates']);
  await clearSubcollection(db, ['liveCams', hostUid, 'viewers', viewerUid, 'answerCandidates']);

  const pc = new RTCPeerConnection(ICE_SERVERS);
  const remoteStream = new MediaStream();
  let stopped = false;

  pc.ontrack = (event) => {
    if (event.streams && event.streams[0]) {
      event.streams[0].getTracks().forEach((track) => {
        if (!remoteStream.getTracks().some((t) => t.id === track.id)) {
          remoteStream.addTrack(track);
        }
      });
    } else if (event.track) {
      remoteStream.addTrack(event.track);
    }
    if (onRemoteStream) onRemoteStream(remoteStream);
    if (onStatus) onStatus('connected');
  };

  pc.onicecandidate = (event) => {
    if (event.candidate) {
      addDoc(answerCandidatesCol, event.candidate.toJSON()).catch(() => {});
    }
  };

  pc.onconnectionstatechange = () => {
    if (stopped) return;
    if (pc.connectionState === 'connected') {
      if (onStatus) onStatus('connected');
    } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
      if (onStatus) onStatus('disconnected');
    }
  };

  if (onStatus) onStatus('connecting');

  await setDoc(viewerRef, {
    viewerUid,
    viewerHandle: String(viewerHandle || '시청자').slice(0, 30),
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
    if (data?.offer && !answered) {
      answered = true;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(data.offer));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await updateDoc(viewerRef, {
          answer: { type: answer.type, sdp: answer.sdp },
          answeredAt: Date.now(),
        });
      } catch {
        if (onStatus) onStatus('error');
      }
    }
  });

  const unsubOfferCands = onSnapshot(offerCandidatesCol, (candSnap) => {
    if (stopped) return;
    candSnap.docChanges().forEach((change) => {
      if (change.type === 'added') {
        pc.addIceCandidate(new RTCIceCandidate(change.doc.data())).catch(() => {});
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
