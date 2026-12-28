/** Parsers puros para eventos e tipos de móveis/referências no cliente do chat. */

import {
  CHAT_LIMITS,
  CHAT_MOVEL_STAGES,
  CHAT_REFERENCE_BADGES,
  CHAT_REVIEW_GROUPS,
  validarUrlExternaSegura,
  type ChatDefeitoMedido,
  type ChatDiffMedida,
  type ChatErroFotoMedida,
  type ChatEvent,
  type ChatFormaMedida,
  type ChatFormaStatus,
  type ChatImage,
  type ChatMovelStage,
  type ChatReferenceBadge,
  type ChatReferenceCard,
  type ChatReferenceItem,
  type ChatRefThumbnail,
  type ChatRefinementRound,
  type ChatReviewDefect,
  type ChatReviewGroup,
  type ChatReviewScores,
  type ChatReviewSeverity,
} from '@hestia/action-api';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function lerImagemChat(valor: unknown): ChatImage | null {
  if (!isRecord(valor) || valor.mime !== 'image/png' || typeof valor.base64 !== 'string') return null;
  if (valor.base64.length === 0 || valor.base64.length > CHAT_LIMITS.maxImageBase64) return null;
  const caption = typeof valor.caption === 'string' && valor.caption.trim() ? valor.caption.trim().slice(0, 200) : undefined;
  return {
    mime: 'image/png',
    base64: valor.base64,
    ...(typeof valor.width === 'number' && Number.isFinite(valor.width) ? { width: valor.width } : {}),
    ...(typeof valor.height === 'number' && Number.isFinite(valor.height) ? { height: valor.height } : {}),
    ...(caption ? { caption } : {}),
  };
}

function lerMedidasRecord(valor: unknown): Record<string, number> {
  if (!isRecord(valor)) return {};
  const saida: Record<string, number> = {};
  for (const [k, v] of Object.entries(valor)) {
    if (typeof v === 'number' && Number.isFinite(v)) saida[k.slice(0, 60)] = v;
  }
  return saida;
}

function lerDiffsMm(valor: unknown): ChatDiffMedida[] {
  if (!Array.isArray(valor)) return [];
  const out: ChatDiffMedida[] = [];
  for (const item of valor.slice(0, 20)) {
    if (!isRecord(item) || typeof item.nome !== 'string') continue;
    const fichaMm = typeof item.fichaMm === 'number' && Number.isFinite(item.fichaMm) ? item.fichaMm : null;
    const modeloMm = typeof item.modeloMm === 'number' && Number.isFinite(item.modeloMm) ? item.modeloMm : null;
    const diferencaMm = typeof item.diferencaMm === 'number' && Number.isFinite(item.diferencaMm) ? item.diferencaMm : null;
    const diferencaPct = typeof item.diferencaPct === 'number' && Number.isFinite(item.diferencaPct) ? item.diferencaPct : null;
    if (fichaMm === null || modeloMm === null || diferencaMm === null || diferencaPct === null) continue;
    out.push({ nome: item.nome.slice(0, 80), fichaMm, modeloMm, diferencaMm, diferencaPct });
  }
  return out;
}

export function lerThumbRef(valor: unknown): ChatRefThumbnail | null {
  if (!isRecord(valor) || typeof valor.base64 !== 'string') return null;
  if (valor.mime !== 'image/png' && valor.mime !== 'image/jpeg' && valor.mime !== 'image/webp') return null;
  if (valor.base64.length === 0 || valor.base64.length > 6_000_000) return null;
  const caption = typeof valor.caption === 'string' && valor.caption.trim() ? valor.caption.trim().slice(0, 200) : undefined;
  return {
    mime: valor.mime,
    base64: valor.base64,
    ...(typeof valor.width === 'number' && Number.isFinite(valor.width) ? { width: valor.width } : {}),
    ...(typeof valor.height === 'number' && Number.isFinite(valor.height) ? { height: valor.height } : {}),
    ...(caption ? { caption } : {}),
  };
}

