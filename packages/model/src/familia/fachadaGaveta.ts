import { avaliarAfim } from './caixariaAfim.ts';
import { sincronizarCaixaria } from './caixariaCompilar.ts';
import { removerItemDivisao } from './caixariaRemocao.ts';
import { clonarSeguro } from './dependencias.ts';
import { LADO_MINIMO_PARTE_MM, fachadaInterno, retanguloFinalDaFrente, type ResultadoFachada, type RetanguloMm } from './fachada.ts';
import { conflitoComPreenchimento } from './fachadaMigracao.ts';
import { validarAreas, type AreaFrente } from './frentesGrade.ts';
import {
  FOLGA_FRENTES_MAX,
  definirFrente,
  folgaDaFrente,
  gradeAfimDaCaixaria,
  retanguloEfetivo,
  sobreposicaoDaFrente,
  type FrenteModulo,
  type MedidasFrentes,
  type SobreposicaoFrente,
} from './frentesModulo.ts';
import { arvoreDaCaixaria, fatiasDeGavetas, planejarCaixaDeGaveta, type ProblemaGaveta } from './gavetaPlano.ts';
import { ALTURA_MINIMA_CAIXA_MM } from './gavetaCaixa.ts';
import type { Familia } from './tipos.ts';
import type { Caixaria } from './tiposCaixaria.ts';

/*
 * GAVETA COMPLETA NA FACHADA (E4): desenhar N gavetas empilhadas num retângulo da frente, ajustar, pedir a caixa das gavetas
 * antigas (que são só frente), conferir o que atravessa a caixa e corrigir (reduzir a altura da caixa ou remover a
 * prateleira). Funções puras sobre `cx.frentes`, como `fachada.ts`; mm no plano da frente. O formato das frentes não muda:
 * cada gaveta desenhada é uma `FrenteModulo` de `tipo: 'gavetas'`, `quantidade: 1` e `caixaGaveta: {}`, separada das
 * vizinhas por cortes (as `linhasExtras`) que o usuário arrasta para mudar a altura de cada frente.
 */

/** Mais gavetas que isto num retângulo não vale (o mesmo limite do registro de frentes). */
export const GAVETAS_FACHADA_MAX = 12;
/** Menor altura (mm) de uma frente de gaveta desenhada (já com as folgas). */
export const ALTURA_MINIMA_FRENTE_GAVETA_MM = 80;
const GAVETAS_PADRAO = 3;

export interface OpcoesGavetas {
  /** Quantas gavetas empilhadas no retângulo, de alturas iguais (padrão 1). Depois, arrastar os cortes muda cada altura. */
  quantidade?: number;
  sobreposicao?: SobreposicaoFrente;
  folga?: number;
  /** `true`: só a frente, sem caixa nem corrediça (padrão: com caixa). */
  semCaixa?: boolean;
}

export interface ResultadoGavetas extends ResultadoFachada {
  /** Ids das gavetas criadas, de baixo para cima. */
  ids?: string[];
}

const r3 = (v: number): number => Math.round(v * 1000) / 1000;

function erroDeFolga(folga: number | undefined): string | null {
  return folga !== undefined && !(folga >= 0 && folga <= FOLGA_FRENTES_MAX) ? 'folga inválida' : null;
}

/** Altura útil de cada gaveta da frente `f` (mm, com as folgas) ou `null` se a área sai da grade. */
function alturaPorGaveta(trabalho: Caixaria, f: FrenteModulo, medidas: MedidasFrentes): number | null {
  const fin = retanguloFinalDaFrente(trabalho, f, medidas);
  if (fin === null) return null;
  const n = f.quantidade ?? GAVETAS_PADRAO;
  return (fin.z1 - fin.z0 - (n - 1) * folgaDaFrente(f, trabalho.frentes)) / n;
}

