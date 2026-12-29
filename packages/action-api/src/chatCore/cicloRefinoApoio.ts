/**
 * Funções puras de apoio ao ciclo de refino de móveis (`cicloRefinoMovel.ts`).
 */

import type { CaptureRequest, CaptureResult } from '../capture.ts';
import type { ChatDefeitoMedido, ChatDiffMedida, ChatErroFotoMedida, ChatFormaMedida, ChatImage, ChatMovelStage, ChatReferenceCard, ChatRefinementRound, ChatReviewDefect } from '../chat.ts';
import type { ChatContentPart, WireMessage } from './wire.ts';
import { isRecord } from './util.ts';

export function extrairAvisosConferir(bruto: unknown): { tipo: string; mensagem: string }[] {
  if (!isRecord(bruto) || !Array.isArray(bruto.avisos)) return [];
  return bruto.avisos
    .filter(isRecord)
    .map((a) => ({
      tipo: typeof a.tipo === 'string' ? a.tipo : 'erro',
      mensagem: typeof a.mensagem === 'string' ? a.mensagem : 'aviso de conferência',
    }));
}

export function extrairMedidas(bruto: unknown): ChatDiffMedida[] {
  if (!isRecord(bruto) || !Array.isArray(bruto.medidas)) return [];
  const out: ChatDiffMedida[] = [];
  for (const m of bruto.medidas) {
    if (!isRecord(m) || typeof m.nome !== 'string') continue;
    const fichaMm = typeof m.fichaMm === 'number' ? m.fichaMm : null;
    const modeloMm = typeof m.modeloMm === 'number' ? m.modeloMm : null;
    const diferencaMm = typeof m.diferencaMm === 'number' ? m.diferencaMm : null;
    const diferencaPct = typeof m.diferencaPct === 'number' ? m.diferencaPct : null;
    if (fichaMm === null || modeloMm === null || diferencaMm === null || diferencaPct === null) continue;
    out.push({ nome: m.nome, fichaMm, modeloMm, diferencaMm, diferencaPct });
  }
  return out;
}

/** Extrai tolerância percentual explícita do pedido (ex.: "tolerância de 3%", "±2%", "+/- 5%"). */
export function extrairToleranciaPctPedido(pedido: string): number | undefined {
  const m =
    pedido.match(/toler[aâ]ncia(?:\s+de)?\s*(\d+(?:[.,]\d+)?)\s*%/i) ??
    pedido.match(/(?:±|\+\/-)\s*(\d+(?:[.,]\d+)?)\s*%/);
  if (!m) return undefined;
  const val = Number(m[1]!.replace(',', '.'));
  if (!Number.isFinite(val) || val < 0 || val > 50) return undefined;
  return val;
}

/** Lê medidas pedidas (`L`, `P`, `A`) do snapshot da família quando disponíveis. */
export function extrairMedidasDoSnapshot(snapshot: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isRecord(snapshot) || !Array.isArray(snapshot.parametros)) return out;
  const mapa: Record<string, string> = { L: 'largura', P: 'profundidade', A: 'altura' };
  for (const p of snapshot.parametros) {
    if (!isRecord(p) || typeof p.id !== 'string') continue;
    const nome = mapa[p.id];
    if (!nome) continue;
    const val = typeof p.padrao === 'number' && Number.isFinite(p.padrao) && p.padrao > 0 ? p.padrao : null;
    if (val !== null) out[nome] = val;
  }
  return out;
}

/** Devolve os nomes das medidas pedidas que não apareceram no resultado de `criador.comparar`. */
export function medidasPedidasFaltantes(
  fichaMm: Readonly<Record<string, number>>,
  medidas: readonly ChatDiffMedida[],
): string[] {
  const medidasSet = new Set(medidas.map((m) => m.nome.trim().toLowerCase()));
  const faltantes: string[] = [];
  for (const [k, v] of Object.entries(fichaMm)) {
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) continue;
    if (!medidasSet.has(k.trim().toLowerCase())) faltantes.push(k);
  }
  return faltantes;
}

export function mensagemDeErro(erro: unknown): string {
  return erro instanceof Error ? erro.message : String(erro);
}

export interface ResultadoConfrontarExtraido {
  readonly defeitos: readonly ChatDefeitoMedido[];
  readonly errosFotos: readonly ChatErroFotoMedida[];
  readonly tamanhoMm: number;
  readonly refPrincipal?: { readonly refId: string; readonly silhueta?: string };
}

