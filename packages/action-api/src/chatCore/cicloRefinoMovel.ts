/**
 * Ciclo compartilhado de refino autônomo de móveis (usado pelo transporte nativo E pelo bridge MCP).
 *
 * Liga em um único lugar:
 * - rastreamento de `familiaId`, snapshot real (`upsertFamily`), fotos e medidas;
 * - imagem real em cada etapa (`a..d`);
 * - chamada real de `criador.conferir`, `criador.comparar` e revisão visual em chamada separada;
 * - controle de rodadas, limite de custo, parada/aceite pela pessoa (`RegistroRefinosAtivos`);
 * - rollback REAL do projeto para a melhor versão em um único passo de Desfazer.
 */

import type {
  ChatDefeitoMedido,
  ChatDiffMedida,
  ChatEvent,
  ChatFormaMedida,
  ChatImage,
  ChatMovelPrefs,
  ChatReferenceCard,
  ChatRefinementRound,
  ChatRefThumbnail,
  ChatReviewDefect,
  ChatVisualCapture,
} from '../chat.ts';
import type { CaptureRequest, CaptureResult } from '../capture.ts';
import { ActionError, type JsonValue } from '../types.ts';
import {
  extrairAvisosConferir,
  extrairConfrontar,
  extrairMedidas,
  extrairMedidasDoSnapshot,
  extrairToleranciaPctPedido,
  medidasPedidasFaltantes,
  mensagemDeErro,
  montarMensagensCorrecaoRefino,
  tituloEtapaFinalRefino,
} from './cicloRefinoApoio.ts';
import { ControladorRefinoMovel, precisaBuscaOuRevisaoMovel } from './refinoMovel.ts';
import {
  avaliarFormaMedida,
  estimarCustoChamada,
  montarMensagensRevisao,
  parseRespostaRevisao,
  type UsageTokens,
} from './revisaoMovel.ts';
import { isRecord } from './util.ts';
import type { WireMessage } from './wire.ts';

export interface EstadoMovelTurno {
  readonly pedidoUsuario: string;
  readonly imagensUsuario: readonly ChatImage[];
  referencias: ChatReferenceCard | null;
  familiaId: string | null;
  ultimoSnapshot: unknown;
  ultimaFotoMovel: ChatImage | null;
  ultimaComparacao: ChatImage | null;
  alterouDesdeUltimaRodada: boolean;
  custoPendenteUsd: number;
  custoPendenteEstimado: boolean;
  controlador: ControladorRefinoMovel<unknown> | null;
  ultimaRodadaEmitida: ChatRefinementRound | null;
  decisaoPessoa: 'parar' | 'aceitar' | null;
}

export function criarEstadoMovelTurno(
  pedidoUsuario: string,
  imagensUsuario: readonly ChatImage[],
  referenciasIniciais: ChatReferenceCard | null | undefined,
): EstadoMovelTurno {
  return {
    pedidoUsuario,
    imagensUsuario,
    referencias: referenciasIniciais ?? null,
    familiaId: null,
    ultimoSnapshot: null,
    ultimaFotoMovel: null,
    ultimaComparacao: null,
    alterouDesdeUltimaRodada: false,
    custoPendenteUsd: 0,
    custoPendenteEstimado: false,
    controlador: null,
    ultimaRodadaEmitida: null,
    decisaoPessoa: null,
  };
}

export function acumularCustoTurno(
  estado: EstadoMovelTurno,
  usage: UsageTokens | undefined,
  promptChars: number,
  outputChars: number,
): void {
  const est = estimarCustoChamada(usage, promptChars, outputChars);
  estado.custoPendenteUsd += est.usd;
  if (est.estimado) estado.custoPendenteEstimado = true;
}

function extrairFamiliaId(valor: unknown): string | null {
  if (!isRecord(valor)) return null;
  if (typeof valor.familiaId === 'string' && valor.familiaId.trim()) return valor.familiaId.trim();
  if (isRecord(valor.result) && typeof valor.result.familiaId === 'string' && valor.result.familiaId.trim()) {
    return valor.result.familiaId.trim();
  }
  return null;
}

