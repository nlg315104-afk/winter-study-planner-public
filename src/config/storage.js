/**
 * Cloudflare R2 Worker 연결 설정
 * - Worker 배포 후 받은 주소(예: https://study-files.yourname.workers.dev)를
 *   R2_WORKER_URL에 입력하면 최대 100MB 대용량 파일이 Cloudflare R2로 직접 업로드됩니다.
 * - 비어 있으면 기존 무료 Firestore(최대 5MB) 모드로 자동 동작합니다.
 */
export const R2_WORKER_URL = 'https://study-files.nlg315104.workers.dev';
export const R2_NAMESPACE = 'public'; // 개인용 저장소는 'personal'로 분리됨
export const R2_MAX_BYTES = 100 * 1024 * 1024; // 100MB

export function isR2Configured() {
  return Boolean(R2_WORKER_URL && R2_WORKER_URL.trim().startsWith('http'));
}

export function getR2FileUrl(code, { download = false, fileName = '', ns = R2_NAMESPACE } = {}) {
  if (!isR2Configured()) return '';
  const base = R2_WORKER_URL.trim().replace(/\/+$/, '');
  const params = new URLSearchParams({ ns });
  if (download) params.set('download', '1');
  if (fileName) params.set('name', fileName);
  return `${base}/files/${code}?${params.toString()}`;
}
