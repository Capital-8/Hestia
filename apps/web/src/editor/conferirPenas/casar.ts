import { PEN_KEYS, penMm, type PenKey, type PenTable } from '@hestia/model';
import type { PdfSheet } from '@hestia/io';
import type { SheetPath } from '@hestia/render';
import type { LinhaDxf, TracoLido } from './lerArquivos.ts';

/**
 * De que linha da tabela veio cada traço: a "sonda" é a mesma prancha desenhada com cada pena diminuída de uma assinatura
 * invisível (milionésimos de mm; para menos, assim uma divisa que cabe justa no papel continua cabendo). Os traços da
 * sonda casam, em ordem, com os lidos dos arquivos; a espessura comparada é sempre a lida, a sonda só dá o nome.
 */

const PASSO = 1e-6;

export function tabelaSonda(table: PenTable, escala: number): PenTable {
  const rows = {} as PenTable['rows'];
  PEN_KEYS.forEach((k, i) => {
    rows[k] = { ...table.rows[k], mm: penMm(table, k, escala) - (i + 1) * PASSO };
  });
  return { mode: 'fixed', rows };
}

/** Decodificador das larguras da sonda (null = traço que não vem da tabela). */
export function chaveDaLargura(table: PenTable, escala: number): (mm: number) => PenKey | null {
  const alvos = PEN_KEYS.map((k, i) => ({ k, mm: penMm(table, k, escala) - (i + 1) * PASSO }));
  return (mm) => alvos.find((a) => Math.abs(a.mm - mm) < PASSO / 4)?.k ?? null;
}

export interface Medida {
  key: PenKey;
  mm: number;
  /** Traço afinado para caber no papel: o desenho usa menos que a pena definida de propósito. */
  afinada?: true;
}

/** Nome de um traço da sonda: a linha da tabela e se ele é um traço afinado. */
interface Nome {
  key: PenKey;
  afinada?: true;
}

/** Traço reduzido à sua geometria (todos os pontos, em mm) e à espessura. */
interface Traco {
  pontos: readonly { x: number; y: number }[];
  mm: number;
}

export interface Casamento {
  medidas: Medida[];
  /** Traços do arquivo que ficaram sem nome (a geometria não permite dizer de que linha são). */
  semNome: number;
}

/** O PDF grava com três casas de ponto: a comparação é por tolerância, não por texto arredondado. */
const TOLERANCIA = 0.01;

const mesma = (a: Traco['pontos'], b: Traco['pontos']): boolean => a.length === b.length && a.every((p, i) => Math.abs(p.x - b[i]!.x) < TOLERANCIA && Math.abs(p.y - b[i]!.y) < TOLERANCIA);

interface Grupo {
  pontos: Traco['pontos'];
  chaves: (Nome | null)[];
  larguras: number[];
}

/**
 * Casa pela geometria inteira de cada traço: arestas coincidentes (camada sobre contorno) são traços diferentes com a mesma
 * geometria, casados na ordem em que foram escritos. Quando a quantidade de traços numa geometria não bate e as linhas
 * candidatas são diferentes, nenhum deles recebe nome: nome chutado acusaria a linha errada.
 */
const igual = (a: Nome | null, b: Nome | null): boolean => a?.key === b?.key && a?.afinada === b?.afinada;

function casar(sonda: readonly (Traco & { nome: Nome | null })[], lidos: readonly Traco[]): Casamento {
  const celulas = new Map<string, Grupo[]>();
  const grupos: Grupo[] = [];
  const achar = (pts: Traco['pontos']): Grupo | undefined => {
    const x = Math.floor(pts[0]!.x);
    const y = Math.floor(pts[0]!.y);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const g = celulas.get(`${x + dx},${y + dy}`)?.find((c) => mesma(c.pontos, pts));
        if (g) return g;
      }
    }
    return undefined;
  };
  for (const s of sonda) {
    if (!s.pontos.length) continue;
    let g = achar(s.pontos);
    if (!g) {
      g = { pontos: s.pontos, chaves: [], larguras: [] };
      grupos.push(g);
      const c = `${Math.floor(s.pontos[0]!.x)},${Math.floor(s.pontos[0]!.y)}`;
      const lista = celulas.get(c);
      if (lista) lista.push(g);
      else celulas.set(c, [g]);
    }
    g.chaves.push(s.nome);
  }
  const out: Casamento = { medidas: [], semNome: 0 };
  for (const l of lidos) {
    const g = l.pontos.length ? achar(l.pontos) : undefined;
    if (g) g.larguras.push(l.mm);
    else out.semNome++;
  }
  for (const { chaves, larguras } of grupos) {
    const umaSo = chaves.every((k) => igual(k, chaves[0]!));
    if (chaves.length !== larguras.length && !umaSo) {
      out.semNome += larguras.length;
      continue;
    }
    larguras.forEach((mm, i) => {
      const nome = umaSo ? chaves[0]! : chaves[i]!;
      if (nome) out.medidas.push({ ...nome, mm });
    });
  }
  return out;
}

export function casarPdf(sonda: PdfSheet, lidos: readonly TracoLido[], chave: (mm: number) => PenKey | null): Casamento {
  const ordem = sonda.groups.flatMap((g) => [...g.paths.filter((s) => s.role === 'hatch'), ...g.paths.filter((s) => s.role !== 'hatch')]).filter((s) => s.pts.length >= 2);
  return casar(
    ordem.map((s: SheetPath) => ({ pontos: s.pts, mm: s.widthMm, nome: nomeDe(chave, s.widthMm, s.afinadaDeMm) })),
    lidos,
  );
}

/** No traço afinado a assinatura está na pena definida (`afinadaDeMm`); a largura que sai não diz de que linha é. */
function nomeDe(chave: (mm: number) => PenKey | null, largura: number, afinadaDe: number | undefined): Nome | null {
  const key = chave(afinadaDe ?? largura);
  if (!key) return null;
  return afinadaDe === undefined ? { key } : { key, afinada: true };
}

/**
 * DXF: a sonda passa pela mesma exportação (recorte da vista incluído); o nome vem da largura desenhada de cada entidade.
 * A entidade afinada não leva o nome na largura: ele vem do traço afinado da lista de desenho, pela geometria e largura.
 */
export function casarDxf(sonda: readonly LinhaDxf[], lidas: readonly LinhaDxf[], chave: (mm: number) => PenKey | null, afinados: readonly SheetPath[] = []): Casamento {
  const nomeAfinado = (s: LinhaDxf): Nome | null => {
    const t = afinados.find((a) => Math.abs(a.widthMm - s.largura) < 1e-5 && mesma(a.pts, s.pontos));
    return t ? nomeDe(chave, t.widthMm, t.afinadaDeMm) : null;
  };
  return casar(
    sonda.map((s) => ({ pontos: s.pontos, mm: s.largura, nome: nomeAfinado(s) ?? nomeDe(chave, s.largura, undefined) })),
    lidas,
  );
}