export function lerCardReferencias(valor: unknown): ChatReferenceCard | null {
  if (!isRecord(valor) || typeof valor.cardId !== 'string' || typeof valor.titulo !== 'string') return null;
  const itens = Array.isArray(valor.itens)
    ? valor.itens.slice(0, 20).map(lerItemRef).filter((x): x is ChatReferenceItem => x !== null)
    : [];
  return {
    cardId: valor.cardId.slice(0, 80),
    titulo: valor.titulo.slice(0, 160),
    itens,
    medidasUsadas: lerMedidasRecord(valor.medidasUsadas),
    ...(typeof valor.semBusca === 'boolean' ? { semBusca: valor.semBusca } : {}),
    ...(typeof valor.motivoSemBusca === 'string' ? { motivoSemBusca: valor.motivoSemBusca.slice(0, 300) } : {}),
  };
}

function lerItemRef(valor: unknown): ChatReferenceItem | null {
  if (!isRecord(valor) || typeof valor.id !== 'string' || typeof valor.title !== 'string') return null;
  const selo: ChatReferenceBadge = CHAT_REFERENCE_BADGES.find((b) => b === valor.selo) ?? 'estimado';
  const origem = valor.origem === 'usuario' ? 'usuario' : 'busca';
  const urlRaw = typeof valor.url === 'string' ? valor.url : undefined;
  const urlSegura = urlRaw && validarUrlExternaSegura(urlRaw).ok ? urlRaw : undefined;
  const thumbnail = valor.thumbnail ? lerThumbRef(valor.thumbnail) : null;
  const medidasMm = lerMedidasRecord(valor.medidasMm);
  return {
    id: valor.id.slice(0, 80),
    title: valor.title.slice(0, 160),
    ...(typeof valor.fabricante === 'string' ? { fabricante: valor.fabricante.slice(0, 80) } : {}),
    ...(typeof valor.modelo === 'string' ? { modelo: valor.modelo.slice(0, 100) } : {}),
    ...(typeof valor.ano === 'string' ? { ano: valor.ano.slice(0, 32) } : {}),
    ...(typeof valor.tipoPeca === 'string' ? { tipoPeca: valor.tipoPeca.slice(0, 80) } : {}),
    ...(urlSegura ? { url: urlSegura } : {}),
    selo,
    ...(thumbnail ? { thumbnail } : {}),
    ...(typeof valor.semImagem === 'boolean' ? { semImagem: valor.semImagem } : {}),
    ...(Object.keys(medidasMm).length > 0 ? { medidasMm } : {}),
    origem,
  };
}

function lerNotas(valor: unknown): ChatReviewScores | undefined {
  if (!isRecord(valor)) return undefined;
  const nota = (g: ChatReviewGroup): number | null => {
    const n = valor[g];
    return typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.min(10, n)) : null;
  };
  const saida: Record<ChatReviewGroup, number> = {
    silhueta: nota('silhueta') ?? 0,
    vaosApoios: nota('vaosApoios') ?? 0,
    volumes: nota('volumes') ?? 0,
    pecas: nota('pecas') ?? 0,
    materiais: nota('materiais') ?? 0,
  };
  return saida;
}

function lerDefeitos(valor: unknown): ChatReviewDefect[] {
  if (!Array.isArray(valor)) return [];
  const out: ChatReviewDefect[] = [];
  for (const d of valor.slice(0, 30)) {
    if (!isRecord(d) || typeof d.descricao !== 'string') continue;
    const gravidade: ChatReviewSeverity =
      d.gravidade === 'grave' || d.gravidade === 'importante' || d.gravidade === 'menor' ? d.gravidade : 'importante';
    const grupo: ChatReviewGroup = CHAT_REVIEW_GROUPS.find((g) => g === d.grupo) ?? 'pecas';
    out.push({
      gravidade,
      grupo,
      descricao: d.descricao.slice(0, 300),
      ...(typeof d.correcao === 'string' ? { correcao: d.correcao.slice(0, 300) } : {}),
    });
  }
  return out;
}