/** Registra efeitos de cada ferramenta do criador (id, snapshot real, fotos e alterações). */
export function registrarSaidaFerramentaMovel(estado: EstadoMovelTurno, nome: string, saida: unknown): void {
  if (!isRecord(saida)) return;
  const fid = extrairFamiliaId(saida.result);
  if (fid) estado.familiaId = fid;

  const appliedCmds = Array.isArray(saida.appliedCommands) ? saida.appliedCommands : [];
  for (const cmd of appliedCmds) {
    if (isRecord(cmd) && cmd.type === 'upsertFamily' && isRecord(cmd.family)) {
      const idFam = typeof cmd.family.id === 'string' ? cmd.family.id : null;
      if (idFam) estado.familiaId = idFam;
      estado.ultimoSnapshot = structuredClone(cmd.family);
      estado.alterouDesdeUltimaRodada = true;
    }
  }

  const caps = Array.isArray(saida.visualCaptures) ? (saida.visualCaptures as readonly ChatVisualCapture[]) : [];
  for (const cap of caps) {
    if (cap.kind === 'comparacao') estado.ultimaComparacao = cap.image;
    else if (cap.kind === 'movel' && !cap.label.startsWith('Referência:')) estado.ultimaFotoMovel = cap.image;
  }

  if (nome === 'hestia_action' && isRecord(saida.result) && saida.result.applied === true) {
    const idAcao = typeof saida.result.id === 'string' ? saida.result.id : '';
    if (idAcao.startsWith('criador.')) estado.alterouDesdeUltimaRodada = true;
  }
}

export { obterImagemParaEtapa } from './cicloRefinoApoio.ts';

interface RefinoAtivo {
  readonly estado: EstadoMovelTurno;
  readonly emit: (event: ChatEvent) => void;
  readonly abortar: () => void;
}

/** Registro compartilhado por `threadId` para ligar `chat.refinoDecide` nos dois transportes. */
export class RegistroRefinosAtivos {
  private readonly ativos = new Map<string, RefinoAtivo>();

  registrar(threadId: string, estado: EstadoMovelTurno, emit: (event: ChatEvent) => void, abortar: () => void): void {
    this.ativos.set(threadId, { estado, emit, abortar });
  }

  remover(threadId: string, estado?: EstadoMovelTurno): void {
    const atual = this.ativos.get(threadId);
    if (!atual) return;
    if (estado && atual.estado !== estado) return;
    this.ativos.delete(threadId);
  }

  decidir(threadId: string, acao: 'parar' | 'aceitar'): boolean {
    const ativo = this.ativos.get(threadId);
    if (!ativo) return false;
    ativo.estado.decisaoPessoa = acao;
    if (ativo.estado.controlador) {
      if (acao === 'aceitar') ativo.estado.controlador.aceitar();
      else ativo.estado.controlador.parar();
    }
    const anterior = ativo.estado.ultimaRodadaEmitida;
    if (anterior) {
      const motivoParada = acao === 'aceitar' ? 'aceito pela pessoa' : 'parado pela pessoa';
      const round: ChatRefinementRound = { ...anterior, motivoParada };
      ativo.estado.ultimaRodadaEmitida = round;
      ativo.emit({ type: 'refinement', threadId, round });
    }
    ativo.abortar();
    ativo.emit({ type: 'done', threadId });
    return true;
  }
}

function referenciaAtivaImagem(estado: EstadoMovelTurno): ChatRefThumbnail | null {
  const doCartao = estado.referencias?.itens.find((i) => i.thumbnail?.base64)?.thumbnail;
  if (doCartao) return doCartao;
  return estado.imagensUsuario[0] ?? null;
}

export type DecisaoRefinoTurno =
  | { readonly acao: 'nenhuma' }
  | { readonly acao: 'parado' }
  | { readonly acao: 'finalizar' }
  | { readonly acao: 'corrigir'; readonly extraMessages: readonly WireMessage[] };

export interface ContextoAntesDePedirCorrecao {
  readonly familiaId: string;
  readonly rodada: ChatRefinementRound;
  readonly defeitosMedidos: readonly ChatDefeitoMedido[];
  readonly formaMedida?: ChatFormaMedida;
  readonly medidas: readonly ChatDiffMedida[];
}

