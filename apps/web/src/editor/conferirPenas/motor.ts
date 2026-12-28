import {
  PEN_KEYS,
  ProjectStore,
  penMm,
  penTableOf,
  planGraphicsOf,
  sectionGraphicsOf,
  type GraphicsCategory,
  type Id,
  type PenKey,
  type PenTable,
  type Project,
  type Sheet,
} from '@hestia/model';
import { dxfLineWeight } from '@hestia/io';
import type { Lang } from '../i18n.ts';
import { sheetDrawLists, sheetsPdfOf, pranchaDaPlantaAtual } from '../sheetActions.ts';
import { pdfSheetOf } from '../sheetImages.ts';
import { PEN_ALL_ROWS, PEN_LAYER_KEYS } from '../../ui/dialogs/penas/penasModel.ts';
import { sheetDxf } from '../dxfSheet.ts';
import { linhasDoDxf, tracosDoPdf } from './lerArquivos.ts';
import { casarDxf, casarPdf, chaveDaLargura, tabelaSonda, type Medida } from './casar.ts';

/** Conferência das penas numa prancha: exporta PDF e DXF pelos caminhos normais, lê de volta e compara por linha e escala. */

export type Situacao = 'diferente' | 'arredondado' | 'excecao' | 'igual' | 'ausente';

export interface Celula {
  escala: number;
  esperado: number;
  /** Espessuras distintas lidas do arquivo (mm). */
  pdf: number[];
  dxf: number[];
  situacao: Situacao;
  /** Espessuras gravadas dos traços afinados para caber: mostradas à parte, fora de igual e de diferente. */
  afinadas: { pdf: number[]; dxf: number[] };
}

export interface LinhaConferida {
  key: PenKey;
  definido: number;
  celulas: Celula[];
  situacao: Situacao;
}

export interface Conferencia {
  prancha: string;
  escalas: number[];
  linhas: LinhaConferida[];
  /** Traços dos arquivos (PDF e DXF somados) que a conferência não conseguiu atribuir a uma linha. */
  semNome: number;
}

export interface Medidas {
  pdf: Medida[];
  dxf: Medida[];
  /** Traços dos arquivos a que não se pôde dar nome. */
  semNome: { pdf: number; dxf: number };
}

/** Arquivos exportados de uma prancha numa escala, mais a sonda que dá nome aos traços. */
export function gerarArquivos(p: Project, sheet: Sheet, table: PenTable, escala: number, lang: Lang): { pdf: Uint8Array; dxf: string; medir: (pdf: Uint8Array, dxf: string) => Medidas } {
  const so: Project = { ...p, sheets: [{ ...sheet, viewports: sheet.viewports.filter((v) => v.scale === escala) }] };
  const pdf = sheetsPdfOf(so, lang);
  if (!pdf) throw new Error('prancha vazia');
  const dxf = sheetDxf(so, sheet.id, { units: 'mm', lang });
  const sonda: Project = { ...so, graphics: { ...so.graphics, penTable: tabelaSonda(table, escala) } as Project['graphics'] };
  const chave = chaveDaLargura(table, escala);
  return {
    pdf,
    dxf,
    medir: (bytesPdf, textoDxf) => {
      const desenho = sheetDrawLists(sonda, lang)[0]!;
      const afinados = desenho.groups.flatMap((g) => g.paths.filter((t) => t.afinadaDeMm !== undefined));
      const noPdf = casarPdf(pdfSheetOf(desenho), tracosDoPdf(bytesPdf), chave);
      const noDxf = casarDxf(linhasDoDxf(sheetDxf(sonda, sheet.id, { units: 'mm', lang })), linhasDoDxf(textoDxf), chave, afinados);
      return { pdf: noPdf.medidas, dxf: noDxf.medidas, semNome: { pdf: noPdf.semNome, dxf: noDxf.semNome } };
    },
  };
}

/** A linha tem traço afinado para caber em alguma escala. */
export const temAfinada = (l: LinhaConferida): boolean => l.celulas.some((c) => c.afinadas.pdf.length > 0 || c.afinadas.dxf.length > 0);

const PESO: Record<Situacao, number> = { diferente: 4, arredondado: 3, excecao: 2, igual: 1, ausente: 0 };
const pior = (a: Situacao, b: Situacao): Situacao => (PESO[b] > PESO[a] ? b : a);
const distintos = (v: number[]): number[] => [...new Set(v.map((x) => Math.round(x * 1000) / 1000))].sort((a, b) => a - b);

