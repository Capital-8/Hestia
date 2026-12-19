import { avaliarAfim, subAfim } from './caixariaCompilar.ts';
import { clonarSeguro } from './dependencias.ts';
import { areasSeSobrepoem, type AreaFrente, type EixoLinha } from './frentesGrade.ts';
import {
  FOLGA_FRENTES_MAX,
  LARGURA_MINIMA_FRENTE,
  definirFrente,
  definirLinhaExtra,
  folgaDaFrente,
  gradeAfimDaCaixaria,
  gradeDaCaixaria,
  larguraDasFolhas,
  removerLinhaExtra,
  retanguloEfetivo,
  sobreposicaoDaFrente,
  type AberturaFolha,
  type FrenteModulo,
  type GradeMm,
  type MedidasFrentes,
  type SobreposicaoFrente,
} from './frentesModulo.ts';
import type { Caixaria } from './tiposCaixaria.ts';
import { areaDoRetanguloExato, conflitoComPreenchimento } from './fachadaMigracao.ts';

export {
  ajustarPortaDaFachada,
  apagarParteFachada,
  areaDoRetanguloExato,
  conflitoComPreenchimento,
  dividirParteFachada,
  espacosComPortaPropria,
  gavetasAtrasDePortas,
  idDaParteVao,
  mesclarPartesFachada,
  migrarPortasDosEspacos,
  parteNaPosicao,
  PREFIXO_PARTE_VAO,
  retanguloDaParteDaFachada,
  vaoDaParteVao,
  type ParteDaFachada,
} from './fachadaMigracao.ts';

/*
 * FACHADA INDEPENDENTE do interior (0.2.7): dividir a frente por cortes próprios, desenhar portas/gavetas sobre
 * retângulos da grade (cobrindo prateleiras/divisórias) e migrar portas por espaço (em `fachadaMigracao.ts`).
 */

const TOL_MM = 0.5;
export const GRADE_CORTE_MM = 10;
export const TOLERANCIA_SNAP_CORTE_MM = 12;
export const LADO_MINIMO_PARTE_MM = 40;
const ESP_PADRAO = 18;

export type OrigemSnapCorte = 'borda' | 'linha' | 'grade' | 'livre';

export interface SnapCorte {
  valorMm: number;
  origem: OrigemSnapCorte;
}

export interface OpcoesSnapCorte {
  snap?: boolean;
  grade?: number;
  tolerancia?: number;
}

const arred = (v: number): number => {
  const r = Math.round(v * 1000) / 1000;
  return r === 0 ? 0 : r;
};

/** Posição do corte (mm) no eixo, dado o valor bruto do ponteiro com snap nas linhas da grade. */
export function snapCorteFachada(brutoMm: number, linhas: readonly number[], opcoes: OpcoesSnapCorte = {}): SnapCorte {
  const origem = linhas[0] ?? 0;
  const fim = linhas[linhas.length - 1] ?? origem;
  const bruto = Math.min(fim, Math.max(origem, brutoMm));
  if (opcoes.snap === false) return { valorMm: arred(Math.round(bruto * 10) / 10), origem: 'livre' };
  const tolerancia = opcoes.tolerancia ?? TOLERANCIA_SNAP_CORTE_MM;
  let melhor: number | null = null;
  let dist = Infinity;
  for (const l of linhas) {
    const d = Math.abs(l - bruto);
    if (d <= tolerancia && d < dist) {
      dist = d;
      melhor = l;
    }
  }
  if (melhor !== null) {
    const borda = Math.abs(melhor - origem) <= TOL_MM || Math.abs(melhor - fim) <= TOL_MM;
    return { valorMm: arred(melhor), origem: borda ? 'borda' : 'linha' };
  }
  const passo = opcoes.grade ?? GRADE_CORTE_MM;
  const valor = origem + Math.round((bruto - origem) / passo) * passo;
  return { valorMm: arred(Math.min(fim, Math.max(origem, valor))), origem: 'grade' };
}

