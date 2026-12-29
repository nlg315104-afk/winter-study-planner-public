import React, { useState, useEffect, useRef } from 'react';
import {
  Video,
  VideoOff,
  FlipHorizontal2,
  RefreshCw,
  Maximize2,
  Minimize2,
  PictureInPicture2,
  Play,
  Pause,
  Square,
  Timer,
  ShieldCheck,
  AlertCircle,
  Radio,
  Eye,
  Users,
  X,
} from 'lucide-react';
import { formatMinutesHHMM, formatSecondsTimer } from '../utils/planner.js';
import {
  publishLiveCamPresence,
  clearLiveCamPresence,
  subscribeActiveLiveCams,
  startHostWebRTC,
  watchHostWebRTC,
  captureVideoSnapshot,
} from '../utils/liveCamSignaling.js';

const FILTER_PRESETS = [
  { id: 'none', label: '기본', css: 'none' },
  { id: 'warm', label: '따뜻하게', css: 'brightness(1.04) saturate(1.08) sepia(0.12)' },
  { id: 'mono', label: '흑백', css: 'grayscale(1) contrast(1.05)' },
  { id: 'soft', label: '부드러운 흐림', css: 'blur(3px) brightness(1.02)' },
];

export default function LiveCamPanel({
  currentUid = null,
  currentHandle = '사용자',
  isLoggedIn = false,
  onOpenAuth,
  totalMinutes = 0,
  dailyGoalMinutes = 600,
  activeSubject = null,
  subjects = [],
  selectedSubjectId = '',
  onSelectSubject,
  timerState,
  onStartTenMin,
  onStartStopwatch,
  onPauseResume,
  onStopTimer,
}) {
  const videoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const streamRef = useRef(null);
  const stopHostRef = useRef(null);
  const stopWatchRef = useRef(null);
  const heartbeatRef = useRef(null);

  const [camOn, setCamOn] = useState(false);
  const [starting, setStarting] = useState(false);
  const [facingMode, setFacingMode] = useState('user'); // 'user' | 'environment'
  const [mirrored, setMirrored] = useState(true);
  const [filterId, setFilterId] = useState('none');
  const [showOverlay, setShowOverlay] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [pipActive, setPipActive] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Public broadcast state
  const [broadcasting, setBroadcasting] = useState(false);
  const [viewerCount, setViewerCount] = useState(0);
  const [activeCams, setActiveCams] = useState([]);
  const [camListError, setCamListError] = useState(false);

  // Watching another user state
  const [watchingHost, setWatchingHost] = useState(null); // { uid, publicHandle, subjectName, subjectColor, todayMinutes, mirrored }
  const [remoteStream, setRemoteStream] = useState(null);
  const [watchStatus, setWatchStatus] = useState('idle'); // 'idle' | 'connecting' | 'connected' | 'fallback' | 'ended' | 'error'
  const [remoteFullscreen, setRemoteFullscreen] = useState(false);

  // Bind remoteStream to remote <video> whenever either changes (fixes Safari/React blank screen)
  useEffect(() => {
    const vid = remoteVideoRef.current;
    if (!vid) return;
    if (remoteStream) {
      vid.srcObject = remoteStream;
      vid.play().catch(() => {});
    } else {
      vid.srcObject = null;
    }
  }, [remoteStream, watchingHost]);

  const stopBroadcast = () => {
    if (heartbeatRef.current) {
      clearInterval(heartbeatRef.current);
      heartbeatRef.current = null;
    }
    if (stopHostRef.current) {
      stopHostRef.current();
      stopHostRef.current = null;
    }
    setBroadcasting(false);
    setViewerCount(0);
    if (currentUid) {
      clearLiveCamPresence(currentUid).catch(() => {});
    }
  };

  const stopWatching = () => {
    if (stopWatchRef.current) {
      stopWatchRef.current();
      stopWatchRef.current = null;
    }
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = null;
    }
    setRemoteStream(null);
    setWatchingHost(null);
    setWatchStatus('idle');
    setRemoteFullscreen(false);
  };

  const stopCamera = () => {
    stopBroadcast();
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCamOn(false);
    setPipActive(false);
  };

  const startCamera = async (nextFacing = facingMode) => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorMsg('이 브라우저는 카메라 기능을 지원하지 않습니다. Chrome, Safari, Edge에서 열어주세요.');
      return;
    }
    setStarting(true);
    setErrorMsg('');
    try {
      stopCamera();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: nextFacing },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setCamOn(true);
    } catch (err) {
      const name = err?.name || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setErrorMsg('카메라 권한이 거부되었습니다. 브라우저 주소창 옆 설정에서 카메라를 허용해 주세요.');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setErrorMsg('연결된 카메라를 찾을 수 없습니다.');
      } else if (name === 'NotReadableError') {
        setErrorMsg('다른 앱이 카메라를 사용 중입니다. 다른 앱을 닫고 다시 시도해 주세요.');
      } else {
        setErrorMsg(err?.message || '카메라를 켜지 못했습니다.');
      }
      setCamOn(false);
    } finally {
      setStarting(false);
    }
  };

  const startBroadcast = async () => {
    if (!isLoggedIn || !currentUid) {
      setErrorMsg('다른 사용자에게 라이브캠을 공개하려면 먼저 로그인해 주세요.');
      if (onOpenAuth) onOpenAuth();
      return;
    }
    if (!streamRef.current) {
      setErrorMsg('먼저 [카메라 켜기]로 내 카메라를 켜주세요.');
      return;
    }
    setErrorMsg('');
    try {
      const initialSnap = captureVideoSnapshot(videoRef.current, 360, 0.5);
      await publishLiveCamPresence(currentUid, {
        publicHandle: currentHandle,
        subjectName: activeSubject?.name || '공부 중',
        subjectColor: activeSubject?.color || '#f29eb6',
        todayMinutes: totalMinutes,
        mirrored,
        snapshot: initialSnap || undefined,
      });

      if (stopHostRef.current) stopHostRef.current();
      stopHostRef.current = startHostWebRTC(currentUid, streamRef.current, (count) => {
        setViewerCount(count);
      });

      if (heartbeatRef.current) clearInterval(heartbeatRef.current);
      heartbeatRef.current = setInterval(() => {
        const snap = captureVideoSnapshot(videoRef.current, 360, 0.48);
        publishLiveCamPresence(currentUid, {
          publicHandle: currentHandle,
          subjectName: activeSubject?.name || '공부 중',
          subjectColor: activeSubject?.color || '#f29eb6',
          todayMinutes: totalMinutes,
          mirrored,
          snapshot: snap || undefined,
        }).catch(() => {});
      }, 4000);

      setBroadcasting(true);
    } catch (err) {
      setErrorMsg(err?.message || '공개 방송을 시작하지 못했습니다. Firebase 규칙(liveCams)을 확인해 주세요.');
      stopBroadcast();
    }
  };

  // Update presence metadata when subject/minutes/mirror change while broadcasting
  useEffect(() => {
    if (!broadcasting || !currentUid) return;
    publishLiveCamPresence(currentUid, {
      publicHandle: currentHandle,
      subjectName: activeSubject?.name || '공부 중',
      subjectColor: activeSubject?.color || '#f29eb6',
      todayMinutes: totalMinutes,
      mirrored,
    }).catch(() => {});
  }, [broadcasting, currentUid, currentHandle, activeSubject?.name, activeSubject?.color, totalMinutes, mirrored]);

  // Subscribe to list of active public live cams
  useEffect(() => {
    if (!isLoggedIn) {
      setActiveCams([]);
      setCamListError(false);
      return undefined;
    }
    const unsub = subscribeActiveLiveCams(
      (list) => {
        setActiveCams(list);
        setCamListError(false);
      },
      () => {
        setCamListError(true);
      }
    );
    return () => unsub && unsub();
  }, [isLoggedIn]);

  // Watch another user's live cam
  const handleWatchCam = async (host) => {
    if (!isLoggedIn || !currentUid) {
      if (onOpenAuth) onOpenAuth();
      return;
    }
    if (!host?.uid || host.uid === currentUid) return;
    stopWatching();
    setWatchingHost(host);
    setWatchStatus('connecting');
    try {
      const cleanup = await watchHostWebRTC(
        host.uid,
        currentUid,
        currentHandle || '시청자',
        (stream) => {
          setRemoteStream(stream);
        },
        (status) => {
          setWatchStatus(status);
        }
      );
      stopWatchRef.current = cleanup;
    } catch {
      setWatchStatus('fallback');
    }
  };

  // Always release camera, broadcast, and viewer peer on unmount
  useEffect(() => {
    return () => {
      if (document.pictureInPictureElement) {
        document.exitPictureInPicture().catch(() => {});
      }
      stopWatching();
      stopCamera();
    };
  }, []);

  // Keep video element synced with PiP state
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return undefined;
    const onEnter = () => setPipActive(true);
    const onLeave = () => setPipActive(false);
    vid.addEventListener('enterpictureinpicture', onEnter);
    vid.addEventListener('leavepictureinpicture', onLeave);
    return () => {
      vid.removeEventListener('enterpictureinpicture', onEnter);
      vid.removeEventListener('leavepictureinpicture', onLeave);
    };
  }, []);

  // Close CSS fullscreen on ESC
  useEffect(() => {
    if (!fullscreen && !remoteFullscreen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setFullscreen(false);
        setRemoteFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreen, remoteFullscreen]);

  const handleToggleFacing = () => {
    const next = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(next);
    setMirrored(next === 'user');
    if (camOn) {
      startCamera(next);
    }
  };

  const handleTogglePip = async () => {
    const vid = videoRef.current;
    if (!vid || !document.pictureInPictureEnabled) {
      setErrorMsg('이 기기/브라우저에서는 작은 창(PIP) 띄우기를 지원하지 않습니다.');
      return;
    }
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await vid.requestPictureInPicture();
      }
    } catch {
      setErrorMsg('작은 창(PIP) 전환에 실패했습니다.');
    }
  };

  const activeFilter = FILTER_PRESETS.find((f) => f.id === filterId)?.css || 'none';
  const timerActive = timerState?.mode !== 'idle';
  const timerDisplay =
    timerState?.mode === 'countdown'
      ? formatSecondsTimer(timerState.remainingSeconds)
      : timerState?.mode === 'stopwatch'
        ? formatSecondsTimer(timerState.elapsedSeconds)
        : '00:00';
  const goalPct = Math.min(100, Math.round((totalMinutes / (dailyGoalMinutes || 600)) * 100));

  const otherActiveCams = activeCams.filter((c) => c.uid !== currentUid);

  return (
    <section className="livecam-wrap" aria-label="라이브캠 공부방">
      {/* My Live Cam Card */}
      <div className="card">
        <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div className="card-title-group">
            <Video size={18} style={{ color: 'var(--accent-text)' }} />
            <span className="section-label">LIVE CAM · 내 스터디 캠</span>
            {broadcasting && (
              <span className="livecam-live-chip">
                <Radio size={12} />
                공개 중 · 시청 {viewerCount}명
              </span>
            )}
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {camOn && (
              <button
                type="button"
                className={broadcasting ? 'btn-danger' : 'btn-secondary'}
                onClick={() => (broadcasting ? stopBroadcast() : startBroadcast())}
              >
                <Radio size={14} />
                {broadcasting ? '공개 중지' : '다른 사람에게 공개'}
              </button>
            )}
            {camOn ? (
              <button type="button" className="btn-danger" onClick={stopCamera}>
                <VideoOff size={14} />
                카메라 끄기
              </button>
            ) : (
              <button
                type="button"
                className="btn-primary"
                onClick={() => startCamera(facingMode)}
                disabled={starting}
              >
                <Video size={14} />
                {starting ? '연결 중...' : '카메라 켜기'}
              </button>
            )}
          </div>
        </div>

        {errorMsg && (
          <div className="alert-box error" style={{ marginBottom: 12 }}>
            <AlertCircle size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} />
            {errorMsg}
          </div>
        )}

        {/* Camera Stage */}
        <div className={`livecam-stage ${fullscreen ? 'is-fullscreen' : ''} ${camOn ? 'is-on' : ''}`}>
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="livecam-video"
            style={{
              transform: mirrored ? 'scaleX(-1)' : 'none',
              filter: activeFilter,
              display: camOn ? 'block' : 'none',
            }}
          />

          {!camOn && (
            <div className="livecam-placeholder">
              <div className="livecam-placeholder-icon">
                <Video size={30} />
              </div>
              <strong>라이브캠을 켜고 함께 공부해 보세요</strong>
              <p className="section-sub" style={{ margin: 0, maxWidth: 360 }}>
                카메라를 켠 뒤 <strong>[다른 사람에게 공개]</strong>를 눌러야만 다른 사용자에게 보입니다.
                <br />
                공개하지 않으면 내 화면에만 보입니다.
              </p>
              <button
                type="button"
                className="btn-primary"
                style={{ marginTop: 10 }}
                onClick={() => startCamera(facingMode)}
                disabled={starting}
              >
                <Video size={15} />
                {starting ? '카메라 연결 중...' : '지금 카메라 켜기'}
              </button>
            </div>
          )}

          {/* Study Overlay HUD */}
          {showOverlay && (
            <div className="livecam-hud">
              <div className="livecam-hud-top">
                <div className="livecam-badge">
                  <span className={`livecam-dot ${camOn ? 'on' : ''}`} />
                  {broadcasting ? `LIVE · ${viewerCount}명 시청` : camOn ? '나만 보기' : 'STANDBY'}
                </div>
                <div className="livecam-badge tabular">
                  오늘 순공 {formatMinutesHHMM(totalMinutes)} ({goalPct}%)
                </div>
              </div>

              <div className="livecam-hud-bottom">
                <div className="livecam-timer-card">
                  <div className="livecam-timer-meta">
                    {activeSubject && (
                      <span
                        className="livecam-subject-dot"
                        style={{ backgroundColor: activeSubject.color }}
                      />
                    )}
                    <span>
                      {timerActive
                        ? timerState.mode === 'countdown'
                          ? '10분 집중'
                          : `${activeSubject?.name || '공부'} 스톱워치`
                        : activeSubject?.name || '과목 선택'}
                    </span>
                  </div>
                  <div className="livecam-timer-num tabular">{timerDisplay}</div>
                </div>

                {fullscreen && (
                  <button
                    type="button"
                    className="livecam-hud-btn"
                    onClick={() => setFullscreen(false)}
                    aria-label="전체화면 종료"
                  >
                    <Minimize2 size={16} />
                    닫기
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Camera Controls */}
        <div className="livecam-controls">
          <div className="tool-pills" style={{ flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`tool-pill ${mirrored ? 'active' : ''}`}
              onClick={() => setMirrored((v) => !v)}
            >
              <FlipHorizontal2 size={13} />
              좌우 반전
            </button>
            <button
              type="button"
              className="tool-pill"
              onClick={handleToggleFacing}
              title="전면/후면 카메라 전환"
            >
              <RefreshCw size={13} />
              {facingMode === 'user' ? '후면 캠' : '전면 캠'}
            </button>
            <button
              type="button"
              className={`tool-pill ${showOverlay ? 'active' : ''}`}
              onClick={() => setShowOverlay((v) => !v)}
            >
              타이머 표시
            </button>
            <button
              type="button"
              className={`tool-pill ${pipActive ? 'active' : ''}`}
              onClick={handleTogglePip}
              disabled={!camOn}
            >
              <PictureInPicture2 size={13} />
              작은 창(PIP)
            </button>
            <button
              type="button"
              className="tool-pill"
              onClick={() => setFullscreen((v) => !v)}
            >
              {fullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
              {fullscreen ? '축소' : '전체화면'}
            </button>
          </div>

          <div className="tool-pills" style={{ flexWrap: 'wrap' }}>
            {FILTER_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={`tool-pill ${filterId === preset.id ? 'active' : ''}`}
                onClick={() => setFilterId(preset.id)}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        {/* Quick Timer & Subject Controls */}
        <div className="livecam-timer-bar">
          <div className="tool-pills" style={{ flexWrap: 'wrap' }}>
            {(subjects || []).map((s) => (
              <button
                key={s.id}
                type="button"
                className={`tool-pill ${selectedSubjectId === s.id ? 'active' : ''}`}
                onClick={() => onSelectSubject && onSelectSubject(s.id)}
              >
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 99,
                    backgroundColor: s.color,
                  }}
                />
                {s.name}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {!timerActive ? (
              <>
                <button type="button" className="btn-primary" onClick={onStartTenMin}>
                  <Timer size={14} />
                  일단 10분
                </button>
                <button type="button" className="btn-secondary" onClick={onStartStopwatch}>
                  <Play size={14} fill="currentColor" />
                  스톱워치
                </button>
              </>
            ) : (
              <>
                <button type="button" className="btn-secondary" onClick={onPauseResume}>
                  {timerState.paused ? <Play size={14} fill="currentColor" /> : <Pause size={14} />}
                  {timerState.paused ? '계속' : '일시정지'}
                </button>
                <button type="button" className="btn-danger" onClick={onStopTimer}>
                  <Square size={13} fill="currentColor" />
                  종료
                </button>
              </>
            )}
          </div>
        </div>

        <p className="section-sub" style={{ marginTop: 12, marginBottom: 0, display: 'flex', alignItems: 'center', gap: 5 }}>
          <ShieldCheck size={14} style={{ color: 'var(--accent-text)', flexShrink: 0 }} />
          <strong>[다른 사람에게 공개]</strong>를 켜기 전까지는 내 화면에만 보이며, 영상은 녹화·저장되지 않습니다. (음성 없음)
        </p>
      </div>

      {/* Active Remote Viewer Stage */}
      {watchingHost && (() => {
        const liveHost = activeCams.find((c) => c.uid === watchingHost.uid) || watchingHost;
        const showSnapshot = (!remoteStream || watchStatus !== 'connected') && Boolean(liveHost.snapshot);
        return (
          <div className="card" style={{ marginTop: 16 }}>
            <div className="card-header" style={{ flexWrap: 'wrap', gap: 8 }}>
              <div className="card-title-group">
                <Eye size={17} style={{ color: 'var(--accent-text)' }} />
                <span className="section-label">
                  {liveHost.publicHandle}님의 라이브캠 시청 중
                </span>
                <span className="quote-no">
                  {watchStatus === 'connected' && remoteStream
                    ? '실시간 영상'
                    : showSnapshot
                      ? '실시간 화면(자동 전환)'
                      : watchStatus === 'connecting'
                        ? '연결 중...'
                        : watchStatus === 'ended'
                          ? '방송 종료됨'
                          : '연결 대기'}
                </span>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {watchStatus !== 'connected' && watchStatus !== 'ended' && (
                  <button
                    type="button"
                    className="tool-pill"
                    onClick={() => handleWatchCam(liveHost)}
                  >
                    <RefreshCw size={13} />
                    다시 연결
                  </button>
                )}
                <button
                  type="button"
                  className="tool-pill"
                  onClick={() => setRemoteFullscreen((v) => !v)}
                >
                  {remoteFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                  {remoteFullscreen ? '축소' : '전체화면'}
                </button>
                <button type="button" className="btn-danger" onClick={stopWatching}>
                  <X size={14} />
                  시청 종료
                </button>
              </div>
            </div>

            <div className={`livecam-stage ${remoteFullscreen ? 'is-fullscreen' : ''}`}>
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                muted
                className="livecam-video"
                style={{
                  transform: liveHost.mirrored ? 'scaleX(-1)' : 'none',
                  display: watchStatus === 'connected' && remoteStream ? 'block' : 'none',
                }}
              />
              {showSnapshot && (
                <img
                  src={liveHost.snapshot}
                  alt={`${liveHost.publicHandle}님의 라이브캠`}
                  className="livecam-video"
                  style={{
                    transform: liveHost.mirrored ? 'scaleX(-1)' : 'none',
                    objectFit: 'cover',
                  }}
                />
              )}
              {!showSnapshot && !(watchStatus === 'connected' && remoteStream) && (
                <div className="livecam-placeholder">
                  <div className="livecam-placeholder-icon">
                    <Video size={28} />
                  </div>
                  <strong>
                    {watchStatus === 'ended'
                      ? '방송이 종료되었습니다'
                      : `${liveHost.publicHandle}님의 화면에 연결 중...`}
                  </strong>
                  <span className="section-sub">
                    잠시만 기다려 주세요. 네트워크 환경에 따라 자동으로 화면을 불러옵니다.
                  </span>
                </div>
              )}
              <div className="livecam-hud">
                <div className="livecam-hud-top">
                  <div className="livecam-badge">
                    <span className={`livecam-dot ${watchStatus === 'connected' || showSnapshot ? 'on' : ''}`} />
                    {liveHost.publicHandle}
                  </div>
                  <div className="livecam-badge tabular">
                    <span
                      className="livecam-subject-dot"
                      style={{ backgroundColor: liveHost.subjectColor || '#f29eb6' }}
                    />
                    {liveHost.subjectName || '공부 중'} · {formatMinutesHHMM(liveHost.todayMinutes || 0)}
                  </div>
                </div>
                {remoteFullscreen && (
                  <div className="livecam-hud-bottom" style={{ justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="livecam-hud-btn"
                      onClick={() => setRemoteFullscreen(false)}
                    >
                      <Minimize2 size={16} />
                      닫기
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* List of Other Users Currently Broadcasting */}
      <div className="card" style={{ marginTop: 16 }}>
        <div className="card-header">
          <div className="card-title-group">
            <Users size={17} style={{ color: 'var(--accent-text)' }} />
            <span className="section-label">
              지금 공개 중인 라이브캠 ({otherActiveCams.length}명)
            </span>
          </div>
        </div>

        {!isLoggedIn ? (
          <div className="empty-hint" style={{ padding: 20 }}>
            다른 사용자의 라이브캠을 보려면 로그인해 주세요.
            <div style={{ marginTop: 10 }}>
              <button type="button" className="btn-primary" onClick={onOpenAuth}>
                로그인 / 회원가입
              </button>
            </div>
          </div>
        ) : camListError ? (
          <div className="alert-box error">
            라이브캠 목록 권한이 아직 켜지지 않았습니다. Firebase 콘솔 → Firestore Database → 규칙(Rules)에 최신 `liveCams` 규칙을 게시해 주세요.
          </div>
        ) : otherActiveCams.length === 0 ? (
          <div className="empty-hint" style={{ padding: 20 }}>
            지금 공개 중인 다른 사용자의 라이브캠이 없습니다.
            <br />
            내 카메라를 켜고 <strong>[다른 사람에게 공개]</strong>를 눌러 첫 방송을 시작해 보세요!
          </div>
        ) : (
          <div className="livecam-list-grid">
            {otherActiveCams.map((cam) => {
              const isWatching = watchingHost?.uid === cam.uid;
              return (
                <div key={cam.uid} className={`livecam-user-card ${isWatching ? 'active' : ''}`}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    <span className="ranking-avatar" style={{ width: 38, height: 38, fontSize: 15, flexShrink: 0 }}>
                      {(cam.publicHandle || '?').slice(0, 1).toUpperCase()}
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ fontSize: 14, display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {cam.publicHandle || '사용자'}
                      </strong>
                      <div className="section-sub" style={{ fontSize: 11.5, display: 'flex', alignItems: 'center', gap: 5 }}>
                        <span
                          className="livecam-subject-dot"
                          style={{ backgroundColor: cam.subjectColor || '#f29eb6' }}
                        />
                        <span>{cam.subjectName || '공부 중'}</span>
                        <span>·</span>
                        <span className="tabular">{formatMinutesHHMM(cam.todayMinutes || 0)}</span>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className={isWatching ? 'btn-secondary' : 'btn-primary'}
                    onClick={() => (isWatching ? stopWatching() : handleWatchCam(cam))}
                  >
                    <Eye size={14} />
                    {isWatching ? '종료' : '시청하기'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
