/**
 * Conferência visual automática do Arquiteto: depois de uma construção grande, captura a planta de cada pavimento,
 * uma perspectiva 3D externa e um corte (se houver), em tamanho enxuto, e devolve as imagens ao modelo com um roteiro
 * curto de conferência. No máximo uma rodada por pedido; sem visão ou com a opção desligada, a etapa é pulada em silêncio.
 */

import type { CaptureCamera, CaptureRequest, CaptureResult } from '../capture.ts';
import { CHAT_LIMITS, type ChatImage, type ChatVisualCapture } from '../chat.ts';
import type { JsonValue } from '../types.ts';
import { aplicacaoEfetiva } from './criticoFiscal.ts';
import { isRecord } from './util.ts';
import type { ChatContentPart, WireMessage } from './wire.ts';

/** Tamanho enxuto das capturas da conferência (menor que o padrão 1600x1200; não trava a interface). */
export const CAPTURA_VISUAL = { width: 640, height: 480 } as const;
/** Teto de rodadas visuais por pedido. */
export const MAX_RODADAS_VISUAIS = 1;
/** Ações de alto nível que sempre contam como construção grande. */
export const ACOES_CONSTRUCAO_GRANDE: readonly string[] = ['casa.criar', 'sobrado.criar', 'ambiente.completo'];
/** Ações estruturais avulsas: várias delas no mesmo pedido também disparam a conferência. */
export const ACOES_PAREDE_ABERTURA: readonly string[] = ['parede.criar', 'abertura.criar'];
/** Quantidade mínima de paredes/aberturas aplicadas para contar como construção grande. */
export const LIMIAR_PAREDES_ABERTURAS = 4;

export const IDIOMAS_CONFERENCIA_VISUAL = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const;
export type IdiomaConferenciaVisual = (typeof IDIOMAS_CONFERENCIA_VISUAL)[number];

export interface TextosConferenciaVisual {
  readonly cabecalho: string;
  readonly roteiroTitulo: string;
  readonly roteiro: readonly [string, string, string, string, string, string];
  readonly instrucao: string;
  readonly alteracoesAplicadas: string;
  readonly legendaPlanta: (nome: string) => string;
  readonly legenda3d: string;
  readonly legendaCorte: (nome: string) => string;
}

const PT: TextosConferenciaVisual = {
  cabecalho: 'Conferência visual automática (rodada 1/1). Veja as capturas em anexo:',
  roteiroTitulo: 'Confira especialmente:',
  roteiro: [
    'parede flutuando',
    'ambiente sem porta',
    'porta batendo em parede',
    'escada sem chegada',
    'telhado desencontrado',
    'mobília sobreposta',
  ],
  instrucao:
    'Diga brevemente o que viu em cada imagem e corrija o que estiver errado usando hestia_action com apply:true. ' +
    'Se estiver tudo certo, apenas confirme.',
  alteracoesAplicadas: 'Alterações aplicadas.',
  legendaPlanta: (nome) => `Planta — ${nome}`,
  legenda3d: 'Perspectiva 3D externa',
  legendaCorte: (nome) => `Corte — ${nome}`,
};

const EN: TextosConferenciaVisual = {
  cabecalho: 'Automatic visual check (round 1/1). See the attached captures:',
  roteiroTitulo: 'Check especially:',
  roteiro: [
    'floating wall',
    'room without a door',
    'door hitting a wall',
    'stair without a landing',
    'misaligned roof',
    'overlapping furniture',
  ],
  instrucao:
    'Briefly say what you saw in each image and fix anything wrong using hestia_action with apply:true. ' +
    'If everything looks right, just confirm.',
  alteracoesAplicadas: 'Changes applied.',
  legendaPlanta: (nome) => `Plan — ${nome}`,
  legenda3d: 'External 3D perspective',
  legendaCorte: (nome) => `Section — ${nome}`,
};

