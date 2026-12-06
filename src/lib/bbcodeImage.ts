import { FIELD_LIMITS } from '../types';

export type ImageInputSourceType = 'bbcode' | 'url' | 'preset' | 'empty' | 'invalid';

export interface ParsedPropertyImage {
  url: string;
  sourceType: ImageInputSourceType;
  error?: string;
}

const IMG_BBCODE_REGEX =
  /\[img(?:\s+[^\]]*|=[^\]]*)?\]\s*([^\[\s"'<>]+)\s*\[\/img\]/i;

function isAllowedImageUrl(candidate: string): { valid: boolean; reason?: string } {
  const lower = candidate.toLowerCase();
  if (lower.startsWith('data:') || lower.startsWith('blob:') || lower.startsWith('javascript:')) {
    return {
      valid: false,
      reason:
        'Format Base64/Data URI tidak diizinkan agar penyimpanan Firebase tidak penuh. Gunakan BBCode [img]https://...[/img] dari host gambar eksternal.',
    };
  }

  if (candidate.startsWith('/src/assets/')) {
    return candidate.length <= FIELD_LIMITS.IMAGE_URL_MAX
      ? { valid: true }
      : { valid: false, reason: `Panjang tautan gambar maksimal ${FIELD_LIMITS.IMAGE_URL_MAX} karakter.` };
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return {
        valid: false,
        reason: 'Gunakan tautan gambar dengan protokol https:// atau http:// di dalam tag [img]...[/img].',
      };
    }
    if (candidate.length > FIELD_LIMITS.IMAGE_URL_MAX) {
      return {
        valid: false,
        reason: `URL gambar di dalam BBCode terlalu panjang (maksimal ${FIELD_LIMITS.IMAGE_URL_MAX} karakter).`,
      };
    }
    return { valid: true };
  } catch {
    return {
      valid: false,
      reason: 'Format URL gambar tidak valid. Contoh BBCode: [img]https://i.imgur.com/foto-rumah.jpg[/img]',
    };
  }
}

export function parsePropertyImageInput(raw: string): ParsedPropertyImage {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      url: '',
      sourceType: 'empty',
      error: 'Masukkan kode BBCode [img]https://...[/img] atau URL foto eksternal.',
    };
  }

  if (trimmed.toLowerCase().includes('data:image/') || trimmed.toLowerCase().startsWith('data:')) {
    return {
      url: '',
      sourceType: 'invalid',
      error:
        'Format Base64/Data URI tidak diizinkan agar tidak memenuhi penyimpanan Firebase. Gunakan BBCode [img]https://...[/img].',
    };
  }

  const bbMatch = trimmed.match(IMG_BBCODE_REGEX);
  if (bbMatch && bbMatch[1]) {
    const extracted = bbMatch[1].trim();
    const check = isAllowedImageUrl(extracted);
    if (!check.valid) {
      return {
        url: '',
        sourceType: 'invalid',
        error: check.reason,
      };
    }
    return {
      url: extracted,
      sourceType: 'bbcode',
    };
  }

  if (/\[\/?img/i.test(trimmed) || /\[url/i.test(trimmed)) {
    return {
      url: '',
      sourceType: 'invalid',
      error:
        'Tag BBCode belum lengkap atau tidak valid. Pastikan terdapat [img]https://...[/img] di dalamnya.',
    };
  }

  const directCheck = isAllowedImageUrl(trimmed);
  if (!directCheck.valid) {
    return {
      url: '',
      sourceType: 'invalid',
      error: directCheck.reason,
    };
  }

  return {
    url: trimmed,
    sourceType: trimmed.startsWith('/src/assets/') ? 'preset' : 'url',
  };
}

export function formatAsBBCode(urlOrInput: string): string {
  const parsed = parsePropertyImageInput(urlOrInput);
  if (parsed.url) {
    return `[img]${parsed.url}[/img]`;
  }
  return urlOrInput.trim();
}
