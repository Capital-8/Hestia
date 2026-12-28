/**
 * Validação e conversão de imagens enviadas pela pessoa (arquivo, colar ou arrastar).
 * Sempre converte para PNG dentro de `CHAT_LIMITS.maxImageBase64` e valida assinatura mágica.
 * A imagem fica SÓ na conversa (nunca entra no projeto, IFC ou repositório).
 */

import {
  CHAT_LIMITS,
  MAX_IMAGEM_EXTERNA_BYTES,
  validarAssinaturaImagem,
  type ChatImage,
} from '@hestia/action-api';

export type ResultadoAnexo =
  | { readonly ok: true; readonly image: ChatImage }
  | { readonly ok: false; readonly motivo: string };

const MAX_LADO_ANEXO = 1280;

function bytesParaBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
  let bin = '';
  const passo = 0x8000;
  for (let i = 0; i < bytes.length; i += passo) {
    bin += String.fromCharCode(...bytes.subarray(i, i + passo));
  }
  return btoa(bin);
}

function redimensionarParaPng(blob: Blob): Promise<{ base64: string; width: number; height: number } | null> {
  if (typeof document === 'undefined' || typeof createImageBitmap === 'undefined') return Promise.resolve(null);
  return createImageBitmap(blob).then((bitmap) => {
    const escala = Math.min(1, MAX_LADO_ANEXO / Math.max(bitmap.width, bitmap.height, 1));
    let w = Math.max(1, Math.round(bitmap.width * escala));
    let h = Math.max(1, Math.round(bitmap.height * escala));
    for (let tentativa = 0; tentativa < 4; tentativa++) {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(bitmap, 0, 0, w, h);
      const dataUrl = canvas.toDataURL('image/png');
      const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
      if (base64.length <= CHAT_LIMITS.maxImageBase64) {
        bitmap.close?.();
        return { base64, width: w, height: h };
      }
      w = Math.max(64, Math.round(w * 0.72));
      h = Math.max(64, Math.round(h * 0.72));
    }
    bitmap.close?.();
    return null;
  }).catch(() => null);
}

/** Valida tipo real (assinatura mágica), tamanho e converte um `File`/`Blob` em `ChatImage` PNG. */
export async function arquivoParaChatImage(arquivo: Blob, legenda?: string): Promise<ResultadoAnexo> {
  if (arquivo.size <= 0) return { ok: false, motivo: 'arquivo de imagem vazio' };
  if (arquivo.size > MAX_IMAGEM_EXTERNA_BYTES) {
    return { ok: false, motivo: `imagem acima do limite de ${Math.round(MAX_IMAGEM_EXTERNA_BYTES / 1_000_000)} MB` };
  }
  const bytes = new Uint8Array(await arquivo.arrayBuffer());
  const validada = validarAssinaturaImagem(bytes, arquivo.type || undefined, MAX_IMAGEM_EXTERNA_BYTES);
  if (!validada.ok) return validada;

  const nome = typeof File !== 'undefined' && arquivo instanceof File ? arquivo.name : '';
  const caption = (legenda ?? nome).trim().slice(0, 140) || undefined;

  if (validada.mime === 'image/png') {
    const direto = bytesParaBase64(bytes);
    if (direto.length <= CHAT_LIMITS.maxImageBase64) {
      return {
        ok: true,
        image: {
          mime: 'image/png',
          base64: direto,
          ...(caption ? { caption } : {}),
        },
      };
    }
  }

  const convertido = await redimensionarParaPng(arquivo);
  if (!convertido) {
    return {
      ok: false,
      motivo: validada.mime === 'image/png' ? 'imagem PNG acima do limite do chat' : 'não foi possível converter a imagem para PNG',
    };
  }
  return {
    ok: true,
    image: {
      mime: 'image/png',
      base64: convertido.base64,
      width: convertido.width,
      height: convertido.height,
      ...(caption ? { caption } : {}),
    },
  };
}

/** Extrai arquivos de imagem de um `DataTransfer` (colar ou arrastar e soltar). */
export function imagensDoDataTransfer(dt: DataTransfer | null | undefined): File[] {
  if (!dt) return [];
  const arquivos: File[] = [];
  if (dt.files && dt.files.length > 0) {
    for (const f of Array.from(dt.files)) {
      if (f.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(f.name)) arquivos.push(f);
    }
    if (arquivos.length > 0) return arquivos;
  }
  if (dt.items && dt.items.length > 0) {
    for (const item of Array.from(dt.items)) {
      if (item.kind !== 'file') continue;
      const f = item.getAsFile();
      if (f && (f.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(f.name))) arquivos.push(f);
    }
  }
  return arquivos;
}
