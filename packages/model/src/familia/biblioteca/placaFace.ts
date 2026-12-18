/*
 * Face das placas de sinalização de emergência (módulo puro, sem interface nem render).
 * Devolve largura, altura e formas polígonais em mm, com origem no canto inferior esquerdo,
 * para servir à planta, ao 3D, ao PDF e ao DXF. Sem nomes de normas, órgãos ou terceiros.
 */
import type { Lang } from '../../i18n.ts';
import { CORES_PLACA } from './placaFaceCores.ts';
import { figuraDoConteudo, setaDaSaida, direcaoSaida, type TintaFigura } from './placaFaceFiguras.ts';
import { normalizarTextoPlaca } from './placaFaceFonte.ts';
import { ajustarTexto } from './placaFaceTextoLay.ts';
import { ajustarFormas, type CaixaFace } from './placaFaceGeom.ts';
import {
  CONTEUDOS_PLACA,
  type ConteudoPlaca,
  type FacePlaca,
  type FormaFace,
  type ModoFace,
  type SetaPlaca,
  type TecnologiaFace,
} from './placaFaceTipos.ts';

export { CORES_PLACA } from './placaFaceCores.ts';
export {
  CONTEUDOS_PLACA,
  FACES_PLACA,
  MONTAGENS_PLACA,
  MODOS_FACE,
  MODOS_PLANTA_PLACA,
  TECNOLOGIAS_FACE,
  type ConteudoPlaca,
  type FaceDaPlaca,
  type FacePlaca,
  type FormaFace,
  type ModoFace,
  type ModoPlantaPlaca,
  type MontagemPlaca,
  type PontoFace,
  type SetaPlaca,
  type TecnologiaFace,
} from './placaFaceTipos.ts';
export { temGlifoPlaca } from './placaFaceFonte.ts';

/** Tamanhos padrão de mercado (mm) oferecidos pelo painel e pelos tipos. */
export const TAMANHOS_PADRAO_PLACA = [
  { id: '250x160', largura: 250, altura: 160 },
  { id: '500x320', largura: 500, altura: 320 },
  { id: '200x100', largura: 200, altura: 100 },
  { id: '240x120', largura: 240, altura: 120 },
  { id: '300x150', largura: 300, altura: 150 },
  { id: '400x200', largura: 400, altura: 200 },
  { id: '600x300', largura: 600, altura: 300 },
  { id: '700x350', largura: 700, altura: 350 },
  { id: '1000x500', largura: 1000, altura: 500 },
] as const;

export interface OpcoesFacePlaca {
  conteudo: ConteudoPlaca;
  modo: ModoFace;
  texto?: string;
  /** Segunda linha opcional (idioma adicional), menor que a principal. */
  texto2?: string;
  lang: Lang;
  largura: number;
  altura: number;
  tecnologia: TecnologiaFace;
  /**
   * Prioridade ao texto (desenho em planta, em que a placa tem poucos mm de papel): margens e espaçamentos menores, figura mais estreita
   * ao lado do texto, só quebra nas palavras e usa a maiúscula maior. O 3D, o DXF e o IFC não usam (layout de placa real).
   */
  prioridadeTexto?: boolean;
}

export interface PartesFacePlaca {
  face: FacePlaca;
  figura: FormaFace[];
  texto: FormaFace[];
  texto2: FormaFace[];
  caixaFigura?: CaixaFace;
  caixaTexto?: CaixaFace;
  /** Escala da maiúscula principal (altura da maiúscula em mm). */
  escalaTexto?: number;
  /** Linhas em que o texto principal foi quebrado. */
  linhasTexto?: string[];
}

type TextoPorIdioma = Record<Lang, string>;

function textos(pt: string, en: string, es: string, de: string, fr: string, it: string, pl: string): TextoPorIdioma {
  return { pt, en, es, de, fr, it, pl };
}

const SAIDA = textos('SAÍDA', 'EXIT', 'SALIDA', 'AUSGANG', 'SORTIE', 'USCITA', 'WYJŚCIE');

