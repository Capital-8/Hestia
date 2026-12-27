/**
 * Opção (desligada por padrão, guardada neste computador), roteiro e resultado. A sonda só é
 * instalada com a opção ligada ou durante o roteiro.
 */
import { create } from 'zustand';
import type { SceneCamera } from '@hestia/plugin-api';
import { MedidorAtraso } from './medidor.ts';
import { resumirFase, textoDoResumo } from './resumo.ts';
import { alvoNoCanvas, FASE_MS, Roteiro } from './roteiro.ts';
import { sonda } from './sonda.ts';
import type { TextosMedicao } from './textos.ts';

export const CHAVE_MEDICAO = 'hestia.medicaoAtraso';

/** O que o palco entrega para o roteiro dirigir. */
export interface PalcoMedido {
  canvas(): HTMLCanvasElement | null;
  camera(): SceneCamera;
  definirCamera(camera: SceneCamera): void;
  preset(): string;
}

export type SituacaoRoteiro = 'parado' | 'rodando' | 'pronto' | 'interrompido' | 'sem-previa' | 'sem-dados';

interface EstadoMedicao {
  ligado: boolean;
  situacao: SituacaoRoteiro;
  resultado: string | null;
  palco: PalcoMedido | null;
  definirLigado(ligado: boolean): void;
  definirPalco(palco: PalcoMedido | null): void;
  iniciarRoteiro(textos: TextosMedicao): void;
  pararRoteiro(): void;
}

let medidor: MedidorAtraso | null = null;
let roteiro: Roteiro | null = null;

export const medidorDaPrevia = (): MedidorAtraso => (medidor ??= new MedidorAtraso());

function instalar(ligado: boolean): void {
  sonda.atual = ligado || roteiro !== null ? medidorDaPrevia() : null;
}

function lerLigado(): boolean {
  try {
    return globalThis.localStorage?.getItem(CHAVE_MEDICAO) === '1';
  } catch {
    return false;
  }
}

export const useMedicao = /* @__PURE__ */ create<EstadoMedicao>()((set, get) => {
  const ligado = lerLigado();
  instalar(ligado);
  return {
    ligado,
    situacao: 'parado',
    resultado: null,
    palco: null,
    definirLigado: (valor) => {
      try {
        globalThis.localStorage?.setItem(CHAVE_MEDICAO, valor ? '1' : '0');
      } catch {
        // Sem armazenamento local a opção vale só nesta abertura.
      }
      set({ ligado: valor });
      instalar(valor);
    },
    definirPalco: (palco) => {
      if (!palco) roteiro?.interromper();
      set({ palco });
    },
    iniciarRoteiro: (textos) => {
      const palco = get().palco;
      const canvas = palco?.canvas();
      if (!palco || !canvas) {
        set({ situacao: 'sem-previa' });
        return;
      }
      const m = medidorDaPrevia();
      const interromper = (): void => roteiro?.interromper();
      roteiro = new Roteiro({
        alvo: alvoNoCanvas(canvas),
        agora: () => performance.now(),
        agendar: (fn, ms) => window.setTimeout(fn, ms),
        cancelar: (id) => window.clearTimeout(id as number),
        camera: () => palco.camera(),
        definirCamera: (camera) => palco.definirCamera(camera),
        aoTerminar: (completo, inicio) => {
          roteiro = null;
          m.aoMexer = null;
          window.removeEventListener('blur', interromper);
          instalar(get().ligado);
          if (!completo) {
            set({ situacao: 'interrompido' });
            return;
          }
          const girar = resumirFase(m, inicio, inicio + FASE_MS);
          const andar = resumirFase(m, inicio + FASE_MS, inicio + 2 * FASE_MS);
          const vazio = girar.total.n + andar.total.n === 0;
          set({ situacao: vazio ? 'sem-dados' : 'pronto', resultado: textoDoResumo(textos, { girar, andar }, palco.preset()) });
        },
      });
      m.aoMexer = interromper;
      window.addEventListener('blur', interromper);
      instalar(get().ligado);
      set({ situacao: 'rodando', resultado: null });
      roteiro.iniciar();
    },
    pararRoteiro: () => roteiro?.interromper(),
  };
});
