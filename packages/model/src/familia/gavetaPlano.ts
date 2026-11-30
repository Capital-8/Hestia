import { addAfim, afim, avaliarAfim, calcularCaixaRaizAfim, dividirIntervaloAfim, formatarAfim, idUnico, scaleAfim, subAfim, type Afim, type CaixaAfim } from './caixariaAfim.ts';
import { ferragensDaGaveta, type EscolhaFerragensMoveis } from './ferragensMoveis.ts';
import type { ReferenciaMm } from './caixariaGavetasVao.ts';
import type { RetanguloMm } from './fachada.ts';
import {
  ALTURA_MINIMA_CAIXA_MM,
  FOLGA_ABAIXO_PRATELEIRA_MM,
  LARGURA_MINIMA_CAIXA_MM,
  REGRA_GAVETA_COM_FRENTE,
  dimensoesDaGaveta,
  pecasDaGaveta,
  profCaixaPorCorredica,
  profUtilAfim,
  type DimensoesGaveta,
  type RegraCaixaGaveta,
} from './gavetaCaixa.ts';
import type { Ferragem, Peca } from './tipos.ts';
import type { Caixaria, FerragensPadraoCaixaria, Vao } from './tiposCaixaria.ts';

/*
 * PLANO DA CAIXA DE GAVETA DA FACHADA (E4): onde a caixa de uma gaveta desenhada na frente fica no interior, qual é o vão
 * atrás dela (largura interna entre as laterais ou divisórias), a altura útil, a profundidade útil, a corrediça, e o que
 * atravessa a caixa (prateleira, divisória). Funções puras: as MESMAS medidas alimentam a compilação (fórmulas) e a
 * conferência (números). Sem tela e sem estado.
 *
 * Regra do vão: a caixa fica na folha (espaço sem divisão) que mais se sobrepõe à frente da gaveta. Divisória vertical
 * atrás da frente e prateleira que atravessa a altura da caixa viram problemas (`ProblemaGaveta`).
 */

export type { ReferenciaMm } from './caixariaGavetasVao.ts';

/** Folha (espaço sem divisão) da árvore da caixaria, com a caixa em fórmulas. */
export interface FolhaDaArvore {
  id: string;
  caixa: CaixaAfim;
}

