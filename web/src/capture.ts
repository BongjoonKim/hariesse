import { api } from './app';
import type { AddTarget, ExtractPayload } from '../../src/lib/web-types';

/**
 * 캡처(이미지)에서 등록할 영어 뽑기. 보내기 전에 기기에서 줄여 JPEG로 바꾼다 —
 * 휴대폰 캡처 원본은 몇 MB라 그대로는 요청 상한에 걸리고, 글자를 읽는 데는 이 크기면 충분하다.
 */

/** 긴 변 최대 픽셀 (세로로 긴 휴대폰 캡처도 글자가 읽히게) */
const MAX_EDGE = 2000;

async function toJpegBase64(file: Blob): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas');
    // 투명한 PNG가 검게 바뀌지 않게
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85).split(',')[1] ?? '';
  } catch {
    throw new Error('이 이미지는 열 수 없어요');
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function extractFromImage(file: Blob, target: AddTarget): Promise<ExtractPayload> {
  const image = await toJpegBase64(file);
  return api<ExtractPayload>('/extract', { image, mediaType: 'image/jpeg', target });
}

/** 붙여넣기·끌어다 놓기에서 첫 이미지 파일 */
export function imageFrom(data: DataTransfer | null): File | undefined {
  return [...(data?.files ?? [])].find((f) => f.type.startsWith('image/'));
}
