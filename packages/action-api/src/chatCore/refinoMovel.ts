/**
 * Controlador de rodadas do refino autônomo de móveis:
 * - guarda cada versão (snapshot);
 * - detecta piora e manda voltar à melhor versão;
 * - para pelos critérios do guia (aprovado, 2 rodadas sem melhora, limite de rodadas ou de custo) ou pela pessoa.
 */

import type { ChatDiffMedida, ChatFormaMedida, ChatImage, ChatRefinementRound, ChatReviewDefect, ChatReviewScores } from '../chat.ts';
import { LIMITES_RAPIDEZ_MOVEL } from './etapasMovel.ts';
import { criterioAprovacaoMovel } from './revisaoMovel.ts';

export type TipoRapidezMovel = keyof typeof LIMITES_RAPIDEZ_MOVEL;

export function limitesPorTipoMovel(tipo: TipoRapidezMovel): { readonly maxRodadas: number; readonly metaMinutos: number } {
  return LIMITES_RAPIDEZ_MOVEL[tipo];
}

/**
 * Mesa ou estante comum não passa por busca nem revisão separada, salvo pedido explícito
 * ou quando o pedido informa fabricante/modelo/ano/código.
 */
export function precisaBuscaOuRevisaoMovel(pedido: string): boolean {
  const txt = pedido.toLowerCase();
  const simples = /\b(mesa|escrivaninha|bancada|estante|prateleira|nicho|rack)\b/.test(txt);
  if (!simples) return true;
  if (/\b(busca\w*|pesquis\w*|refer[eê]ncia\w*|ficha\w*|revis[aã]o|marca\w*|fabricante\w*|modelo\w*|linha\w*|c[oó]digo\w*|curv\w*|esculpid\w*|estofad\w*)\b/.test(txt)) {
    return true;
  }
  if (/\b(19|20)\d{2}\b/.test(txt)) return true;
  return false;
}

export interface OpcoesRefinoMovel {
  readonly tipoMovel?: TipoRapidezMovel;
  readonly maxRodadas?: number;
  readonly maxCustoUsd?: number;
  readonly maxSemMelhora?: number;
  readonly toleranciaPct?: number;
  readonly agora?: () => number;
}

export interface VersaoRefinoMovel<TSnapshot = unknown> {
  readonly rodada: number;
  readonly familiaId: string;
  readonly snapshot: TSnapshot;
  readonly pontuacao: number;
  readonly menorNota: number;
  readonly graves: number;
  readonly estruturais: number;
  readonly medidasOk: boolean;
  readonly formaOk: boolean;
  readonly round: ChatRefinementRound;
}

export interface EntradaRodadaRefino<TSnapshot = unknown> {
  readonly familiaId: string;
  readonly snapshot: TSnapshot;
  readonly medidas: readonly ChatDiffMedida[];
  readonly avisosConferir: readonly { readonly tipo: string; readonly mensagem?: string }[];
  readonly notas?: ChatReviewScores;
  readonly formaMedida?: ChatFormaMedida;
  readonly defeitos: readonly ChatReviewDefect[];
  readonly custoRodadaUsd?: number;
  readonly custoEstimado?: boolean;
  readonly naoConferido?: boolean;
  readonly motivoNaoConferido?: string;
  readonly imagem?: ChatImage;
}

export interface SaidaRodadaRefino<TSnapshot = unknown> {
  readonly continuar: boolean;
  readonly motivoParada?: string;
  readonly round: ChatRefinementRound;
  readonly melhor: VersaoRefinoMovel<TSnapshot>;
  readonly reverterPara?: VersaoRefinoMovel<TSnapshot>;
}

const AVISOS_GRAVES: ReadonlySet<string> = new Set(['solta', 'atravessa', 'erro', 'apoio']);

