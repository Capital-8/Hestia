import { useEffect, useState, type RefObject } from 'react';

/**
 * Largura (px) do elemento, acompanhada por ResizeObserver. Vale `0` até a primeira medição (e fora do navegador): quem
 * usa trata 0 como "ainda não sei" e fica no layout largo. A largura é a do próprio contêiner, não a da janela: o
 * mesmo diálogo cabe em tamanhos muito diferentes.
 */
export function useLargura(ref: RefObject<HTMLElement | null>): number {
  const [largura, setLargura] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ler = (): void => setLargura(Math.round(el.getBoundingClientRect().width));
    ler();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(ler);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return largura;
}
