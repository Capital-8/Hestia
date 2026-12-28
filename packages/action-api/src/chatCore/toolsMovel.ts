/** Helpers das ferramentas de móveis e comparação no chat (`chatCore/tools.ts`). */

import { CHAT_LIMITS, CHAT_MOVEL_STAGES, type ChatDiffMedida, type ChatMovelStage, type ChatVisualCapture } from '../chat.ts';
import type { CaptureKind, CaptureRequest } from '../capture.ts';
import { ActionError, type JsonValue } from '../types.ts';
import { isRecord } from './util.ts';
import type { ChatToolOutcome, ChatToolPorts } from './tools.ts';

export function legendaDaCaptura(kind: CaptureKind, request: CaptureRequest): string {
  if (kind === 'movel') return `Móvel (${request.familiaId ?? '?'}) — ${request.vista ?? 'perspectiva'}`;
  if (kind === 'plan') return `Planta — ${request.levelId ?? ''}`.trim();
  if (kind === 'section') return `Corte — ${request.sectionId ?? ''}`.trim();
  if (kind === 'sheet') return `Prancha — ${request.sheetId ?? ''}`.trim();
  return 'Perspectiva 3D';
}

export function extrairImagemVisualGenerica(id: string, valor: unknown): readonly ChatVisualCapture[] {
  if (!isRecord(valor) || typeof valor.imagemBase64 !== 'string') return [];
  const b64 = valor.imagemBase64;
  if (b64.length === 0 || b64.length > CHAT_LIMITS.maxImageBase64) return [];
  const label = id === 'criador.tracar' ? 'Traçado na referência' : id === 'criador.referencia' ? 'Referência aberta' : `Imagem (${id})`;
  return [{
    kind: 'movel',
    label,
    image: {
      mime: 'image/png',
      base64: b64,
      ...(typeof valor.width === 'number' ? { width: valor.width } : {}),
      ...(typeof valor.height === 'number' ? { height: valor.height } : {}),
      caption: label,
    },
  }];
}

export function extrairComparacaoVisual(
  id: string,
  base: Record<string, unknown>,
  resultado: unknown,
  saidaFn: (detail: string, result: JsonValue) => ChatToolOutcome,
): ChatToolOutcome | null {
  if (id !== 'criador.comparar' || !isRecord(resultado) || typeof resultado.imagemBase64 !== 'string') return null;
  const b64 = resultado.imagemBase64;
  const resto = { ...resultado };
  delete resto.imagemBase64;
  const vista = typeof resto.vista === 'string' ? resto.vista : 'perspectiva';
  const label = `Comparação lado a lado — ${vista}`;
  const width = typeof resto.width === 'number' ? resto.width : undefined;
  const height = typeof resto.height === 'number' ? resto.height : undefined;
  const visualCaptures: ChatVisualCapture[] =
    b64.length > 0 && b64.length <= CHAT_LIMITS.maxImageBase64
      ? [{
          kind: 'comparacao',
          label,
          image: {
            mime: 'image/png',
            base64: b64,
            ...(width === undefined ? {} : { width }),
            ...(height === undefined ? {} : { height }),
            caption: label,
          },
        }]
      : [];
  const baseLimpa = { ...base, result: resto, applied: false } as unknown as JsonValue;
  return { ...saidaFn(`comparação (${vista})`, baseLimpa), ...(visualCaptures.length ? { visualCaptures } : {}) };
}

export async function executarBuscaRef(
  params: { readonly fabricante?: string; readonly modelo?: string; readonly ano?: string; readonly tipoPeca: string },
  portas: ChatToolPorts,
  saidaFn: (detail: string, result: JsonValue) => ChatToolOutcome,
): Promise<ChatToolOutcome> {
  const buscarReferencia = portas.buscarReferencia ?? portas.contexto?.buscarReferencia;
  if (!buscarReferencia) {
    return saidaFn('sem busca neste host', {
      disponivel: false,
      motivo: 'sem_busca',
      instrucao: 'Avise que este provedor/modelo não tem busca na internet e peça foto ou ficha e uma medida real.',
    });
  }
  const resultado = await buscarReferencia(params);
  const visualCaptures =
    isRecord(resultado) && Array.isArray(resultado.visualCaptures)
      ? (resultado.visualCaptures as unknown as readonly ChatVisualCapture[])
      : undefined;
  let limpo: JsonValue = resultado;
  if (isRecord(resultado) && 'visualCaptures' in resultado) {
    const copia: Record<string, JsonValue> = {};
    for (const [k, v] of Object.entries(resultado)) {
      if (k !== 'visualCaptures') copia[k] = v;
    }
    limpo = copia;
  }
  return {
    ...saidaFn(`busca: ${[params.fabricante, params.modelo, params.ano, params.tipoPeca].filter(Boolean).join(' ')}`, limpo),
    ...(visualCaptures && visualCaptures.length > 0 ? { visualCaptures } : {}),
  };
}

export async function executarEtapaMovel(
  dados: {
    readonly stage: string;
    readonly title: string;
    readonly summary?: string;
    readonly diffsMm?: readonly ChatDiffMedida[];
  },
  portas: ChatToolPorts,
  saidaFn: (detail: string, result: JsonValue) => ChatToolOutcome,
): Promise<ChatToolOutcome> {
  if (!(CHAT_MOVEL_STAGES as readonly string[]).includes(dados.stage)) {
    throw new ActionError('invalid_params', `etapa inválida: "${dados.stage}"`);
  }
  const registrarEtapa = portas.registrarEtapa ?? portas.contexto?.registrarEtapa;
  if (!registrarEtapa) {
    return saidaFn(`etapa ${dados.stage}`, { stage: dados.stage, title: dados.title, confirmado: true });
  }
  const obterImagem = portas.obterImagemEtapa ?? portas.contexto?.obterImagemEtapa;
  const image = obterImagem ? await obterImagem(dados.stage as ChatMovelStage) : undefined;
  const res = await registrarEtapa({
    stage: dados.stage as ChatMovelStage,
    title: dados.title,
    ...(dados.summary === undefined ? {} : { summary: dados.summary }),
    ...(dados.diffsMm === undefined ? {} : { diffsMm: dados.diffsMm }),
    ...(image === undefined ? {} : { image }),
  });
  return saidaFn(`etapa ${dados.stage}: ${res.decisao.confirmado ? 'confirmada' : 'correção'}`, {
    stageId: res.stageId,
    stage: dados.stage,
    ...res.decisao,
  } as unknown as JsonValue);
}