function pontuacaoDaVersao(
  avaliacao: ReturnType<typeof criterioAprovacaoMovel>,
  defeitos: readonly ChatReviewDefect[],
  avisosEstruturais: number,
  avisosMedida: number,
  medidas: readonly ChatDiffMedida[],
  formaMedida?: ChatFormaMedida,
): number {
  const graves = defeitos.filter((d) => d.gravidade === 'grave').length;
  const importantes = defeitos.filter((d) => d.gravidade === 'importante').length;
  const erroMedioMedida =
    medidas.length === 0 ? 0 : medidas.reduce((s, m) => s + Math.min(20, Math.abs(m.diferencaPct)), 0) / medidas.length;
  const penalidadeForma = !formaMedida
    ? 0
    : formaMedida.status === 'aprovada'
      ? 0
      : formaMedida.status === 'nao_conferida'
        ? 25
        : 40 + formaMedida.errosFotos.reduce((s, ef) => s + Math.min(30, (ef.maxPct ?? 0) * 2), 0);
  return Math.round((avaliacao.mediaNotas * 10 - graves * 30 - importantes * 6 - avisosEstruturais * 12 - avisosMedida * 10 - erroMedioMedida * 2 - penalidadeForma) * 100) / 100;
}

export class ControladorRefinoMovel<TSnapshot = unknown> {
  private readonly maxRodadas: number;
  private readonly maxCustoUsd: number;
  private readonly maxSemMelhora: number;
  private readonly toleranciaPct: number | undefined;
  private readonly agora: () => number;
  private readonly iniciadoEm: number;
  private readonly versoes: VersaoRefinoMovel<TSnapshot>[] = [];
  private melhor: VersaoRefinoMovel<TSnapshot> | null = null;
  private semMelhora = 0;
  private custoAcumulado = 0;
  private paradoPelaPessoa = false;
  private aceitoPelaPessoa = false;

  constructor(opcoes: OpcoesRefinoMovel = {}) {
    const limitePadrao = limitesPorTipoMovel(opcoes.tipoMovel ?? 'complexo').maxRodadas;
    this.maxRodadas = Math.max(1, Math.min(8, Math.floor(opcoes.maxRodadas ?? limitePadrao)));
    this.maxCustoUsd = Math.max(0.01, opcoes.maxCustoUsd ?? 1.0);
    this.maxSemMelhora = Math.max(1, opcoes.maxSemMelhora ?? 1);
    this.toleranciaPct = opcoes.toleranciaPct;
    this.agora = opcoes.agora ?? Date.now;
    this.iniciadoEm = this.agora();
  }

  parar(): void {
    this.paradoPelaPessoa = true;
  }

  aceitar(): void {
    this.aceitoPelaPessoa = true;
  }

  get historico(): readonly VersaoRefinoMovel<TSnapshot>[] {
    return this.versoes;
  }

  get melhorVersao(): VersaoRefinoMovel<TSnapshot> | null {
    return this.melhor;
  }

  get custoTotalUsd(): number {
    return Math.round(this.custoAcumulado * 10000) / 10000;
  }

