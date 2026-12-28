import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  MessageCircle,
  Search,
  Send,
  ArrowLeft,
  Trash2,
  UserCheck,
  AlertCircle,
  Paperclip,
  FileText,
  Download,
  X,
} from 'lucide-react';
import {
  getDmThreadId,
  subscribeDmMessages,
  sendDmMessage,
  markDmThreadRead,
  deleteDmMessage,
} from '../services/firebase.js';
import { getDisplayHandle } from '../utils/handle.js';
import {
  prepareDmAttachment,
  isImageAttachment,
  formatBytes,
} from '../utils/fileAttachment.js';

function formatMessageTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' });
}

export default function DmPanel({
  currentUid,
  currentHandle,
  isLoggedIn,
  profiles = [],
  threads = [],
  initialTargetUid = null,
  onClearInitialTarget,
  permissionError = false,
  onOpenAuth,
}) {
  const [selectedTargetUid, setSelectedTargetUid] = useState(initialTargetUid || null);
  const [searchQuery, setSearchQuery] = useState('');
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [pendingAttachment, setPendingAttachment] = useState(null);
  const [preparingFile, setPreparingFile] = useState(false);
  const [previewImage, setPreviewImage] = useState(null);
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (initialTargetUid) {
      setSelectedTargetUid(initialTargetUid);
      if (onClearInitialTarget) onClearInitialTarget();
    }
  }, [initialTargetUid, onClearInitialTarget]);

  const profileMap = useMemo(() => {
    const map = {};
    (profiles || []).forEach((p) => {
      map[p.uid] = p;
    });
    return map;
  }, [profiles]);

  const activeThreadId = useMemo(() => {
    if (!currentUid || !selectedTargetUid || currentUid === selectedTargetUid) return null;
    return getDmThreadId(currentUid, selectedTargetUid);
  }, [currentUid, selectedTargetUid]);

  const selectedTargetHandle = useMemo(() => {
    if (!selectedTargetUid) return '';
    const profile = profileMap[selectedTargetUid];
    if (profile) return getDisplayHandle(profile);
    const thread = threads.find((t) => t.id === activeThreadId);
    return thread?.participantHandles?.[selectedTargetUid] || '사용자';
  }, [selectedTargetUid, profileMap, threads, activeThreadId]);

  // Subscribe to messages for the active thread
  useEffect(() => {
    if (!isLoggedIn || !activeThreadId) {
      setMessages([]);
      return undefined;
    }
    const threadExists = threads.some((t) => t.id === activeThreadId);
    if (!threadExists) {
      setMessages([]);
      return undefined;
    }
    const unsub = subscribeDmMessages(
      activeThreadId,
      (list) => {
        setMessages(list);
        setErrorMsg('');
      },
      () => {
        setErrorMsg('대화 내용을 불러오지 못했습니다. Firestore 규칙이 최신 버전인지 확인해 주세요.');
      }
    );
    markDmThreadRead(activeThreadId, currentUid).catch(() => {});
    return () => unsub && unsub();
  }, [isLoggedIn, activeThreadId, currentUid, threads.some((t) => t.id === activeThreadId)]);

  // Scroll to bottom when messages change
  useEffect(() => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages.length, activeThreadId]);

  // Searchable users list for starting a new DM
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return (profiles || [])
      .filter((p) => {
        if (!p.uid || p.uid === currentUid) return false;
        return getDisplayHandle(p).toLowerCase().includes(q);
      })
      .slice(0, 12);
  }, [profiles, currentUid, searchQuery]);

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPreparingFile(true);
    setErrorMsg('');
    try {
      const prepared = await prepareDmAttachment(file);
      setPendingAttachment(prepared);
    } catch (err) {
      setErrorMsg(err?.message || '파일을 첨부하지 못했습니다.');
    } finally {
      setPreparingFile(false);
    }
  };

  const handleSend = async (e) => {
    if (e) e.preventDefault();
    const text = draft.trim();
    if ((!text && !pendingAttachment) || !selectedTargetUid || !currentUid || sending || preparingFile) return;
    setSending(true);
    setErrorMsg('');
    try {
      await sendDmMessage(
        currentUid,
        currentHandle || '사용자',
        selectedTargetUid,
        selectedTargetHandle,
        text,
        pendingAttachment
      );
      setDraft('');
      setPendingAttachment(null);
    } catch (err) {
      setErrorMsg(
        err?.message || '전송에 실패했습니다. Firebase 규칙(dmThreads)을 확인해 주세요.'
      );
    } finally {
      setSending(false);
    }
  };

  if (!isLoggedIn) {
    return (
      <section className="card" style={{ padding: 28, textAlign: 'center' }}>
        <MessageCircle size={32} style={{ color: 'var(--accent-text)', marginBottom: 10 }} />
        <h2 style={{ margin: '0 0 8px', fontSize: 17 }}>1:1 DM (쪽지)</h2>
        <p className="section-sub" style={{ marginBottom: 16 }}>
          다른 사용자와 응원 메시지나 공부 질문 DM을 주고받으려면 로그인해 주세요.
        </p>
        <button type="button" className="btn-primary" onClick={onOpenAuth}>
          <UserCheck size={15} />
          로그인 / 회원가입
        </button>
      </section>
    );
  }

  return (
    <section className="card dm-shell" aria-label="1:1 DM">
      <div className="card-header" style={{ marginBottom: 12 }}>
        <div className="card-title-group">
          <MessageCircle size={18} style={{ color: 'var(--accent-text)' }} />
          <span className="section-label">DM · 1:1 메시지</span>
        </div>
        <span className="section-sub">대화 {threads.length}개</span>
      </div>

      {permissionError && (
        <div className="alert-box error" style={{ marginBottom: 12 }}>
          <AlertCircle size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} />
          DM 기능을 사용하려면 Firebase 콘솔 → Firestore Database → 규칙(Rules)에 최신 규칙을 게시해 주세요.
        </div>
      )}

      <div className={`dm-layout ${selectedTargetUid ? 'has-active' : ''}`}>
        {/* Left: Search & Thread List */}
        <aside className="dm-sidebar">
          <div className="ranking-search-wrap" style={{ marginBottom: 10 }}>
            <Search size={14} style={{ color: 'var(--text-muted)' }} />
            <input
              type="text"
              className="ranking-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="노출 아이디로 새 DM 시작"
            />
            {searchQuery && (
              <button type="button" className="tool-pill" onClick={() => setSearchQuery('')}>
                지우기
              </button>
            )}
          </div>

          {searchQuery.trim() ? (
            <div className="dm-thread-list">
              <div className="section-sub" style={{ fontWeight: 700, padding: '2px 4px 6px' }}>
                검색 결과
              </div>
              {searchResults.length === 0 ? (
                <div className="empty-hint">일치하는 노출 아이디가 없습니다.</div>
              ) : (
                searchResults.map((p) => {
                  const h = getDisplayHandle(p);
                  return (
                    <button
                      key={p.uid}
                      type="button"
                      className={`dm-thread-item ${selectedTargetUid === p.uid ? 'active' : ''}`}
                      onClick={() => {
                        setSelectedTargetUid(p.uid);
                        setSearchQuery('');
                      }}
                    >
                      <span className="ranking-avatar dm-avatar">
                        {h.slice(0, 1).toUpperCase()}
                      </span>
                      <span className="dm-thread-body">
                        <strong className="dm-thread-name">{h}</strong>
                        <span className="dm-thread-preview">클릭해서 DM 보내기</span>
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          ) : (
            <div className="dm-thread-list">
              {threads.length === 0 ? (
                <div className="empty-hint" style={{ padding: 18 }}>
                  아직 나눈 DM이 없습니다.
                  <br />위 검색창에서 친구의 노출 아이디를 검색해 첫 메시지를 보내보세요!
                </div>
              ) : (
                threads.map((t) => {
                  const otherUid = (t.participants || []).find((id) => id !== currentUid);
                  if (!otherUid) return null;
                  const profile = profileMap[otherUid];
                  const otherHandle = profile
                    ? getDisplayHandle(profile)
                    : t.participantHandles?.[otherUid] || '사용자';
                  const lastRead = t.lastReadAt?.[currentUid] || 0;
                  const isUnread =
                    Boolean(t.lastMessage) &&
                    t.lastSenderUid !== currentUid &&
                    (t.lastAt || 0) > lastRead;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      className={`dm-thread-item ${selectedTargetUid === otherUid ? 'active' : ''}`}
                      onClick={() => setSelectedTargetUid(otherUid)}
                    >
                      <span className="ranking-avatar dm-avatar">
                        {otherHandle.slice(0, 1).toUpperCase()}
                      </span>
                      <span className="dm-thread-body">
                        <span className="dm-thread-top">
                          <strong className="dm-thread-name">{otherHandle}</strong>
                          <span className="dm-thread-time">{formatMessageTime(t.lastAt)}</span>
                        </span>
                        <span className="dm-thread-bottom">
                          <span className="dm-thread-preview">
                            {t.lastMessage || '대화를 시작해 보세요'}
                          </span>
                          {isUnread && <span className="dm-unread-dot" aria-label="읽지 않은 메시지" />}
                        </span>
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          )}
        </aside>

        {/* Right: Active Conversation */}
        <div className="dm-chat-area">
          {!selectedTargetUid ? (
            <div className="dm-empty-chat">
              <MessageCircle size={30} style={{ color: 'var(--text-muted)', opacity: 0.6 }} />
              <p className="section-sub" style={{ margin: '8px 0 0' }}>
                왼쪽에서 대화 상대를 선택하거나 노출 아이디를 검색해 DM을 시작하세요.
              </p>
            </div>
          ) : (
            <>
              <div className="dm-chat-header">
                <button
                  type="button"
                  className="icon-btn dm-back-btn"
                  onClick={() => setSelectedTargetUid(null)}
                  aria-label="대화 목록으로"
                >
                  <ArrowLeft size={16} />
                </button>
                <span className="ranking-avatar dm-avatar" style={{ width: 32, height: 32, fontSize: 13 }}>
                  {selectedTargetHandle.slice(0, 1).toUpperCase()}
                </span>
                <div style={{ minWidth: 0 }}>
                  <strong style={{ fontSize: 14.5, display: 'block', lineHeight: 1.2 }}>
                    {selectedTargetHandle}
                  </strong>
                  <span className="section-sub" style={{ fontSize: 11.5 }}>
                    노출 아이디만 공개됩니다
                  </span>
                </div>
              </div>

              {errorMsg && (
                <div className="alert-box error" style={{ margin: '8px 10px 0' }}>
                  {errorMsg}
                </div>
              )}

              <div className="dm-messages">
                {messages.length === 0 ? (
                  <div className="empty-hint" style={{ margin: 'auto' }}>
                    {selectedTargetHandle}님과의 첫 메시지를 보내보세요!
                  </div>
                ) : (
                  messages.map((m) => {
                    const isMine = m.senderUid === currentUid;
                    return (
                      <div key={m.id} className={`dm-msg-row ${isMine ? 'mine' : 'theirs'}`}>
                        {isMine && (
                          <button
                            type="button"
                            className="dm-msg-del"
                            onClick={() => deleteDmMessage(activeThreadId, m.id).catch(() => {})}
                            title="메시지 삭제"
                            aria-label="메시지 삭제"
                          >
                            <Trash2 size={11} />
                          </button>
                        )}
                        <div className="dm-msg-meta-wrap">
                          <div className={`dm-bubble ${m.attachment ? 'has-attachment' : ''}`}>
                            {m.attachment && isImageAttachment(m.attachment) && (
                              <button
                                type="button"
                                className="dm-img-btn"
                                onClick={() => setPreviewImage(m.attachment)}
                                title="이미지 크게 보기"
                              >
                                <img
                                  src={m.attachment.dataUrl}
                                  alt={m.attachment.name || '첨부 이미지'}
                                  className="dm-attached-img"
                                />
                              </button>
                            )}
                            {m.attachment && !isImageAttachment(m.attachment) && (
                              <a
                                href={m.attachment.dataUrl}
                                download={m.attachment.name || 'attachment'}
                                className={`dm-file-card ${isMine ? 'mine' : ''}`}
                              >
                                <FileText size={18} style={{ flexShrink: 0 }} />
                                <span className="dm-file-info">
                                  <span className="dm-file-name">{m.attachment.name || '첨부파일'}</span>
                                  <span className="dm-file-size">{formatBytes(m.attachment.size)}</span>
                                </span>
                                <Download size={15} style={{ flexShrink: 0 }} />
                              </a>
                            )}
                            {(!m.attachment || m.text !== `📎 ${m.attachment.name || '첨부파일'}`) && (
                              <div>{m.text}</div>
                            )}
                          </div>
                          <span className="dm-msg-time">{formatMessageTime(m.createdAt)}</span>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {(pendingAttachment || preparingFile) && (
                <div className="dm-pending-bar">
                  {preparingFile ? (
                    <span className="section-sub">파일 준비 중 (이미지는 자동 압축)...</span>
                  ) : pendingAttachment ? (
                    <div className="dm-pending-chip">
                      {isImageAttachment(pendingAttachment) ? (
                        <img
                          src={pendingAttachment.dataUrl}
                          alt={pendingAttachment.name}
                          className="dm-pending-thumb"
                        />
                      ) : (
                        <FileText size={16} style={{ flexShrink: 0, color: 'var(--accent-text)' }} />
                      )}
                      <span className="dm-pending-name">{pendingAttachment.name}</span>
                      <span className="section-sub" style={{ fontSize: 11, flexShrink: 0 }}>
                        {formatBytes(pendingAttachment.size)}
                      </span>
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ padding: 2 }}
                        onClick={() => setPendingAttachment(null)}
                        aria-label="첨부 취소"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  ) : null}
                </div>
              )}

              <form className="dm-compose" onSubmit={handleSend}>
                <input
                  ref={fileInputRef}
                  type="file"
                  style={{ display: 'none' }}
                  onChange={handleFileChange}
                />
                <button
                  type="button"
                  className="icon-btn dm-attach-btn"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={preparingFile || sending}
                  title="사진·파일 첨부 (일반 파일 500KB 이하 / 사진 자동 압축)"
                  aria-label="파일 첨부"
                >
                  <Paperclip size={17} />
                </button>
                <textarea
                  className="text-input dm-textarea"
                  rows={1}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSend();
                    }
                  }}
                  placeholder={`${selectedTargetHandle}님에게 메시지 입력...`}
                  maxLength={1000}
                />
                <button
                  type="submit"
                  className="btn-primary dm-send-btn"
                  disabled={sending || preparingFile || (!draft.trim() && !pendingAttachment)}
                  aria-label="전송"
                >
                  <Send size={15} />
                </button>
              </form>
            </>
          )}
        </div>
      </div>

      {previewImage && (
        <div className="modal-backdrop" onClick={() => setPreviewImage(null)}>
          <div className="dm-lightbox" onClick={(e) => e.stopPropagation()}>
            <div className="dm-lightbox-bar">
              <span style={{ fontSize: 13, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {previewImage.name || '이미지 미리보기'}
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                <a
                  href={previewImage.dataUrl}
                  download={previewImage.name || 'image.jpg'}
                  className="tool-pill active"
                  style={{ textDecoration: 'none' }}
                >
                  <Download size={13} />
                  저장
                </a>
                <button type="button" className="icon-btn" onClick={() => setPreviewImage(null)} aria-label="닫기">
                  <X size={18} />
                </button>
              </div>
            </div>
            <img
              src={previewImage.dataUrl}
              alt={previewImage.name || '이미지'}
              className="dm-lightbox-img"
            />
          </div>
        </div>
      )}
    </section>
  );
}