const TEXTOS_POR_CONTEUDO: Record<ConteudoPlaca, TextoPorIdioma> = {
  saida_direita: SAIDA,
  saida_diag_sup_dir: SAIDA,
  saida_cima: SAIDA,
  saida_diag_sup_esq: SAIDA,
  saida_esquerda: SAIDA,
  saida_diag_inf_esq: SAIDA,
  saida_baixo: SAIDA,
  saida_diag_inf_dir: SAIDA,
  saida_escada_subindo: SAIDA,
  saida_escada_descendo: SAIDA,
  extintor: textos('EXTINTOR', 'FIRE EXTINGUISHER', 'EXTINTOR', 'FEUERLÖSCHER', 'EXTINCTEUR', 'ESTINTORE', 'GAŚNICA'),
  mangotinho: textos('MANGOTINHO', 'HOSE REEL', 'MANGUERA', 'SCHLAUCHHASPEL', 'ROBINET D\'INCENDIE', 'NASPO', 'WĄŻ POŻARNICZY'),
  abrigo_hidrante: textos(
    'ABRIGO DE HIDRANTE',
    'HYDRANT CABINET',
    'ARMARIO DE HIDRANTE',
    'HYDRANTKASTEN',
    'ARMOIRE D\'INCENDIE',
    'CASSETTA IDRANTE',
    'SZAFA HYDRANTOWA',
  ),
  alarme_sonoro: textos('ALARME SONORO', 'SOUNDER', 'ALARMA SONORA', 'SIGNALGEBER', 'ALARME SONORE', 'ALLARME SONORO', 'ALARM AKUSTYCZNY'),
  acionador_alarme: textos(
    'ACIONADOR DE ALARME',
    'MANUAL CALL POINT',
    'PULSADOR DE ALARMA',
    'BRANDMELDER',
    'DÉCLENCHEUR MANUEL',
    'PULSANTE DI ALLARME',
    'RĘCZNY PRZYCISK ALARMOWY',
  ),
  telefone_emergencia: textos(
    'TELEFONE DE EMERGÊNCIA',
    'EMERGENCY TELEPHONE',
    'TELÉFONO DE EMERGENCIA',
    'NOTRUF',
    'TÉLÉPHONE D\'URGENCE',
    'TELEFONO DI EMERGENZA',
    'TELEFON ALARMOWY',
  ),
  proibido_fumar: textos('PROIBIDO FUMAR', 'NO SMOKING', 'PROHIBIDO FUMAR', 'RAUCHEN VERBOTEN', 'DÉFENSE DE FUMER', 'VIETATO FUMARE', 'ZAKAZ PALENIA'),
  proibido_elevador_incendio: textos(
    'PROIBIDO USAR ELEVADOR EM CASO DE INCÊNDIO',
    'DO NOT USE LIFT IN CASE OF FIRE',
    'PROHIBIDO USAR EL ASCENSOR EN CASO DE INCENDIO',
    'AUFZUG IM BRANDFALL NICHT BENUTZEN',
    'NE PAS UTILISER L\'ASCENSEUR EN CAS D\'INCENDIE',
    'VIETATO USARE L\'ASCENSORE IN CASO DI INCENDIO',
    'ZAKAZ UŻYWANIA WINDY W CZASIE POŻARU',
  ),
  risco_choque_eletrico: textos(
    'RISCO DE CHOQUE ELÉTRICO',
    'RISK OF ELECTRIC SHOCK',
    'RIESGO DE CHOQUE ELÉCTRICO',
    'GEFAHR DURCH STROMSCHLAG',
    'RISQUE DE CHOC ÉLECTRIQUE',
    'RISCHIO DI SCOSSA ELETTRICA',
    'RYZYKO PORAŻENIA PRĄDEM',
  ),
};

const IDIOMAS: readonly Lang[] = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'];

function transporTextos(): Record<Lang, Record<ConteudoPlaca, string>> {
  const resultado = {} as Record<Lang, Record<ConteudoPlaca, string>>;
  for (const lang of IDIOMAS) {
    const porConteudo = {} as Record<ConteudoPlaca, string>;
    for (const conteudo of CONTEUDOS_PLACA) porConteudo[conteudo] = TEXTOS_POR_CONTEUDO[conteudo][lang];
    resultado[lang] = porConteudo;
  }
  return resultado;
}

/** Textos padrão por idioma e por conteúdo; `texto` informado pelo usuário substitui o padrão. */
export const TEXTOS_PADRAO_PLACA: Record<Lang, Record<ConteudoPlaca, string>> = transporTextos();

