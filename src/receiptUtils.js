import jsQR from 'jsqr';

const DEFAULT_IMGBB_KEY = 'dfaaccd4f4dc51598276e4d7b398257b';

export function getImgbbApiKey() {
  return (
    import.meta.env.VITE_IMGBB_API_KEY ||
    localStorage.getItem('imgbb_api_key') ||
    DEFAULT_IMGBB_KEY
  );
}

export async function uploadReceiptToImgBB(file, apiKey) {
  const key = (apiKey || getImgbbApiKey()).trim();
  if (!key) {
    throw new Error('ImgBB API ачкычы табылган жок.');
  }

  if (file.size > 12 * 1024 * 1024) {
    throw new Error('Сүрөттүн көлөмү 12 МБ ашпашы керек.');
  }

  const formData = new FormData();
  formData.append('image', file);

  const response = await fetch(`https://api.imgbb.com/1/upload?key=${encodeURIComponent(key)}`, {
    method: 'POST',
    body: formData,
  });

  const data = await response.json();
  if (!response.ok || !data?.success) {
    throw new Error(data?.error?.message || 'Чекти ImgBB серверине жүктөөдө ката чыкты.');
  }

  return {
    url: data.data.url,
    displayUrl: data.data.display_url,
    deleteUrl: data.data.delete_url,
  };
}

export function decodeQrFromCanvas(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const code = jsQR(imageData.data, imageData.width, imageData.height, {
    inversionAttempts: 'attemptBoth',
  });
  return code ? code.data : null;
}

export async function scanQrFromFile(file) {
  if ('BarcodeDetector' in window) {
    try {
      const bitmap = await createImageBitmap(file);
      const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      const codes = await detector.detect(bitmap);
      if (codes && codes.length > 0 && codes[0].rawValue) {
        return codes[0].rawValue;
      }
    } catch {
      // fallback to jsQR multi-scale
    }
  }

  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scales = [1, 0.75, 0.5];
        const maxSide = 1600;

        for (const factor of scales) {
          const baseScale = Math.min(1, maxSide / Math.max(img.width, img.height));
          const scale = baseScale * factor;
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) continue;
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const found = decodeQrFromCanvas(canvas);
          if (found) {
            resolve(found);
            return;
          }
        }
        resolve(null);
      };
      img.onerror = () => resolve(null);
      img.src = reader.result;
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

export function parseQrReceiptInfo(rawText) {
  const text = (rawText || '').trim();
  if (!text) {
    return { url: '', raw: '', suggestedTotal: null, suggestedStore: '' };
  }

  const isUrl = /^https?:\/\//i.test(text);
  let url = isUrl ? text : '';
  let suggestedTotal = null;
  let suggestedStore = '';

  if (isUrl) {
    try {
      const parsed = new URL(text);
      suggestedStore = parsed.hostname.replace(/^www\./i, '');
      const sumParam =
        parsed.searchParams.get('s') ||
        parsed.searchParams.get('sum') ||
        parsed.searchParams.get('total') ||
        parsed.searchParams.get('amount');
      if (sumParam) {
        const num = parseFloat(sumParam.replace(',', '.'));
        if (Number.isFinite(num)) suggestedTotal = num;
      }
    } catch {
      // ignore URL parse error
    }
  }

  if (suggestedTotal === null) {
    const amountMatch = text.match(/(?:sum|total|amount|s|итого)[=:\s]+([0-9]+(?:[.,][0-9]{1,2})?)/i);
    if (amountMatch) {
      const num = parseFloat(amountMatch[1].replace(',', '.'));
      if (Number.isFinite(num)) suggestedTotal = num;
    }
  }

  return { url, raw: text, suggestedTotal, suggestedStore };
}

export function buildQrImageUrl(text) {
  if (!text) return '';
  return `https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=10&data=${encodeURIComponent(text)}`;
}

export function formatMoney(value) {
  const num = Number(value) || 0;
  return `${num.toLocaleString('ru-RU', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} сом`;
}
