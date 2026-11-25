/**
 * Contratos da entrada da câmera Render (F1.12; extraído de `input.ts` pelo limite de 420 linhas).
 * Só tipos e interfaces: nada aqui executa no navegador.
 */

import type { SceneCamera } from '@hestia/plugin-api';
import type { RenderNavMode } from '../session/types.ts';
import type { Caixa3 } from './orbit.ts';
import type { OpcoesPiso } from './piso.ts';
import type { OpcoesIrAoPonto } from './ponto.ts';
import type { FaseCeu, TipoCeu } from './atalhosCeu.ts';
import type { CenaPick } from './pick.ts';

export interface OpcoesEntrada extends OpcoesPiso, OpcoesIrAoPonto {
  /** τ da inércia ao soltar o botão/tecla (ms); `0` desliga. */
  tauMs?: number;
  /** Duração da transição de `F`/`Home`/duplo clique/vistas (ms); padrão 600. */
  transicaoMs?: number;
  /** Relógio monotônico (ms) para a velocidade angular do arrasto; testes injetam um falso. */
  agora?: () => number;
}

export interface AcoesEntradaCamera {
  camera(): SceneCamera;
  modo(): RenderNavMode;
  cameraInicial(): SceneCamera;
  caixa(): Caixa3 | null;
  aoCamera(camera: SceneCamera): void;
  aoModo(modo: RenderNavMode): void;
  aoPausar(): void;
  aoGaleria(): void;
  aoCapturar(): void;
  aoAjuda(): void;
  /** `Esc`: a view decide entre cancelar a transição, fechar a galeria ou voltar de `done`. */
  aoEscapar(): void;
  /** Ctrl+1…9: grava a pose atual na vista do projeto. */
  aoSalvarVista?(slot: number): void;
  /** 1…9: pose da vista salva, ou `null` se o slot está vazio. */
  vistaSalva?(slot: number): SceneCamera | null;
  /**
   * Ajuste ao vivo de hora/data/norte com Shift + botão direito (W16c). Presente = a combinação
   * consome o arrasto e a câmera não se move; `px` é o acumulado desde o `pointerdown`.
   */
  aoCeu?: (fase: FaseCeu, tipo: TipoCeu, px: number) => void;
  /** Snapshot da cena para o raycast do modo livre; ausente = sem acerto. */
  cena?: () => CenaPick | null;
  /** Pede um quadro à view (andar/inércia/transição) sem esperar o próximo gesto. */
  aoAtividade?: () => void;
}
