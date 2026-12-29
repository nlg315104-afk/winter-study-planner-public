import React, { useState, useMemo, useEffect } from 'react';
import {
  ShieldCheck,
  Search,
  Copy,
  Check,
  Trash2,
  Mail,
  ExternalLink,
  Clock,
  AlertCircle,
  Pencil,
  Save,
  Plus,
  RotateCcw,
  Megaphone,
  ArrowLeft,
  Users,
  Quote,
  Settings,
  MessageSquarePlus,
  KeyRound,
  MessageCircle,
  FileText,
  Download,
  FolderOpen,
  Ban,
  CheckCircle2,
} from 'lucide-react';
import {
  sendResetEmail,
  updatePasswordResetRequest,
  deletePasswordResetRequest,
  saveAppConfig,
  adminUpdatePublicProfile,
  adminDeletePublicProfile,
  adminFetchUserPlanner,
  adminUpdateUserPlanner,
  adminFetchAllAccountMetas,
  updateFeedback,
  deleteFeedback,
  getActiveFirebaseConfig,
  subscribeAllDmThreads,
  subscribeDmMessages,
  deleteDmMessage,
  adminDeleteDmThread,
  subscribeAllSharedFiles,
  deleteSharedFile,
  getActiveFirebaseConfig,
} from '../services/firebase.js';
import { getR2FileUrl } from '../config/storage.js';
import { isImageAttachment, formatBytes } from '../utils/fileAttachment.js';
import { THEME_PRESETS, SUBJECT_PALETTE } from '../data/themes.js';
import { quotesData } from '../data/quotes.js';
import {
  TIMETABLE_HOURS,
  formatHourLabel,
  slotKey,
  formatMinutesHHMM,
  getDayTotalMinutes,
  toDateKey,
  createDefaultSubjects,
} from '../utils/planner.js';
import { getDisplayHandle } from '../utils/handle.js';

const FB_CATEGORY_LABELS = {
  feature: '기능 제안',
  bug: '오류 신고',
  ui: '디자인·편의성',
  other: '기타',
};

const FB_STATUS_OPTIONS = [
  { id: 'open', label: '접수됨' },
  { id: 'reviewing', label: '검토 중' },
  { id: 'done', label: '반영 완료' },
];