/** Interpreta o retorno de `criador.confrontar` (defeitos ordenados, erros de contorno por foto e câmera principal). */
export function extrairConfrontar(bruto: unknown): ResultadoConfrontarExtraido {
  if (!isRecord(bruto)) return { defeitos: [], errosFotos: [], tamanhoMm: 0 };
  const defeitosRaw = Array.isArray(bruto.defeitos) ? bruto.defeitos : [];
  const defeitos: ChatDefeitoMedido[] = defeitosRaw
    .filter(isRecord)
    .map((d) => ({
      tipo: typeof d.tipo === 'string' ? d.tipo : 'forma',
      gravidade: typeof d.gravidade === 'number' && Number.isFinite(d.gravidade) ? d.gravidade : 0.5,
      ...(typeof d.corpo === 'string' && d.corpo.trim() ? { corpo: d.corpo.trim() } : {}),
      onde: typeof d.onde === 'string' ? d.onde : 'móvel',
      medida: typeof d.medida === 'string' ? d.medida : '',
      sugestao: typeof d.sugestao === 'string' ? d.sugestao : '',
    }))
    .sort((a, b) => b.gravidade - a.gravidade)
    .slice(0, 5);

  const tamanhosFotoMm: Record<string, number> = {};
  if (isRecord(bruto.tamanhosFotoMm)) {
    for (const [k, v] of Object.entries(bruto.tamanhosFotoMm)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) tamanhosFotoMm[k] = v;
    }
  }
  const motivosCamera: Record<string, string> = {};
  if (isRecord(bruto.motivosCamera)) {
    for (const [k, v] of Object.entries(bruto.motivosCamera)) {
      if (typeof v === 'string' && v.trim()) motivosCamera[k] = v.trim();
    }
  }

  const errosRaw = Array.isArray(bruto.errosFotos) ? bruto.errosFotos : [];
  const errosFotos: ChatErroFotoMedida[] = errosRaw
    .filter(isRecord)
    .filter((e) => typeof e.foto === 'string')
    .map((e) => {
      const foto = String(e.foto);
      const tam = tamanhosFotoMm[foto];
      const motivo = motivosCamera[foto];
      return {
        foto,
        cameraConfiavel: e.cameraConfiavel === true,
        medioMm: typeof e.medioMm === 'number' && Number.isFinite(e.medioMm) ? e.medioMm : null,
        maxMm: typeof e.maxMm === 'number' && Number.isFinite(e.maxMm) ? e.maxMm : null,
        ...(tam ? { tamanhoMm: tam } : {}),
        ...(motivo ? { motivo } : {}),
      };
    });

  const tamanhoMm = typeof bruto.tamanhoMm === 'number' && Number.isFinite(bruto.tamanhoMm) && bruto.tamanhoMm > 0 ? bruto.tamanhoMm : 0;
  let refPrincipal: { readonly refId: string; readonly silhueta?: string } | undefined;
  if (isRecord(bruto.refPrincipal) && typeof bruto.refPrincipal.refId === 'string' && bruto.refPrincipal.refId.trim()) {
    refPrincipal = {
      refId: bruto.refPrincipal.refId.trim(),
      ...(typeof bruto.refPrincipal.silhueta === 'string' && bruto.refPrincipal.silhueta.trim()
        ? { silhueta: bruto.refPrincipal.silhueta.trim() }
        : {}),
    };
  }
  return { defeitos, errosFotos, tamanhoMm, ...(refPrincipal ? { refPrincipal } : {}) };
}

/** Formata até 5 defeitos medidos (mais graves primeiro) com peça, lugar, tamanho do erro e sugestão. */
export function formatarDefeitosMedidosParaIa(defeitos: readonly ChatDefeitoMedido[]): string {
  return [...defeitos]
    .sort((a, b) => b.gravidade - a.gravidade)
    .slice(0, 5)
    .map((d, i) => {
      const peca = d.corpo ?? 'móvel inteiro';
      const sug = d.sugestao ? ` — Sugestão: ${d.sugestao}` : '';
      return `${i + 1}. [medido] Peça: ${peca} | Lugar: ${d.onde} | Erro: ${d.medida}${sug}`;
    })
    .join('\n');
}

export function tituloEtapaFinalRefino(roundFinal: ChatRefinementRound, motivoParada?: string): string {
  if (roundFinal.erroReversao) return `Refino encerrado: ${roundFinal.erroReversao}`;
  if (roundFinal.naoConferido) return 'Refino encerrado: não conferido';
  if (roundFinal.formaMedida?.status === 'nao_conferida') return 'Refino encerrado: forma não conferida';
  if (roundFinal.aprovado) return 'Modelo aprovado nos critérios de qualidade';
  return `Refino encerrado: ${motivoParada ?? 'melhor versão entregue'}`;
}