const ES: TextosConferenciaVisual = {
  cabecalho: 'Conferencia visual automática (ronda 1/1). Mira las capturas adjuntas:',
  roteiroTitulo: 'Revisa especialmente:',
  roteiro: [
    'pared flotando',
    'ambiente sin puerta',
    'puerta golpeando una pared',
    'escalera sin llegada',
    'tejado desalineado',
    'mobiliario superpuesto',
  ],
  instrucao:
    'Di brevemente qué viste en cada imagen y corrige lo que esté mal usando hestia_action con apply:true. ' +
    'Si todo está bien, solo confirma.',
  alteracoesAplicadas: 'Cambios aplicados.',
  legendaPlanta: (nome) => `Planta — ${nome}`,
  legenda3d: 'Perspectiva 3D externa',
  legendaCorte: (nome) => `Corte — ${nome}`,
};

const DE: TextosConferenciaVisual = {
  cabecalho: 'Automatische visuelle Prüfung (Runde 1/1). Sieh dir die beigefügten Aufnahmen an:',
  roteiroTitulo: 'Prüfe besonders:',
  roteiro: [
    'schwebende Wand',
    'Raum ohne Tür',
    'Tür stößt an eine Wand',
    'Treppe ohne Ankunft',
    'versetzter Dach',
    'überlappende Möbel',
  ],
  instrucao:
    'Sage kurz, was du auf jedem Bild siehst, und korrigiere Fehler mit hestia_action und apply:true. ' +
    'Wenn alles stimmt, bestätige es nur.',
  alteracoesAplicadas: 'Änderungen angewendet.',
  legendaPlanta: (nome) => `Grundriss — ${nome}`,
  legenda3d: 'Externe 3D-Perspektive',
  legendaCorte: (nome) => `Schnitt — ${nome}`,
};

const FR: TextosConferenciaVisual = {
  cabecalho: 'Contrôle visuel automatique (manche 1/1). Consultez les captures jointes :',
  roteiroTitulo: 'Vérifiez surtout :',
  roteiro: [
    'mur flottant',
    'pièce sans porte',
    'porte heurtant un mur',
    'escalier sans arrivée',
    'toiture décalée',
    'mobilier superposé',
  ],
  instrucao:
    'Dites brièvement ce que vous avez vu sur chaque image et corrigez ce qui ne va pas avec hestia_action et apply:true. ' +
    'Si tout est correct, confirmez simplement.',
  alteracoesAplicadas: 'Modifications appliquées.',
  legendaPlanta: (nome) => `Plan — ${nome}`,
  legenda3d: 'Perspective 3D externe',
  legendaCorte: (nome) => `Coupe — ${nome}`,
};

const IT: TextosConferenciaVisual = {
  cabecalho: 'Controllo visivo automatico (turno 1/1). Guarda le catture allegate:',
  roteiroTitulo: 'Controlla soprattutto:',
  roteiro: [
    'parete fluttuante',
    'ambiente senza porta',
    'porta che urta una parete',
    'scala senza arrivo',
    'tetto disallineato',
    'arredi sovrapposti',
  ],
  instrucao:
    'Di breve cosa hai visto in ogni immagine e correggi gli errori con hestia_action e apply:true. ' +
    'Se è tutto corretto, conferma soltanto.',
  alteracoesAplicadas: 'Modifiche applicate.',
  legendaPlanta: (nome) => `Pianta — ${nome}`,
  legenda3d: 'Prospettiva 3D esterna',
  legendaCorte: (nome) => `Sezione — ${nome}`,
};

const PL: TextosConferenciaVisual = {
  cabecalho: 'Automatyczna kontrola wizualna (runda 1/1). Obejrzyj załączone zrzuty:',
  roteiroTitulo: 'Sprawdź szczególnie:',
  roteiro: [
    'unosząca się ściana',
    'pomieszczenie bez drzwi',
    'drzwi uderzające w ścianę',
    'schody bez podestu docelowego',
    'rozjechany dach',
    'nachodzące na siebie meble',
  ],
  instrucao:
    'Krótko powiedz, co widzisz na każdym obrazie, i popraw błędy za pomocą hestia_action z apply:true. ' +
    'Jeśli wszystko jest w porządku, po prostu potwierdź.',
  alteracoesAplicadas: 'Zmiany zastosowane.',
  legendaPlanta: (nome) => `Rzut — ${nome}`,
  legenda3d: 'Zewnętrzna perspektywa 3D',
  legendaCorte: (nome) => `Przekrój — ${nome}`,
};

