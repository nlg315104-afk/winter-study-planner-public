import React, { useState, useRef, useEffect } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Flame,
  Palette,
  Moon,
  Sun,
  Cloud,
  Play,
  Square,
  Calendar,
  Users,
  MessageSquarePlus,
} from 'lucide-react';
import { THEME_PRESETS } from '../data/themes.js';
import BrandLogo from './BrandLogo.jsx';
import {
  calculateDDay,
  formatMinutesHHMM,
  formatSecondsTimer,
  parseDateKey,
  toDateKey,
} from '../utils/planner.js';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

export default function Header({
  activeDateKey,
  onChangeDate,
  onShiftDate,
  onGoToday,
  settings,
  onUpdateSettings,
  totalMinutes,
  stats,
  timerState,
  onQuickStart,
  onOpenAuthModal,
  onOpenFeedback,
  syncStatus,
  userDisplayId,
  totalUsersCount = 0,
}) {
  const [themeOpen, setThemeOpen] = useState(false);
  const [ddayOpen, setDdayOpen] = useState(false);
  const themeRef = useRef(null);
  const ddayRef = useRef(null);

  useEffect(() => {
    const handleOutside = (e) => {
      if (themeRef.current && !themeRef.current.contains(e.target)) setThemeOpen(false);
      if (ddayRef.current && !ddayRef.current.contains(e.target)) setDdayOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const dt = parseDateKey(activeDateKey);
  const year = dt.getFullYear();
  const month = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  const weekday = WEEKDAYS[dt.getDay()];
  const isToday = activeDateKey === toDateKey();

  const dday = calculateDDay(settings.targetDate, activeDateKey);
  const ddayText =
    dday === null ? 'D-Day 설정' : dday === 0 ? 'D-DAY' : dday > 0 ? `D-${dday}` : `D+${Math.abs(dday)}`;

  const goalMinutes = settings.dailyGoalMinutes || 600;
  const pct = Math.min(100, Math.round((totalMinutes / goalMinutes) * 100));

  const timerRunning = timerState.mode !== 'idle';
  const timerLabel =
    timerState.mode === 'countdown'
      ? formatSecondsTimer(timerState.remainingSeconds)
      : timerState.mode === 'stopwatch'
        ? formatSecondsTimer(timerState.elapsedSeconds)
        : '일단 10분 시작';

  return (
    <header className="planner-header">
      <div className="container header-inner">
        <div className="header-top-row">
          <div className="brand-date-group">
            <BrandLogo />
            <div className="date-nav" role="group" aria-label="날짜 선택">
              <button
                type="button"
                className="icon-btn"
                aria-label="이전 날짜"
                onClick={() => onShiftDate(-1)}
              >
                <ChevronLeft size={16} />
              </button>
              <label className="date-display" title="날짜 직접 선택">
                <Calendar size={14} style={{ color: 'var(--accent-text)' }} />
                <span className="tabular">
                  {year} / {month} / {day}
                </span>
                <span className="date-sub">{weekday}</span>
                <input
                  type="date"
                  className="date-input-hidden"
                  value={activeDateKey}
                  onChange={(e) => e.target.value && onChangeDate(e.target.value)}
                />
              </label>
              <button
                type="button"
                className="icon-btn"
                aria-label="다음 날짜"
                onClick={() => onShiftDate(1)}
              >
                <ChevronRight size={16} />
              </button>
              {!isToday && (
                <button type="button" className="today-btn" onClick={onGoToday}>
                  오늘
                </button>
              )}
            </div>

            <div className="theme-popover-wrap" ref={ddayRef}>
              <button
                type="button"
                className="dday-badge"
                onClick={() => setDdayOpen((v) => !v)}
                title="겨울방학 D-Day 목표 날짜 수정"
              >
                <span className="dday-num">{ddayText}</span>
                <span className="dday-label">{settings.targetLabel || '개학일'}</span>
              </button>
              {ddayOpen && (
                <div className="theme-popover" style={{ left: 0, right: 'auto' }}>
                  <p className="popover-title">D-Day 목표 설정</p>
                  <div className="form-stack">
                    <div className="form-field">
                      <label htmlFor="dday-label-input">목표 이름</label>
                      <input
                        id="dday-label-input"
                        type="text"
                        className="text-input"
                        value={settings.targetLabel || ''}
                        onChange={(e) => onUpdateSettings({ targetLabel: e.target.value })}
                        placeholder="예: 개학일, 모의고사"
                      />
                    </div>
                    <div className="form-field">
                      <label htmlFor="dday-date-input">목표 날짜</label>
                      <input
                        id="dday-date-input"
                        type="date"
                        className="text-input"
                        value={settings.targetDate || ''}
                        onChange={(e) => onUpdateSettings({ targetDate: e.target.value })}
                      />
                    </div>
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={() => setDdayOpen(false)}
                      style={{ width: '100%' }}
                    >
                      적용하기
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="header-actions">
            {totalUsersCount > 0 && (
              <div className="stat-chip" title="총 가입자 수">
                <Users size={13} style={{ color: 'var(--accent-text)' }} />
                <span className="tabular">{totalUsersCount}명</span>
              </div>
            )}
            <div className="stat-chip streak" title="하루 목표 달성 연속일">
              <Flame size={14} />
              <span className="tabular">{stats.streak}일</span>
            </div>

            {onOpenFeedback && (
              <button
                type="button"
                id="feedback-modal-btn"
                className="header-btn"
                onClick={onOpenFeedback}
                aria-label="개선 사항 건의하기"
                title="개선 사항 건의함"
              >
                <MessageSquarePlus size={15} style={{ color: 'var(--accent-text)' }} />
                <span className="hide-mobile">건의</span>
              </button>
            )}

            <div className="theme-popover-wrap" ref={themeRef}>
              <button
                type="button"
                id="theme-toggle-btn"
                className="header-btn"
                onClick={() => setThemeOpen((v) => !v)}
                aria-label="테마 및 다크모드 설정"
              >
                <Palette size={15} style={{ color: 'var(--accent-text)' }} />
                <span className="hide-mobile">테마</span>
              </button>

              {themeOpen && (
                <div className="theme-popover">
                  <p className="popover-title">파스텔 컬러 테마</p>
                  <div className="theme-grid">
                    {THEME_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        className={`theme-option ${settings.theme === preset.id ? 'active' : ''}`}
                        onClick={() => onUpdateSettings({ theme: preset.id })}
                      >
                        <span
                          className="theme-swatch"
                          style={{ backgroundColor: preset.swatch }}
                        />
                        <span className="theme-option-text">
                          <span className="theme-option-name">{preset.name}</span>
                          <span className="theme-option-desc">{preset.desc}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                  <div className="darkmode-row">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      {settings.darkMode ? <Moon size={15} /> : <Sun size={15} />}
                      다크모드
                    </span>
                    <button
                      type="button"
                      className={`toggle-switch ${settings.darkMode ? 'on' : ''}`}
                      onClick={() => onUpdateSettings({ darkMode: !settings.darkMode })}
                      aria-label="다크모드 토글"
                    >
                      <span className="toggle-thumb" />
                    </button>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              id="auth-modal-btn"
              className="header-btn"
              onClick={onOpenAuthModal}
              aria-label="계정 및 클라우드 동기화"
            >
              <span className={`sync-dot ${syncStatus === 'synced' ? 'synced' : ''}`} />
              <Cloud size={15} />
              <span className="hide-mobile">
                {userDisplayId ? userDisplayId : syncStatus === 'local' ? '로그인/동기화' : '연결됨'}
              </span>
            </button>
          </div>
        </div>

        <div className="header-progress-row">
          <div className="total-time-block">
            <span className="total-time-label">TOTAL TIME</span>
            <span className="total-time-value">{formatMinutesHHMM(totalMinutes)}</span>
            <span className="total-time-goal">/ 10:00</span>
          </div>

          <div className="progress-track-wrap">
            <div className="progress-track" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
              <div className="progress-fill" style={{ width: `${pct}%` }} />
            </div>
            <div className="progress-meta">
              <span>
                목표 달성률 <strong>{pct}%</strong>
              </span>
              <span>
                {totalMinutes >= goalMinutes
                  ? '오늘 순공 10시간 달성 완료!'
                  : `남은 시간 ${formatMinutesHHMM(goalMinutes - totalMinutes)}`}
              </span>
            </div>
          </div>

          <button
            type="button"
            id="header-quick-timer-btn"
            className={`header-quick-timer-btn ${timerRunning ? 'running' : ''}`}
            onClick={onQuickStart}
          >
            {timerRunning ? <Square size={12} fill="currentColor" /> : <Play size={12} fill="currentColor" />}
            <span className={timerRunning ? 'tabular' : ''}>{timerLabel}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