function erroDeAltura(trabalho: Caixaria, f: FrenteModulo, medidas: MedidasFrentes): string | null {
  const h = alturaPorGaveta(trabalho, f, medidas);
  if (h === null || h >= ALTURA_MINIMA_FRENTE_GAVETA_MM - 0.5) return null;
  return `cada gaveta precisa de pelo menos ${ALTURA_MINIMA_FRENTE_GAVETA_MM} mm de altura (esta ficaria com ${Math.floor(h)} mm)`;
}

/**
 * DESENHAR GAVETAS: cria `quantidade` gavetas empilhadas, de alturas iguais, sobre o retângulo `ret` (mm) da frente, com os
 * cortes que faltarem nas bordas e entre elas. Cada uma é uma parte própria da fachada (caixa e corrediça por gaveta,
 * salvo `semCaixa`): arrastar um corte (ferramenta Dividir frente) muda a altura de duas gavetas vizinhas. Frentes
 * 'nenhuma' e portas inteiras debaixo do retângulo são substituídas; porta cruzando o retângulo recusa. Em erro, a caixa não muda.
 */
export function desenharGavetasNaFachada(cx: Caixaria, ret: RetanguloMm, opcoes: OpcoesGavetas, medidas: MedidasFrentes): ResultadoGavetas {
  const { medidasDe, gradeMm, copiaDoRegistro, idLivre, areaDoRetangulo, liberarArea, erroDeLargura } = fachadaInterno;
  const m = medidasDe(medidas);
  const n = Math.round(opcoes.quantidade ?? 1);
  if (!(n >= 1 && n <= GAVETAS_FACHADA_MAX)) return { erro: `quantidade de gavetas de 1 a ${GAVETAS_FACHADA_MAX}` };
  const erroFolga = erroDeFolga(opcoes.folga);
  if (erroFolga !== null) return { erro: erroFolga };
  const x0 = Math.min(ret.x0, ret.x1);
  const x1 = Math.max(ret.x0, ret.x1);
  const z0 = Math.min(ret.z0, ret.z1);
  const z1 = Math.max(ret.z0, ret.z1);
  if (x1 - x0 < LADO_MINIMO_PARTE_MM || z1 - z0 < LADO_MINIMO_PARTE_MM) {
    return { erro: `o retângulo é pequeno demais: mínimo de ${LADO_MINIMO_PARTE_MM} × ${LADO_MINIMO_PARTE_MM} mm` };
  }
  if (conflitoComPreenchimento(cx, ret, medidas, ['porta', 'gavetas'])) {
    return { erro: 'já existe uma frente neste espaço: edite-a ou esvazie o espaço' };
  }
  const passo = (z1 - z0) / n;
  if (passo < ALTURA_MINIMA_FRENTE_GAVETA_MM) {
    return { erro: `cada gaveta precisa de pelo menos ${ALTURA_MINIMA_FRENTE_GAVETA_MM} mm de altura (esta ficaria com ${Math.floor(passo)} mm)` };
  }
  const fatias: RetanguloMm[] = Array.from({ length: n }, (_, k) => ({
    x0,
    x1,
    z0: k === 0 ? z0 : r3(z0 + k * passo),
    z1: k === n - 1 ? z1 : r3(z0 + (k + 1) * passo),
  }));

  const trabalho = copiaDoRegistro(cx);
  // Primeiro todos os cortes (cada inserção remapeia as áreas existentes); depois as áreas, já com a grade estável.
  for (const f of fatias) {
    const a = areaDoRetangulo(trabalho, f, m);
    if (typeof a === 'string') return { erro: a };
  }
  const areas: AreaFrente[] = [];
  for (const f of fatias) {
    const a = areaDoRetangulo(trabalho, f, m);
    if (typeof a === 'string') return { erro: a };
    areas.push(a);
  }
  for (const a of areas) {
    const erroLivre = liberarArea(trabalho, a);
    if (erroLivre !== null) return { erro: erroLivre };
  }
  const g = gradeMm(trabalho, m);
  const ids: string[] = [];
  for (const area of areas) {
    const id = idLivre(trabalho.frentes!.frentes.map((f) => f.id), 'gaveta');
    const frente: FrenteModulo = {
      id,
      area: { ...area, id },
      tipo: 'gavetas',
      quantidade: 1,
      ...(opcoes.semCaixa === true ? {} : { caixaGaveta: {} }),
      ...(opcoes.sobreposicao !== undefined ? { sobreposicao: opcoes.sobreposicao } : {}),
      ...(opcoes.folga !== undefined ? { folga: opcoes.folga } : {}),
    };
    const erro = definirFrente(trabalho, frente, g.xs.length - 1, g.zs.length - 1);
    if (erro !== null) return { erro };
    const erroLarg = erroDeLargura(trabalho, frente, m);
    if (erroLarg !== null) return { erro: erroLarg };
    const erroAlt = erroDeAltura(trabalho, frente, m);
    if (erroAlt !== null) return { erro: erroAlt };
    ids.push(id);
  }
  cx.frentes = trabalho.frentes;
  return { erro: null, id: ids[0]!, ids };
}

