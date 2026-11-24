/**
 * Bytes de uma captura → Blob URL para `<img>` (W10c).
 *
 * A imagem é lida do disco pelo host e exibida com `object-fit`; nada de canvas nem de leitura de
 * pixels (`check-render-contracts` proíbe `getImageData` no caminho do render). A resolução sai do
 * cabeçalho IHDR dos mesmos bytes, sem decodificar a imagem.
 */

import { useEffect, useState } from 'react';
import { extensaoDaCaptura, lerIhdrPng, type MedidaCaptura } from './capturas.ts';
import type { GaleriaHost } from './host.ts';

export interface ImagemCaptura {
  /** Blob URL pronta para o `<img>` (`null` enquanto carrega ou para EXR/sem suporte). */
  url: string | null;
  /** Resolução do IHDR (só PNG). */
  medida: MedidaCaptura | null;
  carregando: boolean;
  falhou: boolean;
}

const VAZIA: ImagemCaptura = { url: null, medida: null, carregando: false, falhou: false };

function tipoMime(nome: string): string {
  return extensaoDaCaptura(nome) === 'exr' ? 'image/x-exr' : 'image/png';
}

/**
 * Carrega a captura quando `ativa`; revoga a URL ao desmontar/trocar de captura.
 * EXR é HDR linear e não abre em `<img>`: fica sem URL e a galeria avisa.
 */
export function useImagemCaptura(host: GaleriaHost, nome: string, ativa: boolean): ImagemCaptura {
  const [imagem, setImagem] = useState<ImagemCaptura>(VAZIA);

  useEffect(() => {
    if (!ativa || !nome) {
      setImagem(VAZIA);
      return;
    }
    if (extensaoDaCaptura(nome) !== 'png') {
      setImagem(VAZIA);
      return;
    }
    let vivo = true;
    let url: string | null = null;
    setImagem({ url: null, medida: null, carregando: true, falhou: false });
    host
      .ler(nome)
      .then((bytes) => {
        if (!vivo) return;
        const medida = lerIhdrPng(bytes);
        if (typeof URL.createObjectURL !== 'function') {
          setImagem({ url: null, medida, carregando: false, falhou: false });
          return;
        }
        url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: tipoMime(nome) }));
        setImagem({ url, medida, carregando: false, falhou: false });
      })
      .catch(() => {
        if (vivo) setImagem({ url: null, medida: null, carregando: false, falhou: true });
      });
    return () => {
      vivo = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [host, nome, ativa]);

  return imagem;
}