export async function avaliarRefinoMovel(opts: {
  readonly threadId: string;
  readonly estado: EstadoMovelTurno;
  readonly prefs: ChatMovelPrefs;
  readonly temVisao: boolean;
  readonly model: string;
  readonly assistantText: string;
  readonly stopped: () => boolean;
  readonly emit: (event: ChatEvent) => void;
  readonly executarAcaoLeitura: (id: string, params: Readonly<Record<string, JsonValue>>) => Promise<unknown>;
  readonly capturar?: (req: CaptureRequest) => Promise<CaptureResult>;
  readonly reverterFamilia: (snapshot: unknown) => Promise<void>;
  readonly chamarJson?: ((body: Record<string, unknown>) => Promise<unknown>) | null;
  /** Ponto único para encaixar ajuste automático entre "conferir" e "pedir correção à IA". */
  readonly antesDePedirCorrecao?: (ctx: ContextoAntesDePedirCorrecao) => Promise<DecisaoRefinoTurno | null | undefined>;
  readonly registrarEtapaFinal?: (dados: {
    readonly stage: 'final';
    readonly title: string;
    readonly summary?: string;
    readonly diffsMm?: readonly ChatDiffMedida[];
    readonly image?: ChatImage;
  }) => Promise<unknown>;
}): Promise<DecisaoRefinoTurno> {
  const { estado, prefs, threadId } = opts;
  if (!estado.familiaId || !estado.alterouDesdeUltimaRodada) return { acao: 'nenhuma' };
  if (opts.stopped() || estado.decisaoPessoa) return { acao: 'parado' };

  const familiaId = estado.familiaId;
  estado.alterouDesdeUltimaRodada = false;
  const inicioConferencia = Date.now();

  // 1) Conferência numérica real + conferência da forma contra fotos abertas (uma única passagem)
  let avisos: { tipo: string; mensagem: string }[] = [];
  const errosConferencia: string[] = [];
  try {
    const conf = await opts.executarAcaoLeitura('criador.conferir', { familiaId });
    avisos = extrairAvisosConferir(conf);
  } catch (erro) {
    errosConferencia.push(`conferência falhou: ${mensagemDeErro(erro)}`);
  }
  if (opts.stopped() || estado.decisaoPessoa) return { acao: 'parado' };

  let confrontarRes: ReturnType<typeof extrairConfrontar> = { defeitos: [], errosFotos: [], tamanhoMm: 0 };
  try {
    const confrontado = await opts.executarAcaoLeitura('criador.confrontar', { familiaId, usarAbertas: true });
    confrontarRes = extrairConfrontar(confrontado);
  } catch (erro) {
    const naoExiste = erro instanceof ActionError && erro.code === 'not_found' && /inexistente|desconhecid/i.test(erro.message);
    if (!naoExiste) {
      errosConferencia.push(`conferência de forma falhou: ${mensagemDeErro(erro)}`);
    }
  }
  if (opts.stopped() || estado.decisaoPessoa) return { acao: 'parado' };

  const refImg = referenciaAtivaImagem(estado);
  const fichaEfetiva: Record<string, number> = {
    ...extrairMedidasDoSnapshot(estado.ultimoSnapshot),
    ...(estado.referencias?.medidasUsadas ?? {}),
  };
  const temFoto = Boolean(refImg) || confrontarRes.errosFotos.length > 0;
  const temRef = temFoto || Object.keys(fichaEfetiva).length > 0;
  const precisaRevisar =
    errosConferencia.length > 0 ||
    confrontarRes.defeitos.length > 0 ||
    precisaBuscaOuRevisaoMovel(estado.pedidoUsuario) ||
    temRef ||
    avisos.length > 0;
  if (!precisaRevisar) return { acao: 'nenhuma' };

  // 2) Captura e comparação real (reusa câmera/contorno de `criador.confrontar` quando há referência aberta)
  const capturasEmitidas: ChatVisualCapture[] = [];
  let medidas: ChatDiffMedida[] = [];
  let comparacaoFalhou = false;
  try {
    const refPrinc = confrontarRes.refPrincipal;
    const cmp = await opts.executarAcaoLeitura('criador.comparar', {
      familiaId,
      vista: 'lado',
      largura: 360,
      altura: 240,
      ...(refPrinc
        ? { refId: refPrinc.refId, ...(refPrinc.silhueta ? { silhueta: refPrinc.silhueta } : {}) }
        : refImg
          ? { referenciaBase64: refImg.base64 }
          : {}),
      ...(Object.keys(fichaEfetiva).length > 0 ? { fichaMm: fichaEfetiva } : {}),
    });
    medidas = extrairMedidas(cmp);
    if (isRecord(cmp) && typeof cmp.imagemBase64 === 'string' && cmp.imagemBase64.length > 0) {
      const imgCmp: ChatImage = {
        mime: 'image/png',
        base64: cmp.imagemBase64,
        ...(typeof cmp.width === 'number' ? { width: cmp.width } : {}),
        ...(typeof cmp.height === 'number' ? { height: cmp.height } : {}),
        caption: 'Comparação lado a lado — lado',
      };
      estado.ultimaComparacao = imgCmp;
      capturasEmitidas.push({ kind: 'comparacao', label: imgCmp.caption!, image: imgCmp });
    }
  } catch (erro) {
    comparacaoFalhou = true;
    errosConferencia.push(`comparação falhou: ${mensagemDeErro(erro)}`);
  }
  if (!comparacaoFalhou && Object.keys(fichaEfetiva).length > 0) {
    const faltantes = medidasPedidasFaltantes(fichaEfetiva, medidas);
    if (faltantes.length > 0) {
      errosConferencia.push(`medida pedida não conferida: ${faltantes.join(', ')}`);
    }
  }
  if (opts.capturar && estado.ultimaComparacao === null) {
    try {
      const cap = await opts.capturar({ kind: 'movel', familiaId, vista: 'perspectiva' });
      if (cap.mime === 'image/png' && cap.base64) {
        const img: ChatImage = {
          mime: 'image/png',
          base64: cap.base64,
          width: cap.width,
          height: cap.height,
          caption: `Móvel (${familiaId}) — perspectiva`,
        };
        estado.ultimaFotoMovel = img;
        capturasEmitidas.push({ kind: 'movel', label: img.caption!, image: img });
      }
    } catch {
      // Sem captura disponível.
    }
  }
  if (capturasEmitidas.length > 0) {
    opts.emit({ type: 'visual', threadId, captures: capturasEmitidas });
  }
  if (opts.stopped() || estado.decisaoPessoa) return { acao: 'parado' };

  // 3) Revisão visual em chamada separada (respeita opção `separateReviewEnabled`)
  let notas: import('../chat.ts').ChatReviewScores | undefined;
  let defeitos: ChatReviewDefect[] = avisos.map((a) => ({
    gravidade: a.tipo === 'solta' || a.tipo === 'atravessa' || a.tipo === 'erro' ? 'grave' : 'importante',
    grupo: 'vaosApoios',
    descricao: a.mensagem,
  }));
  let custoRodadaUsd = estado.custoPendenteUsd;
  let custoEstimado = estado.custoPendenteEstimado;
  estado.custoPendenteUsd = 0;
  estado.custoPendenteEstimado = false;

  if (prefs.separateReviewEnabled && opts.temVisao && opts.chamarJson) {
    const imagensRevisao: (ChatImage | ChatRefThumbnail)[] = [];
    if (refImg) imagensRevisao.push(refImg);
    if (estado.ultimaComparacao) imagensRevisao.push(estado.ultimaComparacao);
    else if (estado.ultimaFotoMovel) imagensRevisao.push(estado.ultimaFotoMovel);
    const msgsRev = montarMensagensRevisao({ pedido: estado.pedidoUsuario, medidas, imagens: imagensRevisao });
    const promptChars = JSON.stringify(msgsRev).length;
    try {
      const jsonRev = await opts.chamarJson({ model: opts.model, messages: msgsRev, stream: false });
      const u = isRecord(jsonRev) && isRecord(jsonRev.usage) ? (jsonRev.usage as UsageTokens) : undefined;
      const content =
        isRecord(jsonRev) &&
        Array.isArray(jsonRev.choices) &&
        isRecord(jsonRev.choices[0]) &&
        isRecord(jsonRev.choices[0].message) &&
        typeof jsonRev.choices[0].message.content === 'string'
          ? jsonRev.choices[0].message.content
          : '';
      const custoRev = estimarCustoChamada(u, promptChars, content.length);
      custoRodadaUsd += custoRev.usd;
      if (custoRev.estimado) custoEstimado = true;
      const parsed = parseRespostaRevisao(content);
      if (parsed) {
        notas = parsed.notas;
        defeitos = [...defeitos, ...parsed.defeitos];
      }
    } catch {
      // Se a revisão falhar, segue apenas com conferência numérica sem derrubar o turno.
    }
  }
  if (opts.stopped() || estado.decisaoPessoa) return { acao: 'parado' };

  const duracaoConferenciaMs = Math.max(0, Date.now() - inicioConferencia);
  const formaMedida = avaliarFormaMedida({
    temFoto,
    tamanhoMm: confrontarRes.tamanhoMm,
    errosFotos: confrontarRes.errosFotos,
    defeitosMedidos: confrontarRes.defeitos,
    duracaoMs: duracaoConferenciaMs,
  });

  // 4) Controlador de rodadas (respeita `maxRounds`, `maxCostUsd`, tolerância, forma medida, rollback e parada na 1ª sem melhora)
  const toleranciaPct = extrairToleranciaPctPedido(estado.pedidoUsuario);
  estado.controlador ??= new ControladorRefinoMovel<unknown>({
    maxRodadas: prefs.maxRounds,
    maxCustoUsd: prefs.maxCostUsd,
    ...(toleranciaPct !== undefined ? { toleranciaPct } : {}),
  });
  if (estado.decisaoPessoa === 'aceitar') estado.controlador.aceitar();
  if (estado.decisaoPessoa === 'parar') estado.controlador.parar();

  const imgRodada = estado.ultimaComparacao ?? estado.ultimaFotoMovel ?? undefined;
  const naoConferido = errosConferencia.length > 0;
  const motivoNaoConferido = naoConferido ? errosConferencia.join('; ') : undefined;
  const saida = estado.controlador.registrarRodada({
    familiaId,
    snapshot: estado.ultimoSnapshot ? structuredClone(estado.ultimoSnapshot) : null,
    medidas,
    avisosConferir: avisos,
    ...(notas ? { notas } : {}),
    ...(formaMedida ? { formaMedida } : {}),
    defeitos,
    custoRodadaUsd,
    custoEstimado,
    ...(naoConferido ? { naoConferido: true, motivoNaoConferido } : {}),
    ...(imgRodada ? { imagem: imgRodada } : {}),
  });

  // 5) Rollback REAL antes de emitir o evento (falha nunca fica silenciosa)
  let roundFinal: ChatRefinementRound = saida.round;
  if (saida.reverterPara?.snapshot) {
    try {
      await opts.reverterFamilia(structuredClone(saida.reverterPara.snapshot));
      estado.ultimoSnapshot = structuredClone(saida.reverterPara.snapshot);
    } catch (erro) {
      const { revertidoPara: _rv, ...semReversao } = saida.round;
      const erroReversao = `não foi possível voltar à versão ${saida.reverterPara.rodada}: ${mensagemDeErro(erro)}`;
      roundFinal = { ...semReversao, aprovado: false, erroReversao };
    }
  }
  estado.ultimaRodadaEmitida = roundFinal;
  opts.emit({ type: 'refinement', threadId, round: roundFinal });

  if (!saida.continuar) {
    if (opts.registrarEtapaFinal) {
      await opts.registrarEtapaFinal({
        stage: 'final',
        title: tituloEtapaFinalRefino(roundFinal, saida.motivoParada),
        ...(medidas.length > 0 ? { diffsMm: medidas } : {}),
        ...(imgRodada ? { image: imgRodada } : {}),
      });
    }
    return { acao: 'finalizar' };
  }

  // Ponto único para encaixar ajuste automático entre "conferir" e "pedir correção à IA".
  if (opts.antesDePedirCorrecao) {
    const ajuste = await opts.antesDePedirCorrecao({
      familiaId,
      rodada: roundFinal,
      defeitosMedidos: confrontarRes.defeitos,
      ...(formaMedida ? { formaMedida } : {}),
      medidas,
    });
    if (ajuste) return ajuste;
  }

  return {
    acao: 'corrigir',
    extraMessages: montarMensagensCorrecaoRefino({
      round: saida.round,
      ...(formaMedida ? { formaMedida } : {}),
      defeitosMedidos: confrontarRes.defeitos,
      defeitos,
      temVisao: opts.temVisao,
      ...(imgRodada ? { imgRodada } : {}),
      assistantText: opts.assistantText,
    }),
  };
}
