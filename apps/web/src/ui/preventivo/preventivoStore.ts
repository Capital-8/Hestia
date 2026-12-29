import type { PreviewItem } from '@hestia/tools';
import type { PlacaSugerida } from '@hestia/engine';
import type { Id } from '@hestia/model';
import { create } from 'zustand';
import { useUi } from '../../editor/state.ts';

/*
 * Estado de INTERFACE do preventivo de incêndio (fichas M94 a M98): qual painel de conferência está aberto, qual cobertura está
 * pintada na planta e as células já calculadas, o desenho das rotas de fuga do nível e a sugestão de placas. Fica fora do projeto
 * e fora de `UiState`/`DialogKind` (zona compartilhada): nada daqui é gravado nem entra no Ctrl+Z. A planta lê `previas`, `rotas`
 * e `sugestao` em `ViewportCanvas` (um `PreviewItem` por retângulo de células).
 */

/** O que o painel de conferência lista (um verificador por escopo; ver `verificadoresPreventivo.ts`). */
export type EscopoPreventivo = 'extintores' | 'hidrantes' | 'sprinklers' | 'alarme' | 'rotaFuga';

/** O que a planta pinta (cobertura por caminhamento ou por alcance). */
export type CoberturaPreventivo = 'extintores' | 'hidrantes';

/** Identidade do último cálculo das prévias de cobertura. */
export interface CalculoPreviasPreventivo {
  cobertura: CoberturaPreventivo;
  nivelId: Id;
  versao: number;
}

interface EstadoPreventivo {
  painel: EscopoPreventivo | null;
  cobertura: CoberturaPreventivo | null;
  previas: PreviewItem[];
  /** Nível a que as `previas` pertencem; a planta só desenha quando é o nível ativo. */
  previasNivel: Id | null;
  /** Muda a cada cálculo novo: entra na chave do quadro da planta. */
  previasChave: string;
  /** Última combinação (cobertura, nível e versão do projeto) já calculada: evita refazer no efeito ao ligar. */
  previasCalculo: CalculoPreviasPreventivo | null;
  /** Cobertura que não coube na grade (passo aumentado). */
  passoAumentado: boolean;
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
  cobertura: null,
  previas: [],
  previasNivel: null,
  previasChave: '',
  previasCalculo: null,
  passoAumentado: false,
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

/** Liga a cobertura pedida; com a mesma já ligada, desliga (botão de alternar). */
export function alternarCoberturaPreventivo(c: CoberturaPreventivo): void {
  const cur = usePreventivoUi.getState().cobertura;
  usePreventivoUi.setState(
    cur === c
      ? { cobertura: null, previas: [], previasNivel: null, previasChave: '', previasCalculo: null, passoAumentado: false }
      : { cobertura: c },
  );
  pedirQuadro();
}

let versaoDasPrevias = 0;

export function definirPreviasPreventivo(
  previas: PreviewItem[],
  nivelId: Id | null,
  passoAumentado: boolean,
  calculo: CalculoPreviasPreventivo | null = null,
): void {
  usePreventivoUi.setState({ previas, previasNivel: nivelId, passoAumentado, previasChave: `${nivelId ?? ''}#${++versaoDasPrevias}`, previasCalculo: calculo });
  pedirQuadro();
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
