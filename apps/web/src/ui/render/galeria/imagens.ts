/**
 * Bytes de uma captura → Blob URL para `<img>` (W10c).
 *
 * A imagem é lida do disco pelo host e exibida com `object-fit`; nada de canvas nem de leitura de
 * pixels (`check-render-contracts` proíbe `getImageData` no caminho do render). A resolução sai do
 * cabeçalho IHDR dos mesmos bytes, sem decodificar a imagem.
 */

import { useEffect, useState } from 'react';
import { extensaoDaCaptura, lerIhdrPng, medidaDaCaptura, type Captura, type MedidaCaptura } from './capturas.ts';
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
const MAX_MINIATURAS_CACHE = 180;
const CONCORRENCIA_MINIATURAS = 4;

interface EntradaMiniaturaCache {
  url: string;
  medida: MedidaCaptura | null;
}

const cacheMiniaturas = new Map<string, EntradaMiniaturaCache>();
let emVoo = 0;
const filaMiniaturas: Array<() => void> = [];

function chaveMiniatura(captura: Captura): string {
  return `${captura.nome}:${captura.modificadoEpochMs}:${captura.tamanhoBytes}`;
}

function registrarNoCacheLru(chave: string, entrada: EntradaMiniaturaCache): void {
  if (cacheMiniaturas.has(chave)) {
    const antiga = cacheMiniaturas.get(chave);
    cacheMiniaturas.delete(chave);
    if (antiga && antiga.url !== entrada.url && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(antiga.url);
    }
  }
  cacheMiniaturas.set(chave, entrada);
  while (cacheMiniaturas.size > MAX_MINIATURAS_CACHE) {
    const maisAntiga = cacheMiniaturas.keys().next().value;
    if (maisAntiga === undefined) break;
    const removida = cacheMiniaturas.get(maisAntiga);
    cacheMiniaturas.delete(maisAntiga);
    if (removida && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(removida.url);
    }
  }
}

/** Limpa o cache LRU de miniaturas da galeria (isolamento entre testes ou recargas). */
export function limparCacheMiniaturasGaleria(): void {
  for (const entrada of cacheMiniaturas.values()) {
    if (typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(entrada.url);
    }
  }
  cacheMiniaturas.clear();
}

function enfileirarLeitura<T>(tarefa: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const executar = (): void => {
      emVoo += 1;
      tarefa()
        .then(resolve, reject)
        .finally(() => {
          emVoo = Math.max(0, emVoo - 1);
          const proxima = filaMiniaturas.shift();
          proxima?.();
        });
    };
    if (emVoo < CONCORRENCIA_MINIATURAS) executar();
    else filaMiniaturas.push(executar);
  });
}

/** Decodifica `<img>` fora da thread principal antes de exibir na UI quando o navegador suportar `decode()`. */
export async function decodificarImagemForaDaThreadPrincipal(url: string): Promise<void> {
  if (typeof Image === 'undefined') return;
  await new Promise<void>((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    if (typeof img.decode === 'function') {
      img.decode().then(resolve, resolve);
      return;
    }
    resolve();
  });
}

function tipoMime(nome: string): string {
  return extensaoDaCaptura(nome) === 'exr' ? 'image/x-exr' : 'image/png';
}

/**
 * Carrega apenas a miniatura ≤ 256 px da captura quando visível, com fila limitada a 4 leituras
 * e cache LRU em memória — nunca baixa o PNG cheio enquanto `host.lerMiniatura` existir.
 */
export function useMiniaturaCaptura(host: GaleriaHost, captura: Captura, ativa: boolean): ImagemCaptura {
  const medidaLista = medidaDaCaptura(captura);
  const chave = chaveMiniatura(captura);
  const emCache = ativa ? cacheMiniaturas.get(chave) ?? null : null;
  const [imagem, setImagem] = useState<ImagemCaptura>(() =>
    emCache
      ? { url: emCache.url, medida: medidaLista ?? emCache.medida, carregando: false, falhou: false }
      : { url: null, medida: medidaLista, carregando: false, falhou: false },
  );

  useEffect(() => {
    if (!ativa || !captura.nome) {
      setImagem({ url: null, medida: medidaLista, carregando: false, falhou: false });
      return;
    }
    if (extensaoDaCaptura(captura.nome) !== 'png') {
      setImagem({ url: null, medida: medidaLista, carregando: false, falhou: false });
      return;
    }
    const existente = cacheMiniaturas.get(chave);
    if (existente) {
      cacheMiniaturas.delete(chave);
      cacheMiniaturas.set(chave, existente);
      setImagem({ url: existente.url, medida: medidaLista ?? existente.medida, carregando: false, falhou: false });
      return;
    }

    let vivo = true;
    setImagem({ url: null, medida: medidaLista, carregando: true, falhou: false });
    const lerBytes = host.lerMiniatura
      ? () => host.lerMiniatura!(captura.nome)
      : () => host.ler(captura.nome);

    enfileirarLeitura(lerBytes)
      .then(async (bytes) => {
        if (!vivo) return;
        const medida = medidaLista ?? (host.lerMiniatura ? null : lerIhdrPng(bytes));
        if (typeof URL.createObjectURL !== 'function') {
          setImagem({ url: null, medida, carregando: false, falhou: false });
          return;
        }
        const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: tipoMime(captura.nome) }));
        await decodificarImagemForaDaThreadPrincipal(url);
        if (!vivo) {
          URL.revokeObjectURL(url);
          return;
        }
        registrarNoCacheLru(chave, { url, medida });
        setImagem({ url, medida, carregando: false, falhou: false });
      })
      .catch(() => {
        if (vivo) setImagem({ url: null, medida: medidaLista, carregando: false, falhou: true });
      });

    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [host, captura.nome, chave, ativa]);

  return imagem;
}

/**
 * Carrega a captura em resolução cheia quando `ativa` (uso exclusivo do visualizador/comparador);
 * revoga a URL ao desmontar/trocar de captura e decodifica fora da thread principal antes de exibir.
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
      .then(async (bytes) => {
        if (!vivo) return;
        const medida = lerIhdrPng(bytes);
        if (typeof URL.createObjectURL !== 'function') {
          setImagem({ url: null, medida, carregando: false, falhou: false });
          return;
        }
        url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: tipoMime(nome) }));
        await decodificarImagemForaDaThreadPrincipal(url);
        if (!vivo) {
          if (url) URL.revokeObjectURL(url);
          url = null;
          return;
        }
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