export function textoPadraoPlaca(conteudo: ConteudoPlaca, lang: Lang): string {
  return TEXTOS_PADRAO_PLACA[lang][conteudo];
}

/** Direção da seta (derivada do conteúdo) para a combinação da legenda e o quantitativo. */
export function setaDaPlaca(conteudo: ConteudoPlaca): SetaPlaca {
  switch (conteudo) {
    case 'saida_direita': return 'direita';
    case 'saida_diag_sup_dir': return 'diag_sup_dir';
    case 'saida_cima': return 'cima';
    case 'saida_diag_sup_esq': return 'diag_sup_esq';
    case 'saida_esquerda': return 'esquerda';
    case 'saida_diag_inf_esq': return 'diag_inf_esq';
    case 'saida_baixo': return 'baixo';
    case 'saida_diag_inf_dir': return 'diag_inf_dir';
    case 'saida_escada_subindo': return 'escada_subindo';
    case 'saida_escada_descendo': return 'escada_descendo';
    default: return null;
  }
}

/** Aviso (não bloqueio): projeto em português com o texto principal de saída em outra língua. */
export function avisoIdiomaTextoPlaca(conteudo: ConteudoPlaca, texto: string | undefined, lang: Lang): boolean {
  if (lang !== 'pt' || !conteudo.startsWith('saida_')) return false;
  const informado = texto === undefined ? '' : normalizarTextoPlaca(texto).trim();
  if (informado === '') return false;
  const emPt = normalizarTextoPlaca(textoPadraoPlaca(conteudo, 'pt')).trim();
  if (informado === emPt) return false;
  return IDIOMAS.some((l) => l !== 'pt' && normalizarTextoPlaca(textoPadraoPlaca(conteudo, l)).trim() === informado);
}

function esquemaCores(conteudo: ConteudoPlaca, tecnologia: TecnologiaFace, modo: ModoFace): { corFundo: string; tinta: TintaFigura } {
  const claro = tecnologia === 'iluminada' ? CORES_PLACA.claroIluminada : CORES_PLACA.claroFotoluminescente;
  if (conteudo.startsWith('saida_')) {
    if (modo === 'texto' && tecnologia === 'iluminada') {
      return {
        corFundo: CORES_PLACA.branco,
        tinta: { cor: CORES_PLACA.vermelho, fundo: CORES_PLACA.branco, proibicao: CORES_PLACA.vermelho },
      };
    }
    return {
      corFundo: CORES_PLACA.verde,
      tinta: { cor: claro, fundo: CORES_PLACA.verde, proibicao: CORES_PLACA.vermelho },
    };
  }
  if (conteudo.startsWith('proibido_')) {
    return {
      corFundo: CORES_PLACA.branco,
      tinta: { cor: CORES_PLACA.preto, fundo: CORES_PLACA.branco, proibicao: CORES_PLACA.vermelho },
    };
  }
  if (conteudo === 'risco_choque_eletrico') {
    return {
      corFundo: CORES_PLACA.amarelo,
      tinta: { cor: CORES_PLACA.preto, fundo: CORES_PLACA.amarelo, proibicao: CORES_PLACA.vermelho },
    };
  }
  return {
    corFundo: CORES_PLACA.vermelho,
    tinta: { cor: claro, fundo: CORES_PLACA.vermelho, proibicao: CORES_PLACA.vermelho },
  };
}

function figuraNaEsquerda(conteudo: ConteudoPlaca): boolean {
  return conteudo === 'saida_esquerda' || conteudo === 'saida_diag_sup_esq' || conteudo === 'saida_diag_inf_esq';
}

interface RegioesFace {
  figura?: CaixaFace;
  texto?: CaixaFace;
  seta?: CaixaFace;
}

