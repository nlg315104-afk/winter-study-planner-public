import React, { useState, useEffect, useRef } from 'react';
import {
  FileUp,
  Search,
  Download,
  Copy,
  Check,
  Trash2,
  FileText,
  ExternalLink,
  Maximize2,
  Minimize2,
  X,
  UserCheck,
  AlertCircle,
  BookOpen,
} from 'lucide-react';
import {
  uploadSharedFile,
  fetchSharedFileByCode,
  subscribeMySharedFiles,
  deleteSharedFile,
} from '../services/firebase.js';
import { isR2Configured } from '../config/storage.js';
import { formatBytes } from '../utils/fileAttachment.js';

function isPdfFile(file) {
  if (!file) return false;
  const mime = String(file.mimeType || '').toLowerCase();
  const name = String(file.fileName || '').toLowerCase();
  return mime === 'application/pdf' || name.endsWith('.pdf');
}

function isImageFile(file) {
  if (!file) return false;
  return String(file.mimeType || '').toLowerCase().startsWith('image/');
}

export default function FileSharePanel({
  currentUid,
  currentHandle,
  isLoggedIn,
  isAdmin = false,
  onOpenAuth,
}) {
  const [lookupCode, setLookupCode] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [activeFile, setActiveFile] = useState(null); // { code, fileName, mimeType, size, uploaderHandle, blob, dataUrl }
  const [activeBlobUrl, setActiveBlobUrl] = useState('');
  const [readerOpen, setReaderOpen] = useState(false);
  const [readerFullscreen, setReaderFullscreen] = useState(false);

  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState({ done: 0, total: 0 });
  const [uploadError, setUploadError] = useState('');
  const [lastUploaded, setLastUploaded] = useState(null);
  const [copiedCode, setCopiedCode] = useState('');

  const [myFiles, setMyFiles] = useState([]);
  const [permError, setPermError] = useState(false);
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (!isLoggedIn || !currentUid) {
      setMyFiles([]);
      setPermError(false);
      return undefined;
    }
    const unsub = subscribeMySharedFiles(
      currentUid,
      (list) => {
        setMyFiles(list);
        setPermError(false);
      },
      () => {
        setPermError(true);
      }
    );
    return () => unsub && unsub();
  }, [isLoggedIn, currentUid]);

  // Manage Blob URL lifecycle cleanly (or use direct R2 stream URL)
  useEffect(() => {
    if (!activeFile) {
      setActiveBlobUrl('');
      return undefined;
    }
    if (activeFile.storage === 'r2' && activeFile.streamUrl) {
      setActiveBlobUrl(activeFile.streamUrl);
      return undefined;
    }
    if (!activeFile.blob) {
      setActiveBlobUrl('');
      return undefined;
    }
    const url = URL.createObjectURL(activeFile.blob);
    setActiveBlobUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [activeFile]);

  const copyCode = (code) => {
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopiedCode(code);
    setTimeout(() => setCopiedCode((c) => (c === code ? '' : c)), 1600);
  };

  const handleLookup = async (e, overrideCode = null) => {
    if (e) e.preventDefault();
    const code = String(overrideCode !== null ? overrideCode : lookupCode).replace(/\D/g, '').slice(0, 4);
    if (overrideCode !== null) setLookupCode(code);
    if (code.length !== 4) {
      setLookupError('숫자 4자리 고유번호를 입력해 주세요. (예: 0427)');
      return;
    }
    setLookingUp(true);
    setLookupError('');
    try {
      const fileData = await fetchSharedFileByCode(code);
      setActiveFile(fileData);
      if (isPdfFile(fileData)) {
        setReaderOpen(true);
        setReaderFullscreen(false);
      } else {
        setReaderOpen(false);
      }
    } catch (err) {
      setActiveFile(null);
      setReaderOpen(false);
      setLookupError(err?.message || '파일을 불러오지 못했습니다.');
    } finally {
      setLookingUp(false);
    }
  };

  const handleUploadChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    setUploadError('');
    setLastUploaded(null);
    setUploadProgress({ done: 0, total: 1 });
    try {
      const res = await uploadSharedFile({
        uploaderUid: currentUid,
        uploaderHandle: currentHandle || '사용자',
        file,
        onProgress: (done, total) => setUploadProgress({ done, total }),
      });
      setLastUploaded(res);
      setLookupCode(res.code);
    } catch (err) {
      setUploadError(
        err?.message || '업로드에 실패했습니다. Firebase 규칙(sharedFiles)을 확인해 주세요.'
      );
    } finally {
      setUploading(false);
    }
  };

  const handleDownload = (fileObj, blobUrl) => {
    if (!fileObj) return;
    const href =
      fileObj.storage === 'r2' && fileObj.downloadUrl
        ? fileObj.downloadUrl
        : blobUrl || fileObj.dataUrl;
    if (!href) return;
    const a = document.createElement('a');
    a.href = href;
    a.download = fileObj.fileName || `file-${fileObj.code}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  if (!isLoggedIn) {
    return (
      <section className="card" style={{ padding: 28, textAlign: 'center', maxWidth: 620, margin: '0 auto' }}>
        <BookOpen size={32} style={{ color: 'var(--accent-text)', marginBottom: 10 }} />
        <h2 style={{ margin: '0 0 8px', fontSize: 17 }}>4자리 코드 파일 공유 & 전용 PDF 리더</h2>
        <p className="section-sub" style={{ marginBottom: 16 }}>
          파일을 올려 4자리 고유번호를 받거나, 번호를 입력해 PDF 리더로 열고 다운로드하려면 로그인해 주세요.
        </p>
        <button type="button" className="btn-primary" onClick={onOpenAuth}>
          <UserCheck size={15} />
          로그인 / 회원가입
        </button>
      </section>
    );
  }

  return (
    <div className="fileshare-wrap">
      {permError && (
        <div className="alert-box error" style={{ marginBottom: 14 }}>
          <AlertCircle size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} />
          파일 공유함을 사용하려면 Firebase 콘솔 → Firestore Database → 규칙(Rules)에 최신 `sharedFiles` 규칙을 게시해 주세요.
        </div>
      )}

      <div className="fileshare-grid">
        {/* Left: Lookup by 4-digit code */}
        <section className="card">
          <div className="card-header">
            <div className="card-title-group">
              <Search size={17} style={{ color: 'var(--accent-text)' }} />
              <span className="section-label">고유번호로 파일 열기</span>
            </div>
          </div>
          <p className="section-sub" style={{ marginTop: 0, marginBottom: 12 }}>
            전달받은 <strong>숫자 4자리 번호</strong>를 입력하면 전용 PDF 리더로 바로 열거나 다운로드할 수 있습니다.
          </p>

          <form onSubmit={handleLookup} className="code-lookup-form">
            <input
              type="text"
              inputMode="numeric"
              maxLength={4}
              className="text-input code-lookup-input tabular"
              value={lookupCode}
              onChange={(e) => setLookupCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="0000"
              aria-label="4자리 파일 고유번호"
            />
            <button
              type="submit"
              className="btn-primary"
              disabled={lookingUp || lookupCode.length !== 4}
              style={{ height: 46, padding: '0 20px' }}
            >
              <Search size={15} />
              {lookingUp ? '불러오는 중...' : '열기'}
            </button>
          </form>

          {lookupError && (
            <div className="alert-box error" style={{ marginTop: 12 }}>
              {lookupError}
            </div>
          )}

          {activeFile && (
            <div className="shared-result-card">
              <div className="shared-result-top">
                <span className="shared-code-badge tabular">#{activeFile.code}</span>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <strong className="shared-file-title">{activeFile.fileName}</strong>
                  <div className="section-sub" style={{ fontSize: 11.5 }}>
                    {formatBytes(activeFile.size)} · 올린이: {activeFile.uploaderHandle}
                  </div>
                </div>
              </div>

              {isImageFile(activeFile) && activeBlobUrl && (
                <div className="shared-image-preview">
                  <img src={activeBlobUrl} alt={activeFile.fileName} />
                </div>
              )}

              <div className="shared-result-actions">
                {isPdfFile(activeFile) && (
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => setReaderOpen(true)}
                  >
                    <BookOpen size={15} />
                    전용 PDF 리더로 열기
                  </button>
                )}
                {activeBlobUrl && (
                  <a
                    href={activeBlobUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-secondary"
                    style={{ textDecoration: 'none' }}
                  >
                    <ExternalLink size={14} />
                    새 창에서 열기
                  </a>
                )}
                <button
                  type="button"
                  className={isPdfFile(activeFile) ? 'btn-secondary' : 'btn-primary'}
                  onClick={() => handleDownload(activeFile, activeBlobUrl)}
                >
                  <Download size={15} />
                  다운로드
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Right: Upload & get random unique 4-digit code */}
        <section className="card">
          <div className="card-header">
            <div className="card-title-group">
              <FileUp size={17} style={{ color: 'var(--accent-text)' }} />
              <span className="section-label">파일 업로드 (고유번호 발급)</span>
            </div>
          </div>
          <p className="section-sub" style={{ marginTop: 0, marginBottom: 12 }}>
            PDF·이미지·문서를 올리면 <strong>중복 없는 랜덤 4자리 번호</strong>가 자동으로 발급됩니다. ({isR2Configured() ? '최대 100MB · Cloudflare R2' : '기본 5MB · R2 연결 시 최대 100MB'})
          </p>

          <input
            ref={fileInputRef}
            type="file"
            style={{ display: 'none' }}
            onChange={handleUploadChange}
          />
          <button
            type="button"
            className="upload-dropzone"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
          >
            <FileUp size={26} style={{ color: 'var(--accent-text)' }} />
            <strong>
              {uploading
                ? `업로드 중... (${uploadProgress.done}/${uploadProgress.total})`
                : '여기를 눌러 파일 선택'}
            </strong>
            <span className="section-sub" style={{ fontSize: 12 }}>
              {isR2Configured()
                ? 'PDF · 사진 · 한글/워드/텍스트 등 (최대 100MB · Cloudflare R2)'
                : 'PDF · 사진 · 한글/워드/텍스트 등 (최대 5MB · R2 연결 대기 중)'}
            </span>
          </button>

          {uploading && uploadProgress.total > 0 && (
            <div className="progress-track" style={{ marginTop: 10 }}>
              <div
                className="progress-fill"
                style={{
                  width: `${Math.round((uploadProgress.done / uploadProgress.total) * 100)}%`,
                }}
              />
            </div>
          )}

          {uploadError && (
            <div className="alert-box error" style={{ marginTop: 12 }}>
              {uploadError}
            </div>
          )}

          {lastUploaded && (
            <div className="issued-code-box">
              <span className="section-sub" style={{ fontWeight: 700 }}>
                발급된 고유번호 (중복 없음!)
              </span>
              <div className="issued-code-value tabular">{lastUploaded.code}</div>
              <span className="section-sub" style={{ fontSize: 12 }}>
                {lastUploaded.fileName} ({formatBytes(lastUploaded.size)})
              </span>
              <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => copyCode(lastUploaded.code)}
                >
                  {copiedCode === lastUploaded.code ? <Check size={14} /> : <Copy size={14} />}
                  {copiedCode === lastUploaded.code ? '복사 완료!' : '고유번호 복사'}
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => handleLookup(null, lastUploaded.code)}
                >
                  <BookOpen size={14} />
                  바로 열어보기
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* My Uploaded Files */}
      <section className="card" style={{ marginTop: 16 }}>
        <div className="card-header">
          <span className="section-label">내가 올린 파일 ({myFiles.length}개)</span>
        </div>
        {myFiles.length === 0 ? (
          <div className="empty-hint">아직 업로드한 파일이 없습니다.</div>
        ) : (
          <div className="ranking-list">
            {myFiles.map((f) => (
              <div key={f.code} className="mega-lecture-row">
                <span className="shared-code-badge tabular">#{f.code}</span>
                <div className="mega-lecture-main">
                  <div className="mega-lecture-title-line">
                    <strong style={{ fontSize: 13.5, wordBreak: 'break-word' }}>{f.fileName}</strong>
                  </div>
                  <div className="mega-lec-meta">
                    <span>{formatBytes(f.size)}</span>
                    <span>·</span>
                    <span>
                      {f.createdAt ? new Date(f.createdAt).toLocaleString('ko-KR') : ''}
                    </span>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className="tool-pill"
                    onClick={() => copyCode(f.code)}
                  >
                    {copiedCode === f.code ? <Check size={12} /> : <Copy size={12} />}
                    복사
                  </button>
                  <button
                    type="button"
                    className="tool-pill active"
                    onClick={() => handleLookup(null, f.code)}
                  >
                    <BookOpen size={12} />
                    열기
                  </button>
                  {(f.uploaderUid === currentUid || isAdmin) && (
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={async () => {
                        if (!window.confirm(`[#${f.code}] ${f.fileName} 파일을 삭제할까요?`)) return;
                        try {
                          await deleteSharedFile(f.code);
                          if (activeFile?.code === f.code) {
                            setActiveFile(null);
                            setReaderOpen(false);
                          }
                        } catch (err) {
                          setUploadError(err?.message || '삭제 중 오류가 발생했습니다.');
                        }
                      }}
                      title="파일 삭제"
                    >
                      <Trash2 size={13} style={{ color: 'var(--danger)' }} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Dedicated In-App PDF Reader Modal */}
      {readerOpen && activeFile && isPdfFile(activeFile) && activeBlobUrl && (
        <div
          className="modal-backdrop pdf-reader-backdrop"
          onClick={() => setReaderOpen(false)}
        >
          <div
            className={`pdf-reader-shell ${readerFullscreen ? 'fullscreen' : ''}`}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="전용 PDF 리더"
          >
            <div className="pdf-reader-toolbar">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
                <span className="shared-code-badge tabular">#{activeFile.code}</span>
                <FileText size={16} style={{ color: 'var(--accent-text)', flexShrink: 0 }} />
                <strong className="pdf-reader-title">{activeFile.fileName}</strong>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                <button
                  type="button"
                  className="tool-pill"
                  onClick={() => setReaderFullscreen((v) => !v)}
                  title={readerFullscreen ? '기본 크기로' : '전체화면'}
                >
                  {readerFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                  <span className="hide-mobile">{readerFullscreen ? '축소' : '전체화면'}</span>
                </button>
                <a
                  href={activeBlobUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="tool-pill"
                  style={{ textDecoration: 'none' }}
                  title="새 창에서 크게 보기"
                >
                  <ExternalLink size={13} />
                  <span className="hide-mobile">새 창</span>
                </a>
                <button
                  type="button"
                  className="tool-pill active"
                  onClick={() => handleDownload(activeFile, activeBlobUrl)}
                >
                  <Download size={13} />
                  다운로드
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setReaderOpen(false)}
                  aria-label="PDF 리더 닫기"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <iframe
              src={activeBlobUrl}
              title={activeFile.fileName}
              className="pdf-reader-frame"
            />

            <div className="pdf-reader-footer">
              모바일(아이폰·아이패드 등)에서 페이지가 스크롤되지 않으면 위 <strong>새 창</strong> 또는 <strong>다운로드</strong> 버튼을 눌러주세요.
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