const TEXTOS: Readonly<Record<IdiomaConferenciaVisual, TextosConferenciaVisual>> = {
  pt: PT,
  en: EN,
  es: ES,
  de: DE,
  fr: FR,
  it: IT,
  pl: PL,
};

export function textosConferenciaVisual(lang: IdiomaConferenciaVisual = 'pt'): TextosConferenciaVisual {
  return TEXTOS[lang] ?? PT;
}

export interface EstadoConstrucaoVisual {
  readonly grande: boolean;
  readonly paredesAberturas: number;
}

export const ESTADO_CONSTRUCAO_VISUAL_INICIAL: EstadoConstrucaoVisual = { grande: false, paredesAberturas: 0 };

function resultadoDaFerramenta(saida: unknown): Record<string, unknown> | null {
  if (!isRecord(saida)) return null;
  if (isRecord(saida.result)) return saida.result;
  return saida;
}

/** Acumula o que foi efetivamente aplicado no pedido para decidir se houve construção grande. */
export function registrarConstrucaoVisual(
  estado: EstadoConstrucaoVisual,
  nomeFerramenta: string,
  saida: unknown,
): EstadoConstrucaoVisual {
  if (!aplicacaoEfetiva(nomeFerramenta, saida)) return estado;
  const res = resultadoDaFerramenta(saida);
  const acao = typeof res?.id === 'string' ? res.id : '';
  if (ACOES_CONSTRUCAO_GRANDE.includes(acao)) return { grande: true, paredesAberturas: estado.paredesAberturas };
  if (ACOES_PAREDE_ABERTURA.includes(acao)) {
    const quantidade =
      typeof res?.appliedCommands === 'number' && Number.isFinite(res.appliedCommands) && res.appliedCommands > 0
        ? Math.floor(res.appliedCommands)
        : 1;
    return { grande: estado.grande, paredesAberturas: estado.paredesAberturas + quantidade };
  }
  return estado;
}

/** Uma construção grande é casa/sobrado/ambiente completo ou várias paredes/aberturas aplicadas no pedido. */
export function construcaoVisualGrande(estado: EstadoConstrucaoVisual): boolean {
  return estado.grande || estado.paredesAberturas >= LIMIAR_PAREDES_ABERTURAS;
}

/**
 * O modelo aceita imagens? Um valor explícito do host manda; senão o identificador precisa trazer uma marca genérica
 * de visão (`vision`, `vl`, `vlm`, `omni`, `multimodal`, `image`) e não pode ser de texto/embeddings/áudio.
 */
export function modeloTemVisao(modelo: string | undefined | null, declarado?: boolean): boolean {
  if (typeof declarado === 'boolean') return declarado;
  const id = typeof modelo === 'string' ? modelo.trim().toLowerCase() : '';
  if (!id) return false;
  const token = /(^|[-_/. ])(text|embed|embedding|rerank|tts|whisper|audio)([-_/. ]|$)/;
  if (token.test(id)) return false;
  return /(^|[-_/. ])(vision|vl|vlm|omni|multimodal|image)([-_/. ]|$)/.test(id);
}

export interface CaixaVisual {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
}

function numeroFinito(valor: unknown): number | undefined {
  return typeof valor === 'number' && Number.isFinite(valor) ? valor : undefined;
}

function lerCaixa(valor: unknown): CaixaVisual | null {
  if (!isRecord(valor)) return null;
  const minX = numeroFinito(valor.minX);
  const minY = numeroFinito(valor.minY);
  const maxX = numeroFinito(valor.maxX);
  const maxY = numeroFinito(valor.maxY);
  const minZ = numeroFinito(valor.minZ);
  const maxZ = numeroFinito(valor.maxZ);
  if (
    minX === undefined ||
    minY === undefined ||
    maxX === undefined ||
    maxY === undefined ||
    minZ === undefined ||
    maxZ === undefined
  ) {
    return null;
  }
  if (!(maxX > minX) || !(maxY > minY)) return null;
  return { minX, minY, maxX, maxY, minZ, maxZ: Math.max(maxZ, minZ) };
}

