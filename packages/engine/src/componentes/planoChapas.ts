import { chapaPorId, isComponent, type Catalogo, type Chapa, type Project } from '@hestia/model';
import { listaDePecas, type LinhaLista } from './listaPecas.ts';
import { resolverComponente } from './instancia.ts';
import {
  pecasParaCorte,
  planoDeCorte,
  type ChapaCortada,
  type ChapaParaCorte,
  type DivisaoDeCorte,
  type OrdemDeCorte,
  type PecaParaCorte,
  type PlanoCorte,
  type VarianteCorte,
} from './planoCorte.ts';

/*
 * Plano de chapa (etapa E12): a lista de corte de um móvel ou do projeto inteiro vira, por tipo de chapa, um plano de
 * corte com tamanho, refilo, serra (kerf) e veio configuráveis. Puro e determinístico: a mesma lista e a mesma
 * configuração dão sempre o mesmo plano. O algoritmo é a guilhotina de `planoCorte.ts` (melhor lado curto) rodada em 16
 * variantes (4 ordens de entrada × 4 jeitos de dividir a sobra); vence a variante com menos chapas e, no empate, a que
 * deixa a última chapa menos usada (sobra mais aproveitável). A primeira variante é o método original, que ganha o
 * empate final. Medidas em milímetros; áreas de resumo em m2.
 */

/** Espessura de serra padrão (mm). */
export const KERF_PADRAO_MM = 4;

/** Tamanhos de chapa comuns, para o botão de atalho da interface. */
export interface PresetChapa {
  id: string;
  /** Texto do atalho (medida em mm). */
  nome: string;
  largura: number;
  altura: number;
}

export const PRESETS_CHAPA: readonly PresetChapa[] = [
  { id: 'mdf', nome: 'MDF 2750 × 1850', largura: 2750, altura: 1850 },
  { id: 'compensado', nome: 'Compensado 2440 × 1220', largura: 2440, altura: 1220 },
];

/** O que o usuário pode mudar por chapa; campo ausente = valor da chapa do catálogo (kerf: o padrão). */
export interface AjusteChapa {
  largura?: number;
  altura?: number;
  refilo?: number;
  kerf?: number;
  veio?: boolean;
  /** Margem adicional entre caixas envolventes das peças livres (mm), somada à serra. */
  margem?: number;
}

export type ErroConfigChapa = 'tamanho' | 'refilo' | 'serra' | 'margem';

/** Configuração de corte de uma chapa do catálogo com os ajustes aplicados. */
export function configDaChapa(chapa: Chapa, ajuste: AjusteChapa = {}, kerfPadrao: number = KERF_PADRAO_MM): ChapaParaCorte {
  return {
    largura: ajuste.largura ?? chapa.largura,
    altura: ajuste.altura ?? chapa.altura,
    refilo: ajuste.refilo ?? chapa.refilo,
    veio: ajuste.veio ?? chapa.veio,
    kerf: ajuste.kerf ?? kerfPadrao,
    ...(ajuste.margem !== undefined ? { margem: ajuste.margem } : {}),
  };
}

function positivo(n: number): boolean {
  return Number.isFinite(n) && n > 0;
}

/** `null` quando a configuração serve para cortar; senão o campo que está errado. */
export function erroDaConfig(config: ChapaParaCorte): ErroConfigChapa | null {
  if (!positivo(config.largura) || !positivo(config.altura)) return 'tamanho';
  if (!Number.isFinite(config.refilo) || config.refilo < 0) return 'refilo';
  if (2 * config.refilo >= Math.min(config.largura, config.altura)) return 'refilo';
  if (!Number.isFinite(config.kerf) || config.kerf < 0) return 'serra';
  if (config.margem !== undefined && (!Number.isFinite(config.margem) || config.margem < 0)) return 'margem';
  return null;
}

/** Área útil da chapa (mm2) já sem o refilo dos dois lados. */
export function areaUtilDaChapa(config: ChapaParaCorte): number {
  return Math.max(0, config.largura - 2 * config.refilo) * Math.max(0, config.altura - 2 * config.refilo);
}

/** Aproveitamento de uma chapa cortada (0..1): área das peças sobre a área útil. */
export function aproveitamentoDaChapa(cortada: ChapaCortada, config: ChapaParaCorte): number {
  if (cortada.aproveitamento !== undefined) return cortada.aproveitamento;
  const util = areaUtilDaChapa(config);
  return util > 0 ? cortada.areaUsada / util : 0;
}

