import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  Play,
  Pause,
  Square,
  LayoutGrid,
  Clock,
  BookOpen,
  Trophy,
  Timer,
  Users,
  ShieldCheck,
  MessageCircle,
  FolderOpen,
  Video,
} from 'lucide-react';
import Header from './components/Header.jsx';
import CommentCard from './components/CommentCard.jsx';
import SubjectPanel from './components/SubjectPanel.jsx';
import TodoPanel from './components/TodoPanel.jsx';
import Timetable from './components/Timetable.jsx';
import RankingPanel from './components/RankingPanel.jsx';
import DmPanel from './components/DmPanel.jsx';
import FileSharePanel from './components/FileSharePanel.jsx';
import LiveCamPanel from './components/LiveCamPanel.jsx';
import AdminPanel from './components/AdminPanel.jsx';
import QuickStartModal from './components/QuickStartModal.jsx';
import AuthModal from './components/AuthModal.jsx';
import PublicHandleModal from './components/PublicHandleModal.jsx';
import FeedbackModal from './components/FeedbackModal.jsx';
import { isAdminUser } from './config/admin.js';
import { isValidPublicHandle } from './utils/handle.js';
import {
  toDateKey,
  shiftDateKey,
  createInitialPlannerState,
  createEmptyDayData,
  getDayTotalMinutes,
  getSubjectMinutesMap,
  computeStats,
  getCurrentTimetableSlot,
  formatSecondsTimer,
} from './utils/planner.js';
import {
  loadLocalState,
  saveLocalState,
  isFirebaseConfigured,
  subscribeAuth,
  fetchUserPlanner,
  saveUserPlanner,
  syncUserAccountMeta,
  subscribeUserPlanner,
  publishPublicProfile,
  subscribePublicProfiles,
  subscribePasswordResetRequests,
  subscribeUserDmThreads,
  subscribeAllFeedbacks,
  subscribeAppConfig,
  displayIdFromEmail,
} from './services/firebase.js';
import {
  playChimeSound,
  notifyBrowser,
  requestNotificationPermission,
} from './utils/sound.js';

const TEN_MINUTES_SEC = 600;

function mergeLoadedState(raw) {
  const base = createInitialPlannerState();
  if (!raw || typeof raw !== 'object') return base;
  return {
    ...base,
    ...raw,
    settings: { ...base.settings, ...(raw.settings || {}) },
    subjects: Array.isArray(raw.subjects) && raw.subjects.length > 0 ? raw.subjects : base.subjects,
    days: raw.days && typeof raw.days === 'object' ? raw.days : base.days,
    checklist100: Array.isArray(raw.checklist100) ? raw.checklist100 : [],
    friends: Array.isArray(raw.friends) ? raw.friends : [],
  };
}

