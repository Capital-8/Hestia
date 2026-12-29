import { type Lang } from '@hestia/model';
import type { CondutorNoTrecho } from '@hestia/engine';
import type { PapelCondutor } from '@hestia/model';

/*
 * Grupos de condutores de uma chamada de fiação e o desenho deles, em mm de papel. A origem é o começo do traço horizontal
 * (y = 0, y para cima): cada circuito vira um grupo (neutro, fase, retorno/viajante, terra), com o número do circuito em cima,
 * a letra do comando embaixo do retorno e a bitola embaixo só quando difere da usual do projeto.
 */

/** Altura mínima de texto no papel (mm). */
export const TEXTO_FIO_MM = 2;
/** Meia altura do traço que cruza a linha (mm). */
export const HASTE_MM = 1.8;
const PASSO_FIO_MM = 1;
const PASSO_LETRA_MM = 1.4;
const FOLGA_GRUPO_MM = 1.8;
const PONTA_MM = 0.7;
export const LARGURA_CARACTERE = 0.6;

export interface FioDoGrupo {
  papel: PapelCondutor;
  cor: string;
  letra?: string;
  secaoMm2: number;
}

export interface GrupoDeFios {
  circuitoId: string;
  numero: string;
  fios: FioDoGrupo[];
}

export interface TracoMm {
  pts: [number, number][];
  cor: string;
}

export interface TextoMm {
  x: number;
  y: number;
  texto: string;
  mm: number;
}

export interface DesenhoFios {
  largura: number;
  /** Limites verticais em relação à linha horizontal (y para cima). */
  baixo: number;
  alto: number;
  tracos: TracoMm[];
  textos: TextoMm[];
}

export const larguraDoTexto = (t: string, mm: number): number => t.length * mm * LARGURA_CARACTERE;

/** Número do circuito como na chamada: "C12" vira "12"; outro nome fica como é. */
export function numeroDoCircuito(nome: string): string {
  const m = /^\s*c\s*(\d+)\s*$/i.exec(nome);
  return m ? m[1]! : nome.trim();
}

const ORDEM: Record<PapelCondutor, number> = { neutro: 0, fase: 1, retorno: 2, viajante: 3, terra: 4 };

/** Agrupa os condutores de um trecho por circuito, na ordem da chamada. A soma dos fios é a dos condutores do trecho. */
export function gruposDosCondutores(
  condutores: readonly CondutorNoTrecho[],
  nomeDoCircuito: (id: string) => string,
  letraDoComando: (id: string | undefined) => string | undefined,
  corDoPapel: (c: CondutorNoTrecho) => string,
): GrupoDeFios[] {
  const por = new Map<string, FioDoGrupo[]>();
  for (const c of condutores) {
    const lista = por.get(c.circuitoId) ?? [];
    const letra = c.papel === 'retorno' || c.papel === 'viajante' ? letraDoComando(c.comandoId) : undefined;
    lista.push({ papel: c.papel, cor: corDoPapel(c), secaoMm2: c.secaoMm2, ...(letra === undefined ? {} : { letra }) });
    por.set(c.circuitoId, lista);
  }
  const grupos = [...por].map(([circuitoId, fios]) => ({
    circuitoId,
    numero: numeroDoCircuito(nomeDoCircuito(circuitoId)),
    fios: fios.sort((a, b) => ORDEM[a.papel] - ORDEM[b.papel] || (a.letra ?? '').localeCompare(b.letra ?? '')),
  }));
  return grupos.sort((a, b) => a.numero.localeCompare(b.numero, undefined, { numeric: true }));
}

/** Chave do conteúdo: trechos com a mesma chave desenham os mesmos fios (e recebem o mesmo número). */
export const chaveDosGrupos = (g: readonly GrupoDeFios[]): string =>
  g.map((x) => `${x.numero}:${x.fios.map((f) => `${f.papel[0]}${f.letra ?? ''}@${f.secaoMm2}`).join('')}`).join('|');