/** Sobra de uma chapa cortada (mm2): área útil menos a área das peças. */
export function sobraDaChapa(cortada: ChapaCortada, config: ChapaParaCorte): number {
  if (cortada.sobra !== undefined) return cortada.sobra;
  return Math.max(0, areaUtilDaChapa(config) - cortada.areaUsada);
}

const ORDENS: readonly OrdemDeCorte[] = ['area', 'comprimento', 'largura', 'perimetro'];
const DIVISOES: readonly DivisaoDeCorte[] = ['direita', 'acima', 'curta', 'longa'];

/** As 16 variantes, a original (`area` + `direita`) primeiro. */
export const VARIANTES_DE_CORTE: readonly VarianteCorte[] = ORDENS.flatMap((ordem) => DIVISOES.map((divisao) => ({ ordem, divisao })));

const TOL_AREA = 1e-6;

function areaDaUltima(plano: PlanoCorte): number {
  const ultima = plano.chapas[plano.chapas.length - 1];
  return ultima === undefined ? 0 : ultima.areaUsada;
}

/** `true` quando `a` é estritamente melhor que `b`: menos chapas, depois última chapa menos usada. */
function planoMelhor(a: PlanoCorte, b: PlanoCorte): boolean {
  if (a.chapas.length !== b.chapas.length) return a.chapas.length < b.chapas.length;
  const ua = areaDaUltima(a);
  const ub = areaDaUltima(b);
  if (Math.abs(ua - ub) > TOL_AREA) return ua < ub;
  return false;
}

/** Melhor plano entre as 16 variantes da guilhotina; as peças que não cabem são as mesmas em todas. */
export function melhorPlanoDeCorte(pecas: readonly PecaParaCorte[], chapa: ChapaParaCorte): PlanoCorte {
  const temContorno = pecas.some((peca) => Array.isArray(peca.contorno) && peca.contorno.length >= 6);
  if (!temContorno) {
    let melhor: PlanoCorte | null = null;
    for (const variante of VARIANTES_DE_CORTE) {
      const plano = planoDeCorte(pecas, chapa, variante);
      if (melhor === null || planoMelhor(plano, melhor)) melhor = plano;
    }
    return melhor ?? planoDeCorte(pecas, chapa);
  }
  // Plano misto: escolhe a variante pela parte reta (como se só ela existisse) e aninha as livres uma vez só.
  const retas = pecas.filter((peca) => !(Array.isArray(peca.contorno) && peca.contorno.length >= 6));
  if (retas.length === 0) return planoDeCorte(pecas, chapa);
  let melhorVariante: VarianteCorte | null = null;
  let melhorReta: PlanoCorte | null = null;
  for (const variante of VARIANTES_DE_CORTE) {
    const reta = planoDeCorte(retas, chapa, variante);
    if (melhorReta === null || planoMelhor(reta, melhorReta)) {
      melhorReta = reta;
      melhorVariante = variante;
    }
  }
  return planoDeCorte(pecas, chapa, melhorVariante ?? {});
}

/** Plano de um tipo de chapa do catálogo. */
export interface PlanoDaChapa {
  chapaId: string;
  nome: string;
  material: string;
  espessura: number;
  config: ChapaParaCorte;
  /** `null` quando a configuração é válida. Com erro, `plano` fica vazio e todas as peças em `naoCouberam`. */
  erro: ErroConfigChapa | null;
  /** Uma entrada por unidade (`<nome> #<k>`), na ordem das linhas; os índices de `plano` apontam para cá. */
  pecas: PecaParaCorte[];
  plano: PlanoCorte;
  /** `areaPecas / (n × largura × altura)`, contando o refilo como perda. */
  aproveitamentoBruto: number;
}

export interface PlanoDeChapas {
  porChapa: PlanoDaChapa[];
  totalChapas: number;
  /** Peças (unidades) colocadas e peças que não couberam, somadas de todas as chapas. */
  pecasColocadas: number;
  pecasForaDoPlano: number;
  /** m2 de peças colocadas e m2 de área útil das chapas usadas. */
  areaPecasM2: number;
  areaChapasM2: number;
  /** Aproveitamento geral sobre a área útil (0..1); 0 sem chapa. */
  aproveitamento: number;
  /** Linhas sem chapa do catálogo (só material, ou id que o catálogo não tem): não entram no plano. */
  semChapa: LinhaLista[];
}

function planoVazio(quantas: number): PlanoCorte {
  return { chapas: [], naoCouberam: Array.from({ length: quantas }, (_, i) => i), areaPecas: 0, areaChapas: 0, aproveitamento: 0 };
}

