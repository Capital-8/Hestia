import type { PreviewItem } from '@hestia/tools';
import type { PlacaSugerida } from '@hestia/engine';
import type { Id } from '@hestia/model';
import { create } from 'zustand';
import { useUi } from '../../editor/state.ts';

/*
 * Estado de INTERFACE do preventivo de incêndio (fichas M94 a M98): qual painel de conferência está aberto, o desenho das rotas
 * de fuga do nível e a sugestão de placas. Fica fora do projeto e fora de `UiState`/`DialogKind` (zona compartilhada): nada daqui
 * é gravado nem entra no Ctrl+Z. A planta lê `rotas` e `sugestao` em `ViewportCanvas`.
 */

/** O que o painel de conferência lista (um verificador por escopo; ver `verificadoresPreventivo.ts`). */
export type EscopoPreventivo = 'extintores' | 'hidrantes' | 'sprinklers' | 'alarme' | 'rotaFuga';

interface EstadoPreventivo {
  painel: EscopoPreventivo | null;
  /** Desenho fixo das rotas de fuga do nível (M98): linha, seta e comprimento. Sempre visível, sem botão. */
  rotas: PreviewItem[];
  rotasNivel: Id | null;
  rotasChave: string;
  /** Placas sugeridas à espera do Enter (M98); `null` = nenhuma sugestão aberta. */
  sugestao: { rotaId: Id; nivelId: Id; placas: PlacaSugerida[] } | null;
  /** Janela do quantitativo/legenda numerada do preventivo aberta. */
  quantitativoAberto: boolean;
}

export const usePreventivoUi = create<EstadoPreventivo>(() => ({
  painel: null,
  rotas: [],
  rotasNivel: null,
  rotasChave: '',
  sugestao: null,
  quantitativoAberto: false,
}));

const pedirQuadro = (): void => useUi.setState((x) => ({ previewTick: x.previewTick + 1 }));

export function abrirPainelPreventivo(escopo: EscopoPreventivo): void {
  usePreventivoUi.setState({ painel: escopo });
}

export function fecharPainelPreventivo(): void {
  usePreventivoUi.setState({ painel: null });
}

let versaoDasRotas = 0;

export function definirRotasPreventivo(rotas: PreviewItem[], nivelId: Id | null): void {
  usePreventivoUi.setState({ rotas, rotasNivel: nivelId, rotasChave: `${nivelId ?? ''}#${++versaoDasRotas}` });
  pedirQuadro();
}

export function definirSugestaoPreventivo(sugestao: EstadoPreventivo['sugestao']): void {
  usePreventivoUi.setState({ sugestao });
  pedirQuadro();
}

export function alternarQuantitativoPreventivo(): void {
  usePreventivoUi.setState((s) => ({ quantitativoAberto: !s.quantitativoAberto }));
}

export function fecharQuantitativoPreventivo(): void {
  usePreventivoUi.setState({ quantitativoAberto: false });
}