function lerFormaMedida(valor: unknown): ChatFormaMedida | undefined {
  if (!isRecord(valor)) return undefined;
  const st = valor.status;
  if (st !== 'aprovada' && st !== 'reprovada' && st !== 'nao_conferida') return undefined;
  const status: ChatFormaStatus = st;
  const errosFotos: ChatErroFotoMedida[] = Array.isArray(valor.errosFotos)
    ? valor.errosFotos.slice(0, 12).filter(isRecord).filter((e) => typeof e.foto === 'string').map((e) => ({
        foto: String(e.foto).slice(0, 80),
        cameraConfiavel: e.cameraConfiavel === true,
        medioMm: typeof e.medioMm === 'number' && Number.isFinite(e.medioMm) ? e.medioMm : null,
        maxMm: typeof e.maxMm === 'number' && Number.isFinite(e.maxMm) ? e.maxMm : null,
        ...(typeof e.tamanhoMm === 'number' && Number.isFinite(e.tamanhoMm) ? { tamanhoMm: e.tamanhoMm } : {}),
        ...(typeof e.medioPct === 'number' && Number.isFinite(e.medioPct) ? { medioPct: e.medioPct } : {}),
        ...(typeof e.maxPct === 'number' && Number.isFinite(e.maxPct) ? { maxPct: e.maxPct } : {}),
        ...(typeof e.motivo === 'string' && e.motivo.trim() ? { motivo: e.motivo.slice(0, 300) } : {}),
      }))
    : [];
  const defeitosMedidos: ChatDefeitoMedido[] = Array.isArray(valor.defeitosMedidos)
    ? valor.defeitosMedidos.slice(0, 5).filter(isRecord).map((d) => ({
        tipo: typeof d.tipo === 'string' ? d.tipo.slice(0, 80) : 'forma',
        gravidade: typeof d.gravidade === 'number' && Number.isFinite(d.gravidade) ? d.gravidade : 0.5,
        ...(typeof d.corpo === 'string' && d.corpo.trim() ? { corpo: d.corpo.slice(0, 80) } : {}),
        onde: typeof d.onde === 'string' ? d.onde.slice(0, 180) : 'móvel',
        medida: typeof d.medida === 'string' ? d.medida.slice(0, 180) : '',
        sugestao: typeof d.sugestao === 'string' ? d.sugestao.slice(0, 240) : '',
      }))
    : [];
  return {
    status,
    tamanhoMm: typeof valor.tamanhoMm === 'number' && Number.isFinite(valor.tamanhoMm) ? valor.tamanhoMm : 0,
    limiteMedioPct: typeof valor.limiteMedioPct === 'number' && Number.isFinite(valor.limiteMedioPct) ? valor.limiteMedioPct : 2.0,
    limiteMaxPct: typeof valor.limiteMaxPct === 'number' && Number.isFinite(valor.limiteMaxPct) ? valor.limiteMaxPct : 4.5,
    errosFotos,
    defeitosMedidos,
    ...(typeof valor.motivo === 'string' && valor.motivo.trim() ? { motivo: valor.motivo.slice(0, 300) } : {}),
    ...(typeof valor.duracaoMs === 'number' && Number.isFinite(valor.duracaoMs) && valor.duracaoMs >= 0 ? { duracaoMs: Math.floor(valor.duracaoMs) } : {}),
  };
}