export function linhasInternasDaGrade(linhas: readonly number[]): number[] {
  return linhas.slice(1, -1);
}

const ehFaixa = (linhas: readonly number[], k: number, esp: number): boolean =>
  k >= 0 && k + 1 < linhas.length && Math.abs(linhas[k + 1]! - linhas[k]! - esp) <= TOL_MM;

export interface BordaResolvida {
  indice: number | null;
  valorMm: number;
}

/** Resolve uma borda de parte (mm) na grade de um eixo; na faixa de divisória vai para a face de fora. */
export function resolverBordaNaGrade(linhas: readonly number[], esp: number, valorMm: number, lado: 'ini' | 'fim'): BordaResolvida {
  const n = linhas.length;
  const v = Math.min(linhas[n - 1]!, Math.max(linhas[0]!, valorMm));
  let k = linhas.findIndex((l) => Math.abs(l - v) <= TOL_MM);
  if (k < 0) {
    const dentro = linhas.findIndex((l, i) => i + 1 < n && v > l && v < linhas[i + 1]!);
    if (dentro >= 0 && ehFaixa(linhas, dentro, esp)) k = lado === 'ini' ? dentro + 1 : dentro;
  }
  if (k < 0) return { indice: null, valorMm: arred(v) };
  if (lado === 'ini') while (ehFaixa(linhas, k, esp)) k++;
  else while (ehFaixa(linhas, k - 1, esp)) k--;
  return { indice: k, valorMm: linhas[k]! };
}

