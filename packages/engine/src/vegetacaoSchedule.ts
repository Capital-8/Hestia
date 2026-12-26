import type { Id, PortePlanta, Project, ResolvedUnits } from '@hestia/model';
import { csvDocument, csvText } from './csv.ts';
import type { Lang } from './i18n.ts';
import { scheduleCsvCell, scheduleCsvHeader } from './scheduleCsv.ts';
import { quantitativoVegetacao, type LinhaQuantitativoVegetacao } from './vegetacao.ts';

/** Linha da tabela de vegetação: uma por espécie, com quantidade, porte e medidas médias. */
export interface VegetacaoScheduleRow extends LinhaQuantitativoVegetacao {
  especieId: string;
}

export interface VegetacaoSchedule {
  rows: VegetacaoScheduleRow[];
  total: number;
  /** Área de forração (m²): espalhamentos de porte pequeno. */ // units-ok: comentário do código, não é texto de interface
  areaForracao: number;
  /** Área de grama (m²): superfícies e regiões de terreno com material de grama. */ // units-ok: comentário do código, não é texto de interface
  areaGrama: number;
}

/** Tabela do quantitativo de vegetação do projeto (ou de um nível), por espécie. */
export function buildVegetacaoSchedule(p: Project, levelId?: Id): VegetacaoSchedule {
  const q = quantitativoVegetacao(p, levelId);
  return { rows: q.linhas.map((l) => ({ ...l })), total: q.total, areaForracao: q.areaForracao, areaGrama: q.areaGrama };
}

/** Textos da tabela e do CSV, entregues pelo app (interface nos sete idiomas). */
export interface RotulosCsvVegetacao {
  especie: string;
  quantidade: string;
  porte: string;
  altura: string;
  copa: string;
  total: string;
  areaForracao: string;
  areaGrama: string;
  portes: Record<PortePlanta, string>;
  /** Nome de exibição da espécie; ausente = o próprio id. */
  nomeEspecie?: (especieId: string) => string;
}

/** CSV da tabela: cabeçalho, uma linha por espécie, total de plantas e as áreas de forração e grama (m² do projeto). */ // units-ok: comentário do código, não é texto de interface
export function vegetacaoScheduleToCsv(s: VegetacaoSchedule, units: ResolvedUnits, rotulos: RotulosCsvVegetacao, lang: Lang = 'pt'): string {
  const n = (q: 'length' | 'area', v: number, d: number): string => scheduleCsvCell(units, q, v, d, lang);
  const cab = [
    rotulos.especie,
    rotulos.quantidade,
    rotulos.porte,
    scheduleCsvHeader(units, rotulos.altura, 'length'),
    scheduleCsvHeader(units, rotulos.copa, 'length'),
  ];
  const nome = rotulos.nomeEspecie ?? ((id: string): string => id);
  const corpo = s.rows.map((r) => [
    csvText(nome(r.especieId)),
    String(r.quantidade),
    csvText(rotulos.portes[r.porte]),
    n('length', r.alturaMedia, 2),
    n('length', r.copaMedia, 2),
  ]);
  const total = [csvText(rotulos.total), String(s.total), '', '', ''];
  const areaForracao = [csvText(rotulos.areaForracao), n('area', s.areaForracao, 2), '', '', ''];
  const areaGrama = [csvText(rotulos.areaGrama), n('area', s.areaGrama, 2), '', '', ''];
  return csvDocument([cab, ...corpo, total, areaForracao, areaGrama]);
}
