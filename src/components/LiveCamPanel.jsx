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
} from 'lucide-react';
import { formatMinutesHHMM, formatSecondsTimer } from '../utils/planner.js';

const FILTER_PRESETS = [
  { id: 'none', label: '기본', css: 'none' },
  { id: 'warm', label: '따뜻하게', css: 'brightness(1.04) saturate(1.08) sepia(0.12)' },
  { id: 'mono', label: '흑백', css: 'grayscale(1) contrast(1.05)' },
  { id: 'soft', label: '부드러운 흐림', css: 'blur(3px) brightness(1.02)' },
];

export default function LiveCamPanel({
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
  const stageRef = useRef(null);
  const streamRef = useRef(null);

  const [camOn, setCamOn] = useState(false);
  const [starting, setStarting] = useState(false);
  const [facingMode, setFacingMode] = useState('user'); // 'user' | 'environment'
  const [mirrored, setMirrored] = useState(true);
  const [filterId, setFilterId] = useState('none');
  const [showOverlay, setShowOverlay] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [pipActive, setPipActive] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const stopCamera = () => {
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

  // Always release camera cleanly when leaving tab/unmounting
  useEffect(() => {
    return () => {
      if (document.pictureInPictureElement) {
        document.exitPictureInPicture().catch(() => {});
      }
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
    if (!fullscreen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreen]);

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

  return (
    <section className="livecam-wrap" aria-label="라이브캠 공부방">
      <div className="card">
        <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div className="card-title-group">
            <Video size={18} style={{ color: 'var(--accent-text)' }} />
            <span className="section-label">LIVE CAM · 나만의 스터디 캠</span>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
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
        <div
          ref={stageRef}
          className={`livecam-stage ${fullscreen ? 'is-fullscreen' : ''} ${camOn ? 'is-on' : ''}`}
        >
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
              <strong>라이브캠을 켜고 집중 공부해 보세요</strong>
              <p className="section-sub" style={{ margin: 0, maxWidth: 340 }}>
                Study With Me처럼 내 공부 모습을 띄워두면 집중력이 오래 유지돼요.
                <br />
                영상은 서버에 저장·전송되지 않고 내 화면에만 보입니다.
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
                  {camOn ? 'LIVE STUDY' : 'STANDBY'}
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
          안심 안내: 라이브캠 영상은 <strong>내 기기에서만</strong> 표시되며 외부 서버로 전송·저장되지 않습니다.
        </p>
      </div>
    </section>
  );
}