export interface EstadoImagemEtapa {
  readonly referencias: ChatReferenceCard | null;
  readonly imagensUsuario: readonly ChatImage[];
  readonly familiaId: string | null;
  ultimaFotoMovel: ChatImage | null;
  readonly ultimaComparacao: ChatImage | null;
}

/** Obtém a imagem apropriada para anexar ao cartão de cada etapa (a..d). */
export async function obterImagemParaEtapa(
  estado: EstadoImagemEtapa,
  stage: ChatMovelStage,
  capturar?: (req: CaptureRequest) => Promise<CaptureResult>,
): Promise<ChatImage | undefined> {
  if (stage === 'referencias') {
    const thumb = estado.referencias?.itens.find((i) => i.thumbnail?.mime === 'image/png')?.thumbnail;
    if (thumb && thumb.mime === 'image/png') {
      return { mime: 'image/png', base64: thumb.base64, caption: thumb.caption ?? 'Referência' };
    }
    return estado.imagensUsuario[0];
  }
  if (stage === 'final') {
    if (estado.ultimaComparacao) return estado.ultimaComparacao;
    if (estado.ultimaFotoMovel) return estado.ultimaFotoMovel;
  }
  if (stage === 'volume' || stage === 'pecas') {
    if (estado.ultimaFotoMovel) return estado.ultimaFotoMovel;
  }
  if (estado.familiaId && capturar) {
    try {
      const cap = await capturar({ kind: 'movel', familiaId: estado.familiaId, vista: 'perspectiva' });
      if (cap.mime === 'image/png' && cap.base64) {
        const img: ChatImage = {
          mime: 'image/png',
          base64: cap.base64,
          width: cap.width,
          height: cap.height,
          caption: `Etapa (${stage}): prévia do modelo`,
        };
        estado.ultimaFotoMovel = img;
        return img;
      }
    } catch {
      // Sem render disponível neste ambiente.
    }
  }
  return undefined;
}

export function montarMensagensCorrecaoRefino(opts: {
  readonly round: ChatRefinementRound;
  readonly formaMedida?: ChatFormaMedida;
  readonly defeitosMedidos: readonly ChatDefeitoMedido[];
  readonly defeitos: readonly ChatReviewDefect[];
  readonly temVisao: boolean;
  readonly imgRodada?: ChatImage;
  readonly assistantText: string;
}): readonly WireMessage[] {
  const { round, formaMedida, defeitosMedidos, defeitos } = opts;
  const blocoForma =
    formaMedida?.status === 'nao_conferida'
      ? `FORMA NÃO CONFERIDA: ${formaMedida.motivo ?? 'sem câmera confiável'}.\n`
      : formaMedida?.status === 'reprovada'
        ? `FORMA REPROVADA PELA MEDIDA: ${formaMedida.motivo ?? 'contorno fora do limite'}.\n`
        : '';
  const listaMedidos = formatarDefeitosMedidosParaIa(defeitosMedidos);
  const listaDefeitos = defeitos
    .slice(0, 5)
    .map((d, i) => `${i + 1}. [${d.gravidade}] (${d.grupo}) ${d.descricao}${d.correcao ? ` — ${d.correcao}` : ''}`)
    .join('\n');
  const foco =
    formaMedida?.status === 'reprovada' || round.priorizarSilhueta
      ? 'PRIORIDADE: corrija a forma/contorno antes de detalhes.\n'
      : '';
  const secaoDefeitos = [
    ...(listaMedidos ? [`Defeitos medidos (mais graves primeiro):\n${listaMedidos}`] : []),
    ...(listaDefeitos ? [`Outros defeitos:\n${listaDefeitos}`] : []),
  ].join('\n\n');
  const partes: ChatContentPart[] = [
    {
      type: 'text',
      text: `REFINO AUTÔNOMO (rodada ${round.rodada}/${round.maxRodadas}):\n${foco}${blocoForma}${secaoDefeitos || 'Ajuste os desvios de medida e acabamento encontrados.'}`,
    },
  ];
  if (opts.temVisao && opts.imgRodada) {
    partes.push({ type: 'image_url', image_url: { url: `data:${opts.imgRodada.mime};base64,${opts.imgRodada.base64}` } });
  }
  return [
    ...(opts.assistantText ? [{ role: 'assistant' as const, content: opts.assistantText }] : []),
    { role: 'user', content: partes },
  ];
}
