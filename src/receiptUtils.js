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

export function scanQrFromFile(file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxSide = 1400;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));

        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imageData.data, imageData.width, imageData.height, {
          inversionAttempts: 'attemptBoth',
        });
        resolve(code ? code.data : null);
      };
      img.onerror = () => resolve(null);
      img.src = reader.result;
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

export function buildQrImageUrl(text) {
  if (!text) return '';
  return `https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=10&data=${encodeURIComponent(text)}`;
}

export function formatMoney(value) {
  const num = Number(value) || 0;
  return `${num.toLocaleString('ru-RU', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} сом`;
}
