import { PEN_KEYS, penMm, type PenKey, type PenTable } from '@hestia/model';
import type { PdfSheet } from '@hestia/io';
import type { SheetDrawList } from '@hestia/render';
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
}

/** Quantos traços lidos se olha à frente: a largura muda detalhes do desenho (um tique, uma divisa repetida). */
const JANELA = 200;

const perto = (a: number, b: number): boolean => Math.abs(a - b) < 0.01;

/**
 * PDF: um `S` por traço, na ordem em que a folha é escrita (hachuras primeiro em cada grupo). O traço só é nomeado quando os
 * dois primeiros pontos batem; o que não casar fica sem nome e não entra na conta.
 */
export function casarPdf(sonda: PdfSheet, lidos: readonly TracoLido[], chave: (mm: number) => PenKey | null): Medida[] {
  const ordem = sonda.groups.flatMap((g) => [...g.paths.filter((s) => s.role === 'hatch'), ...g.paths.filter((s) => s.role !== 'hatch')]).filter((s) => s.pts.length >= 2);
  const out: Medida[] = [];
  let de = 0;
  for (const s of ordem) {
    const [a, b] = s.pts as [P, P];
    for (let i = de; i < Math.min(lidos.length, de + JANELA); i++) {
      const l = lidos[i]!;
      if (!perto(a.x, l.x) || !perto(a.y, l.y) || !perto(b.x, l.x2) || !perto(b.y, l.y2)) continue;
      const key = chave(s.widthMm);
      if (key) out.push({ key, mm: l.mm });
      de = i + 1;
      break;
    }
  }
  return out;
}

type P = { x: number; y: number };

function sobre(p: P, pts: readonly P[], fechado: boolean): boolean {
  const n = fechado ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    if (Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy) < 0.01) return true;
  }
  return false;
}

/** DXF: as entidades saem na ordem dos traços; o recorte da vista pode sumir com um traço ou parti-lo em vários. */
export function casarDxf(sonda: SheetDrawList, lidas: readonly LinhaDxf[], chave: (mm: number) => PenKey | null): Medida[] {
  const ordem = sonda.groups.flatMap((g) => g.paths.map((s) => ({ s, clip: g.clip })));
  const out: Medida[] = [];
  let de = 0;
  for (const l of lidas) {
    for (let j = de; j < ordem.length; j++) {
      const { s, clip } = ordem[j]!;
      const casa = l.pontos.some((a, i) => {
        const b = l.pontos[i + 1];
        return b !== undefined && sobre(a, s.pts, s.closed) && sobre(b, s.pts, s.closed) && sobre({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, s.pts, s.closed);
      });
      if (!casa) continue;
      const inteiro = !clip || s.pts.every((p) => p.x >= clip.x && p.x <= clip.x + clip.w && p.y >= clip.y && p.y <= clip.y + clip.h);
      de = inteiro ? j + 1 : j;
      const key = chave(s.widthMm);
      if (key) out.push({ key, mm: l.mm });
      break;
    }
  }
  return out;
}