/** Perspectiva 3D externa: câmera em diagonal acima, olhando para o centro da caixa do projeto. */
export function cameraExterna3d(caixa: CaixaVisual): CaptureCamera {
  const cx = (caixa.minX + caixa.maxX) / 2;
  const cy = (caixa.minY + caixa.maxY) / 2;
  const cz = (caixa.minZ + caixa.maxZ) / 2;
  const largura = caixa.maxX - caixa.minX;
  const profundidade = caixa.maxY - caixa.minY;
  const altura = Math.max(caixa.maxZ - caixa.minZ, 2.5);
  const diagonal = Math.max(largura, profundidade, altura) * 1.15;
  return {
    eye: { x: cx + diagonal, y: cy - diagonal, z: cz + diagonal * 0.75 },
    target: { x: cx, y: cy, z: cz },
    up: { x: 0, y: 0, z: 1 },
    fov: 45,
  };
}

interface NivelVisual { readonly id: string; readonly nome: string }
interface SecaoVisual { readonly id: string; readonly nome: string }

interface ResumoVisual {
  readonly levels: readonly NivelVisual[];
  readonly sections: readonly SecaoVisual[];
  readonly bounds: CaixaVisual | null;
}

function niveisDe(valor: unknown): NivelVisual[] {
  if (!isRecord(valor) || !Array.isArray(valor.levels)) return [];
  const saida: NivelVisual[] = [];
  for (const item of valor.levels) {
    if (!isRecord(item) || typeof item.id !== 'string' || !item.id.trim()) continue;
    const id = item.id.trim();
    const nome = typeof item.name === 'string' && item.name.trim() ? item.name.trim() : id;
    saida.push({ id, nome });
  }
  return saida;
}

function secoesDe(valor: unknown): SecaoVisual[] {
  if (!isRecord(valor) || !Array.isArray(valor.views)) return [];
  const saida: SecaoVisual[] = [];
  for (const item of valor.views) {
    if (!isRecord(item) || item.kind !== 'section' || typeof item.id !== 'string' || !item.id.trim()) continue;
    const id = item.id.trim();
    const nome = typeof item.name === 'string' && item.name.trim() ? item.name.trim() : id;
    saida.push({ id, nome });
  }
  return saida;
}

function resumoDe(valor: unknown): ResumoVisual {
  return {
    levels: niveisDe(valor),
    sections: secoesDe(valor),
    bounds: isRecord(valor) ? lerCaixa(valor.bounds) : null,
  };
}

function imagemDeCaptura(res: CaptureResult): ChatImage | null {
  if (!res || res.mime !== 'image/png' || typeof res.base64 !== 'string' || res.base64.length === 0) return null;
  if (res.base64.length > CHAT_LIMITS.maxImageBase64) return null;
  if (!(res.width > 0) || !(res.height > 0)) return null;
  return { mime: 'image/png', base64: res.base64, width: res.width, height: res.height };
}

export type DecisaoConferenciaVisual =
  | { readonly acao: 'done' }
  | { readonly acao: 'parado' }
  | {
      readonly acao: 'conferir';
      readonly rodadaVisual: number;
      readonly extraMessages: readonly WireMessage[];
    };

/**
 * Decide e executa a conferência visual de UMA resposta final: só age quando a opção está ligada, o modelo tem visão,
 * houve construção grande e ainda não houve rodada visual no pedido. Qualquer falha de captura é silenciosa.
 */