function regioesFace(
  conteudo: ConteudoPlaca,
  modo: ModoFace,
  largura: number,
  altura: number,
  prioridadeTexto = false,
): RegioesFace {
  const m = Math.min(largura, altura) * (prioridadeTexto ? 0.04 : 0.06);
  const interno: CaixaFace = { x0: m, y0: m, x1: largura - m, y1: altura - m };
  if (modo === 'figura') return { figura: interno };
  if (modo === 'texto') {
    if (conteudo.startsWith('saida_') && direcaoSaida(conteudo) !== null) {
      const innerH = interno.y1 - interno.y0;
      const gap = innerH * 0.07;
      const setaH = innerH * 0.28;
      return {
        texto: { x0: interno.x0, y0: interno.y0 + setaH + gap, x1: interno.x1, y1: interno.y1 },
        seta: { x0: interno.x0, y0: interno.y0, x1: interno.x1, y1: interno.y0 + setaH },
      };
    }
    return { texto: interno };
  }

  const gap = Math.min(largura, altura) * (prioridadeTexto ? 0.025 : 0.035);
  const innerW = interno.x1 - interno.x0;
  const innerH = interno.y1 - interno.y0;
  if (largura >= altura * 1.15) {
    const fracFigura = prioridadeTexto ? 0.36 : 0.45;
    const figW = (innerW - gap) * fracFigura;
    const txtW = (innerW - gap) * (1 - fracFigura);
    if (figuraNaEsquerda(conteudo)) {
      return {
        figura: { x0: interno.x0, y0: interno.y0, x1: interno.x0 + figW, y1: interno.y1 },
        texto: { x0: interno.x0 + figW + gap, y0: interno.y0, x1: interno.x1, y1: interno.y1 },
      };
    }
    return {
      texto: { x0: interno.x0, y0: interno.y0, x1: interno.x0 + txtW, y1: interno.y1 },
      figura: { x0: interno.x0 + txtW + gap, y0: interno.y0, x1: interno.x1, y1: interno.y1 },
    };
  }
  const figH = (innerH - gap) * (prioridadeTexto ? 0.42 : 0.5);
  const txtH = innerH - gap - figH;
  return {
    figura: { x0: interno.x0, y0: interno.y1 - figH, x1: interno.x1, y1: interno.y1 },
    texto: { x0: interno.x0, y0: interno.y0, x1: interno.x1, y1: interno.y0 + txtH },
  };
}

/** Teto do cache de faces (combinações de parâmetros), em entradas; descarta a menos usada. */
export const TETO_CACHE_FACE_PLACA = 512;

/** Contadores do cache das faces das placas (desde o início ou o último `limparCacheFacePlaca`). */
export interface EstatisticasCacheFacePlaca {
  hits: number;
  misses: number;
  /** Quantas vezes a face foi de fato calculada (igual a `misses`). */
  calculos: number;
  entradas: number;
  teto: number;
}

const cacheDasFaces = new Map<string, PartesFacePlaca>();
let estatisticasFace = { hits: 0, misses: 0 };

export function facePlacaCacheStats(): EstatisticasCacheFacePlaca {
  return { ...estatisticasFace, calculos: estatisticasFace.misses, entradas: cacheDasFaces.size, teto: TETO_CACHE_FACE_PLACA };
}

/** Esvazia o cache das faces e zera os contadores (testes e troca de projeto). */
export function limparCacheFacePlaca(): void {
  cacheDasFaces.clear();
  estatisticasFace = { hits: 0, misses: 0 };
}

/** Chave só pelos parâmetros que mudam o desenho da face; posição e giro da instância não entram. */
function chaveFacePlaca(opcoes: OpcoesFacePlaca): string {
  const texto = opcoes.texto !== undefined && opcoes.texto.trim() !== '' ? opcoes.texto : textoPadraoPlaca(opcoes.conteudo, opcoes.lang);
  const texto2 = opcoes.texto2 !== undefined && opcoes.texto2.trim() !== '' ? opcoes.texto2 : null;
  return JSON.stringify([
    opcoes.conteudo,
    opcoes.modo,
    opcoes.lang,
    opcoes.tecnologia,
    opcoes.largura,
    opcoes.altura,
    texto,
    texto2,
    opcoes.prioridadeTexto === true,
  ]);
}

/** Cor de fundo da face para o modo/conteúdo/tecnologia, sem calcular as formas. */
export function corFundoPlaca(conteudo: ConteudoPlaca, tecnologia: TecnologiaFace, modo: ModoFace): string {
  return esquemaCores(conteudo, tecnologia, modo).corFundo;
}

