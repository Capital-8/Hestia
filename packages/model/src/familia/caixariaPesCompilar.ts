import { configDePes, expressaoQuantidadePes } from './caixariaPes.ts';
import type { Ferragem, Peca } from './tipos.ts';
import type { Caixaria, RodapeCaixa } from './tiposCaixaria.ts';

/*
 * Geometria dos pés do módulo (ficha M-C1b). Três peças `cx_pe_*` com `repetir` e posição em fórmula, que dependem de L, P
 * e dos campos do rodapé. A contagem é a de `quantidadeDePes` (caixariaPes.ts): 4 cantos + 2·nx (largura) + 2·nz (profundidade).
 * Dentro de cada peça: `i` ímpar cai na linha da frente (y = afastamento) ou na coluna esquerda (x = afastamento), `i` par no
 * fundo ou na direita; a estação é `floor((i + 1) / 2)`, e `n / 2` é o número de estações (nx ou nz).
 * Material: `mat_aluminio`, material do projeto (não é chapa): a peça fica sem `chapa`, então não entra no plano de corte.
 * O tipo `roldana` usa a mesma geometria e quantidade dos pés (ficha M-C2b); só a ferragem muda (`ferragemDePes`).
 * Limite: `repetir` vale até LIMITES.repeticao (64) por peça, ou seja, até 32 estações em cada direção.
 */

/** Material do projeto dos pés (acabamento de alumínio). Não é parâmetro da família nem chapa do catálogo. */
export const MATERIAL_PE = 'mat_aluminio';

/** Número em forma de fórmula (sem notação científica). */
const txt = (n: number): string => String(Math.round(n * 1e6) / 1e6);

/** Rodapé com pés (`pes` ou `roldana`) de altura positiva. */
export function temPes(rodape: RodapeCaixa): boolean {
  return (rodape.tipo === 'pes' || rodape.tipo === 'roldana') && rodape.altura > 0;
}

/** Peças `cx_pe_*` do rodapé `pes` ou `roldana` (vazio para os demais tipos ou altura zero). */
export function compilarPes(cx: Caixaria): Peca[] {
  if (!temPes(cx.rodape)) return [];
  const cfg = configDePes(cx.rodape);
  const a = txt(cfg.afastamento);
  const aD = txt(cfg.afastamento + cfg.lado);
  const aD2 = txt(2 * cfg.afastamento + cfg.lado);
  const lado = txt(cfg.lado);
  const altura = txt(cx.rodape.altura);
  const impar = 'i - 2 * floor(i / 2) == 1';
  const comum = {
    nome: 'Pé',
    papel: 'generica' as const,
    eixo: 'z' as const,
    tamanho: [lado, lado] as [string, string],
    espessura: altura,
    material: MATERIAL_PE,
    grupo: 'pes',
  };
  return [
    {
      id: 'cx_pe_cantos',
      ...comum,
      origem: [`${impar} ? ${a} : L - ${aD}`, `i <= 2 ? ${a} : P - ${aD}`, '0'],
      repetir: '4',
    },
    {
      id: 'cx_pe_larg',
      ...comum,
      origem: [`${a} + floor((i + 1) / 2) * (L - ${aD2}) / (n / 2 + 1)`, `${impar} ? ${a} : P - ${aD}`, '0'],
      repetir: `2 * (ceil(L / ${txt(cfg.passoLargura)}) - 1)`,
    },
    {
      id: 'cx_pe_prof',
      ...comum,
      origem: [`${impar} ? ${a} : L - ${aD}`, `${a} + floor((i + 1) / 2) * (P - ${aD2}) / (n / 2 + 1)`, '0'],
      repetir: `2 * floor(P / ${txt(cfg.passoProfundidade)})`,
    },
  ];
}

/**
 * Ferragem dos pés (`cx_fer_pes`), sem id único (quem compila escolhe o id). `codigo` é o id do catálogo de pés: `pesModelo`
 * quando informado; senão `pe` (pé regulável) ou `pe_roldana_75` (roldana). Quantidade = a regra de `quantidadeDePes`.
 */
export function ferragemDePes(cx: Caixaria): Ferragem | null {
  if (!temPes(cx.rodape)) return null;
  const roldana = cx.rodape.tipo === 'roldana';
  return {
    id: 'cx_fer_pes',
    nome: roldana ? 'Pé com roldana (rodízio)' : 'Pé regulável',
    codigo: cx.rodape.pesModelo ?? (roldana ? 'pe_roldana_75' : 'pe'),
    quantidade: expressaoQuantidadePes(configDePes(cx.rodape)),
  };
}