  registrarRodada(entrada: EntradaRodadaRefino<TSnapshot>): SaidaRodadaRefino<TSnapshot> {
    const rodada = this.versoes.length + 1;
    const custoRodada = Math.max(0, entrada.custoRodadaUsd ?? 0);
    this.custoAcumulado += custoRodada;

    const avaliacao = criterioAprovacaoMovel({
      medidas: entrada.medidas,
      avisosConferir: entrada.avisosConferir,
      ...(entrada.notas ? { notas: entrada.notas } : {}),
      ...(entrada.formaMedida ? { formaMedida: entrada.formaMedida } : {}),
      defeitos: entrada.defeitos,
      ...(this.toleranciaPct !== undefined ? { toleranciaPct: this.toleranciaPct } : {}),
      ...(entrada.naoConferido !== undefined ? { naoConferido: entrada.naoConferido } : {}),
      ...(entrada.motivoNaoConferido !== undefined ? { motivoNaoConferido: entrada.motivoNaoConferido } : {}),
    });
    const graves = entrada.defeitos.filter((d) => d.gravidade === 'grave').length;
    const estruturais = entrada.avisosConferir.filter((a) => AVISOS_GRAVES.has(a.tipo)).length;
    const avisosMedida = entrada.avisosConferir.filter((a) => a.tipo === 'medida').length;
    const pontuacao = pontuacaoDaVersao(avaliacao, entrada.defeitos, estruturais, avisosMedida, entrada.medidas, entrada.formaMedida);

    let reverterPara: VersaoRefinoMovel<TSnapshot> | undefined;
    const anteriorMelhor = this.melhor;
    if (!anteriorMelhor) {
      this.semMelhora = 0;
    } else {
      const melhorou =
        pontuacao > anteriorMelhor.pontuacao + 0.05 &&
        graves <= anteriorMelhor.graves &&
        estruturais <= anteriorMelhor.estruturais &&
        (!anteriorMelhor.medidasOk || avaliacao.medidasOk) &&
        (!anteriorMelhor.formaOk || avaliacao.formaOk);
      const piorou =
        graves > anteriorMelhor.graves ||
        estruturais > anteriorMelhor.estruturais ||
        (anteriorMelhor.medidasOk && !avaliacao.medidasOk) ||
        (anteriorMelhor.formaOk && !avaliacao.formaOk) ||
        pontuacao < anteriorMelhor.pontuacao - 0.05;
      if (melhorou) {
        this.semMelhora = 0;
      } else {
        this.semMelhora += 1;
        if (piorou) reverterPara = anteriorMelhor;
      }
    }

    let motivoParada: string | undefined;
    if (this.aceitoPelaPessoa) motivoParada = 'aceito pela pessoa';
    else if (this.paradoPelaPessoa) motivoParada = 'parado pela pessoa';
    else if (avaliacao.aprovado) motivoParada = 'aprovado nos critérios de qualidade e medidas';
    else if (this.custoAcumulado >= this.maxCustoUsd) motivoParada = `limite de custo atingido ($${this.custoAcumulado.toFixed(2)})`; // units-ok: custo em USD
    else if (this.semMelhora >= this.maxSemMelhora) {
      motivoParada = this.semMelhora === 1 ? '1 rodada sem melhora' : `${this.semMelhora} rodadas consecutivas sem melhora`;
    } else if (rodada >= this.maxRodadas) {
      motivoParada = this.maxRodadas === 1 ? 'limite de 1 rodada atingido' : `limite de ${this.maxRodadas} rodadas atingido`;
    }

    const round: ChatRefinementRound = {
      rodada,
      maxRodadas: this.maxRodadas,
      familiaId: entrada.familiaId,
      ...(entrada.notas ? { notas: entrada.notas } : {}),
      ...(entrada.formaMedida ? { formaMedida: entrada.formaMedida } : {}),
      defeitos: entrada.defeitos,
      medidas: entrada.medidas,
      aprovado: avaliacao.aprovado,
      ...(entrada.naoConferido ? { naoConferido: true } : {}),
      ...(entrada.naoConferido && entrada.motivoNaoConferido ? { motivoNaoConferido: entrada.motivoNaoConferido } : {}),
      ...(reverterPara ? { revertidoPara: reverterPara.rodada } : {}),
      ...(motivoParada ? { motivoParada } : {}),
      custoRodadaUsd: Math.round(custoRodada * 10000) / 10000,
      custoAcumuladoUsd: this.custoTotalUsd,
      custoEstimado: entrada.custoEstimado ?? true,
      decorridoMs: Math.max(0, this.agora() - this.iniciadoEm),
      ...(entrada.notas && entrada.notas.silhueta < 8 ? { priorizarSilhueta: true } : {}),
      ...(entrada.imagem ? { imagem: entrada.imagem } : {}),
    };

    const versao: VersaoRefinoMovel<TSnapshot> = {
      rodada,
      familiaId: entrada.familiaId,
      snapshot: entrada.snapshot,
      pontuacao,
      menorNota: avaliacao.menorNota,
      graves,
      estruturais,
      medidasOk: avaliacao.medidasOk,
      formaOk: avaliacao.formaOk,
      round,
    };
    this.versoes.push(versao);
    if (!anteriorMelhor || (!reverterPara && pontuacao >= anteriorMelhor.pontuacao && graves <= anteriorMelhor.graves)) {
      this.melhor = versao;
    }

    return {
      continuar: motivoParada === undefined,
      ...(motivoParada ? { motivoParada } : {}),
      round,
      melhor: this.melhor!,
      ...(reverterPara ? { reverterPara } : {}),
    };
  }
}