export function celula(escala: number, esperado: number, pdf: number[], dxf: number[], excecao: boolean): Celula {
  const igual = (v: number): boolean => Math.abs(v - esperado) < 0.002;
  const permitido = dxfLineWeight(esperado * 100) / 100;
  let situacao: Situacao = pdf.length || dxf.length ? 'igual' : excecao ? 'excecao' : 'ausente';
  for (const v of pdf) if (!igual(v)) situacao = pior(situacao, 'diferente');
  for (const v of dxf) if (!igual(v)) situacao = pior(situacao, Math.abs(v - permitido) < 0.002 ? 'arredondado' : 'diferente');
  return { escala, esperado, pdf: distintos(pdf), dxf: distintos(dxf), situacao, afinadas: { pdf: [], dxf: [] } };
}

/** Alguma vista desta escala troca o peso da categoria da linha? */
function temExcecao(p: Project, sheet: Sheet, escala: number, key: PenKey): boolean {
  const prefixo = key.split('.')[0]!;
  const categoria = (prefixo === 'dim' ? 'annotation' : prefixo) as GraphicsCategory;
  return sheet.viewports.some((v) => {
    if (v.scale !== escala) return false;
    const g = v.view.kind === 'plan' ? planGraphicsOf(p, v.view.levelId, v.view.planId) : v.view.kind === 'section' ? sectionGraphicsOf(p) : null;
    const o = g?.overrides[categoria];
    return !!o && (o.cutWeight !== undefined || o.projectionWeight !== undefined);
  });
}

export const temTabela = (p: Project): boolean => penTableOf(p) !== undefined;

/** Prancha provisória com a planta do nível (projeto sem prancha): o projeto aberto não muda. */
export function pranchaProvisoria(p: Project, levelId: Id, planId?: Id): { projeto: Project; sheetId: Id } {
  const store = new ProjectStore(p);
  const sheetId = pranchaDaPlantaAtual(store, levelId, planId);
  return { projeto: store.project, sheetId };
}

const folego = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

/** Confere a prancha; devolve o passo ao navegador entre as etapas para a tela não travar. */
export async function conferirPrancha(p: Project, sheetId: Id, lang: Lang, andamento?: (feito: number, total: number) => void): Promise<Conferencia> {
  const table = penTableOf(p);
  const sheet = p.sheets?.find((s) => s.id === sheetId);
  if (!table || !sheet) throw new Error('sem tabela ou prancha');
  const escalas = [...new Set(sheet.viewports.map((v) => v.scale ?? 100))].sort((a, b) => b - a);
  const medidas: Medidas[] = [];
  for (const [i, escala] of escalas.entries()) {
    andamento?.(i, escalas.length);
    await folego();
    const g = gerarArquivos(p, sheet, table, escala, lang);
    await folego();
    medidas.push(g.medir(g.pdf, g.dxf));
  }
  // As linhas da janela, mais qualquer outra que tenha saído nos arquivos; a coluna "Todos" não desenha.
  const daJanela = new Set<PenKey>([...PEN_ALL_ROWS.flatMap((r) => Object.values(r.cells) as PenKey[]), ...PEN_LAYER_KEYS]);
  const usadas = new Set(medidas.flatMap((m) => [...m.pdf, ...m.dxf].map((x) => x.key)));
  const linhas = PEN_KEYS.filter((k) => !k.startsWith('all.') && (daJanela.has(k) || usadas.has(k))).map((key): LinhaConferida => {
    const celulas = escalas.map((escala, i) => {
      const de = (m: Medida[], afinada: boolean): number[] => m.filter((x) => x.key === key && !!x.afinada === afinada).map((x) => x.mm);
      const c = celula(escala, penMm(table, key, escala), de(medidas[i]!.pdf, false), de(medidas[i]!.dxf, false), temExcecao(p, sheet, escala, key));
      return { ...c, afinadas: { pdf: distintos(de(medidas[i]!.pdf, true)), dxf: distintos(de(medidas[i]!.dxf, true)) } };
    });
    return { key, definido: table.rows[key].mm, celulas, situacao: celulas.reduce<Situacao>((a, c) => pior(a, c.situacao), 'ausente') };
  });
  const semNome = medidas.reduce((n, m) => n + m.semNome.pdf + m.semNome.dxf, 0);
  return { prancha: `${sheet.number} ${sheet.name}`, escalas, linhas, semNome };
}