export function parseEventoMovel(data: Record<string, unknown>, threadId: string): ChatEvent | null {
  if (data.type === 'stage') {
    const stage: ChatMovelStage | undefined = CHAT_MOVEL_STAGES.find((s) => s === data.stage);
    if (!stage || typeof data.stageId !== 'string' || typeof data.title !== 'string') return null;
    const diffsMm = lerDiffsMm(data.diffsMm);
    const image = data.image ? lerImagemChat(data.image) : null;
    return {
      type: 'stage',
      threadId,
      stageId: data.stageId.slice(0, 80),
      stage,
      title: data.title.slice(0, 160),
      ...(typeof data.summary === 'string' ? { summary: data.summary.slice(0, 800) } : {}),
      ...(typeof data.awaitingConfirm === 'boolean' ? { awaitingConfirm: data.awaitingConfirm } : {}),
      ...(diffsMm.length > 0 ? { diffsMm } : {}),
      ...(image ? { image } : {}),
    };
  }
  if (data.type === 'references' && isRecord(data.card)) {
    const card = lerCardReferencias(data.card);
    return card ? { type: 'references', threadId, card } : null;
  }
  if (data.type === 'refinement' && isRecord(data.round)) {
    const r = data.round;
    if (typeof r.rodada !== 'number' || typeof r.maxRodadas !== 'number' || typeof r.familiaId !== 'string') return null;
    const notas = lerNotas(r.notas);
    const formaMedida = lerFormaMedida(r.formaMedida);
    const imagem = r.imagem ? lerImagemChat(r.imagem) : null;
    const round: ChatRefinementRound = {
      rodada: Math.max(1, Math.floor(r.rodada)),
      maxRodadas: Math.max(1, Math.floor(r.maxRodadas)),
      familiaId: r.familiaId.slice(0, 80),
      ...(notas ? { notas } : {}),
      ...(formaMedida ? { formaMedida } : {}),
      defeitos: lerDefeitos(r.defeitos),
      medidas: lerDiffsMm(r.medidas),
      aprovado: r.aprovado === true,
      ...(typeof r.naoConferido === 'boolean' ? { naoConferido: r.naoConferido } : {}),
      ...(typeof r.motivoNaoConferido === 'string' ? { motivoNaoConferido: r.motivoNaoConferido.slice(0, 300) } : {}),
      ...(typeof r.revertidoPara === 'number' ? { revertidoPara: Math.floor(r.revertidoPara) } : {}),
      ...(typeof r.erroReversao === 'string' ? { erroReversao: r.erroReversao.slice(0, 300) } : {}),
      ...(typeof r.motivoParada === 'string' ? { motivoParada: r.motivoParada.slice(0, 240) } : {}),
      ...(typeof r.custoRodadaUsd === 'number' && Number.isFinite(r.custoRodadaUsd) ? { custoRodadaUsd: r.custoRodadaUsd } : {}),
      ...(typeof r.custoAcumuladoUsd === 'number' && Number.isFinite(r.custoAcumuladoUsd) ? { custoAcumuladoUsd: r.custoAcumuladoUsd } : {}),
      ...(typeof r.custoEstimado === 'boolean' ? { custoEstimado: r.custoEstimado } : {}),
      ...(typeof r.decorridoMs === 'number' && Number.isFinite(r.decorridoMs) && r.decorridoMs >= 0 ? { decorridoMs: Math.floor(r.decorridoMs) } : {}),
      ...(typeof r.priorizarSilhueta === 'boolean' ? { priorizarSilhueta: r.priorizarSilhueta } : {}),
      ...(imagem ? { imagem } : {}),
    };
    return { type: 'refinement', threadId, round };
  }
  if (data.type === 'searchConsent') {
    if (typeof data.consentId !== 'string' || typeof data.provider !== 'string' || typeof data.query !== 'string') return null;
    return {
      type: 'searchConsent',
      threadId,
      consentId: data.consentId.slice(0, 80),
      provider: data.provider.slice(0, 80),
      model: typeof data.model === 'string' ? data.model.slice(0, 120) : '',
      query: data.query.slice(0, 200),
    };
  }
  return null;
}
