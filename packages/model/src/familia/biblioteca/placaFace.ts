/*
 * Face das placas de sinalização de emergência (módulo puro, sem interface nem render).
 * Devolve largura, altura e formas polígonais em mm, com origem no canto inferior esquerdo,
 * para servir à planta, ao 3D, ao PDF e ao DXF. Sem nomes de normas, órgãos ou terceiros.
 */
import type { Lang } from '../../i18n.ts';
import { CORES_PLACA } from './placaFaceCores.ts';
import { figuraDoConteudo, type TintaFigura } from './placaFaceFiguras.ts';
import { formasDoTexto } from './placaFaceFonte.ts';
import { ajustarFormas, type CaixaFace } from './placaFaceGeom.ts';
import {
  CONTEUDOS_PLACA,
  type ConteudoPlaca,
  type FacePlaca,
  type FormaFace,
  type ModoFace,
  type TecnologiaFace,
} from './placaFaceTipos.ts';

export { CORES_PLACA } from './placaFaceCores.ts';
export { CONTEUDOS_PLACA, type ConteudoPlaca, type FacePlaca, type FormaFace, type ModoFace, type PontoFace, type TecnologiaFace } from './placaFaceTipos.ts';
export { temGlifoPlaca } from './placaFaceFonte.ts';

export interface OpcoesFacePlaca {
  conteudo: ConteudoPlaca;
  modo: ModoFace;
  texto?: string;
  lang: Lang;
  largura: number;
  altura: number;
  tecnologia: TecnologiaFace;
}

export interface PartesFacePlaca {
  face: FacePlaca;
  figura: FormaFace[];
  texto: FormaFace[];
  caixaFigura?: CaixaFace;
  caixaTexto?: CaixaFace;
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

function esquemaCores(conteudo: ConteudoPlaca, tecnologia: TecnologiaFace): { corFundo: string; tinta: TintaFigura } {
  const claro = tecnologia === 'iluminada' ? CORES_PLACA.claroIluminada : CORES_PLACA.claroFotoluminescente;
  if (conteudo.startsWith('saida_')) {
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

function regioesFace(
  conteudo: ConteudoPlaca,
  modo: ModoFace,
  largura: number,
  altura: number,
): { figura?: CaixaFace; texto?: CaixaFace } {
  const m = Math.min(largura, altura) * 0.07;
  const interno: CaixaFace = { x0: m, y0: m, x1: largura - m, y1: altura - m };
  if (modo === 'figura') return { figura: interno };
  if (modo === 'texto') return { texto: interno };

  const gap = Math.min(largura, altura) * 0.04;
  const innerW = interno.x1 - interno.x0;
  const innerH = interno.y1 - interno.y0;
  if (largura >= altura * 1.15) {
    const figW = (innerW - gap) * 0.46;
    const txtW = (innerW - gap) * 0.54;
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
  const figH = (innerH - gap) * 0.52;
  const txtH = innerH - gap - figH;
  return {
    figura: { x0: interno.x0, y0: interno.y1 - figH, x1: interno.x1, y1: interno.y1 },
    texto: { x0: interno.x0, y0: interno.y0, x1: interno.x1, y1: interno.y0 + txtH },
  };
}

/** Monta a face e devolve separadamente as formas da figura e as do texto (para conferência). */
export function facePlacaPartes(opcoes: OpcoesFacePlaca): PartesFacePlaca {
  const { conteudo, modo, lang, largura, altura, tecnologia } = opcoes;
  if (!(largura > 0) || !(altura > 0)) throw new Error('dimensões da placa devem ser positivas');
  const { corFundo, tinta } = esquemaCores(conteudo, tecnologia);
  const regioes = regioesFace(conteudo, modo, largura, altura);

  let figura: FormaFace[] = [];
  if (regioes.figura) figura = ajustarFormas(figuraDoConteudo(conteudo, tinta), regioes.figura);

  let texto: FormaFace[] = [];
  if (regioes.texto) {
    const escolhido = opcoes.texto !== undefined && opcoes.texto.trim() !== '' ? opcoes.texto : textoPadraoPlaca(conteudo, lang);
    texto = ajustarFormas(formasDoTexto(escolhido, tinta.cor), regioes.texto);
  }

  const face: FacePlaca = {
    largura,
    altura,
    corFundo,
    formas: [...figura, ...texto],
  };
  return { face, figura, texto, caixaFigura: regioes.figura, caixaTexto: regioes.texto };
}

/** Face completa da placa em mm, origem no canto inferior esquerdo, só polígonos. */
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