export default function AdminPanel({
  profiles,
  resetRequests,
  feedbacks = [],
  permError,
  appConfig,
}) {
  const [subTab, setSubTab] = useState('requests'); // 'requests' | 'feedbacks' | 'users' | 'config' | 'quotes'
  const [search, setSearch] = useState('');
  const [copiedId, setCopiedId] = useState('');
  const [toast, setToast] = useState({ type: '', text: '' });
  const [busy, setBusy] = useState(false);
  const [accountMetaMap, setAccountMetaMap] = useState({});
  const [replyDrafts, setReplyDrafts] = useState({});
  const [allDmThreads, setAllDmThreads] = useState([]);
  const [dmSearch, setDmSearch] = useState('');
  const [selectedAdminThreadId, setSelectedAdminThreadId] = useState(null);
  const [adminThreadMessages, setAdminThreadMessages] = useState([]);
  const [adminDmError, setAdminDmError] = useState('');
  const [allSharedFiles, setAllSharedFiles] = useState([]);
  const [fileSearch, setFileSearch] = useState('');
  const [adminFileError, setAdminFileError] = useState('');

  // User full editor state
  const [editingUid, setEditingUid] = useState(null);
  const [editProfileDraft, setEditProfileDraft] = useState(null);
  const [editPlannerState, setEditPlannerState] = useState(null);
  const [editDateKey, setEditDateKey] = useState(() => toDateKey());
  const [editSelectedSubId, setEditSelectedSubId] = useState('');
  const [editNewTodo, setEditNewTodo] = useState('');

  // Global App Config draft
  const [cfgNoticeEnabled, setCfgNoticeEnabled] = useState(Boolean(appConfig?.noticeEnabled));
  const [cfgNoticeText, setCfgNoticeText] = useState(appConfig?.noticeText || '');
  const [cfgGoalMinutes, setCfgGoalMinutes] = useState(String(appConfig?.defaultGoalMinutes || 600));
  const [cfgTargetLabel, setCfgTargetLabel] = useState(appConfig?.defaultTargetLabel || '개학일');
  const [cfgTargetDate, setCfgTargetDate] = useState(appConfig?.defaultTargetDate || '2027-03-02');
  const [cfgTheme, setCfgTheme] = useState(appConfig?.defaultTheme || 'pink');
  const [cfgSubjects, setCfgSubjects] = useState(
    Array.isArray(appConfig?.defaultSubjects) && appConfig.defaultSubjects.length > 0
      ? appConfig.defaultSubjects
      : createDefaultSubjects()
  );

  // Quotes editor draft
  const [quoteSearch, setQuoteSearch] = useState('');
  const [quotesDraft, setQuotesDraft] = useState(
    Array.isArray(appConfig?.customQuotes) && appConfig.customQuotes.length > 0
      ? appConfig.customQuotes
      : quotesData
  );
  const [newQuoteText, setNewQuoteText] = useState('');
  const [newQuoteAuthor, setNewQuoteAuthor] = useState('');
  const [newQuoteCat, setNewQuoteCat] = useState('동기부여');

  useEffect(() => {
    if (!appConfig) return;
    setCfgNoticeEnabled(Boolean(appConfig.noticeEnabled));
    setCfgNoticeText(appConfig.noticeText || '');
    setCfgGoalMinutes(String(appConfig.defaultGoalMinutes || 600));
    setCfgTargetLabel(appConfig.defaultTargetLabel || '개학일');
    setCfgTargetDate(appConfig.defaultTargetDate || '2027-03-02');
    setCfgTheme(appConfig.defaultTheme || 'pink');
    if (Array.isArray(appConfig.defaultSubjects) && appConfig.defaultSubjects.length > 0) {
      setCfgSubjects(appConfig.defaultSubjects);
    }
    if (Array.isArray(appConfig.customQuotes) && appConfig.customQuotes.length > 0) {
      setQuotesDraft(appConfig.customQuotes);
    }
  }, [appConfig]);

  useEffect(() => {
    let active = true;
    adminFetchAllAccountMetas()
      .then((map) => {
        if (active && map) setAccountMetaMap(map);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [subTab]);

  useEffect(() => {
    const unsub = subscribeAllDmThreads(
      (list) => {
        setAllDmThreads(list);
        setAdminDmError('');
      },
      () => {
        setAdminDmError('DM 목록을 불러오지 못했습니다. Firestore 규칙이 최신 버전인지 확인해 주세요.');
      }
    );
    return () => unsub && unsub();
  }, []);

  useEffect(() => {
    const unsub = subscribeAllSharedFiles(
      (list) => {
        setAllSharedFiles(list);
        setAdminFileError('');
      },
      () => {
        setAdminFileError('공유 파일 목록을 불러오지 못했습니다. Firestore 규칙이 최신 버전인지 확인해 주세요.');
      }
    );
    return () => unsub && unsub();
  }, []);

  useEffect(() => {
    if (subTab !== 'dms' || !selectedAdminThreadId) {
      setAdminThreadMessages([]);
      return undefined;
    }
    const unsub = subscribeDmMessages(
      selectedAdminThreadId,
      (list) => {
        setAdminThreadMessages(list);
      },
      () => {
        setAdminDmError('대화 내용을 불러오지 못했습니다.');
      }
    );
    return () => unsub && unsub();
  }, [subTab, selectedAdminThreadId]);

  const bannedSet = useMemo(
    () => new Set(Array.isArray(appConfig?.bannedUids) ? appConfig.bannedUids : []),
    [appConfig?.bannedUids]
  );

  const handleToggleBan = async (targetUid, label) => {
    if (!targetUid) return;
    const isBanned = bannedSet.has(targetUid);
    const msg = isBanned
      ? `[${label}] 사용자의 이용 차단을 해제할까요?`
      : `[${label}] 사용자의 사이트 이용을 차단할까요?`;
    if (!window.confirm(msg)) return;
    try {
      const next = new Set(bannedSet);
      if (isBanned) next.delete(targetUid);
      else next.add(targetUid);
      await saveAppConfig({ bannedUids: Array.from(next) });
      await adminUpdatePublicProfile(targetUid, { banned: !isBanned }).catch(() => {});
      showMsg('success', isBanned ? `[${label}] 차단을 해제했습니다.` : `[${label}] 이용을 차단했습니다.`);
    } catch (err) {
      showMsg('error', err?.message || '차단 상태 변경 실패');
    }
  };

  const handleExportAdminSummary = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      totalUsers: (profiles || []).length,
      bannedCount: bannedSet.size,
      users: (profiles || []).map((p) => ({
        uid: p.uid,
        publicHandle: getDisplayHandle(p),
        loginId: accountMetaMap[p.uid]?.loginId || '',
        todayMinutes: p.todayMinutes || 0,
        totalMinutes: p.totalMinutes || 0,
        streak: p.streak || 0,
        banned: bannedSet.has(p.uid),
      })),
      sharedFilesCount: allSharedFiles.length,
      dmThreadsCount: allDmThreads.length,
      pendingResetRequests: (resetRequests || []).filter((r) => r.status !== 'done').length,
      openFeedbacks: (feedbacks || []).filter((f) => f.status !== 'done').length,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `study-planner-admin-backup-${toDateKey()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showMsg('success', '관리자 전체 현황 백업 파일을 내려받았습니다.');
  };

  const showMsg = (type, text) => {
    setToast({ type, text });
    setTimeout(() => setToast((cur) => (cur.text === text ? { type: '', text: '' } : cur)), 4000);
  };

  const filteredProfiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...(profiles || [])]
      .filter((p) => {
        if (!q) return true;
        const meta = accountMetaMap[p.uid] || {};
        return (
          getDisplayHandle(p).toLowerCase().includes(q) ||
          String(p.displayId || '').toLowerCase().includes(q) ||
          String(meta.loginId || '').toLowerCase().includes(q) ||
          String(meta.loginEmail || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }, [profiles, search, accountMetaMap]);

  const pendingCount = (resetRequests || []).filter((r) => r.status !== 'done').length;
  const openFeedbackCount = (feedbacks || []).filter((f) => f.status !== 'done').length;

  const copyText = (text, key) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(key);
    setTimeout(() => setCopiedId(''), 1400);
  };

  const openUserEditor = async (profile) => {
    setEditingUid(profile.uid);
    setEditProfileDraft({
      publicHandle: profile.publicHandle || '',
      todayMinutes: String(profile.todayMinutes || 0),
      totalMinutes: String(profile.totalMinutes || 0),
      streak: String(profile.streak || 0),
      checklistCount: String(profile.checklistCount || 0),
    });
    setEditDateKey(profile.todayDateKey || toDateKey());
    const fallbackState = {
      subjects: Array.isArray(profile.subjects) ? profile.subjects : createDefaultSubjects(),
      days: profile.days || {},
      checklist100: Array.isArray(profile.checklist100) ? profile.checklist100 : [],
      settings: { publicHandle: profile.publicHandle || '' },
    };
    setEditPlannerState(fallbackState);
    setEditSelectedSubId(fallbackState.subjects[0]?.id || '');

    try {
      const full = await adminFetchUserPlanner(profile.uid);
      if (full) {
        setEditPlannerState(full);
        if (full.subjects?.[0]?.id) setEditSelectedSubId(full.subjects[0].id);
      }
    } catch {
      // Fallback to publicProfile snapshot if rules aren't updated yet
    }
  };

  const handleSaveUserEdit = async () => {
    if (!editingUid || !editProfileDraft || !editPlannerState) return;
    setBusy(true);
    try {
      const nextHandle = editProfileDraft.publicHandle.trim();
      const nextPlanner = {
        ...editPlannerState,
        settings: { ...(editPlannerState.settings || {}), publicHandle: nextHandle },
      };

      await adminUpdateUserPlanner(editingUid, nextPlanner);
      await adminUpdatePublicProfile(editingUid, {
        publicHandle: nextHandle,
        handleLower: nextHandle.toLowerCase(),
        displayId: nextHandle || editProfileDraft.publicHandle,
        searchId: nextHandle.toLowerCase(),
        streak: Math.max(0, parseInt(editProfileDraft.streak, 10) || 0),
        checklistCount: Math.max(0, Math.min(100, parseInt(editProfileDraft.checklistCount, 10) || 0)),
        subjects: nextPlanner.subjects || [],
        days: nextPlanner.days || {},
        checklist100: nextPlanner.checklist100 || [],
      });

      showMsg('success', '사용자 데이터와 순위 정보를 저장했습니다!');
      setEditingUid(null);
    } catch (err) {
      showMsg('error', err?.message || '저장 실패: Firestore 규칙을 최신 버전으로 게시해주세요.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePublicProfile = async (uid, label) => {
    if (!window.confirm(`${label} 사용자를 순위표에서 삭제할까요?`)) return;
    try {
      await adminDeletePublicProfile(uid);
      showMsg('info', `${label} 공개 프로필을 삭제했습니다.`);
      if (editingUid === uid) setEditingUid(null);
    } catch (err) {
      showMsg('error', err?.message || '삭제 중 오류가 발생했습니다.');
    }
  };

  const handleSaveGlobalConfig = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saveAppConfig({
        noticeEnabled: cfgNoticeEnabled,
        noticeText: cfgNoticeText.trim(),
        defaultGoalMinutes: Math.max(60, Math.min(1260, parseInt(cfgGoalMinutes, 10) || 600)),
        defaultTargetLabel: cfgTargetLabel.trim() || '개학일',
        defaultTargetDate: cfgTargetDate || '2027-03-02',
        defaultTheme: cfgTheme,
        defaultSubjects: cfgSubjects,
      });
      showMsg('success', '앱 전역 설정 및 공지 배너가 저장되어 모든 사용자에게 반영되었습니다!');
    } catch (err) {
      showMsg('error', err?.message || '전역 설정 저장 실패: Firestore 규칙을 확인해주세요.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveQuotes = async () => {
    setBusy(true);
    try {
      await saveAppConfig({ customQuotes: quotesDraft });
      showMsg('success', `총 ${quotesDraft.length}개 명언이 저장되어 모든 사용자에게 반영되었습니다!`);
    } catch (err) {
      showMsg('error', err?.message || '명언 저장 실패: Firestore 규칙을 확인해주세요.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddQuote = () => {
    if (!newQuoteText.trim()) return;
    const nextId = quotesDraft.length + 1;
    setQuotesDraft((prev) => [
      {
        id: Date.now(),
        no: `No.${String(nextId).padStart(3, '0')}`,
        category: newQuoteCat.trim() || '동기부여',
        text: newQuoteText.trim(),
        author: newQuoteAuthor.trim() || '관리자',
      },
      ...prev,
    ]);
    setNewQuoteText('');
    setNewQuoteAuthor('');
  };

  const filteredQuotes = useMemo(() => {
    const q = quoteSearch.trim().toLowerCase();
    if (!q) return quotesDraft.slice(0, 30);
    return quotesDraft.filter(
      (item) =>
        item.text.toLowerCase().includes(q) ||
        item.author.toLowerCase().includes(q) ||
        item.no.toLowerCase().includes(q)
    );
  }, [quotesDraft, quoteSearch]);

  // ---------- User Detail Full Editor ----------
  if (editingUid && editProfileDraft && editPlannerState) {
    const editDay = editPlannerState.days?.[editDateKey] || { timetable: {}, todos: [] };
    const editSubs = editPlannerState.subjects || [];
    const subMap = Object.fromEntries(editSubs.map((s) => [s.id, s]));
    const dayMins = getDayTotalMinutes(editDay);

    const addEditTodo = () => {
      const txt = editNewTodo.trim();
      if (!txt) return;
      setEditPlannerState((prev) => {
        const curDay = prev.days?.[editDateKey] || { timetable: {}, todos: [] };
        return {
          ...prev,
          days: {
            ...(prev.days || {}),
            [editDateKey]: {
              ...curDay,
              todos: [...(curDay.todos || []), { id: `t_${Date.now()}`, text: txt, subjectId: editSelectedSubId, done: false }],
            },
          },
        };
      });
      setEditNewTodo('');
    };

    return (
      <div className="mega-container">
        <section className="card" style={{ marginBottom: 16 }}>
          <div className="card-header">
            <button type="button" className="btn-secondary" onClick={() => setEditingUid(null)}>
              <ArrowLeft size={15} />
              사용자 목록으로
            </button>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn-danger"
                onClick={() => handleDeletePublicProfile(editingUid, editProfileDraft.publicHandle || '사용자')}
              >
                <Trash2 size={14} />
                순위표에서 삭제
              </button>
              <button type="button" className="btn-primary" disabled={busy} onClick={handleSaveUserEdit}>
                <Save size={14} />
                {busy ? '저장 중...' : '변경사항 저장'}
              </button>
            </div>
          </div>

          <div className="admin-edit-grid">
            <div className="form-field">
              <label>로그인 아이디 (관리자 전용 열람)</label>
              <input
                type="text"
                className="text-input"
                value={accountMetaMap[editingUid]?.loginId || '미기록 (다음 로그인 시 저장)'}
                disabled
                style={{ opacity: 0.85, cursor: 'default' }}
              />
            </div>
            <div className="form-field">
              <label>노출 아이디</label>
              <input
                type="text"
                className="text-input"
                value={editProfileDraft.publicHandle}
                onChange={(e) => setEditProfileDraft((p) => ({ ...p, publicHandle: e.target.value }))}
              />
            </div>
            <div className="form-field">
              <label>오늘 순공 (분 · 수정 불가)</label>
              <input
                type="number"
                className="text-input"
                value={editProfileDraft.todayMinutes}
                disabled
                style={{ opacity: 0.7, cursor: 'not-allowed' }}
              />
            </div>
            <div className="form-field">
              <label>누적 순공 (분 · 수정 불가)</label>
              <input
                type="number"
                className="text-input"
                value={editProfileDraft.totalMinutes}
                disabled
                style={{ opacity: 0.7, cursor: 'not-allowed' }}
              />
            </div>
            <div className="form-field">
              <label>스트릭 (일)</label>
              <input
                type="number"
                className="text-input"
                value={editProfileDraft.streak}
                onChange={(e) => setEditProfileDraft((p) => ({ ...p, streak: e.target.value }))}
              />
            </div>
          </div>
        </section>

        {/* Edit User Day Data */}
        <section className="card">
          <div className="card-header" style={{ flexWrap: 'wrap' }}>
            <span className="section-label">날짜별 구성요소 편집 ({editDateKey}) · {formatMinutesHHMM(dayMins)}</span>
            <input
              type="date"
              className="text-input"
              style={{ maxWidth: 165 }}
              value={editDateKey}
              onChange={(e) => e.target.value && setEditDateKey(e.target.value)}
            />
          </div>

          <div className="tool-pills" style={{ marginBottom: 12, flexWrap: 'wrap' }}>
            {editSubs.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`tool-pill ${editSelectedSubId === s.id ? 'active' : ''}`}
                onClick={() => setEditSelectedSubId(s.id)}
              >
                <span style={{ width: 9, height: 9, borderRadius: 2, backgroundColor: s.color }} />
                {s.name}
              </button>
            ))}
          </div>

          <div className="planner-spread">
            <div>
              <p className="section-sub" style={{ fontWeight: 700, margin: '0 0 6px' }}>TO-DO 목록 편집</p>
              <div className="todo-add-form">
                <input
                  type="text"
                  className="text-input"
                  value={editNewTodo}
                  onChange={(e) => setEditNewTodo(e.target.value)}
                  placeholder="할 일 추가"
                />
                <button type="button" className="btn-primary" onClick={addEditTodo}>
                  <Plus size={14} />
                </button>
              </div>
              <div className="ranking-list">
                {(editDay.todos || []).map((t) => (
                  <div key={t.id} className="todo-item">
                    <button
                      type="button"
                      className={`todo-check ${t.done ? 'done' : ''}`}
                      onClick={() => {
                        setEditPlannerState((prev) => {
                          const curDay = prev.days?.[editDateKey] || { timetable: {}, todos: [] };
                          return {
                            ...prev,
                            days: {
                              ...(prev.days || {}),
                              [editDateKey]: {
                                ...curDay,
                                todos: (curDay.todos || []).map((x) =>
                                  x.id === t.id ? { ...x, done: !x.done } : x
                                ),
                              },
                            },
                          };
                        });
                      }}
                    >
                      {t.done && <Check size={12} strokeWidth={3} />}
                    </button>
                    <span className={`todo-text ${t.done ? 'done' : ''}`}>{t.text}</span>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => {
                        setEditPlannerState((prev) => {
                          const curDay = prev.days?.[editDateKey] || { timetable: {}, todos: [] };
                          return {
                            ...prev,
                            days: {
                              ...(prev.days || {}),
                              [editDateKey]: {
                                ...curDay,
                                todos: (curDay.todos || []).filter((x) => x.id !== t.id),
                              },
                            },
                          };
                        });
                      }}
                    >
                      <Trash2 size={13} style={{ color: 'var(--danger)' }} />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <p className="section-sub" style={{ fontWeight: 700, margin: '0 0 6px' }}>타임테이블 (열람 전용 · 관리자 수정 불가)</p>
              <div className="timetable-grid" style={{ maxHeight: 420, overflowY: 'auto', touchAction: 'auto' }}>
                {TIMETABLE_HOURS.map((h) => (
                  <div key={h} className="timetable-row">
                    <div className="hour-label">{formatHourLabel(h)}</div>
                    {[0, 1, 2, 3, 4, 5].map((i) => {
                      const k = slotKey(h, i);
                      const sub = subMap[editDay.timetable?.[k]];
                      return (
                        <div
                          key={k}
                          className={`slot-cell ${sub ? 'filled' : ''}`}
                          style={{
                            backgroundColor: sub ? sub.color : undefined,
                            cursor: 'default',
                          }}
                          title={`${formatHourLabel(h)}시 ${i * 10}~${(i + 1) * 10}분${sub ? ` · ${sub.name}` : ''}`}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="mega-container">
      {/* Header & KPI Overview */}
      <section className="card" style={{ marginBottom: 14 }}>
        <div className="card-header" style={{ marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
          <div className="card-title-group" style={{ flexWrap: 'wrap' }}>
            <ShieldCheck size={18} style={{ color: 'var(--accent-text)' }} />
            <span className="section-label">ADMIN · 관리자 통합 제어 센터</span>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button type="button" className="tool-pill" onClick={handleExportAdminSummary}>
              <Download size={12} />
              현황 백업(JSON)
            </button>
            <a
              href={
                getActiveFirebaseConfig()?.projectId
                  ? `https://console.firebase.google.com/project/${getActiveFirebaseConfig().projectId}/authentication/users`
                  : 'https://console.firebase.google.com/'
              }
              target="_blank"
              rel="noreferrer"
              className="tool-pill active"
              style={{ textDecoration: 'none' }}
            >
              <ExternalLink size={12} />
              Firebase 사용자 관리
            </a>
          </div>
        </div>

        <div className="admin-kpi-grid">
          <div className="admin-kpi-card">
            <span className="admin-kpi-label">총 가입자</span>
            <strong className="admin-kpi-value tabular">{profiles?.length || 0}명</strong>
          </div>
          <div className="admin-kpi-card">
            <span className="admin-kpi-label">대기 요청</span>
            <strong className="admin-kpi-value tabular">{pendingCount}건</strong>
          </div>
          <div className="admin-kpi-card">
            <span className="admin-kpi-label">미처리 건의</span>
            <strong className="admin-kpi-value tabular">{openFeedbackCount}건</strong>
          </div>
          <div className="admin-kpi-card">
            <span className="admin-kpi-label">DM 대화방</span>
            <strong className="admin-kpi-value tabular">{allDmThreads.length}개</strong>
          </div>
          <div className="admin-kpi-card">
            <span className="admin-kpi-label">공유 파일</span>
            <strong className="admin-kpi-value tabular">{allSharedFiles.length}개</strong>
          </div>
          <div className="admin-kpi-card">
            <span className="admin-kpi-label">차단 계정</span>
            <strong className="admin-kpi-value tabular" style={bannedSet.size > 0 ? { color: 'var(--danger)' } : undefined}>
              {bannedSet.size}명
            </strong>
          </div>
        </div>

        <div className="modal-tabs" style={{ marginBottom: 0, flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`modal-tab ${subTab === 'requests' ? 'active' : ''}`}
            onClick={() => setSubTab('requests')}
          >
            요청 ({pendingCount})
          </button>
          <button
            type="button"
            className={`modal-tab ${subTab === 'feedbacks' ? 'active' : ''}`}
            onClick={() => setSubTab('feedbacks')}
          >
            <MessageSquarePlus size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />
            건의함 ({openFeedbackCount})
          </button>
          <button
            type="button"
            className={`modal-tab ${subTab === 'dms' ? 'active' : ''}`}
            onClick={() => setSubTab('dms')}
          >
            <MessageCircle size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />
            DM 열람
          </button>
          <button
            type="button"
            className={`modal-tab ${subTab === 'files' ? 'active' : ''}`}
            onClick={() => setSubTab('files')}
          >
            <FolderOpen size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />
            파일 관리 ({allSharedFiles.length})
          </button>
          <button
            type="button"
            className={`modal-tab ${subTab === 'users' ? 'active' : ''}`}
            onClick={() => setSubTab('users')}
          >
            <Users size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />
            사용자 관리
          </button>
          <button
            type="button"
            className={`modal-tab ${subTab === 'config' ? 'active' : ''}`}
            onClick={() => setSubTab('config')}
          >
            <Settings size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />
            앱 설정·공지
          </button>
          <button
            type="button"
            className={`modal-tab ${subTab === 'quotes' ? 'active' : ''}`}
            onClick={() => setSubTab('quotes')}
          >
            <Quote size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />
            명언 편집
          </button>
        </div>
      </section>

      {toast.text && (
        <div className={`alert-box ${toast.type || 'info'}`} style={{ marginBottom: 14 }}>
          {toast.text}
        </div>
      )}

      {permError && (
        <div className="alert-box error" style={{ marginBottom: 14 }}>
          <AlertCircle size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} />
          관리자 편집 권한을 쓰려면 Firebase 콘솔 → Firestore Database → 규칙(Rules)에 최신 `firestore.rules`를 게시해 주세요.
        </div>
      )}

      {/* TAB 1: Reset Requests */}
      {subTab === 'requests' && (
        <section className="card">
          <div className="card-header">
            <span className="section-label">비밀번호 재설정 요청 ({pendingCount}건 대기)</span>
          </div>
          {(resetRequests || []).length === 0 ? (
            <div className="empty-hint">현재 들어온 비밀번호 재설정 요청이 없습니다.</div>
          ) : (
            <div className="ranking-list">
              {(resetRequests || []).map((req) => {
                const isDone = req.status === 'done';
                const isRealEmail =
                  req.email && !String(req.email).endsWith('@planner.winter.local') && String(req.email).includes('@');
                return (
                  <div
                    key={req.id}
                    className="mega-lecture-row"
                    style={{
                      opacity: isDone ? 0.65 : 1,
                      borderColor: isDone ? 'var(--border)' : 'var(--accent)',
                      background: isDone ? 'var(--surface-2)' : 'var(--accent-soft)',
                    }}
                  >
                    <button
                      type="button"
                      className={`todo-check ${isDone ? 'done' : ''}`}
                      onClick={async () => {
                        await updatePasswordResetRequest(req.id, { status: isDone ? 'pending' : 'done' });
                        showMsg('success', '요청 상태를 변경했습니다.');
                      }}
                    >
                      {isDone && <Check size={13} strokeWidth={3} />}
                    </button>
                    <div className="mega-lecture-main">
                      <div className="mega-lecture-title-line">
                        <strong style={{ fontSize: 13.5 }}>{req.displayId}</strong>
                        <span className="quote-no">{isDone ? '처리 완료' : '대기 중'}</span>
                      </div>
                      <div className="mega-lec-meta" style={{ flexWrap: 'wrap' }}>
                        <span><Clock size={10} /> {req.createdAt ? new Date(req.createdAt).toLocaleString('ko-KR') : '-'}</span>
                        {req.note && <span>메모: {req.note}</span>}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                      <button type="button" className="tool-pill" onClick={() => copyText(req.displayId, `req-${req.id}`)}>
                        {copiedId === `req-${req.id}` ? <Check size={12} /> : <Copy size={12} />}
                        아이디
                      </button>
                      {isRealEmail && (
                        <button
                          type="button"
                          className="tool-pill active"
                          onClick={async () => {
                            try {
                              await sendResetEmail(req.email);
                              showMsg('success', `${req.email} 로 재설정 메일을 보냈습니다.`);
                            } catch (err) {
                              showMsg('error', err?.message || '발송 실패');
                            }
                          }}
                        >
                          <Mail size={12} />
                          메일
                        </button>
                      )}
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={async () => {
                          await deletePasswordResetRequest(req.id);
                          showMsg('info', '요청을 삭제했습니다.');
                        }}
                      >
                        <Trash2 size={13} style={{ color: 'var(--danger)' }} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB: User Feedbacks / Improvement Suggestions */}
      {subTab === 'feedbacks' && (
        <section className="card">
          <div className="card-header">
            <span className="section-label">사용자 개선 건의함 ({feedbacks?.length || 0}건)</span>
          </div>
          {(feedbacks || []).length === 0 ? (
            <div className="empty-hint">아직 접수된 개선 건의가 없습니다.</div>
          ) : (
            <div className="feedback-list">
              {(feedbacks || []).map((fb) => {
                const cat = FB_CATEGORY_LABELS[fb.category] || '기타';
                const draftReply =
                  replyDrafts[fb.id] !== undefined ? replyDrafts[fb.id] : fb.adminReply || '';
                return (
                  <div key={fb.id} className="feedback-item">
                    <div className="feedback-item-top" style={{ flexWrap: 'wrap', gap: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span className="quote-no">{cat}</span>
                        <strong style={{ fontSize: 13 }}>{fb.publicHandle || '익명'}</strong>
                        {fb.loginId && (
                          <span className="section-sub" style={{ fontSize: 11.5 }}>
                            (로그인 ID: {fb.loginId})
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: 4, alignItems: 'center', flexWrap: 'wrap' }}>
                        {FB_STATUS_OPTIONS.map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            className={`tool-pill ${fb.status === opt.id ? 'active' : ''}`}
                            onClick={async () => {
                              try {
                                await updateFeedback(fb.id, { status: opt.id });
                                showMsg('success', `상태를 [${opt.label}](으)로 변경했습니다.`);
                              } catch (err) {
                                showMsg('error', err?.message || '상태 변경 실패');
                              }
                            }}
                          >
                            {opt.label}
                          </button>
                        ))}
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={async () => {
                            if (!window.confirm('이 건의 내용을 삭제할까요?')) return;
                            try {
                              await deleteFeedback(fb.id);
                              showMsg('info', '건의 내용을 삭제했습니다.');
                            } catch (err) {
                              showMsg('error', err?.message || '삭제 실패');
                            }
                          }}
                          title="삭제"
                        >
                          <Trash2 size={13} style={{ color: 'var(--danger)' }} />
                        </button>
                      </div>
                    </div>

                    <p className="feedback-item-text">{fb.text}</p>
                    <span className="section-sub" style={{ fontSize: 11 }}>
                      {fb.createdAt ? new Date(fb.createdAt).toLocaleString('ko-KR') : ''}
                    </span>

                    <div className="todo-add-form" style={{ marginTop: 8 }}>
                      <input
                        type="text"
                        className="text-input"
                        value={draftReply}
                        onChange={(e) =>
                          setReplyDrafts((prev) => ({ ...prev, [fb.id]: e.target.value }))
                        }
                        placeholder="사용자에게 보일 관리자 답변 입력..."
                      />
                      <button
                        type="button"
                        className="btn-primary"
                        onClick={async () => {
                          try {
                            await updateFeedback(fb.id, { adminReply: draftReply.trim() });
                            showMsg('success', '관리자 답변을 저장했습니다!');
                          } catch (err) {
                            showMsg('error', err?.message || '답변 저장 실패');
                          }
                        }}
                      >
                        답변 저장
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB: Admin DM Viewer (Read-only + Delete inappropriate message) */}
      {subTab === 'dms' && (
        <section className="card">
          <div className="card-header">
            <span className="section-label">사용자 간 DM 열람 ({allDmThreads.length}개 대화방)</span>
            <div className="ranking-search-wrap" style={{ maxWidth: 260, minWidth: 160 }}>
              <Search size={14} style={{ color: 'var(--text-muted)' }} />
              <input
                type="text"
                className="ranking-search-input"
                value={dmSearch}
                onChange={(e) => setDmSearch(e.target.value)}
                placeholder="참여자 / 내용 검색"
              />
            </div>
          </div>

          {adminDmError && (
            <div className="alert-box error" style={{ marginBottom: 12 }}>
              <AlertCircle size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} />
              {adminDmError}
            </div>
          )}

          <div className={`dm-layout ${selectedAdminThreadId ? 'has-active' : ''}`}>
            <aside className="dm-sidebar">
              <div className="dm-thread-list">
                {allDmThreads
                  .filter((t) => {
                    const q = dmSearch.trim().toLowerCase();
                    if (!q) return true;
                    const names = Object.values(t.participantHandles || {}).join(' ').toLowerCase();
                    return names.includes(q) || String(t.lastMessage || '').toLowerCase().includes(q);
                  })
                  .map((t) => {
                    const uids = t.participants || [];
                    const nameA = t.participantHandles?.[uids[0]] || '사용자1';
                    const nameB = t.participantHandles?.[uids[1]] || '사용자2';
                    const isSelected = selectedAdminThreadId === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        className={`dm-thread-item ${isSelected ? 'active' : ''}`}
                        onClick={() => setSelectedAdminThreadId(t.id)}
                      >
                        <span className="ranking-avatar dm-avatar" style={{ fontSize: 12 }}>
                          DM
                        </span>
                        <span className="dm-thread-body">
                          <span className="dm-thread-top">
                            <strong className="dm-thread-name">{nameA} ↔ {nameB}</strong>
                            <span className="dm-thread-time">
                              {t.lastAt ? new Date(t.lastAt).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' }) : ''}
                            </span>
                          </span>
                          <span className="dm-thread-preview">
                            {t.lastMessage || '대화 없음'}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                {allDmThreads.length === 0 && (
                  <div className="empty-hint" style={{ padding: 18 }}>
                    아직 생성된 DM 대화방이 없습니다.
                  </div>
                )}
              </div>
            </aside>

            <div className="dm-chat-area">
              {!selectedAdminThreadId ? (
                <div className="dm-empty-chat">
                  <MessageCircle size={28} style={{ color: 'var(--text-muted)', opacity: 0.6 }} />
                  <p className="section-sub" style={{ margin: '8px 0 0' }}>
                    왼쪽에서 대화방을 선택하면 전체 메시지 및 첨부 파일을 열람할 수 있습니다.
                  </p>
                </div>
              ) : (
                <>
                  {(() => {
                    const t = allDmThreads.find((x) => x.id === selectedAdminThreadId);
                    const uids = t?.participants || [];
                    const nameA = t?.participantHandles?.[uids[0]] || '사용자1';
                    const nameB = t?.participantHandles?.[uids[1]] || '사용자2';
                    return (
                      <div className="dm-chat-header" style={{ justifyContent: 'space-between' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                          <button
                            type="button"
                            className="icon-btn dm-back-btn"
                            onClick={() => setSelectedAdminThreadId(null)}
                            aria-label="대화방 목록으로"
                          >
                            <ArrowLeft size={16} />
                          </button>
                          <div style={{ minWidth: 0 }}>
                            <strong style={{ fontSize: 14.5, display: 'block', lineHeight: 1.2 }}>
                              {nameA} ↔ {nameB}
                            </strong>
                            <span className="section-sub" style={{ fontSize: 11.5 }}>
                              관리자 열람 전용 (메시지 {adminThreadMessages.length}개)
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn-danger"
                          style={{ padding: '6px 10px', fontSize: 12 }}
                          onClick={async () => {
                            if (!window.confirm(`[${nameA} ↔ ${nameB}] 대화방 전체를 삭제할까요?`)) return;
                            try {
                              await adminDeleteDmThread(selectedAdminThreadId);
                              setSelectedAdminThreadId(null);
                              showMsg('info', 'DM 대화방 전체를 삭제했습니다.');
                            } catch (err) {
                              showMsg('error', err?.message || '대화방 삭제 실패');
                            }
                          }}
                        >
                          <Trash2 size={13} />
                          방 삭제
                        </button>
                      </div>
                    );
                  })()}

                  <div className="dm-messages">
                    {adminThreadMessages.length === 0 ? (
                      <div className="empty-hint" style={{ margin: 'auto' }}>
                        메시지가 없습니다.
                      </div>
                    ) : (
                      adminThreadMessages.map((m) => (
                        <div key={m.id} className="dm-msg-row theirs">
                          <div className="dm-msg-meta-wrap" style={{ maxWidth: '88%' }}>
                            <span className="section-sub" style={{ fontSize: 11, fontWeight: 700, padding: '0 4px' }}>
                              {m.senderHandle || '사용자'}
                              {accountMetaMap[m.senderUid]?.loginId
                                ? ` (ID: ${accountMetaMap[m.senderUid].loginId})`
                                : ''}
                            </span>
                            <div className={`dm-bubble ${m.attachment ? 'has-attachment' : ''}`}>
                              {m.attachment && isImageAttachment(m.attachment) && (
                                <a
                                  href={m.attachment.dataUrl}
                                  download={m.attachment.name || 'image.jpg'}
                                  title="클릭하여 이미지 저장"
                                >
                                  <img
                                    src={m.attachment.dataUrl}
                                    alt={m.attachment.name || '첨부 이미지'}
                                    className="dm-attached-img"
                                  />
                                </a>
                              )}
                              {m.attachment && !isImageAttachment(m.attachment) && (
                                <a
                                  href={m.attachment.dataUrl}
                                  download={m.attachment.name || 'attachment'}
                                  className="dm-file-card"
                                >
                                  <FileText size={16} style={{ flexShrink: 0 }} />
                                  <span className="dm-file-info">
                                    <span className="dm-file-name">{m.attachment.name || '첨부파일'}</span>
                                    <span className="dm-file-size">{formatBytes(m.attachment.size)}</span>
                                  </span>
                                  <Download size={14} style={{ flexShrink: 0 }} />
                                </a>
                              )}
                              {(!m.attachment || m.text !== `📎 ${m.attachment.name || '첨부파일'}`) && (
                                <div>{m.text}</div>
                              )}
                            </div>
                            <span className="dm-msg-time">
                              {m.createdAt ? new Date(m.createdAt).toLocaleString('ko-KR') : ''}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="dm-msg-del"
                            onClick={async () => {
                              if (!window.confirm('이 메시지를 삭제할까요?')) return;
                              try {
                                await deleteDmMessage(selectedAdminThreadId, m.id);
                                showMsg('info', '메시지를 삭제했습니다.');
                              } catch (err) {
                                showMsg('error', err?.message || '삭제 실패');
                              }
                            }}
                            title="부적절한 메시지 삭제"
                            aria-label="메시지 삭제"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </section>
      )}

      {/* TAB: Shared Files Moderation */}
      {subTab === 'files' && (
        <section className="card">
          <div className="card-header" style={{ flexWrap: 'wrap', gap: 8 }}>
            <span className="section-label">전체 공유 파일 관리 ({allSharedFiles.length}개)</span>
            <div className="ranking-search-wrap" style={{ maxWidth: 260, minWidth: 160 }}>
              <Search size={14} style={{ color: 'var(--text-muted)' }} />
              <input
                type="text"
                className="ranking-search-input"
                value={fileSearch}
                onChange={(e) => setFileSearch(e.target.value)}
                placeholder="고유번호 / 파일명 / 올린이"
              />
            </div>
          </div>

          {adminFileError && (
            <div className="alert-box error" style={{ marginBottom: 12 }}>
              <AlertCircle size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} />
              {adminFileError}
            </div>
          )}

          {allSharedFiles.length === 0 ? (
            <div className="empty-hint">업로드된 공유 파일이 없습니다.</div>
          ) : (
            <div className="ranking-list">
              {allSharedFiles
                .filter((f) => {
                  const q = fileSearch.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    String(f.code || '').includes(q) ||
                    String(f.fileName || '').toLowerCase().includes(q) ||
                    String(f.uploaderHandle || '').toLowerCase().includes(q)
                  );
                })
                .map((f) => {
                  const loginId = accountMetaMap[f.uploaderUid]?.loginId || '';
                  const dlUrl =
                    f.storage === 'r2'
                      ? getR2FileUrl(f.code, { download: true, fileName: f.fileName, ns: f.r2Namespace || undefined })
                      : '';
                  return (
                    <div key={f.code} className="mega-lecture-row">
                      <span className="shared-code-badge tabular">#{f.code}</span>
                      <div className="mega-lecture-main">
                        <div className="mega-lecture-title-line">
                          <strong style={{ fontSize: 13.5, wordBreak: 'break-word' }}>{f.fileName}</strong>
                        </div>
                        <div className="mega-lec-meta" style={{ flexWrap: 'wrap' }}>
                          <span>{formatBytes(f.size)}</span>
                          <span>·</span>
                          <span>{f.uploaderHandle || '사용자'}{loginId ? ` (ID: ${loginId})` : ''}</span>
                          <span>·</span>
                          <span>{f.storage === 'r2' ? 'R2' : '기본'}</span>
                          <span>·</span>
                          <span>{f.createdAt ? new Date(f.createdAt).toLocaleDateString('ko-KR') : ''}</span>
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                        {dlUrl && (
                          <a
                            href={dlUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="tool-pill active"
                            style={{ textDecoration: 'none' }}
                          >
                            <Download size={12} />
                            받기
                          </a>
                        )}
                        <button
                          type="button"
                          className="tool-pill"
                          onClick={() => copyText(f.code, `fc-${f.code}`)}
                        >
                          {copiedId === `fc-${f.code}` ? <Check size={12} /> : <Copy size={12} />}
                          번호
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={async () => {
                            if (!window.confirm(`[#${f.code}] ${f.fileName} 파일을 완전히 삭제할까요?`)) return;
                            try {
                              await deleteSharedFile(f.code);
                              showMsg('info', `[#${f.code}] 파일을 삭제했습니다.`);
                            } catch (err) {
                              showMsg('error', err?.message || '파일 삭제 실패');
                            }
                          }}
                          title="파일 삭제"
                        >
                          <Trash2 size={13} style={{ color: 'var(--danger)' }} />
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>
          )}
        </section>
      )}

      {/* TAB 2: Users Management */}
      {subTab === 'users' && (
        <section className="card">
          <div className="card-header">
            <span className="section-label">전체 사용자 ({profiles?.length || 0}명)</span>
            <div className="ranking-search-wrap" style={{ maxWidth: 260, minWidth: 170 }}>
              <Search size={14} style={{ color: 'var(--text-muted)' }} />
              <input
                type="text"
                className="ranking-search-input"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="노출 아이디 / 로그인 ID 검색"
              />
            </div>
          </div>

          {filteredProfiles.length === 0 ? (
            <div className="empty-hint">일치하는 사용자가 없습니다.</div>
          ) : (
            <div className="ranking-list">
              {filteredProfiles.map((p) => {
                const h = getDisplayHandle(p);
                const meta = accountMetaMap[p.uid] || {};
                const loginId = meta.loginId || '';
                const isBanned = bannedSet.has(p.uid);
                return (
                  <div
                    key={p.uid}
                    className="mega-lecture-row"
                    style={isBanned ? { borderColor: 'var(--danger)', background: 'var(--danger-soft)' } : undefined}
                  >
                    <span className="ranking-avatar" style={{ width: 32, height: 32, fontSize: 14 }}>
                      {h.slice(0, 1).toUpperCase()}
                    </span>
                    <div className="mega-lecture-main">
                      <div className="mega-lecture-title-line" style={{ gap: 6, flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: 13.5 }}>{h}</strong>
                        {isBanned && (
                          <span className="admin-ban-badge">차단됨</span>
                        )}
                      </div>
                      <div className="mega-lec-meta" style={{ flexWrap: 'wrap' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: 'var(--accent-text)', fontWeight: 700 }}>
                          <KeyRound size={11} />
                          로그인 ID: {loginId || '미기록'}
                        </span>
                        <span>·</span>
                        <span>누적 {formatMinutesHHMM(p.totalMinutes || 0)}</span>
                        <span>·</span>
                        <span>스트릭 {p.streak || 0}일</span>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                      <button type="button" className="tool-pill active" onClick={() => openUserEditor(p)}>
                        <Pencil size={12} />
                        편집
                      </button>
                      <button
                        type="button"
                        className="tool-pill"
                        style={isBanned ? { color: 'var(--success)' } : { color: 'var(--danger)' }}
                        onClick={() => handleToggleBan(p.uid, h)}
                        title={isBanned ? '이용 차단 해제' : '계정 이용 차단'}
                      >
                        {isBanned ? <CheckCircle2 size={12} /> : <Ban size={12} />}
                        {isBanned ? '해제' : '차단'}
                      </button>
                      {loginId && (
                        <button
                          type="button"
                          className="tool-pill"
                          onClick={() => copyText(loginId, `lid-${p.uid}`)}
                          title="로그인 아이디 복사"
                        >
                          {copiedId === `lid-${p.uid}` ? <Check size={12} /> : <Copy size={12} />}
                          ID
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 3: Global App Config & Notice Banner */}
      {subTab === 'config' && (
        <form onSubmit={handleSaveGlobalConfig} className="card form-stack">
          <div className="card-header" style={{ marginBottom: 4 }}>
            <span className="section-label">공지 배너 & 전역 기본값</span>
            <button type="submit" className="btn-primary" disabled={busy}>
              <Save size={14} />
              {busy ? '저장 중...' : '전체 반영 저장'}
            </button>
          </div>

          <div className="mega-inline-form" style={{ marginTop: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                <Megaphone size={15} style={{ color: 'var(--accent-text)' }} />
                상단 공지 배너 표시
              </span>
              <button
                type="button"
                className={`toggle-switch ${cfgNoticeEnabled ? 'on' : ''}`}
                onClick={() => setCfgNoticeEnabled((v) => !v)}
              >
                <span className="toggle-thumb" />
              </button>
            </div>
            <input
              type="text"
              className="text-input"
              style={{ width: '100%' }}
              value={cfgNoticeText}
              onChange={(e) => setCfgNoticeText(e.target.value)}
              placeholder="예: 겨울방학 순공 챌린지 시작! 매일 밤 12시 기준 집계됩니다."
            />
          </div>

          <div className="admin-edit-grid">
            <div className="form-field">
              <label>기본 목표 순공 시간 (분)</label>
              <input
                type="number"
                className="text-input"
                value={cfgGoalMinutes}
                onChange={(e) => setCfgGoalMinutes(e.target.value)}
              />
            </div>
            <div className="form-field">
              <label>기본 D-Day 이름</label>
              <input
                type="text"
                className="text-input"
                value={cfgTargetLabel}
                onChange={(e) => setCfgTargetLabel(e.target.value)}
              />
            </div>
            <div className="form-field">
              <label>기본 D-Day 날짜</label>
              <input
                type="date"
                className="text-input"
                value={cfgTargetDate}
                onChange={(e) => setCfgTargetDate(e.target.value)}
              />
            </div>
            <div className="form-field">
              <label>기본 파스텔 테마</label>
              <select className="text-input" value={cfgTheme} onChange={(e) => setCfgTheme(e.target.value)}>
                {THEME_PRESETS.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <div className="card-header" style={{ marginBottom: 8 }}>
              <span className="section-sub" style={{ fontWeight: 700 }}>기본 과목 구성 (신규 사용자)</span>
              <button
                type="button"
                className="tool-pill"
                onClick={() =>
                  setCfgSubjects((prev) => [
                    ...prev,
                    { id: `sub_${Date.now()}`, name: '새 과목', color: SUBJECT_PALETTE[prev.length % SUBJECT_PALETTE.length] },
                  ])
                }
              >
                <Plus size={12} /> 과목 추가
              </button>
            </div>
            <div className="ranking-list">
              {cfgSubjects.map((s, idx) => (
                <div key={s.id} className="subject-manage-item">
                  <input
                    type="color"
                    className="color-input-mini"
                    value={s.color}
                    onChange={(e) =>
                      setCfgSubjects((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, color: e.target.value } : x))
                      )
                    }
                  />
                  <input
                    type="text"
                    className="text-input"
                    value={s.name}
                    onChange={(e) =>
                      setCfgSubjects((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x))
                      )
                    }
                  />
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => setCfgSubjects((prev) => prev.filter((_, i) => i !== idx))}
                    disabled={cfgSubjects.length <= 1}
                  >
                    <Trash2 size={14} style={{ color: 'var(--danger)' }} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </form>
      )}

      {/* TAB 4: Quotes Editor */}
      {subTab === 'quotes' && (
        <section className="card form-stack">
          <div className="card-header" style={{ marginBottom: 4, flexWrap: 'wrap' }}>
            <span className="section-label">명언 관리 ({quotesDraft.length}개)</span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  if (window.confirm('기본 명언 100개로 복원할까요?')) setQuotesDraft(quotesData);
                }}
              >
                <RotateCcw size={13} /> 기본 100개
              </button>
              <button type="button" className="btn-primary" disabled={busy} onClick={handleSaveQuotes}>
                <Save size={14} /> {busy ? '저장 중...' : '명언 저장'}
              </button>
            </div>
          </div>

          <div className="mega-inline-form" style={{ marginTop: 0 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input
                type="text"
                className="text-input"
                placeholder="새 명언 문구"
                value={newQuoteText}
                onChange={(e) => setNewQuoteText(e.target.value)}
              />
              <input
                type="text"
                className="text-input"
                style={{ maxWidth: 130 }}
                placeholder="출처"
                value={newQuoteAuthor}
                onChange={(e) => setNewQuoteAuthor(e.target.value)}
              />
              <input
                type="text"
                className="text-input"
                style={{ maxWidth: 120 }}
                placeholder="카테고리"
                value={newQuoteCat}
                onChange={(e) => setNewQuoteCat(e.target.value)}
              />
              <button type="button" className="btn-primary" onClick={handleAddQuote}>
                <Plus size={14} /> 추가
              </button>
            </div>
          </div>

          <div className="ranking-search-wrap" style={{ maxWidth: 320 }}>
            <Search size={14} style={{ color: 'var(--text-muted)' }} />
            <input
              type="text"
              className="ranking-search-input"
              value={quoteSearch}
              onChange={(e) => setQuoteSearch(e.target.value)}
              placeholder="번호·문구·출처 검색"
            />
          </div>

          <div className="ranking-list" style={{ maxHeight: 480, overflowY: 'auto' }}>
            {filteredQuotes.map((q) => (
              <div key={q.id} className="mega-inline-form" style={{ marginTop: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <span className="quote-no">{q.no}</span>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => setQuotesDraft((prev) => prev.filter((x) => x.id !== q.id))}
                    disabled={quotesDraft.length <= 1}
                  >
                    <Trash2 size={13} style={{ color: 'var(--danger)' }} />
                  </button>
                </div>
                <input
                  type="text"
                  className="text-input"
                  value={q.text}
                  onChange={(e) =>
                    setQuotesDraft((prev) =>
                      prev.map((x) => (x.id === q.id ? { ...x, text: e.target.value } : x))
                    )
                  }
                />
                <input
                  type="text"
                  className="text-input"
                  style={{ maxWidth: 180 }}
                  value={q.author}
                  onChange={(e) =>
                    setQuotesDraft((prev) =>
                      prev.map((x) => (x.id === q.id ? { ...x, author: e.target.value } : x))
                    )
                  }
                />
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