/** Prateleira (eixo z) ou divisória (eixo x) da árvore, em mm: posição, espessura e o vão pai. */
export interface DivisaoDaArvore {
  vaoId: string;
  itemId: string;
  eixo: 'x' | 'z';
  /** Início (mm) da chapa no eixo dela: z da face de baixo da prateleira, x da face esquerda da divisória. */
  iniMm: number;
  espMm: number;
  /** Recuo (mm) da chapa em relação à frente do móvel. */
  recuoMm: number;
  /** Intervalo (mm) do vão pai. */
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

export interface ArvoreDaCaixaria {
  folhas: FolhaDaArvore[];
  divisoes: DivisaoDaArvore[];
  ref: ReferenciaMm;
}

const eixoDe = (a: Afim, eixo: 'x' | 'y' | 'z', ref: ReferenciaMm): number =>
  avaliarAfim(a, eixo === 'x' ? ref.L : eixo === 'y' ? ref.P : ref.A, ref.esp);

const sobrepoe = (a0: number, a1: number, b0: number, b1: number): number => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

/** Folhas (com a caixa em fórmulas) e divisões (em mm) da caixaria nas medidas de referência `ref`. */
export function arvoreDaCaixaria(cx: Caixaria, ref: ReferenciaMm): ArvoreDaCaixaria {
  const folhas: FolhaDaArvore[] = [];
  const divisoes: DivisaoDaArvore[] = [];
  const visitar = (vao: Vao, caixa: CaixaAfim): void => {
    const div = vao.divisao;
    const filhos = vao.filhos;
    if (!div || !filhos || div.itens.length === 0 || filhos.length !== div.itens.length + 1) {
      folhas.push({ id: vao.id, caixa });
      return;
    }
    const eixoZ = div.eixo === 'z';
    const [a, b] = eixoZ ? [caixa.z0, caixa.z1] : [caixa.x0, caixa.x1];
    const { posicoes, intervalos } = dividirIntervaloAfim(a, b, div.itens);
    div.itens.forEach((item, k) => {
      divisoes.push({
        vaoId: vao.id,
        itemId: item.id,
        eixo: div.eixo,
        iniMm: eixoDe(posicoes[k]!, eixoZ ? 'z' : 'x', ref),
        espMm: ref.esp,
        recuoMm: item.recuoFrente ?? 0,
        x0: eixoDe(caixa.x0, 'x', ref),
        x1: eixoDe(caixa.x1, 'x', ref),
        z0: eixoDe(caixa.z0, 'z', ref),
        z1: eixoDe(caixa.z1, 'z', ref),
      });
    });
    intervalos.forEach(([s0, s1], c) => {
      visitar(filhos[c]!, eixoZ ? { ...caixa, z0: s0, z1: s1 } : { ...caixa, x0: s0, x1: s1 });
    });
  };
  visitar(cx.raiz, calcularCaixaRaizAfim(cx).raiz);
  return { folhas, divisoes, ref };
}

/** Retângulo (mm, x e z) de uma folha. */
export function retanguloDaFolha(f: FolhaDaArvore, ref: ReferenciaMm): RetanguloMm {
  return { x0: eixoDe(f.caixa.x0, 'x', ref), x1: eixoDe(f.caixa.x1, 'x', ref), z0: eixoDe(f.caixa.z0, 'z', ref), z1: eixoDe(f.caixa.z1, 'z', ref) };
}

/** Folha atrás da frente `slot`: a de maior sobreposição (área) com ela; `null` se nenhuma se sobrepõe. */
export function folhaAtrasDe(arvore: ArvoreDaCaixaria, slot: RetanguloMm): FolhaDaArvore | null {
  let melhor: FolhaDaArvore | null = null;
  let area = 1;
  for (const f of arvore.folhas) {
    const r = retanguloDaFolha(f, arvore.ref);
    const a = sobrepoe(slot.x0, slot.x1, r.x0, r.x1) * sobrepoe(slot.z0, slot.z1, r.z0, r.z1);
    if (a > area) {
      melhor = f;
      area = a;
    }
  }
  return melhor;
}

export type TipoProblemaGaveta =
  | 'sem_espaco'
  | 'divisoria'
  | 'prateleira'
  | 'fora_do_corpo'
  | 'largura'
  | 'altura'
  | 'profundidade';

export interface ProblemaGaveta {
  tipo: TipoProblemaGaveta;
  /** Vão pai e item da prateleira ou divisória envolvida. */
  vaoId?: string;
  itemId?: string;
  /** Tamanho do problema (mm): quanto a prateleira entra na caixa, ou a medida que faltou. */
  mm?: number;
}

export interface EntradaPlanoGaveta {
  /** Retângulo (mm) da frente desta gaveta, já com folgas e sobreposição. */
  slot: RetanguloMm;
  /** Frente embutida: a caixa começa uma espessura atrás da face do móvel. */
  embutida: boolean;
  /** Altura máxima (mm) da caixa, para fugir de uma prateleira. */
  alturaMaxMm?: number;
  regra?: RegraCaixaGaveta;
}

export interface PlanoCaixaGaveta {
  folha: FolhaDaArvore | null;
  dim: DimensoesGaveta | null;
  /** Início (fórmula em P) da caixa na profundidade. */
  y0: Afim | null;
  /** Base (mm) da caixa. */
  zCaixaMm: number;
  problemas: ProblemaGaveta[];
  /** Altura (mm) que a caixa pode ter para ficar abaixo da prateleira que a atravessa; `null` se não há como ou não atravessa. */
  alturaSugeridaMm: number | null;
}

/** Plano da caixa atrás de uma frente de gaveta: vão, dimensões e problemas. */
export function planejarCaixaDeGaveta(arvore: ArvoreDaCaixaria, e: EntradaPlanoGaveta): PlanoCaixaGaveta {
  const ref = arvore.ref;
  const regra = e.regra ?? REGRA_GAVETA_COM_FRENTE;
  const zCaixaMm = e.slot.z0 + regra.baseCaixaMm;
  const folha = folhaAtrasDe(arvore, e.slot);
  if (folha === null) return { folha: null, dim: null, y0: null, zCaixaMm, problemas: [{ tipo: 'sem_espaco' }], alturaSugeridaMm: null };

  const lf = retanguloDaFolha(folha, ref);
  const y0 = addAfim(folha.caixa.y0, afim(0, e.embutida ? 1 : 0, 0));
  const dim = dimensoesDaGaveta({
    larguraVaoMm: lf.x1 - lf.x0,
    alturaFrenteMm: e.slot.z1 - e.slot.z0,
    profundidadeVaoMm: eixoDe(folha.caixa.y1, 'y', ref) - eixoDe(y0, 'y', ref),
    espMm: ref.esp,
    regra,
    ...(e.alturaMaxMm !== undefined ? { alturaMaxMm: e.alturaMaxMm } : {}),
  });
  const problemas: ProblemaGaveta[] = [];
  if (dim.larguraCaixaMm < LARGURA_MINIMA_CAIXA_MM) problemas.push({ tipo: 'largura', mm: Math.round(dim.larguraCaixaMm) });
  if (dim.alturaCaixaMm < ALTURA_MINIMA_CAIXA_MM) problemas.push({ tipo: 'altura', mm: Math.round(dim.alturaCaixaMm) });
  if (dim.corredicaMm === null) problemas.push({ tipo: 'profundidade', mm: Math.round(dim.profundidadeUtilMm) });

  // Divisória vertical atrás da frente: a caixa fica só num dos espaços.
  for (const d of arvore.divisoes) {
    if (d.eixo !== 'x') continue;
    const centro = d.iniMm + d.espMm / 2;
    if (centro > e.slot.x0 + 0.5 && centro < e.slot.x1 - 0.5 && sobrepoe(d.z0, d.z1, e.slot.z0, e.slot.z1) > 1) {
      problemas.push({ tipo: 'divisoria', vaoId: d.vaoId, itemId: d.itemId });
    }
  }

  // Prateleira que atravessa a altura da caixa (no mesmo espaço e à frente da profundidade da caixa).
  const topoCaixa = zCaixaMm + dim.alturaCaixaMm;
  const bloqueios: DivisaoDaArvore[] = [];
  for (const d of arvore.divisoes) {
    if (d.eixo !== 'z' || sobrepoe(d.x0, d.x1, lf.x0, lf.x1) <= 1 || d.recuoMm >= dim.profundidadeCaixaMm - 1) continue;
    const entra = sobrepoe(d.iniMm, d.iniMm + d.espMm, zCaixaMm, topoCaixa);
    if (entra > 0.5) {
      bloqueios.push(d);
      problemas.push({ tipo: 'prateleira', vaoId: d.vaoId, itemId: d.itemId, mm: Math.round(entra * 10) / 10 });
    }
  }

  // Base e topo do corpo: a caixa não passa da chapa de baixo nem da de cima da coluna.
  const coluna = arvore.folhas.map((f) => retanguloDaFolha(f, ref)).filter((r) => sobrepoe(r.x0, r.x1, lf.x0, lf.x1) > 1);
  const baixo = Math.min(...coluna.map((r) => r.z0));
  const cima = Math.max(...coluna.map((r) => r.z1));
  if (zCaixaMm < baixo - 0.5 || topoCaixa > cima + 0.5) problemas.push({ tipo: 'fora_do_corpo' });

  return { folha, dim, y0, zCaixaMm, problemas, alturaSugeridaMm: alturaSugerida(bloqueios, zCaixaMm) };
}

/** Altura (mm) da caixa que cabe abaixo da primeira prateleira que a atravessa; `null` sem bloqueio, com prateleira na base ou se ficaria baixa demais. */
function alturaSugerida(bloqueios: readonly DivisaoDaArvore[], zCaixaMm: number): number | null {
  if (bloqueios.length === 0) return null;
  if (bloqueios.some((d) => d.iniMm <= zCaixaMm + 0.5)) return null;
  const primeira = Math.min(...bloqueios.map((d) => d.iniMm));
  const altura = Math.floor(primeira - FOLGA_ABAIXO_PRATELEIRA_MM - zCaixaMm);
  return altura >= ALTURA_MINIMA_CAIXA_MM ? altura : null;
}

export interface FatiaDaGaveta {
  /** Base da frente (fórmula em A). */
  z0: Afim;
  /** Altura da frente (fórmula em A). */
  h: Afim;
}

/** As `n` frentes empilhadas de uma área `r`: altura igual `(altura útil - (n - 1) x folga) / n`, com `folga` entre elas. */
export function fatiasDeGavetas(r: { z0: Afim; z1: Afim }, n: number, folga: number): FatiaDaGaveta[] {
  const h = scaleAfim(subAfim(subAfim(r.z1, r.z0), afim(0, 0, (n - 1) * folga)), 1 / n);
  const passo = addAfim(h, afim(0, 0, folga));
  return Array.from({ length: n }, (_, k) => ({ z0: k === 0 ? r.z0 : addAfim(r.z0, scaleAfim(passo, k)), h }));
}

export interface EntradaCaixasDaFachada {
  /** Id da frente já limpo (`limparId`). */
  frenteId: string;
  grupo: string;
  /** Retângulo efetivo (fórmulas) da frente. */
  r: { x0: Afim; x1: Afim; z0: Afim; z1: Afim };
  n: number;
  folga: number;
  embutida: boolean;
  alturaMaxMm?: number;
  arvore: ArvoreDaCaixaria;
  ferragensUsadas: Set<string>;
  /** E10: escolha por região/padrão do móvel; quando `emitirPuxador === false`, quem chama já emitiu a linha de puxador. */
  escolhaFerragens?: EscolhaFerragensMoveis;
  padraoFerragens?: FerragensPadraoCaixaria;
  emitirPuxador?: boolean;
}

/** Quanto a caixa gerada é mais baixa que o nominal por causa de `alturaMaxMm`? Usado para decidir fórmula ou constante. */
function alturaDaCaixa(nominal: Afim, plano: PlanoCaixaGaveta, ref: ReferenciaMm): string {
  const nominalMm = eixoDe(nominal, 'z', ref);
  if (plano.dim !== null && plano.dim.alturaCaixaMm < nominalMm - 1e-6) return formatarAfim(afim(0, 0, plano.dim.alturaCaixaMm), 'A');
  return formatarAfim(nominal, 'A');
}

/**
 * Peças e ferragens da caixa das gavetas de uma frente da fachada: por gaveta, laterais, frente interna, traseira e fundo
 * atrás da frente, no vão que o plano escolhe; corrediça (comprimento de mercado ≤ profundidade útil) e puxador por gaveta.
 * Gaveta sem vão atrás, ou com largura ou altura pequenas demais, não gera caixa (a conferência avisa).
 */
export function compilarCaixasDeGaveta(e: EntradaCaixasDaFachada): { pecas: Peca[]; ferragens: Ferragem[] } {
  const pecas: Peca[] = [];
  const ferragens: Ferragem[] = [];
  const ref = e.arvore.ref;
  const regra = REGRA_GAVETA_COM_FRENTE;
  let feitas = 0;
  let corredica: number | null = null;
  for (const [idx, fatia] of fatiasDeGavetas(e.r, e.n, e.folga).entries()) {
    const k = idx + 1;
    const slot: RetanguloMm = {
      x0: eixoDe(e.r.x0, 'x', ref),
      x1: eixoDe(e.r.x1, 'x', ref),
      z0: eixoDe(fatia.z0, 'z', ref),
      z1: eixoDe(addAfim(fatia.z0, fatia.h), 'z', ref),
    };
    const plano = planejarCaixaDeGaveta(e.arvore, { slot, embutida: e.embutida, ...(e.alturaMaxMm !== undefined ? { alturaMaxMm: e.alturaMaxMm } : {}) });
    if (plano.folha === null || plano.dim === null || plano.y0 === null) continue;
    if (plano.dim.larguraCaixaMm < LARGURA_MINIMA_CAIXA_MM || plano.dim.alturaCaixaMm < ALTURA_MINIMA_CAIXA_MM) continue;
    const h = alturaDaCaixa(subAfim(fatia.h, afim(0, 0, regra.descontoAlturaMm)), plano, ref);
    const base = `cx_gav_${e.frenteId}_${k}`;
    const sufixo = e.n > 1 ? ` ${k}` : '';
    pecas.push(
      ...pecasDaGaveta({
        ids: { latE: `${base}_latE`, latD: `${base}_latD`, frenteInterna: `${base}_fint`, tras: `${base}_tras`, fundo: `${base}_fundo` },
        nomes: {
          latE: `Lateral esq. gaveta${sufixo}`,
          latD: `Lateral dir. gaveta${sufixo}`,
          frenteInterna: `Frente interna gaveta${sufixo}`,
          tras: `Traseira gaveta${sufixo}`,
          fundo: `Fundo gaveta${sufixo}`,
        },
        grupo: e.grupo,
        caixa: {
          x0: plano.folha.caixa.x0,
          x1: plano.folha.caixa.x1,
          y0: plano.y0,
          profCaixa: profCaixaPorCorredica(profUtilAfim(plano.y0, plano.folha.caixa.y1)),
          z: formatarAfim(addAfim(fatia.z0, afim(0, 0, regra.baseCaixaMm)), 'A'),
          h,
          zFundo: formatarAfim(addAfim(fatia.z0, afim(0, 0, regra.baseFundoMm)), 'A'),
          frenteInternaH: h,
        },
      }),
    );
    feitas++;
    corredica ??= plano.dim.corredicaMm;
  }
  if (feitas > 0) {
    const codigoCorredica = ferragensDaGaveta(e.escolhaFerragens, e.padraoFerragens).corredica;
    ferragens.push({
      id: idUnico(`cx_fer_corredica_frente_${e.frenteId}`, e.ferragensUsadas),
      nome: corredica === null ? 'Corrediça telescópica' : `Corrediça telescópica ${corredica}`,
      codigo: codigoCorredica,
      quantidade: String(feitas),
    });
    if (e.emitirPuxador !== false) {
      ferragens.push({
        id: idUnico(`cx_fer_puxador_frente_${e.frenteId}`, e.ferragensUsadas),
        nome: 'Puxador',
        quantidade: String(feitas),
      });
    }
  }
  return { pecas, ferragens };
}