export default function App() {
  const [state, setState] = useState(() => mergeLoadedState(loadLocalState()));
  const [activeDateKey, setActiveDateKey] = useState(() => toDateKey());
  const [selectedSubjectId, setSelectedSubjectId] = useState(() => {
    const loaded = mergeLoadedState(loadLocalState());
    return loaded.subjects[0]?.id || 'kor';
  });

  // View navigation: desktop ('planner' | 'hundred'), mobile ('planner' | 'timetable' | 'hundred')
  const [activeTab, setActiveTab] = useState('planner');
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 767 : false
  );

  // Modals
  const [timerModalOpen, setTimerModalOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [handleModalOpen, setHandleModalOpen] = useState(false);
  const [feedbackModalOpen, setFeedbackModalOpen] = useState(false);
  const [authDataLoaded, setAuthDataLoaded] = useState(false);

  // Timer state: idle | countdown | stopwatch
  const [timerState, setTimerState] = useState({
    mode: 'idle',
    remainingSeconds: TEN_MINUTES_SEC,
    elapsedSeconds: 0,
    paused: false,
    completedPrompt: false,
  });

  // Firebase Auth & Sync state
  const [configVersion, setConfigVersion] = useState(0);
  const [user, setUser] = useState(null);
  const [syncStatus, setSyncStatus] = useState('local'); // 'local' | 'syncing' | 'synced'
  const [publicProfiles, setPublicProfiles] = useState([]);
  const [rankingPermError, setRankingPermError] = useState(false);
  const [dmThreads, setDmThreads] = useState([]);
  const [dmPermError, setDmPermError] = useState(false);
  const [dmTargetUid, setDmTargetUid] = useState(null);
  const [resetRequests, setResetRequests] = useState([]);
  const [resetPermError, setResetPermError] = useState(false);
  const [feedbacks, setFeedbacks] = useState([]);
  const [appConfig, setAppConfig] = useState(null);
  const applyingRemoteRef = useRef(false);
  const syncTimeoutRef = useRef(null);

  // Subscribe to global admin app config (notice banner, custom quotes, defaults)
  useEffect(() => {
    if (!isFirebaseConfigured()) return undefined;
    const unsub = subscribeAppConfig(
      (cfg) => {
        setAppConfig(cfg);
      },
      () => {}
    );
    return () => unsub && unsub();
  }, [configVersion]);

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth <= 767);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Apply pastel theme & dark mode CSS variables on root
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', state.settings.theme || 'pink');
    root.setAttribute('data-mode', state.settings.darkMode ? 'dark' : 'light');
  }, [state.settings.theme, state.settings.darkMode]);

  // Keep selected subject valid
  useEffect(() => {
    if (!state.subjects.some((s) => s.id === selectedSubjectId)) {
      setSelectedSubjectId(state.subjects[0]?.id || '');
    }
  }, [state.subjects, selectedSubjectId]);

  // Always save locally immediately
  useEffect(() => {
    saveLocalState(state);
  }, [state]);

  // Subscribe Firebase Auth
  useEffect(() => {
    if (!isFirebaseConfigured()) {
      setUser(null);
      setSyncStatus('local');
      return undefined;
    }
    const unsub = subscribeAuth((authUser) => {
      setUser(authUser);
      if (!authUser) {
        setSyncStatus('local');
      }
    });
    return () => unsub && unsub();
  }, [configVersion]);

  const buildPublicSummary = useCallback((st) => {
    const validIds = new Set((st.subjects || []).map((s) => s.id));
    const todayKey = toDateKey();
    const todayMinutes = getDayTotalMinutes(st.days?.[todayKey], validIds);
    const computed = computeStats(st, todayKey);
    return {
      todayDateKey: todayKey,
      todayMinutes,
      totalMinutes: computed.totalAllMinutes,
      totalXp: computed.totalXp,
      level: computed.level,
      streak: computed.streak,
      checklistCount: (st.checklist100 || []).length,
    };
  }, []);

  // Real-time Firestore listener when logged in
  useEffect(() => {
    if (!user || !isFirebaseConfigured()) {
      setPublicProfiles([]);
      setRankingPermError(false);
      setDmThreads([]);
      setDmPermError(false);
      setResetRequests([]);
      setResetPermError(false);
      setFeedbacks([]);
      setAuthDataLoaded(false);
      return undefined;
    }
    let cancelled = false;
    setSyncStatus('syncing');
    setAuthDataLoaded(false);

    // Save private loginId/loginEmail on planners/{uid} so admin can view login IDs
    syncUserAccountMeta(user.uid, user.email).catch(() => {});

    fetchUserPlanner(user.uid)
      .then((remote) => {
        if (cancelled) return;
        if (remote) {
          const merged = mergeLoadedState(remote);
          applyingRemoteRef.current = true;
          setState(merged);
          publishPublicProfile(user.uid, user.email, merged, buildPublicSummary(merged)).catch(() => {});
          setTimeout(() => {
            applyingRemoteRef.current = false;
          }, 80);
        } else {
          // First time logging in: push current local state up to cloud
          saveUserPlanner(user.uid, state, user.email).catch(() => {});
          publishPublicProfile(user.uid, user.email, state, buildPublicSummary(state)).catch(() => {});
        }
        setAuthDataLoaded(true);
        setSyncStatus('synced');
      })
      .catch(() => {
        if (!cancelled) {
          setAuthDataLoaded(true);
          setSyncStatus('local');
        }
      });

    const unsubSnap = subscribeUserPlanner(
      user.uid,
      (remoteState) => {
        if (cancelled || !remoteState) return;
        setState((prev) => {
          if ((remoteState.updatedAt || 0) <= (prev.updatedAt || 0)) return prev;
          applyingRemoteRef.current = true;
          setTimeout(() => {
            applyingRemoteRef.current = false;
          }, 80);
          return mergeLoadedState(remoteState);
        });
        setSyncStatus('synced');
      },
      () => {
        if (!cancelled) setSyncStatus('local');
      }
    );

    const unsubProfiles = subscribePublicProfiles(
      (list) => {
        if (!cancelled) {
          setPublicProfiles(list);
          setRankingPermError(false);
        }
      },
      () => {
        if (!cancelled) setRankingPermError(true);
      }
    );

    const unsubDm = subscribeUserDmThreads(
      user.uid,
      (list) => {
        if (!cancelled) {
          setDmThreads(list);
          setDmPermError(false);
        }
      },
      () => {
        if (!cancelled) setDmPermError(true);
      }
    );

    let unsubResets = () => {};
    let unsubFeedbacks = () => {};
    if (isAdminUser(user)) {
      unsubResets = subscribePasswordResetRequests(
        (list) => {
          if (!cancelled) {
            setResetRequests(list);
            setResetPermError(false);
          }
        },
        () => {
          if (!cancelled) setResetPermError(true);
        }
      );
      unsubFeedbacks = subscribeAllFeedbacks(
        (list) => {
          if (!cancelled) setFeedbacks(list);
        },
        () => {}
      );
    } else {
      setResetRequests([]);
      setResetPermError(false);
      setFeedbacks([]);
    }

    return () => {
      cancelled = true;
      unsubSnap && unsubSnap();
      unsubProfiles && unsubProfiles();
      unsubDm && unsubDm();
      unsubResets && unsubResets();
      unsubFeedbacks && unsubFeedbacks();
    };
  }, [user, configVersion, buildPublicSummary]);

  // Debounced push to Firestore on local state mutations
  const commitState = useCallback(
    (updater) => {
      setState((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        const stamped = { ...next, updatedAt: Date.now() };
        if (user && isFirebaseConfigured() && !applyingRemoteRef.current) {
          setSyncStatus('syncing');
          if (syncTimeoutRef.current) clearTimeout(syncTimeoutRef.current);
          syncTimeoutRef.current = setTimeout(() => {
            saveUserPlanner(user.uid, stamped, user.email)
              .then(() => {
                publishPublicProfile(user.uid, user.email, stamped, buildPublicSummary(stamped)).catch(() => {});
                setSyncStatus('synced');
              })
              .catch(() => setSyncStatus('local'));
          }, 450);
        }
        return stamped;
      });
    },
    [user, buildPublicSummary]
  );

  // Day helper
  const dayData = useMemo(() => {
    const raw = state.days?.[activeDateKey];
    if (!raw) return createEmptyDayData();
    return {
      memo: raw.memo || '',
      timetable: raw.timetable || {},
      todos: Array.isArray(raw.todos) ? raw.todos : [],
      rewards: Array.isArray(raw.rewards) ? raw.rewards : createEmptyDayData().rewards,
    };
  }, [state.days, activeDateKey]);

  const validSubjectIds = useMemo(
    () => new Set(state.subjects.map((s) => s.id)),
    [state.subjects]
  );

  const totalMinutes = useMemo(
    () => getDayTotalMinutes(dayData, validSubjectIds),
    [dayData, validSubjectIds]
  );

  const subjectMinutesMap = useMemo(() => getSubjectMinutesMap(dayData), [dayData]);

  const stats = useMemo(
    () => computeStats(state, activeDateKey),
    [state, activeDateKey]
  );

  const activeSubject = useMemo(
    () => state.subjects.find((s) => s.id === selectedSubjectId) || state.subjects[0],
    [state.subjects, selectedSubjectId]
  );

  const updateDay = useCallback(
    (dateKey, dayUpdater) => {
      commitState((prev) => {
        const existing = prev.days?.[dateKey] || createEmptyDayData();
        const nextDay = dayUpdater({
          memo: existing.memo || '',
          timetable: existing.timetable || {},
          todos: Array.isArray(existing.todos) ? existing.todos : [],
          rewards: Array.isArray(existing.rewards)
            ? existing.rewards
            : createEmptyDayData().rewards,
        });
        return {
          ...prev,
          days: {
            ...(prev.days || {}),
            [dateKey]: nextDay,
          },
        };
      });
    },
    [commitState]
  );

  // Auto-fill current timetable slot while timer is running
  const fillCurrentSlotNow = useCallback(() => {
    const now = new Date();
    const todayKey = toDateKey(now);
    const slot = getCurrentTimetableSlot(now);
    if (!slot || !selectedSubjectId) return;
    updateDay(todayKey, (d) => {
      if (d.timetable[slot.key] === selectedSubjectId) return d;
      return {
        ...d,
        timetable: {
          ...d.timetable,
          [slot.key]: selectedSubjectId,
        },
      };
    });
  }, [selectedSubjectId, updateDay]);

  // Timer tick effect
  useEffect(() => {
    if (timerState.mode === 'idle' || timerState.paused || timerState.completedPrompt) {
      return undefined;
    }

    const tick = setInterval(() => {
      setTimerState((prev) => {
        if (prev.mode === 'countdown') {
          if (prev.remainingSeconds <= 1) {
            playChimeSound();
            notifyBrowser('10분 공부 완료!', '지금 흐름 그대로 본 공부 타이머로 이어가 볼까요?');
            setTimerModalOpen(true);
            return {
              ...prev,
              remainingSeconds: 0,
              paused: true,
              completedPrompt: true,
            };
          }
          return { ...prev, remainingSeconds: prev.remainingSeconds - 1 };
        }
        if (prev.mode === 'stopwatch') {
          return { ...prev, elapsedSeconds: prev.elapsedSeconds + 1 };
        }
        return prev;
      });
    }, 1000);

    // Also fill current slot every 20 seconds while active
    const slotInterval = setInterval(() => {
      fillCurrentSlotNow();
    }, 20000);

    return () => {
      clearInterval(tick);
      clearInterval(slotInterval);
    };
  }, [timerState.mode, timerState.paused, timerState.completedPrompt, fillCurrentSlotNow]);

  // Timer actions
  const startTenMinTimer = () => {
    requestNotificationPermission();
    fillCurrentSlotNow();
    setTimerState({
      mode: 'countdown',
      remainingSeconds: TEN_MINUTES_SEC,
      elapsedSeconds: 0,
      paused: false,
      completedPrompt: false,
    });
    setTimerModalOpen(true);
  };

  const startStopwatch = () => {
    requestNotificationPermission();
    fillCurrentSlotNow();
    setTimerState({
      mode: 'stopwatch',
      remainingSeconds: 0,
      elapsedSeconds: 0,
      paused: false,
      completedPrompt: false,
    });
    setTimerModalOpen(true);
  };

  const handleHeaderQuickTimer = () => {
    if (timerState.mode === 'idle') {
      startTenMinTimer();
    } else {
      setTimerModalOpen(true);
    }
  };

  const pauseResumeTimer = () => {
    setTimerState((prev) => ({ ...prev, paused: !prev.paused }));
  };

  const stopTimer = () => {
    setTimerState({
      mode: 'idle',
      remainingSeconds: TEN_MINUTES_SEC,
      elapsedSeconds: 0,
      paused: false,
      completedPrompt: false,
    });
    setTimerModalOpen(false);
  };

  // Settings / Subject / Todo / Rewards / Timetable / 100-day handlers
  const handleUpdateSettings = (patch) => {
    commitState((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...patch },
    }));
  };

  const handleAddSubject = (name, color) => {
    const id = `sub_${Date.now()}`;
    commitState((prev) => ({
      ...prev,
      subjects: [...prev.subjects, { id, name, color }],
    }));
    setSelectedSubjectId(id);
  };

  const handleUpdateSubject = (id, patch) => {
    commitState((prev) => ({
      ...prev,
      subjects: prev.subjects.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    }));
  };

  const handleDeleteSubject = (id) => {
    commitState((prev) => {
      if (prev.subjects.length <= 1) return prev;
      return {
        ...prev,
        subjects: prev.subjects.filter((s) => s.id !== id),
      };
    });
  };

  const handleSetSlot = (key, subjectIdOrNull) => {
    updateDay(activeDateKey, (d) => {
      const nextTable = { ...d.timetable };
      if (!subjectIdOrNull) {
        delete nextTable[key];
      } else {
        nextTable[key] = subjectIdOrNull;
      }
      return { ...d, timetable: nextTable };
    });
  };

  const handleClearDayTimetable = () => {
    updateDay(activeDateKey, (d) => ({ ...d, timetable: {} }));
  };

  const handleAddTodo = (text, subjectId) => {
    updateDay(activeDateKey, (d) => ({
      ...d,
      todos: [...d.todos, { id: `todo_${Date.now()}`, text, subjectId, done: false }],
    }));
  };

  const handleToggleTodo = (todoId) => {
    updateDay(activeDateKey, (d) => ({
      ...d,
      todos: d.todos.map((t) => (t.id === todoId ? { ...t, done: !t.done } : t)),
    }));
  };

  const handleEditTodo = (todoId, nextText) => {
    updateDay(activeDateKey, (d) => ({
      ...d,
      todos: d.todos.map((t) => (t.id === todoId ? { ...t, text: nextText } : t)),
    }));
  };

  const handleDeleteTodo = (todoId) => {
    updateDay(activeDateKey, (d) => ({
      ...d,
      todos: d.todos.filter((t) => t.id !== todoId),
    }));
  };

  const handleToggleReward = (rewardId) => {
    updateDay(activeDateKey, (d) => ({
      ...d,
      rewards: d.rewards.map((r) => (r.id === rewardId ? { ...r, claimed: !r.claimed } : r)),
    }));
  };

  const handleChangeRewardLabel = (rewardId, label) => {
    updateDay(activeDateKey, (d) => ({
      ...d,
      rewards: d.rewards.map((r) => (r.id === rewardId ? { ...r, label } : r)),
    }));
  };

  const handleToggle100Day = (num) => {
    commitState((prev) => {
      const set = new Set(prev.checklist100 || []);
      if (set.has(num)) set.delete(num);
      else set.add(num);
      return {
        ...prev,
        checklist100: Array.from(set).sort((a, b) => a - b),
      };
    });
  };

  // JSON Export / Import
  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `winter-study-planner-${toDateKey()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = (parsed) => {
    commitState(mergeLoadedState(parsed));
  };

  const userDisplayId = user ? displayIdFromEmail(user.email) : '';
  const isAdmin = isAdminUser(user);
  const unreadDmCount = useMemo(() => {
    if (!user?.uid) return 0;
    return dmThreads.filter((t) => {
      if (!t.lastMessage || t.lastSenderUid === user.uid) return false;
      const lastRead = t.lastReadAt?.[user.uid] || 0;
      return (t.lastAt || 0) > lastRead;
    }).length;
  }, [dmThreads, user?.uid]);
  const adminBadgeCount =
    resetRequests.filter((r) => r.status !== 'done').length +
    feedbacks.filter((f) => f.status !== 'done').length;

  const showRanking = activeTab === 'ranking';
  const showDm = activeTab === 'dm';
  const showFiles = activeTab === 'files';
  const showCam = activeTab === 'cam';
  const showAdmin = isAdmin && activeTab === 'admin';
  const showLeftColumn = !showRanking && !showDm && !showFiles && !showCam && !showAdmin && (!isMobile || activeTab === 'planner');
  const showRightColumn = !showRanking && !showDm && !showFiles && !showCam && !showAdmin && (!isMobile || activeTab === 'planner' || activeTab === 'timetable');
  const timerActive = timerState.mode !== 'idle';

  const handleOpenDmWithUser = (targetUid) => {
    if (!targetUid) return;
    setDmTargetUid(targetUid);
    setActiveTab('dm');
  };

  return (
    <div className="app-shell">
      <Header
        activeDateKey={activeDateKey}
        onChangeDate={setActiveDateKey}
        onShiftDate={(delta) => setActiveDateKey((k) => shiftDateKey(k, delta))}
        onGoToday={() => setActiveDateKey(toDateKey())}
        settings={state.settings}
        onUpdateSettings={handleUpdateSettings}
        totalMinutes={totalMinutes}
        stats={stats}
        timerState={timerState}
        onQuickStart={handleHeaderQuickTimer}
        onOpenAuthModal={() => setAuthModalOpen(true)}
        onOpenFeedback={() => setFeedbackModalOpen(true)}
        syncStatus={syncStatus}
        userDisplayId={userDisplayId}
        totalUsersCount={publicProfiles.length}
      />

      {appConfig?.noticeEnabled && appConfig?.noticeText && (
        <div className="global-notice-bar" role="status">
          <div className="container">{appConfig.noticeText}</div>
        </div>
      )}

      <main className="container">
        {/* Desktop / Tablet View Tabs */}
        <nav className="desktop-tabs" aria-label="화면 전환">
          <button
            type="button"
            className={`tab-pill ${!showRanking && !showDm && !showFiles && !showCam && !showAdmin ? 'active' : ''}`}
            onClick={() => setActiveTab('planner')}
          >
            <LayoutGrid size={15} />
            오늘의 스터디 플래너
          </button>
          <button
            type="button"
            className={`tab-pill ${showRanking ? 'active' : ''}`}
            onClick={() => setActiveTab('ranking')}
          >
            <Users size={15} />
            순위 / 친구
          </button>
          <button
            type="button"
            className={`tab-pill ${showDm ? 'active' : ''}`}
            onClick={() => setActiveTab('dm')}
          >
            <MessageCircle size={15} />
            DM
            {unreadDmCount > 0 && (
              <span className="tab-badge">{unreadDmCount}</span>
            )}
          </button>
          <button
            type="button"
            className={`tab-pill ${showFiles ? 'active' : ''}`}
            onClick={() => setActiveTab('files')}
          >
            <FolderOpen size={15} />
            파일 공유 / PDF
          </button>
          <button
            type="button"
            className={`tab-pill ${showCam ? 'active' : ''}`}
            onClick={() => setActiveTab('cam')}
          >
            <Video size={15} />
            라이브캠
          </button>
          {isAdmin && (
            <button
              type="button"
              className={`tab-pill ${showAdmin ? 'active' : ''}`}
              onClick={() => setActiveTab('admin')}
            >
              <ShieldCheck size={15} />
              관리자
              {adminBadgeCount > 0 && (
                <span className="tab-badge">{adminBadgeCount}</span>
              )}
            </button>
          )}
        </nav>

        {showAdmin ? (
          <div style={{ marginTop: isMobile ? 14 : 0 }}>
            <AdminPanel
              profiles={publicProfiles}
              resetRequests={resetRequests}
              feedbacks={feedbacks}
              permError={resetPermError}
              appConfig={appConfig}
            />
          </div>
        ) : showCam ? (
          <div style={{ marginTop: isMobile ? 14 : 0 }}>
            <LiveCamPanel
              currentUid={user?.uid || null}
              currentHandle={state.settings?.publicHandle || userDisplayId || '사용자'}
              isLoggedIn={Boolean(user)}
              onOpenAuth={() => setAuthModalOpen(true)}
              totalMinutes={totalMinutes}
              dailyGoalMinutes={state.settings?.dailyGoalMinutes || 600}
              activeSubject={activeSubject}
              subjects={state.subjects}
              selectedSubjectId={selectedSubjectId}
              onSelectSubject={setSelectedSubjectId}
              timerState={timerState}
              onStartTenMin={startTenMinTimer}
              onStartStopwatch={startStopwatch}
              onPauseResume={pauseResumeTimer}
              onStopTimer={stopTimer}
            />
          </div>
        ) : showFiles ? (
          <div style={{ marginTop: isMobile ? 14 : 0 }}>
            <FileSharePanel
              currentUid={user?.uid || null}
              currentHandle={state.settings?.publicHandle || userDisplayId || '사용자'}
              isLoggedIn={Boolean(user)}
              isAdmin={isAdmin}
              onOpenAuth={() => setAuthModalOpen(true)}
            />
          </div>
        ) : showDm ? (
          <div style={{ marginTop: isMobile ? 14 : 0 }}>
            <DmPanel
              currentUid={user?.uid || null}
              currentHandle={state.settings?.publicHandle || userDisplayId || '사용자'}
              isLoggedIn={Boolean(user)}
              profiles={publicProfiles}
              threads={dmThreads}
              initialTargetUid={dmTargetUid}
              onClearInitialTarget={() => setDmTargetUid(null)}
              permissionError={dmPermError}
              onOpenAuth={() => setAuthModalOpen(true)}
            />
          </div>
        ) : showRanking ? (
          <div style={{ marginTop: isMobile ? 14 : 0 }}>
            <RankingPanel
              profiles={publicProfiles}
              currentUid={user?.uid || null}
              isLoggedIn={Boolean(user)}
              friendUids={state.friends || []}
              onToggleFriend={(targetUid) => {
                commitState((prev) => {
                  const set = new Set(prev.friends || []);
                  if (set.has(targetUid)) set.delete(targetUid);
                  else set.add(targetUid);
                  return { ...prev, friends: Array.from(set) };
                });
              }}
              onOpenDm={handleOpenDmWithUser}
              permissionError={rankingPermError}
              onOpenAuth={() => setAuthModalOpen(true)}
            />
          </div>
        ) : (
          <div className="planner-spread">
            {showLeftColumn && (
              <div className="left-column">
                {/* 일단 10분만 시작 */}
                <section className="card quickstart-card" aria-label="일단 10분만 시작">
                  <div className="quickstart-info">
                    <h2>일단 10분만 시작해볼까요?</h2>
                    <p>
                      시작이 반이에요. 10분 집중 후 본 공부 스톱워치로 자연스럽게 이어집니다.
                    </p>
                  </div>
                  <div className="quickstart-actions">
                    <button
                      type="button"
                      id="btn-start-10min"
                      className="btn-primary"
                      onClick={startTenMinTimer}
                    >
                      <Timer size={15} />
                      일단 10분 시작
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={startStopwatch}
                      title="스톱워치 바로 시작"
                    >
                      <Play size={14} fill="currentColor" />
                      스톱워치
                    </button>
                  </div>
                </section>

                <SubjectPanel
                  subjects={state.subjects}
                  selectedSubjectId={selectedSubjectId}
                  onSelectSubject={setSelectedSubjectId}
                  subjectMinutesMap={subjectMinutesMap}
                  onAddSubject={handleAddSubject}
                  onUpdateSubject={handleUpdateSubject}
                  onDeleteSubject={handleDeleteSubject}
                />

                <TodoPanel
                  todos={dayData.todos}
                  subjects={state.subjects}
                  selectedSubjectId={selectedSubjectId}
                  onAddTodo={handleAddTodo}
                  onToggleTodo={handleToggleTodo}
                  onEditTodo={handleEditTodo}
                  onDeleteTodo={handleDeleteTodo}
                />
              </div>
            )}

            {showRightColumn && (
              <div className="right-column">
                <CommentCard activeDateKey={activeDateKey} quotes={appConfig?.customQuotes} />
                <Timetable
                  timetable={dayData.timetable}
                  subjects={state.subjects}
                  selectedSubjectId={selectedSubjectId}
                  onSetSlot={handleSetSlot}
                  onClearDayTimetable={handleClearDayTimetable}
                  onRestoreTimetable={(prevTable) =>
                    updateDay(activeDateKey, (d) => ({ ...d, timetable: prevTable }))
                  }
                  totalMinutes={totalMinutes}
                  isTimerRunning={timerActive && !timerState.paused}
                />
              </div>
            )}
          </div>
        )}
      </main>

      {/* Floating Mini Timer Bar when active and modal is closed */}
      {timerActive && !timerModalOpen && (
        <div className="floating-timer">
          <button
            type="button"
            onClick={() => setTimerModalOpen(true)}
            style={{ display: 'flex', alignItems: 'center', gap: 10, textAlign: 'left' }}
          >
            <span className="floating-timer-time">
              {timerState.mode === 'countdown'
                ? formatSecondsTimer(timerState.remainingSeconds)
                : formatSecondsTimer(timerState.elapsedSeconds)}
            </span>
            <span className="floating-timer-meta">
              <span className="floating-timer-mode">
                {timerState.mode === 'countdown' ? '10분 시작 타이머' : '집중 스톱워치'}
              </span>
              <span style={{ fontSize: 11.5, color: 'var(--text-secondary)', fontWeight: 600 }}>
                {activeSubject?.name || '공부 중'}
              </span>
            </span>
          </button>
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="icon-btn" onClick={pauseResumeTimer} aria-label="일시정지/재개">
              {timerState.paused ? <Play size={16} fill="currentColor" /> : <Pause size={16} />}
            </button>
            <button type="button" className="icon-btn" onClick={stopTimer} aria-label="타이머 종료">
              <Square size={15} fill="currentColor" style={{ color: 'var(--danger)' }} />
            </button>
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation */}
      <nav
        className="mobile-bottom-nav"
        aria-label="모바일 하단 메뉴"
        style={{ gridTemplateColumns: isAdmin ? 'repeat(7, 1fr)' : 'repeat(6, 1fr)' }}
      >
        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === 'planner' ? 'active' : ''}`}
          onClick={() => setActiveTab('planner')}
        >
          <BookOpen size={16} />
          플래너
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === 'timetable' ? 'active' : ''}`}
          onClick={() => setActiveTab('timetable')}
        >
          <Clock size={16} />
          시간표
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === 'ranking' ? 'active' : ''}`}
          onClick={() => setActiveTab('ranking')}
        >
          <Users size={16} />
          순위
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${showDm ? 'active' : ''}`}
          onClick={() => setActiveTab('dm')}
          style={{ position: 'relative' }}
        >
          <MessageCircle size={16} />
          DM
          {unreadDmCount > 0 && (
            <span className="mobile-nav-dot" aria-label={`읽지 않은 메시지 ${unreadDmCount}개`} />
          )}
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${showFiles ? 'active' : ''}`}
          onClick={() => setActiveTab('files')}
        >
          <FolderOpen size={16} />
          파일
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${showCam ? 'active' : ''}`}
          onClick={() => setActiveTab('cam')}
        >
          <Video size={16} />
          캠
        </button>
        {isAdmin && (
          <button
            type="button"
            className={`mobile-nav-btn ${showAdmin ? 'active' : ''}`}
            onClick={() => setActiveTab('admin')}
            style={{ position: 'relative' }}
          >
            <ShieldCheck size={16} />
            관리자
            {adminBadgeCount > 0 && (
              <span className="mobile-nav-dot" aria-label={`처리할 항목 ${adminBadgeCount}개`} />
            )}
          </button>
        )}
      </nav>

      <QuickStartModal
        open={timerModalOpen}
        onClose={() => setTimerModalOpen(false)}
        timerState={timerState}
        activeSubject={activeSubject}
        onPauseResume={pauseResumeTimer}
        onStop={stopTimer}
        onStartStopwatch={startStopwatch}
        onRestartTenMin={startTenMinTimer}
      />

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        user={user}
        userDisplayId={userDisplayId}
        publicHandle={state.settings?.publicHandle || ''}
        onOpenHandleModal={() => setHandleModalOpen(true)}
        syncStatus={syncStatus}
        onConfigChanged={() => setConfigVersion((v) => v + 1)}
        onExportJson={handleExportJson}
        onImportJson={handleImportJson}
      />

      <FeedbackModal
        open={feedbackModalOpen}
        onClose={() => setFeedbackModalOpen(false)}
        user={user}
        userDisplayId={userDisplayId}
        publicHandle={state.settings?.publicHandle || ''}
      />

      <PublicHandleModal
        open={
          Boolean(user && authDataLoaded && !isValidPublicHandle(state.settings?.publicHandle)) ||
          handleModalOpen
        }
        required={Boolean(user && authDataLoaded && !isValidPublicHandle(state.settings?.publicHandle))}
        currentHandle={state.settings?.publicHandle || ''}
        currentUid={user?.uid || ''}
        profiles={publicProfiles}
        onClose={() => setHandleModalOpen(false)}
        onSave={async (nextHandle) => {
          commitState((prev) => ({
            ...prev,
            settings: { ...prev.settings, publicHandle: nextHandle },
          }));
          setHandleModalOpen(false);
        }}
      />
    </div>
  );
}
