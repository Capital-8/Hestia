import { isComponent, type Component, type Id, type Project } from '@hestia/model';
import { comprimentoBarraDoTipo, empacotarBarras } from './barras.ts';
import { categoriaDaFamilia } from './categoriaPeca.ts';
import type { CategoriaPeca } from './conformidadeConexoes.ts';
import { resolverComponente } from './instancia.ts';
import { tipoSemConexoes } from './curvaturaFlexivel.ts';
import { tipoDaFamiliaDeTubo } from './tiposTubulacao.ts';

/*
 * Quantitativos de tubos hidráulicos (fase 4, ficha F6c): TRAÇADO, não dimensionamento. Tubos por família e bitola com as BARRAS REAIS
 * (os cortes `L` empacotados em barras do tipo, first-fit decreasing) e as sobras, comprimento total, e conexões por tipo e bitola
 * (curvas, tês, junções, reduções, luvas de emenda, tampões). Tubo sem barra (corrugado em rolo) mostra só o comprimento. Puro, sem valor
 * de norma: o comprimento da barra é o dado editável do tipo (`comprimentoBarra`).
 */

const MM_PARA_M = 1e-3;

export interface LinhaTuboHidraulico {
  familiaId: Id;
  nome: string;
  bitola: number | null;
  trechos: number;
  /** Soma dos cortes (m). */
  comprimentoM: number;
  /** Comprimento da barra (m) do tipo; `null` = sem barra (rolo). */
  comprimentoBarraM: number | null;
  /** Barras reais compradas; `null` sem barra. */
  barras: number | null;
  /** Sobra total (m) das barras; `null` sem barra. */
  sobraM: number | null;
  /** Cortes (m), do maior para o menor. */
  cortesM: number[];
}

export interface LinhaConexaoHidraulica {
  familiaId: Id;
  nome: string;
  categoria: CategoriaPeca;
  bitola: number | null;
  /** Segunda bitola da redução (a menor), quando a família traz. */
  bitola2: number | null;
  quantidade: number;
}

export interface QuantitativosHidraulicos {
  tubos: LinhaTuboHidraulico[];
  conexoes: LinhaConexaoHidraulica[];
  /** Total de luvas de emenda (as luvas do tipo no projeto). */
  luvasDeEmenda: number;
  totalTubosM: number;
  totalBarras: number;
  totalSobraM: number;
}

const numero = (env: Readonly<Record<string, unknown>>, ...nomes: string[]): number | null => {
  for (const n of nomes) {
    const v = env[n];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
  }
  return null;
};

const ordem = (a: number | null, b: number | null): number => (a === b ? 0 : a === null ? 1 : b === null ? -1 : a - b);

/** Instância de tubo hidráulico: família de categoria `tubulacao` (o eletroduto é o quantitativo elétrico). */
const ehTuboHidraulico = (p: Project, c: Component): boolean => p.componentFamilies?.[c.familyId]?.categoria === 'tubulacao';

/** Quantitativos de tubos hidráulicos do projeto: nunca lança; projeto sem tubo devolve tudo vazio. */
export function quantitativosHidraulicosDoProjeto(p: Project): QuantitativosHidraulicos {
  const tubos = new Map<string, { c: Component; bitola: number | null; cortes: number[] }>();
  const conexoes = new Map<string, LinhaConexaoHidraulica>();
  for (const e of Object.values(p.elements)) {
    if (!isComponent(e)) continue;
    const env = resolverComponente(p, e).env as Readonly<Record<string, unknown>>;
    if (ehTuboHidraulico(p, e)) {
      const bitola = numero(env, 'DN');
      const chave = `${e.familyId}|${bitola ?? ''}`;
      const g = tubos.get(chave) ?? { c: e, bitola, cortes: [] };
      g.cortes.push((numero(env, 'L') ?? 0) * MM_PARA_M);
      tubos.set(chave, g);
      continue;
    }
    const cat = categoriaDaFamilia(e.familyId);
    if (!cat || p.componentFamilies?.[e.familyId]?.categoria !== 'conexao_tubo') continue;
    let bitola = numero(env, 'DN', 'bitola');
    let bitola2 = cat.categoria === 'reducao' ? numero(env, 'DN2', 'DNb', 'DNmenor', 'dn2') : null;
    if (cat.categoria === 'reducao' && (bitola === null || bitola2 === null)) {
      const fam = p.componentFamilies?.[e.familyId];
      const cod = typeof env.COD === 'number' ? env.COD : e.values?.COD;
      const tipo = (e.typeId ?? fam?.tipoPadrao) !== undefined
        ? fam?.tipos.find((t) => t.id === (e.typeId ?? fam.tipoPadrao)) ?? fam?.tipos.find((t) => t.valores.COD === cod)
        : fam?.tipos.find((t) => t.valores.COD === cod);
      const par = /DN\s*(\d+)\s*[x×]\s*(\d+)/i.exec(tipo?.nome ?? '');
      if (par) {
        bitola = bitola ?? Number(par[1]);
        bitola2 = bitola2 ?? Number(par[2]);
      }
    }
    const chave = `${e.familyId}|${bitola ?? ''}|${bitola2 ?? ''}`;
    const l = conexoes.get(chave) ?? { familiaId: e.familyId, nome: p.componentFamilies?.[e.familyId]?.nome ?? e.familyId, categoria: cat.categoria, bitola, bitola2, quantidade: 0 };
    l.quantidade += 1;
    conexoes.set(chave, l);
  }
  const linhasTubo: LinhaTuboHidraulico[] = [...tubos.values()].map((g): LinhaTuboHidraulico => {
    const max = p.componentFamilies?.[g.c.familyId]?.parametros.find((q) => q.id === 'L')?.max;
    const barraMm = tipoSemConexoes(g.c.familyId) !== undefined ? null : comprimentoBarraDoTipo(tipoDaFamiliaDeTubo(g.c.familyId, p), g.bitola ?? 0, max);
    const e = barraMm === null ? null : empacotarBarras(g.cortes, barraMm * MM_PARA_M);
    return { familiaId: g.c.familyId, nome: p.componentFamilies?.[g.c.familyId]?.nome ?? g.c.familyId, bitola: g.bitola, trechos: g.cortes.length, comprimentoM: g.cortes.reduce((s, v) => s + v, 0), comprimentoBarraM: barraMm === null ? null : barraMm * MM_PARA_M, barras: e?.barras ?? null, sobraM: e?.sobra ?? null, cortesM: [...g.cortes].sort((x, y) => y - x) };
  }).sort((x, y) => x.nome.localeCompare(y.nome) || ordem(x.bitola, y.bitola));
  const linhasConexao = [...conexoes.values()].sort((x, y) => x.categoria.localeCompare(y.categoria) || x.nome.localeCompare(y.nome) || ordem(x.bitola, y.bitola));
  return {
    tubos: linhasTubo,
    conexoes: linhasConexao,
    luvasDeEmenda: linhasConexao.filter((l) => l.categoria === 'luva').reduce((s, l) => s + l.quantidade, 0),
    totalTubosM: linhasTubo.reduce((s, l) => s + l.comprimentoM, 0),
    totalBarras: linhasTubo.reduce((s, l) => s + (l.barras ?? 0), 0),
    totalSobraM: linhasTubo.reduce((s, l) => s + (l.sobraM ?? 0), 0),
  };
}