export interface AjusteGaveta {
  quantidade?: number;
  sobreposicao?: SobreposicaoFrente;
  folga?: number;
  /** `true` pede a caixa (se faltar); `false` tira (volta a ser só a frente). */
  caixa?: boolean;
}

/**
 * Muda os ajustes de uma parte de gavetas da fachada: quantidade (iguais dentro da parte), sobreposição, folga e caixa.
 * Campos ausentes ficam como estão; `limpar` volta a sobreposição ou a folga ao padrão do móvel. Recusa folha estreita ou
 * gaveta baixa demais. Em erro, a caixa não muda.
 */
export function ajustarGavetaDaFachada(
  cx: Caixaria,
  frenteId: string,
  opcoes: AjusteGaveta,
  medidas: MedidasFrentes,
  limpar: ReadonlyArray<'sobreposicao' | 'folga'> = [],
): string | null {
  const { medidasDe, gradeMm, copiaDoRegistro, erroDeLargura } = fachadaInterno;
  const m = medidasDe(medidas);
  const atual = cx.frentes?.frentes.find((f) => f.id === frenteId);
  if (atual === undefined) return 'frente não existe';
  if (atual.tipo !== 'gavetas') return 'a parte não é de gavetas';
  const erroFolga = erroDeFolga(opcoes.folga);
  if (erroFolga !== null) return erroFolga;
  if (opcoes.quantidade !== undefined && !(Number.isInteger(opcoes.quantidade) && opcoes.quantidade >= 1 && opcoes.quantidade <= GAVETAS_FACHADA_MAX)) {
    return `quantidade de gavetas de 1 a ${GAVETAS_FACHADA_MAX}`;
  }
  const trabalho = copiaDoRegistro(cx);
  const alvo = trabalho.frentes!.frentes.find((f) => f.id === frenteId)!;
  const novo: FrenteModulo = { id: alvo.id, area: alvo.area, tipo: 'gavetas' };
  const quantidade = opcoes.quantidade ?? alvo.quantidade;
  if (quantidade !== undefined) novo.quantidade = quantidade;
  const sobreposicao = limpar.includes('sobreposicao') ? undefined : (opcoes.sobreposicao ?? alvo.sobreposicao);
  const folga = limpar.includes('folga') ? undefined : (opcoes.folga ?? alvo.folga);
  if (sobreposicao !== undefined) novo.sobreposicao = sobreposicao;
  if (folga !== undefined) novo.folga = folga;
  if (opcoes.caixa === true) novo.caixaGaveta = alvo.caixaGaveta === undefined ? {} : { ...alvo.caixaGaveta };
  else if (opcoes.caixa === undefined && alvo.caixaGaveta !== undefined) novo.caixaGaveta = { ...alvo.caixaGaveta };
  const g = gradeMm(trabalho, m);
  const erro = definirFrente(trabalho, novo, g.xs.length - 1, g.zs.length - 1);
  if (erro !== null) return erro;
  const erroLarg = erroDeLargura(trabalho, novo, m);
  if (erroLarg !== null) return erroLarg;
  const erroAlt = erroDeAltura(trabalho, novo, m);
  if (erroAlt !== null) return erroAlt;
  cx.frentes = trabalho.frentes;
  return null;
}

