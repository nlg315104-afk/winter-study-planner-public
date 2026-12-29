/**
 * 겨울방학 스터디 플래너 — Cloudflare R2 파일 저장소 Worker
 *
 * 사용법 (Cloudflare 대시보드에서 1번만 설정):
 * 1. R2 버킷 1개 생성 (예: winter-study-files)
 * 2. Workers & Pages → Worker 생성 → 이 파일 내용 전체 붙여넣고 배포(Deploy)
 * 3. Worker 설정(Settings) → Bindings → R2 Bucket 추가
 *    - Variable name: R2_BUCKET (정확히 이 이름으로!)
 *    - R2 bucket: 방금 만든 버킷 선택
 * 4. 배포된 Worker 주소(예: https://study-files.xxx.workers.dev)를 채팅에 보내주세요!
 *
 * ※ 개인용(personal)과 배포용(public) 경로가 자동으로 분리 저장됩니다.
 */

const ALLOWED_NAMESPACES = new Set(['personal', 'public']);
const CODE_RE = /^\d{4}$/;
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024; // 100MB

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-File-Name, X-File-Type',
  'Access-Control-Expose-Headers': 'Content-Length, Content-Type, Content-Disposition',
  'Access-Control-Max-Age': '86400',
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

function buildKey(ns, code) {
  return `${ns}/${code}`;
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    if (path === '/' || path === '/health') {
      return json({
        ok: true,
        service: 'winter-study-planner-r2',
        hasBucket: Boolean(env.R2_BUCKET),
      });
    }

    if (!env.R2_BUCKET) {
      return json(
        { error: 'R2_BUCKET 바인딩이 연결되지 않았습니다. Worker Settings → Bindings에서 R2_BUCKET을 추가해 주세요.' },
        500
      );
    }

    const rawNs = url.searchParams.get('ns') || 'public';
    const ns = ALLOWED_NAMESPACES.has(rawNs) ? rawNs : 'public';

    // Match /files/:code
    const match = path.match(/^\/files\/(\d{4})$/);
    if (!match) {
      return json({ error: '잘못된 경로입니다.' }, 404);
    }
    const code = match[1];
    if (!CODE_RE.test(code)) {
      return json({ error: '4자리 숫자 고유번호가 필요합니다.' }, 400);
    }

    const key = buildKey(ns, code);

    // Upload file
    if (request.method === 'PUT') {
      const contentLength = Number(request.headers.get('content-length') || 0);
      if (contentLength > MAX_UPLOAD_BYTES) {
        return json({ error: '파일 크기는 최대 100MB까지 업로드할 수 있습니다.' }, 413);
      }

      const rawName = request.headers.get('x-file-name') || `${code}.bin`;
      let fileName = rawName;
      try {
        fileName = decodeURIComponent(rawName);
      } catch {
        // keep rawName
      }
      const contentType =
        request.headers.get('x-file-type') ||
        request.headers.get('content-type') ||
        'application/octet-stream';

      await env.R2_BUCKET.put(key, request.body, {
        httpMetadata: {
          contentType,
        },
        customMetadata: {
          fileName: fileName.slice(0, 120),
          uploadedAt: String(Date.now()),
        },
      });

      return json({
        ok: true,
        key,
        code,
        ns,
        fileName,
        contentType,
      });
    }

    // Download / Stream for PDF Reader
    if (request.method === 'GET') {
      const obj = await env.R2_BUCKET.get(key);
      if (!obj) {
        return json({ error: '파일을 찾을 수 없습니다.' }, 404);
      }

      const isDownload = url.searchParams.get('download') === '1';
      const fileName =
        url.searchParams.get('name') ||
        obj.customMetadata?.fileName ||
        `file-${code}`;
      const encodedName = encodeURIComponent(fileName);
      const headers = new Headers(CORS_HEADERS);
      obj.writeHttpMetadata(headers);
      if (!headers.get('Content-Type')) {
        headers.set('Content-Type', 'application/octet-stream');
      }
      headers.set('Cache-Control', 'public, max-age=3600');
      headers.set(
        'Content-Disposition',
        `${isDownload ? 'attachment' : 'inline'}; filename*=UTF-8''${encodedName}`
      );

      return new Response(obj.body, { status: 200, headers });
    }

    // Delete file
    if (request.method === 'DELETE') {
      await env.R2_BUCKET.delete(key);
      return json({ ok: true, deleted: key });
    }

    return json({ error: '허용되지 않은 요청 방식입니다.' }, 405);
  },
};
