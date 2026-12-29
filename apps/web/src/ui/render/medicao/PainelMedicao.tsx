/**
 * Linha de medição no alto da prévia: quadros por segundo, atraso atual e pior dos últimos
 * segundos. Não captura cliques e não entra em captura nem imagem salva (é só interface).
 * Escreve direto no elemento 4×/s: o React não redesenha por quadro.
 */
import { useEffect, useRef, type CSSProperties, type ReactElement, type RefObject } from 'react';
import type { SceneCamera } from '@hestia/plugin-api';
import { useRenderView } from '../../../editor/renderView.ts';
import { medidorDaPrevia, useMedicao } from '../../../render/medicao/estado.ts';
import { useTextosMedicao, type TextosMedicao } from '../../../render/medicao/textos.ts';
import { previewQualityOptions } from '../panel/QualitySection.tsx';

const ESTILO: CSSProperties = {
  position: 'absolute',
  top: 12,
  left: '50%',
  transform: 'translateX(-50%)',
  padding: '4px 10px',
  border: '1px solid rgb(255 255 255 / 22%)',
  borderRadius: 'var(--r)',
  background: 'rgb(16 20 26 / 86%)',
  color: '#f4f7fa',
  font: '11px var(--font-mono)',
  whiteSpace: 'nowrap',
  pointerEvents: 'none',
};

const ms = (v: number): string => (Number.isNaN(v) ? '—' : `${Math.round(v)} ms`);

export function linhaDoPainel(t: TextosMedicao, v: { qps: number; atual: number; pior: number }): string {
  return `${v.qps} ${t.painelQps} · ${t.painelAtraso} ${ms(v.atual)} · ${t.painelPior} ${ms(v.pior)}`;
}

export interface PainelMedicaoProps {
  canvas: RefObject<HTMLCanvasElement | null>;
  sessao: RefObject<{ cameraAtual(): SceneCamera; definirCamera(camera: SceneCamera): void }>;
}

export function PainelMedicao({ canvas, sessao }: PainelMedicaoProps): ReactElement | null {
  const t = useTextosMedicao();
  const ligado = useMedicao((s) => s.ligado);
  const linha = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    useMedicao.getState().definirPalco({
      canvas: () => canvas.current,
      camera: () => sessao.current!.cameraAtual(),
      definirCamera: (camera) => sessao.current!.definirCamera(camera),
      preset: () => {
        const atual = useRenderView.getState().panelSession.preview;
        return previewQualityOptions().find((o) => o.value === atual)?.label ?? atual;
      },
    });
    return () => useMedicao.getState().definirPalco(null);
  }, [canvas, sessao]);

  useEffect(() => {
    if (!ligado) return undefined;
    const pintar = (): void => {
      if (linha.current) linha.current.textContent = linhaDoPainel(t, medidorDaPrevia().aoVivo());
    };
    pintar();
    const id = setInterval(pintar, 250);
    return () => clearInterval(id);
  }, [ligado, t]);

  return ligado ? <div ref={linha} style={ESTILO} data-medicao="" data-sobre-render="" /> : null;
}