/** Monta a face e devolve separadamente as formas da figura e as do texto (para conferência). */
function calcularFacePlacaPartes(opcoes: OpcoesFacePlaca): PartesFacePlaca {
  const { conteudo, modo, lang, largura, altura, tecnologia } = opcoes;
  if (!(largura > 0) || !(altura > 0)) throw new Error('dimensões da placa devem ser positivas');
  const { corFundo, tinta } = esquemaCores(conteudo, tecnologia, modo);
  const prioridadeTexto = opcoes.prioridadeTexto === true;
  const regioes = regioesFace(conteudo, modo, largura, altura, prioridadeTexto);

  let figura: FormaFace[] = [];
  if (regioes.seta) {
    figura = ajustarFormas(setaDaSaida(conteudo, tinta.cor), regioes.seta);
  } else if (regioes.figura) {
    figura = ajustarFormas(figuraDoConteudo(conteudo, tinta), regioes.figura);
  }

  let texto: FormaFace[] = [];
  let texto2: FormaFace[] = [];
  let escalaTexto: number | undefined;
  let linhasTexto: string[] | undefined;
  if (regioes.texto) {
    const escolhido = opcoes.texto !== undefined && opcoes.texto.trim() !== '' ? opcoes.texto : textoPadraoPlaca(conteudo, lang);
    const ajuste = ajustarTexto(escolhido, opcoes.texto2, tinta.cor, regioes.texto, altura, prioridadeTexto);
    texto = ajuste.principal;
    texto2 = ajuste.segunda;
    escalaTexto = ajuste.escala;
    linhasTexto = ajuste.linhas;
  }

  const face: FacePlaca = {
    largura,
    altura,
    corFundo,
    formas: [...figura, ...texto, ...texto2],
  };
  return {
    face,
    figura,
    texto,
    texto2,
    caixaFigura: regioes.figura ?? regioes.seta,
    caixaTexto: regioes.texto,
    escalaTexto,
    linhasTexto,
  };
}

/** Monta (ou reaproveita do cache por parâmetros) a face e suas partes separadas. */
export function facePlacaPartes(opcoes: OpcoesFacePlaca): PartesFacePlaca {
  const chave = chaveFacePlaca(opcoes);
  const guardada = cacheDasFaces.get(chave);
  if (guardada !== undefined) {
    estatisticasFace.hits++;
    cacheDasFaces.delete(chave);
    cacheDasFaces.set(chave, guardada);
    return guardada;
  }
  estatisticasFace.misses++;
  const partes = calcularFacePlacaPartes(opcoes);
  cacheDasFaces.set(chave, partes);
  if (cacheDasFaces.size > TETO_CACHE_FACE_PLACA) {
    const maisAntiga = cacheDasFaces.keys().next().value;
    if (maisAntiga !== undefined) cacheDasFaces.delete(maisAntiga);
  }
  return partes;
}

/** Face completa da placa em mm, origem no canto inferior esquerdo, só polígonos (em cache por parâmetros). */
export function facePlaca(opcoes: OpcoesFacePlaca): FacePlaca {
  return facePlacaPartes(opcoes).face;
}

function numeroSvg(n: number): string {
  const r = Math.round(n * 1000) / 1000;
  return Object.is(r, -0) ? '0' : String(r);
}

/** SVG da face para conferência (eixo y invertido em relação ao mm de origem inferior). */
export function faceParaSvg(face: FacePlaca): string {
  const linhas: string[] = [];
  linhas.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${numeroSvg(face.largura)}mm" height="${numeroSvg(face.altura)}mm" viewBox="0 0 ${numeroSvg(face.largura)} ${numeroSvg(face.altura)}">`,
  );
  linhas.push(
    `<rect x="0" y="0" width="${numeroSvg(face.largura)}" height="${numeroSvg(face.altura)}" fill="${face.corFundo}"/>`,
  );
  for (const forma of face.formas) {
    const contornos = [forma.pontos, ...(forma.furos ?? [])];
    const trechos: string[] = [];
    for (const contorno of contornos) {
      if (contorno.length < 3) continue;
      const pontos = contorno.map(([x, y]) => `${numeroSvg(x)} ${numeroSvg(face.altura - y)}`);
      trechos.push(`M ${pontos.join(' L ')} Z`);
    }
    if (trechos.length === 0) continue;
    linhas.push(`<path d="${trechos.join(' ')}" fill="${forma.cor}" fill-rule="evenodd"/>`);
  }
  linhas.push('</svg>');
  return linhas.join('\n');
}