export interface RetanguloMm {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

export interface OpcoesPorta {
  folhas?: number;
  abre?: AberturaFolha;
  sobreposicao?: SobreposicaoFrente;
  folga?: number;
  correr?: boolean;
  puxador?: string;
  dobradica?: string;
  puxadorSentido?: 'horizontal' | 'vertical';
  puxadorDistancia?: number;
}

export interface ResultadoFachada {
  erro: string | null;
  id?: string;
}

const falha = (erro: string): ResultadoFachada => ({ erro });

function medidasDe(m: MedidasFrentes): Required<MedidasFrentes> {
  return { L: m.L, A: m.A, esp: m.esp ?? ESP_PADRAO };
}

function gradeMm(cx: Caixaria, m: Required<MedidasFrentes>): GradeMm {
  return gradeDaCaixaria(cx, m.L, m.A, 0, m.esp);
}

function copiaDoRegistro(cx: Caixaria): Caixaria {
  return { ...cx, frentes: clonarSeguro(cx.frentes ?? { linhasExtras: [], frentes: [], origem: 'fachada' as const }) };
}

function idLivre(usados: readonly string[], base: string): string {
  let n = 1;
  while (usados.includes(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

function inserirCorte(cx: Caixaria, eixo: EixoLinha, valorMm: number, m: Required<MedidasFrentes>): ResultadoFachada {
  const grade = gradeMm(cx, m);
  const linhas = eixo === 'x' ? grade.xs : grade.zs;
  const usados = (cx.frentes?.linhasExtras ?? []).map((l) => l.id);
  const id = idLivre(usados, `corte-${eixo}`);
  const erro = definirLinhaExtra(cx, { id, eixo, modo: 'fixo_inicio', valor: arred(valorMm - linhas[0]!) }, m);
  return erro === null ? { erro: null, id } : falha(erro);
}

export function dividirFachada(cx: Caixaria, eixo: EixoLinha, posMm: number, medidas: MedidasFrentes): ResultadoFachada {
  const m = medidasDe(medidas);
  const grade = gradeMm(cx, m);
  const linhas = eixo === 'x' ? grade.xs : grade.zs;
  if (posMm <= linhas[0]! + TOL_MM || posMm >= linhas[linhas.length - 1]! - TOL_MM) return falha('o corte precisa ficar dentro da frente');
  if (linhas.some((l) => Math.abs(l - posMm) <= TOL_MM)) return falha('já existe uma linha neste lugar');
  const dentro = linhas.findIndex((l, i) => i + 1 < linhas.length && posMm > l && posMm < linhas[i + 1]!);
  if (dentro >= 0 && ehFaixa(linhas, dentro, m.esp)) return falha('este lugar é a espessura de uma prateleira ou divisória');
  const trabalho = copiaDoRegistro(cx);
  const r = inserirCorte(trabalho, eixo, posMm, m);
  if (r.erro !== null) return r;
  cx.frentes = trabalho.frentes;
  return r;
}

export function removerCorteFachada(cx: Caixaria, linhaId: string, medidas: MedidasFrentes): string | null {
  const m = medidasDe(medidas);
  const trabalho = copiaDoRegistro(cx);
  const erro = removerLinhaExtra(trabalho, linhaId, m);
  if (erro !== null) return erro;
  cx.frentes = trabalho.frentes;
  return null;
}

export interface CorteDaFachada {
  id: string;
  eixo: EixoLinha;
  posMm: number;
}

export function cortesDaFachada(cx: Caixaria, medidas: MedidasFrentes): CorteDaFachada[] {
  const m = medidasDe(medidas);
  const grade = gradeMm(cx, m);
  return (cx.frentes?.linhasExtras ?? []).map((l) => {
    const linhas = l.eixo === 'x' ? grade.xs : grade.zs;
    const ini = linhas[0]!;
    const fim = linhas[linhas.length - 1]!;
    const pos = l.modo === 'proporcional' ? ini + l.valor * (fim - ini) : l.modo === 'fixo_inicio' ? ini + l.valor : fim - l.valor;
    return { id: l.id, eixo: l.eixo, posMm: arred(pos) };
  });
}

export function moverCorteFachada(cx: Caixaria, linhaId: string, posMm: number, medidas: MedidasFrentes): string | null {
  const m = medidasDe(medidas);
  const atual = cortesDaFachada(cx, m).find((c) => c.id === linhaId);
  if (atual === undefined) return 'linha não existe';
  const grade = gradeMm(cx, m);
  const linhas = (atual.eixo === 'x' ? grade.xs : grade.zs).filter((l) => Math.abs(l - atual.posMm) > TOL_MM);
  const menor = Math.max(...linhas.filter((l) => l < atual.posMm));
  const maior = Math.min(...linhas.filter((l) => l > atual.posMm));
  if (!(posMm > menor + TOL_MM && posMm < maior - TOL_MM)) return 'o corte não pode passar por outra linha';
  const dentro = linhas.findIndex((l, i) => i + 1 < linhas.length && posMm > l && posMm < linhas[i + 1]!);
  if (dentro >= 0 && ehFaixa(linhas, dentro, m.esp)) return 'este lugar é a espessura de uma prateleira ou divisória';
  const trabalho = copiaDoRegistro(cx);
  const reg = trabalho.frentes!;
  const linha = reg.linhasExtras.find((l) => l.id === linhaId)!;
  const inicio = atual.eixo === 'x' ? grade.xs[0]! : grade.zs[0]!;
  linha.modo = 'fixo_inicio';
  linha.valor = arred(posMm - inicio);
  cx.frentes = trabalho.frentes;
  return null;
}

function retanguloDaAreaMm(area: AreaFrente, grade: GradeMm): RetanguloMm | null {
  const x0 = grade.xs[area.c0];
  const x1 = grade.xs[area.c1 + 1];
  const z0 = grade.zs[area.r0];
  const z1 = grade.zs[area.r1 + 1];
  if (x0 === undefined || x1 === undefined || z0 === undefined || z1 === undefined) return null;
  return { x0, x1, z0, z1 };
}

export function retanguloFinalDaFrente(cx: Caixaria, frente: FrenteModulo, medidas: MedidasFrentes): RetanguloMm | null {
  const m = medidasDe(medidas);
  const grade = gradeAfimDaCaixaria(cx, m.L, m.A, m.esp);
  const r = retanguloEfetivo(frente.area, grade, folgaDaFrente(frente, cx.frentes), sobreposicaoDaFrente(frente, cx.frentes));
  if (r === null) return null;
  return {
    x0: arred(avaliarAfim(r.x0, m.L, m.esp)),
    x1: arred(avaliarAfim(r.x1, m.L, m.esp)),
    z0: arred(avaliarAfim(r.z0, m.A, m.esp)),
    z1: arred(avaliarAfim(r.z1, m.A, m.esp)),
  };
}

export function largurasDasFolhasMm(cx: Caixaria, frente: FrenteModulo, medidas: MedidasFrentes): number[] {
  const m = medidasDe(medidas);
  const grade = gradeAfimDaCaixaria(cx, m.L, m.A, m.esp);
  const r = retanguloEfetivo(frente.area, grade, folgaDaFrente(frente, cx.frentes), sobreposicaoDaFrente(frente, cx.frentes));
  if (r === null) return [];
  return larguraDasFolhas(frente, subAfim(r.x1, r.x0)).map((a) => arred(avaliarAfim(a, m.L, m.esp)));
}

export function retanguloDaParteMm(cx: Caixaria, area: AreaFrente, medidas: MedidasFrentes): RetanguloMm | null {
  return retanguloDaAreaMm(area, gradeMm(cx, medidasDe(medidas)));
}

function areaDoRetangulo(trabalho: Caixaria, ret: RetanguloMm, m: Required<MedidasFrentes>): AreaFrente | string {
  const x0 = Math.min(ret.x0, ret.x1);
  const x1 = Math.max(ret.x0, ret.x1);
  const z0 = Math.min(ret.z0, ret.z1);
  const z1 = Math.max(ret.z0, ret.z1);
  if (x1 - x0 < LADO_MINIMO_PARTE_MM || z1 - z0 < LADO_MINIMO_PARTE_MM) {
    return `o retângulo é pequeno demais: mínimo de ${LADO_MINIMO_PARTE_MM} × ${LADO_MINIMO_PARTE_MM} mm`;
  }
  const pedidos: Array<{ eixo: EixoLinha; v: number; lado: 'ini' | 'fim' }> = [
    { eixo: 'x', v: x0, lado: 'ini' },
    { eixo: 'x', v: x1, lado: 'fim' },
    { eixo: 'z', v: z0, lado: 'ini' },
    { eixo: 'z', v: z1, lado: 'fim' },
  ];
  for (const p of pedidos) {
    const g = gradeMm(trabalho, m);
    const linhas = p.eixo === 'x' ? g.xs : g.zs;
    const b = resolverBordaNaGrade(linhas, m.esp, p.v, p.lado);
    if (b.indice !== null) continue;
    const r = inserirCorte(trabalho, p.eixo, b.valorMm, m);
    if (r.erro !== null) return r.erro;
  }
  const g = gradeMm(trabalho, m);
  const idx = (eixo: EixoLinha, v: number, lado: 'ini' | 'fim'): number => {
    const b = resolverBordaNaGrade(eixo === 'x' ? g.xs : g.zs, m.esp, v, lado);
    return b.indice ?? -1;
  };
  const c0 = idx('x', x0, 'ini');
  const c1 = idx('x', x1, 'fim') - 1;
  const r0 = idx('z', z0, 'ini');
  const r1 = idx('z', z1, 'fim') - 1;
  if (c0 < 0 || c1 < c0 || r0 < 0 || r1 < r0) return 'o retângulo não cobre nenhum espaço da frente';
  return { id: `area-c${c0}-r${r0}`, c0, c1, r0, r1 };
}

const contem = (a: AreaFrente, b: AreaFrente): boolean => b.c0 >= a.c0 && b.c1 <= a.c1 && b.r0 >= a.r0 && b.r1 <= a.r1;

function liberarArea(trabalho: Caixaria, area: AreaFrente, exceto?: string): string | null {
  const reg = trabalho.frentes!;
  for (const f of reg.frentes) {
    if (f.id === exceto || !areasSeSobrepoem(f.area, area)) continue;
    if (f.tipo !== 'nenhuma' && !contem(area, f.area)) return 'o retângulo cruza outra porta: apague-a ou desenhe de outro jeito';
  }
  reg.frentes = reg.frentes.filter((f) => f.id === exceto || !areasSeSobrepoem(f.area, area));
  return null;
}

function erroDeLargura(trabalho: Caixaria, frente: FrenteModulo, m: Required<MedidasFrentes>): string | null {
  if (frente.tipo === 'nenhuma') return null;
  const minimo = LARGURA_MINIMA_FRENTE[frente.tipo];
  for (const w of largurasDasFolhasMm(trabalho, frente, m)) {
    if (w < minimo) return `cada folha precisa de pelo menos ${minimo} mm (esta ficaria com ${Math.floor(w)} mm)`;
  }
  return null;
}

function camposDaPorta(o: OpcoesPorta): Omit<FrenteModulo, 'id' | 'area'> {
  const folhas = o.folhas ?? (o.correr === true ? 2 : 1);
  const dados: Omit<FrenteModulo, 'id' | 'area'> = { tipo: 'porta', folhas };
  if (o.correr === true) dados.correr = true;
  else if (folhas === 1) dados.abre = o.abre === 'direita' ? 'direita' : 'esquerda';
  else dados.correr = false;
  if (o.sobreposicao !== undefined) dados.sobreposicao = o.sobreposicao;
  if (o.folga !== undefined) dados.folga = o.folga;
  if (o.puxador !== undefined) dados.puxador = o.puxador;
  if (o.dobradica !== undefined) dados.dobradica = o.dobradica;
  if (o.puxadorSentido !== undefined) dados.puxadorSentido = o.puxadorSentido;
  if (o.puxadorDistancia !== undefined) dados.puxadorDistancia = o.puxadorDistancia;
  return dados;
}

/** DESENHAR PORTA sobre o retângulo `ret` (mm) da frente, com os cortes que faltarem nas bordas. */
export function desenharPortaNaFachada(cx: Caixaria, ret: RetanguloMm, opcoes: OpcoesPorta, medidas: MedidasFrentes): ResultadoFachada {
  const m = medidasDe(medidas);
  if (opcoes.folga !== undefined && !(opcoes.folga >= 0 && opcoes.folga <= FOLGA_FRENTES_MAX)) return falha('folga inválida');
  if (conflitoComPreenchimento(cx, ret, medidas, ['porta'])) {
    return falha('já existe uma porta neste espaço: edite-a ou esvazie o espaço');
  }
  const trabalho = copiaDoRegistro(cx);
  const area = areaDoRetangulo(trabalho, ret, m);
  if (typeof area === 'string') return falha(area);
  const erroLivre = liberarArea(trabalho, area);
  if (erroLivre !== null) return falha(erroLivre);
  const id = idLivre(trabalho.frentes!.frentes.map((f) => f.id), 'porta');
  const frente: FrenteModulo = { ...camposDaPorta(opcoes), id, area: { ...area, id } };
  const g = gradeMm(trabalho, m);
  const erro = definirFrente(trabalho, frente, g.xs.length - 1, g.zs.length - 1);
  if (erro !== null) return falha(erro);
  const erroLarg = erroDeLargura(trabalho, frente, m);
  if (erroLarg !== null) return falha(erroLarg);
  cx.frentes = trabalho.frentes;
  return { erro: null, id };
}

/** Apoio interno para `fachadaGaveta.ts` e `fachadaMigracao.ts`. */
export const fachadaInterno = {
  medidasDe,
  gradeMm,
  copiaDoRegistro,
  idLivre,
  areaDoRetangulo,
  liberarArea,
  erroDeLargura,
  inserirCorte,
  areaDoRetanguloExato,
  retanguloDaAreaMm,
  falha,
};