/** Frentes de gavetas que ainda são só a frente (projetos antigos), sem caixa nem corrediça. */
export function gavetasDaFachadaSemCaixa(cx: Caixaria): FrenteModulo[] {
  return (cx.frentes?.frentes ?? []).filter((f) => f.tipo === 'gavetas' && f.caixaGaveta === undefined);
}

/**
 * MIGRAÇÃO sob pedido: dá caixa, corrediça e puxador às gavetas da fachada que eram só frente (`ids`, ou todas sem `ids`).
 * Nada muda sozinho: só o botão chama. Devolve quantas frentes ganharam a caixa.
 */
export function completarGavetasDaFachada(cx: Caixaria, ids?: readonly string[]): number {
  let n = 0;
  for (const f of gavetasDaFachadaSemCaixa(cx)) {
    if (ids !== undefined && !ids.includes(f.id)) continue;
    f.caixaGaveta = {};
    n++;
  }
  return n;
}

/** Limita (mm) a altura da caixa da gaveta `frenteId` (para ficar abaixo de uma prateleira); `null` volta à altura normal. */
export function limitarAlturaDaCaixa(cx: Caixaria, frenteId: string, alturaMm: number | null): string | null {
  const f = cx.frentes?.frentes.find((x) => x.id === frenteId);
  if (f === undefined) return 'frente não existe';
  if (f.tipo !== 'gavetas' || f.caixaGaveta === undefined) return 'a gaveta não tem caixa';
  if (alturaMm === null) {
    delete f.caixaGaveta.alturaMax;
    return null;
  }
  if (!(Number.isFinite(alturaMm) && alturaMm >= ALTURA_MINIMA_CAIXA_MM)) return `a caixa precisa de pelo menos ${ALTURA_MINIMA_CAIXA_MM} mm de altura`;
  f.caixaGaveta.alturaMax = alturaMm;
  return null;
}

export interface ProblemaDaGavetaFachada extends ProblemaGaveta {
  frenteId: string;
  /** Número da gaveta dentro da frente (1 a n, de baixo para cima). */
  gaveta: number;
  /** Altura (mm) da caixa que evita a prateleira; `null` se reduzir não resolve. */
  alturaSugeridaMm: number | null;
}

/** Medidas de referência da conferência: L, A, P e a espessura do corpo (mm). */
export type MedidasConferencia = MedidasFrentes & { P: number };

/**
 * CONFERÊNCIA: o que atravessa ou não cabe na caixa de cada gaveta com caixa da fachada (prateleira ou divisória atrás da
 * frente, caixa fora do corpo, largura, altura ou profundidade que faltam). Lista vazia = tudo certo.
 */
export function conferirGavetasDaFachada(cx: Caixaria, medidas: MedidasConferencia): ProblemaDaGavetaFachada[] {
  const registro = cx.frentes;
  if (registro === undefined) return [];
  const m = fachadaInterno.medidasDe(medidas);
  const arvore = arvoreDaCaixaria(cx, { L: m.L, A: m.A, P: medidas.P, esp: m.esp });
  const grade = gradeAfimDaCaixaria(cx, m.L, m.A, m.esp);
  const saida: ProblemaDaGavetaFachada[] = [];
  for (const frente of registro.frentes) {
    if (frente.tipo !== 'gavetas' || frente.caixaGaveta === undefined) continue;
    const folga = folgaDaFrente(frente, registro);
    const sobre = sobreposicaoDaFrente(frente, registro);
    const r = retanguloEfetivo(frente.area, grade, folga, sobre);
    if (r === null) continue;
    const x0 = avaliarAfim(r.x0, m.L, m.esp);
    const x1 = avaliarAfim(r.x1, m.L, m.esp);
    for (const [idx, fatia] of fatiasDeGavetas(r, frente.quantidade ?? GAVETAS_PADRAO, folga).entries()) {
      const z0 = avaliarAfim(fatia.z0, m.A, m.esp);
      const plano = planejarCaixaDeGaveta(arvore, {
        slot: { x0, x1, z0, z1: z0 + avaliarAfim(fatia.h, m.A, m.esp) },
        embutida: sobre === 'embutida',
        ...(frente.caixaGaveta.alturaMax !== undefined ? { alturaMaxMm: frente.caixaGaveta.alturaMax } : {}),
      });
      for (const p of plano.problemas) saida.push({ ...p, frenteId: frente.id, gaveta: idx + 1, alturaSugeridaMm: plano.alturaSugeridaMm });
    }
  }
  return saida;
}