export async function avaliarConferenciaVisual(opts: {
  readonly consultar?: (kind: string, params: Readonly<Record<string, JsonValue>>) => Promise<JsonValue | undefined>;
  readonly capturar?: (request: CaptureRequest) => Promise<CaptureResult>;
  readonly conferirVisualmente: boolean;
  readonly temVisao: boolean;
  readonly construcaoGrande: boolean;
  readonly rodadaVisual: number;
  readonly stopped: () => boolean;
  readonly emitirCapturas: (captures: readonly ChatVisualCapture[]) => void;
  readonly assistantText: string;
  readonly lang?: IdiomaConferenciaVisual;
}): Promise<DecisaoConferenciaVisual> {
  if (!opts.conferirVisualmente || !opts.temVisao || !opts.construcaoGrande || !opts.capturar) return { acao: 'done' };
  if (opts.rodadaVisual >= MAX_RODADAS_VISUAIS) return { acao: 'done' };
  if (opts.stopped()) return { acao: 'parado' };
  let resumo: ResumoVisual = { levels: [], sections: [], bounds: null };
  if (opts.consultar) {
    try {
      const bruto = await opts.consultar('projeto.resumo', {});
      resumo = resumoDe(bruto);
      if (resumo.levels.length === 0) {
        const niveis = await opts.consultar('niveis.listar', {});
        resumo = { ...resumo, levels: niveisDe(niveis) };
      }
    } catch {
      resumo = { levels: [], sections: [], bounds: null };
    }
  }
  if (opts.stopped()) return { acao: 'parado' };

  interface Pedido {
    readonly kind: 'plan' | '3d' | 'section';
    readonly label: string;
    readonly request: CaptureRequest;
  }
  const pedidos: Pedido[] = [];
  for (const nivel of resumo.levels) {
    pedidos.push({
      kind: 'plan',
      label: nivel.nome,
      request: { kind: 'plan', levelId: nivel.id, width: CAPTURA_VISUAL.width, height: CAPTURA_VISUAL.height },
    });
  }
  const camera = resumo.bounds ? cameraExterna3d(resumo.bounds) : undefined;
  pedidos.push({
    kind: '3d',
    label: '3D',
    request: {
      kind: '3d',
      width: CAPTURA_VISUAL.width,
      height: CAPTURA_VISUAL.height,
      ...(camera ? { camera } : {}),
    },
  });
  const secao = resumo.sections[0];
  if (secao) {
    pedidos.push({
      kind: 'section',
      label: secao.nome,
      request: {
        kind: 'section',
        sectionId: secao.id,
        width: CAPTURA_VISUAL.width,
        height: CAPTURA_VISUAL.height,
      },
    });
  }

  const captures: ChatVisualCapture[] = [];
  for (const pedido of pedidos) {
    if (opts.stopped()) return { acao: 'parado' };
    if (captures.length >= CHAT_LIMITS.maxImages) break;
    await Promise.resolve();
    if (opts.stopped()) return { acao: 'parado' };
    try {
      const res = await opts.capturar(pedido.request);
      const image = imagemDeCaptura(res);
      if (!image) continue;
      captures.push({ kind: pedido.kind, label: pedido.label, image });
    } catch {
      // Captura indisponível (ex.: vista 3D não montada): segue para a próxima em silêncio.
    }
  }
  if (opts.stopped()) return { acao: 'parado' };
  if (captures.length === 0) return { acao: 'done' };

  opts.emitirCapturas(captures);

  const textos = textosConferenciaVisual(opts.lang ?? 'pt');
  const legendas = captures.map((captura, indice) => {
    const legenda =
      captura.kind === 'plan'
        ? textos.legendaPlanta(captura.label)
        : captura.kind === 'section'
          ? textos.legendaCorte(captura.label)
          : textos.legenda3d;
    return `${indice + 1}. ${legenda}`;
  });
  const roteiro = textos.roteiro.map((item, indice) => `${indice + 1}. ${item}`).join('\n');
  const texto = `${textos.cabecalho}\n${legendas.join('\n')}\n${textos.roteiroTitulo}\n${roteiro}\n${textos.instrucao}`;
  const partes: ChatContentPart[] = [{ type: 'text', text: texto }];
  for (const captura of captures) {
    partes.push({
      type: 'image_url',
      image_url: { url: `data:image/png;base64,${captura.image.base64}` },
    });
  }
  const proximaRodada = opts.rodadaVisual + 1;
  return {
    acao: 'conferir',
    rodadaVisual: proximaRodada,
    extraMessages: [
      { role: 'assistant', content: opts.assistantText || textos.alteracoesAplicadas },
      { role: 'user', content: partes },
    ],
  };
}