/** Traços do símbolo de um condutor com a haste em `x`: a forma identifica o papel mesmo sem cor. */
export function tracosDoFio(papel: PapelCondutor, x: number, cor: string): TracoMm[] {
  const t = (...pts: [number, number][]): TracoMm => ({ pts, cor });
  if (papel === 'neutro') return [t([x, -HASTE_MM], [x, HASTE_MM]), t([x, HASTE_MM], [x - PONTA_MM, HASTE_MM])];
  if (papel === 'fase') return [t([x, -HASTE_MM], [x, HASTE_MM])];
  if (papel === 'terra') return [t([x, 0], [x, HASTE_MM]), t([x - PONTA_MM * 0.7, HASTE_MM], [x + PONTA_MM * 0.7, HASTE_MM])];
  if (papel === 'viajante') return [t([x, 0], [x, HASTE_MM]), t([x, HASTE_MM], [x + PONTA_MM, HASTE_MM])];
  return [t([x, 0], [x, HASTE_MM])];
}

function bitolaMm2(v: number, lang: Lang): string {
  // units-ok: seção do condutor em mm² (unidade fixa de bitola); só o separador decimal segue o idioma
  return String(v).replace('.', lang === 'en' ? '.' : ',');
}

/** Desenho de uma linha de grupos (sem a linha horizontal, que é de quem posiciona). */
export function desenharGrupos(grupos: readonly GrupoDeFios[], secaoUsual: number, lang: Lang = 'pt'): DesenhoFios {
  const tracos: TracoMm[] = [];
  const textos: TextoMm[] = [];
  let x = 0;
  let baixo = -HASTE_MM;
  for (const g of grupos) {
    const passos: number[] = [0];
    for (let i = 1; i < g.fios.length; i++) {
      const comLetra = g.fios[i]!.letra !== undefined || g.fios[i - 1]!.letra !== undefined;
      const letraLarga = Math.max(g.fios[i]!.letra?.length ?? 0, g.fios[i - 1]!.letra?.length ?? 0);
      passos.push(passos[i - 1]! + (comLetra ? Math.max(PASSO_LETRA_MM, letraLarga * TEXTO_FIO_MM * LARGURA_CARACTERE + 0.3) : PASSO_FIO_MM));
    }
    const miolo = passos[passos.length - 1] ?? 0;
    const largura = Math.max(miolo + PONTA_MM * 2, larguraDoTexto(g.numero, TEXTO_FIO_MM) + 0.4);
    const inicio = x + (largura - miolo) / 2;
    let temLetra = false;
    g.fios.forEach((f, i) => {
      const xf = inicio + passos[i]!;
      tracos.push(...tracosDoFio(f.papel, xf, f.cor));
      if (f.letra !== undefined) {
        textos.push({ x: xf, y: -1.4, texto: f.letra, mm: TEXTO_FIO_MM });
        temLetra = true;
      }
    });
    textos.push({ x: x + largura / 2, y: HASTE_MM + 1.4, texto: g.numero, mm: TEXTO_FIO_MM });
    const secoes = [...new Set(g.fios.map((f) => f.secaoMm2))].filter((s) => s !== secaoUsual);
    if (secoes.length > 0) {
      const y = temLetra ? -3.7 : -HASTE_MM - 1.3;
      textos.push({ x: x + largura / 2, y, texto: secoes.map((s) => bitolaMm2(s, lang)).join('/'), mm: TEXTO_FIO_MM });
      baixo = Math.min(baixo, y - TEXTO_FIO_MM * 0.6);
    }
    if (temLetra) baixo = Math.min(baixo, -1.4 - TEXTO_FIO_MM * 0.6);
    x += largura + FOLGA_GRUPO_MM;
  }
  return { largura: Math.max(0, x - FOLGA_GRUPO_MM), baixo, alto: HASTE_MM + 1.4 + TEXTO_FIO_MM * 0.6, tracos, textos };
}