/** Espessuras das fitas do catálogo por id (mm), para descontar da medida de corte. */
export function espessurasDeFita(catalogo: Catalogo): Record<string, number> {
  const mapa: Record<string, number> = {};
  for (const fita of catalogo.fitas) {
    if (Number.isFinite(fita.espessura) && fita.espessura > 0) mapa[fita.id] = fita.espessura;
  }
  return mapa;
}

/**
 * Plano de chapa de uma lista de corte. Uma entrada por chapa do catálogo usada, na ordem do catálogo. `ajustes` é por
 * id de chapa. Linhas sem chapa do catálogo vão para `semChapa`. As medidas de corte descontam a espessura das fitas do
 * catálogo (`espessurasDeFita`).
 */
export function planoDeChapas(
  linhas: readonly LinhaLista[],
  catalogo: Catalogo,
  ajustes: Readonly<Record<string, AjusteChapa>> = {},
  kerfPadrao: number = KERF_PADRAO_MM,
): PlanoDeChapas {
  const porId = new Map<string, LinhaLista[]>();
  const semChapa: LinhaLista[] = [];
  for (const linha of linhas) {
    if (linha.chapa === null || chapaPorId(catalogo, linha.chapa) === undefined) {
      semChapa.push(linha);
      continue;
    }
    const lista = porId.get(linha.chapa);
    if (lista === undefined) porId.set(linha.chapa, [linha]);
    else lista.push(linha);
  }

  const porChapa: PlanoDaChapa[] = [];
  for (const entrada of catalogo.chapas) {
    const doPlano = porId.get(entrada.id);
    if (doPlano === undefined) continue;
    const chapa = chapaPorId(catalogo, entrada.id) ?? entrada;
    const config = configDaChapa(chapa, ajustes[chapa.id], kerfPadrao);
    const erro = erroDaConfig(config);
    const pecas = pecasParaCorte(doPlano, espessurasDeFita(catalogo));
    const plano = erro === null ? melhorPlanoDeCorte(pecas, config) : planoVazio(pecas.length);
    const areaBruta = plano.chapas.length * config.largura * config.altura;
    porChapa.push({
      chapaId: chapa.id,
      nome: chapa.nome,
      material: chapa.material,
      espessura: chapa.espessura,
      config,
      erro,
      pecas,
      plano,
      aproveitamentoBruto: areaBruta > 0 ? plano.areaPecas / areaBruta : 0,
    });
  }

  let totalChapas = 0;
  let pecasColocadas = 0;
  let pecasForaDoPlano = 0;
  let areaPecas = 0;
  let areaChapas = 0;
  for (const item of porChapa) {
    totalChapas += item.plano.chapas.length;
    for (const cortada of item.plano.chapas) pecasColocadas += cortada.posicoes.length;
    pecasForaDoPlano += item.plano.naoCouberam.length;
    areaPecas += item.plano.areaPecas;
    areaChapas += item.plano.areaChapas;
  }
  return {
    porChapa,
    totalChapas,
    pecasColocadas,
    pecasForaDoPlano,
    areaPecasM2: areaPecas / 1e6,
    areaChapasM2: areaChapas / 1e6,
    aproveitamento: areaChapas > 0 ? areaPecas / areaChapas : 0,
    semChapa,
  };
}

/* ---------------------------------------------------------------- lista por móvel */

/** Multiplica as quantidades (e repete os ids) de uma lista: `n` unidades do mesmo móvel. */
export function multiplicarLinhas(linhas: readonly LinhaLista[], n: number): LinhaLista[] {
  const vezes = Math.max(0, Math.floor(n));
  if (vezes === 0) return [];
  return linhas.map((linha) => ({
    ...linha,
    nomes: [...linha.nomes],
    fita: { ...linha.fita },
    ...(linha.fitaLados !== undefined ? { fitaLados: { ...linha.fitaLados } } : {}),
    quantidade: linha.quantidade * vezes,
    ids: Array.from({ length: vezes }, () => linha.ids).flat(),
  }));
}

/**
 * Lista de corte de UMA unidade de um móvel colocado no projeto (o componente `id`), sem as laterais compartilhadas.
 * Componente inexistente, que não é móvel ou que não resolve: lista vazia.
 */
export function listaDoComponente(p: Project, id: string): LinhaLista[] {
  const elemento = p.elements[id];
  if (elemento === undefined || !isComponent(elemento)) return [];
  const resolucao = resolverComponente(p, elemento);
  if (resolucao.erros.length > 0) return [];
  return listaDePecas(resolucao.pecas);
}
