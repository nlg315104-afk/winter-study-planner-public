const MAX_RAW_FILE_BYTES = 500 * 1024; // 500KB (base64 encoded ~667KB, safely under Firestore 1MB limit)
const MAX_DATA_URL_LENGTH = 700000;

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('파일을 읽지 못했습니다.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('이미지를 불러오지 못했습니다.'));
    img.src = url;
  });
}

async function compressImageToDataUrl(file) {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objectUrl);
    const steps = [
      { maxDim: 1024, quality: 0.78 },
      { maxDim: 800, quality: 0.68 },
      { maxDim: 600, quality: 0.56 },
      { maxDim: 420, quality: 0.48 },
    ];

    for (const step of steps) {
      const ratio = Math.min(1, step.maxDim / Math.max(img.width, img.height, 1));
      const width = Math.max(1, Math.round(img.width * ratio));
      const height = Math.max(1, Math.round(img.height * ratio));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);

      const jpegUrl = canvas.toDataURL('image/jpeg', step.quality);
      if (jpegUrl.length <= MAX_DATA_URL_LENGTH) {
        return { dataUrl: jpegUrl, mimeType: 'image/jpeg' };
      }
    }

    throw new Error('이미지 용량이 너무 큽니다. 더 작은 이미지를 선택해 주세요.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function prepareDmAttachment(file) {
  if (!file) return null;
  const name = String(file.name || '첨부파일').slice(0, 120);
  const rawType = String(file.type || 'application/octet-stream');

  if (rawType.startsWith('image/')) {
    // Allow GIF/SVG if small enough, otherwise compress to JPEG
    if ((rawType === 'image/gif' || rawType === 'image/svg+xml') && file.size <= MAX_RAW_FILE_BYTES) {
      const dataUrl = await readAsDataUrl(file);
      if (dataUrl.length <= MAX_DATA_URL_LENGTH) {
        return {
          name,
          mimeType: rawType,
          size: file.size,
          kind: 'image',
          dataUrl,
        };
      }
    }
    const { dataUrl, mimeType } = await compressImageToDataUrl(file);
    const approxBytes = Math.round((dataUrl.length * 3) / 4);
    return {
      name,
      mimeType,
      size: approxBytes,
      kind: 'image',
      dataUrl,
    };
  }

  if (file.size > MAX_RAW_FILE_BYTES) {
    throw new Error(
      `무료 서버에서는 일반 파일은 500KB 이하만 전송할 수 있습니다. (현재 ${formatBytes(file.size)} · 이미지는 자동 압축됩니다)`
    );
  }

  const dataUrl = await readAsDataUrl(file);
  if (dataUrl.length > MAX_DATA_URL_LENGTH) {
    throw new Error('파일 크기가 전송 한도를 초과했습니다. 500KB 이하 파일만 보내주세요.');
  }

  return {
    name,
    mimeType: rawType,
    size: file.size,
    kind: 'file',
    dataUrl,
  };
}

export function isImageAttachment(attachment) {
  if (!attachment || !attachment.dataUrl) return false;
  return attachment.kind === 'image' || String(attachment.mimeType || '').startsWith('image/');
}