/**
 * REMOVER A PRATELEIRA que atravessa a caixa de uma gaveta (conserta o aviso da conferência) sem mexer nas frentes: a
 * fachada é refeita pela geometria (cada frente continua no mesmo retângulo). Uma frente que terminava na face de baixo da
 * prateleira, ou começava na de cima, passa a se separar da vizinha por um corte no centro da chapa removida (mesma folga de
 * antes). Em erro, a família não muda. Quem chama deve gravar num passo de desfazer.
 */
export function removerPrateleiraQueColide(f: Familia, vaoId: string, itemId: string, medidas: MedidasFrentes & { P?: number }): string | null {
  const cx = f.caixaria;
  if (cx === undefined) return 'a família não tem caixaria';
  const { medidasDe, gradeMm, inserirCorte, areaDoRetanguloExato, retanguloDaAreaMm } = fachadaInterno;
  const m = medidasDe(medidas);
  const d = arvoreDaCaixaria(cx, { L: m.L, A: m.A, P: medidas.P ?? 0, esp: m.esp }).divisoes.find((x) => x.eixo === 'z' && x.vaoId === vaoId && x.itemId === itemId);
  if (d === undefined) return 'a prateleira não existe';
  const trabalho: Familia = { ...f, caixaria: clonarSeguro(cx) };
  const cx2 = trabalho.caixaria!;
  const antes: Array<{ frente: FrenteModulo; ret: RetanguloMm }> = [];
  const grade0 = gradeMm(cx2, m);
  for (const frente of cx2.frentes?.frentes ?? []) {
    const ret = retanguloDaAreaMm(frente.area, grade0);
    if (ret === null) return 'a fachada não está de acordo com a grade';
    antes.push({ frente, ret });
  }
  const erro = removerItemDivisao(trabalho, vaoId, itemId);
  if (erro !== null) return erro;
  const registro = cx2.frentes;
  if (registro !== undefined && antes.length > 0) {
    const faceBaixo = d.iniMm;
    const faceCima = d.iniMm + d.espMm;
    const centro = d.iniMm + d.espMm / 2;
    const toca = antes.some((a) => Math.abs(a.ret.z1 - faceBaixo) <= 0.5 || Math.abs(a.ret.z0 - faceCima) <= 0.5);
    registro.frentes = [];
    if (toca) {
      const r = inserirCorte(cx2, 'z', centro, m);
      if (r.erro !== null) return r.erro;
    }
    const g1 = gradeMm(cx2, m);
    const novas: FrenteModulo[] = [];
    for (const a of antes) {
      const area = areaDoRetanguloExato(g1, {
        x0: a.ret.x0,
        x1: a.ret.x1,
        z0: Math.abs(a.ret.z0 - faceCima) <= 0.5 ? centro : a.ret.z0,
        z1: Math.abs(a.ret.z1 - faceBaixo) <= 0.5 ? centro : a.ret.z1,
      });
      if (area === null) return 'não foi possível manter a fachada sem esta prateleira';
      novas.push({ ...a.frente, area: { ...area, id: a.frente.area.id } });
    }
    const erroAreas = validarAreas(novas.map((n) => n.area), g1.xs.length - 1, g1.zs.length - 1);
    if (erroAreas !== null) return 'não foi possível manter a fachada sem esta prateleira';
    registro.frentes = novas;
  }
  f.caixaria = cx2;
  sincronizarCaixaria(f);
  return null;
}
