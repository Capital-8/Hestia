import { avaliarAfim } from './caixariaCompilar.ts';
import { clonarSeguro } from './dependencias.ts';
import { areasSeSobrepoem, validarAreas, type AreaFrente, type EixoLinha } from './frentesGrade.ts';
import {
  FOLGA_FRENTES_MAX,
  LARGURA_MINIMA_FRENTE,
  definirFrente,
  definirLinhaExtra,
  folgaDaFrente,
  folhasDaCaixaria,
  gradeAfimDaCaixaria,
  gradeDaCaixaria,
  larguraDasFolhas,
  removerFrente,
  removerLinhaExtra,
  retanguloEfetivo,
  sobreposicaoDaFrente,
  type AberturaFolha,
  type FrenteModulo,
  type GradeMm,
  type MedidasFrentes,
  type SobreposicaoFrente,
} from './frentesModulo.ts';
import { subAfim } from './caixariaCompilar.ts';
import type { Caixaria, Vao } from './tiposCaixaria.ts';

/*
 * FACHADA INDEPENDENTE do interior (0.2.7): funções puras para dividir a frente por linhas de corte próprias, desenhar uma
 * porta de 1, 2 ou 3 folhas sobre qualquer retângulo da frente (cobrindo quantas prateleiras e divisórias estiverem
 * atrás), achar a parte da frente sob um ponto, mesclar, dividir, apagar e migrar as portas por espaço. Tudo em mm no
 * plano da frente: x de 0 a L (esquerda para a direita) e z do início da grade (rodapé) até A. Sem tela e sem estado.
 *
 * Uma "parte" da fachada é uma `FrenteModulo` do registro `cx.frentes` (área de células da grade). As linhas de corte são as
 * `linhasExtras` do registro: não mudam o interior. As faces das prateleiras e divisórias entram na grade e servem de
 * referência (snap), mas a porta pode começar e terminar onde o usuário quiser.
 */

/** Tolerância (mm) para dizer que duas posições são a mesma linha da grade. */
const TOL_MM = 0.5;
/** Passo da grade de snap dos cortes (mm). */
export const GRADE_CORTE_MM = 10;
/** Distância (mm) em que a posição gruda numa borda, face de divisória ou corte. */
export const TOLERANCIA_SNAP_CORTE_MM = 12;
/** Menor lado (mm) de uma parte desenhada. */
export const LADO_MINIMO_PARTE_MM = 40;

const ESP_PADRAO = 18;

export type OrigemSnapCorte = 'borda' | 'linha' | 'grade' | 'livre';

export interface SnapCorte {
  valorMm: number;
  origem: OrigemSnapCorte;
}

export interface OpcoesSnapCorte {
  /** Liga o encaixe nas linhas e na grade (padrão true; Alt desliga). */
  snap?: boolean;
  /** Passo da grade em mm (padrão 10; Shift usa 1). */
  grade?: number;
  tolerancia?: number;
}

const arred = (v: number): number => {
  const r = Math.round(v * 1000) / 1000;
  return r === 0 ? 0 : r;
};

/**
 * Posição do corte (mm) no eixo, dado o valor bruto do ponteiro. `linhas` são as linhas da grade nesse eixo: as bordas
 * (primeira e última), as faces das prateleiras e divisórias e os cortes já feitos. Grudam dentro da tolerância; sem
 * linha por perto vale a grade (de `grade` mm a partir da primeira linha). Sem snap, 0,1 mm.
 */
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

/** Posições (mm) das faces das divisórias e prateleiras que são cotas de referência da fachada: grade menos as bordas. */
export function linhasInternasDaGrade(linhas: readonly number[]): number[] {
  return linhas.slice(1, -1);
}

const ehFaixa = (linhas: readonly number[], k: number, esp: number): boolean =>
  k >= 0 && k + 1 < linhas.length && Math.abs(linhas[k + 1]! - linhas[k]! - esp) <= TOL_MM;

export interface BordaResolvida {
  /** Índice da linha da grade; `null` quando é preciso criar um corte novo em `valorMm`. */
  indice: number | null;
  valorMm: number;
}

/**
 * Resolve uma borda de parte (mm) na grade de um eixo. Borda que cai na faixa de uma prateleira ou divisória vai para a
 * face de fora da faixa (início da parte: face de cima ou da direita da faixa; fim: face de baixo ou da esquerda), para que a
 * faixa nunca fique dentro da parte e duas partes vizinhas nunca se sobreponham. Borda em linha existente usa a linha;
 * em qualquer outro lugar pede um corte novo.
 */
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
  /** Folhas da porta de giro lado a lado (padrão 1; 2 e 3 vêm da ferramenta; até 12). */
  folhas?: number;
  /** Lado da dobradiça da porta de 1 folha (padrão 'esquerda'). */
  abre?: AberturaFolha;
  /** Sobreposição desta porta; ausente = a do móvel. */
  sobreposicao?: SobreposicaoFrente;
  /** Folga (mm) desta porta; ausente = a do móvel. */
  folga?: number;
  /** Porta de correr: folhas de 2 a 4 em vez de giro. */
  correr?: boolean;
  /** E10: puxador desta porta (id `pux_…`). */
  puxador?: string;
  /** E10: dobradiça base desta porta (id `dob_…`). */
  dobradica?: string;
  /** E10: sentido do puxador nesta porta. */
  puxadorSentido?: 'horizontal' | 'vertical';
  /** E10: distância (mm) do puxador à borda livre desta porta. */
  puxadorDistancia?: number;
}

export interface ResultadoFachada {
  erro: string | null;
  /** Id da frente criada ou alterada. */
  id?: string;
}

const falha = (erro: string): ResultadoFachada => ({ erro });

function medidasDe(m: MedidasFrentes): Required<MedidasFrentes> {
  return { L: m.L, A: m.A, esp: m.esp ?? ESP_PADRAO };
}

/** Grade (mm) da caixa nas medidas dadas. */
function gradeMm(cx: Caixaria, m: Required<MedidasFrentes>): GradeMm {
  return gradeDaCaixaria(cx, m.L, m.A, 0, m.esp);
}

/** Cópia profunda do que a fachada altera (o registro de frentes), para recusar sem sujar a caixa. */
function copiaDoRegistro(cx: Caixaria): Caixaria {
  return { ...cx, frentes: clonarSeguro(cx.frentes ?? { linhasExtras: [], frentes: [], origem: 'fachada' as const }) };
}

function idLivre(usados: readonly string[], base: string): string {
  let n = 1;
  while (usados.includes(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

/** Linha extra nova em `valorMm` (mm absolutos no eixo). `fixo_inicio` conta da primeira linha da grade. */
function inserirCorte(cx: Caixaria, eixo: EixoLinha, valorMm: number, m: Required<MedidasFrentes>): ResultadoFachada {
  const grade = gradeMm(cx, m);
  const linhas = eixo === 'x' ? grade.xs : grade.zs;
  const usados = (cx.frentes?.linhasExtras ?? []).map((l) => l.id);
  const id = idLivre(usados, `corte-${eixo}`);
  const erro = definirLinhaExtra(cx, { id, eixo, modo: 'fixo_inicio', valor: arred(valorMm - linhas[0]!) }, m);
  return erro === null ? { erro: null, id } : falha(erro);
}

/** Corte novo da fachada em `posMm` (já com snap) no eixo `x` (linha vertical) ou `z` (linha horizontal). */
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

/** Remove um corte da fachada (as partes que ele separava voltam a ser uma só célula maior). */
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
  /** Posição absoluta (mm): x a partir da esquerda; z a partir do início da grade (rodapé). */
  posMm: number;
}

/** Cortes da fachada com a posição em mm, na ordem do registro. */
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

/** Move um corte para `posMm` sem passar por outra linha (a ordem da grade não pode mudar). */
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

/** Retângulo (mm) de uma área na grade atual. */
function retanguloDaAreaMm(area: AreaFrente, grade: GradeMm): RetanguloMm | null {
  const x0 = grade.xs[area.c0];
  const x1 = grade.xs[area.c1 + 1];
  const z0 = grade.zs[area.r0];
  const z1 = grade.zs[area.r1 + 1];
  if (x0 === undefined || x1 === undefined || z0 === undefined || z1 === undefined) return null;
  return { x0, x1, z0, z1 };
}

/**
 * Retângulo FINAL (mm) que a frente cobre depois das folgas e da sobreposição: o que a porta ocupa de fato.
 * `null` quando a área sai da grade.
 */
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

/** Largura (mm) de cada folha de uma frente (já com folgas); lista vazia se a área sai da grade. */
export function largurasDasFolhasMm(cx: Caixaria, frente: FrenteModulo, medidas: MedidasFrentes): number[] {
  const m = medidasDe(medidas);
  const grade = gradeAfimDaCaixaria(cx, m.L, m.A, m.esp);
  const r = retanguloEfetivo(frente.area, grade, folgaDaFrente(frente, cx.frentes), sobreposicaoDaFrente(frente, cx.frentes));
  if (r === null) return [];
  return larguraDasFolhas(frente, subAfim(r.x1, r.x0)).map((a) => arred(avaliarAfim(a, m.L, m.esp)));
}

/** Retângulo (mm) da área, sem folgas (células inteiras): serve de destaque da parte. */
export function retanguloDaParteMm(cx: Caixaria, area: AreaFrente, medidas: MedidasFrentes): RetanguloMm | null {
  return retanguloDaAreaMm(area, gradeMm(cx, medidasDe(medidas)));
}

/** Ocupa o menor retângulo de células que cobre `ret`, criando os cortes que faltarem. Devolve a área ou o motivo. */
function areaDoRetangulo(trabalho: Caixaria, ret: RetanguloMm, m: Required<MedidasFrentes>): AreaFrente | string {
  const x0 = Math.min(ret.x0, ret.x1);
  const x1 = Math.max(ret.x0, ret.x1);
  const z0 = Math.min(ret.z0, ret.z1);
  const z1 = Math.max(ret.z0, ret.z1);
  if (x1 - x0 < LADO_MINIMO_PARTE_MM || z1 - z0 < LADO_MINIMO_PARTE_MM) return 'o retângulo é pequeno demais';
  const pedidos: Array<{ eixo: EixoLinha; v: number; lado: 'ini' | 'fim' }> = [
    { eixo: 'x', v: x0, lado: 'ini' },
    { eixo: 'x', v: x1, lado: 'fim' },
    { eixo: 'z', v: z0, lado: 'ini' },
    { eixo: 'z', v: z1, lado: 'fim' },
  ];
  // Cortes que faltam (um por posição nova), criados um a um: cada inserção remapeia as áreas existentes.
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

/** Tira as frentes que a nova área substitui: 'nenhuma' ou inteiras dentro dela. Recusa se alguma outra cruza a área. */
function liberarArea(trabalho: Caixaria, area: AreaFrente, exceto?: string): string | null {
  const reg = trabalho.frentes!;
  for (const f of reg.frentes) {
    if (f.id === exceto || !areasSeSobrepoem(f.area, area)) continue;
    if (f.tipo !== 'nenhuma' && !contem(area, f.area)) return 'o retângulo cruza outra porta: apague-a ou desenhe de outro jeito';
  }
  reg.frentes = reg.frentes.filter((f) => f.id === exceto || !areasSeSobrepoem(f.area, area));
  return null;
}

/** Folhas da frente cabem na largura mínima? */
function erroDeLargura(trabalho: Caixaria, frente: FrenteModulo, m: Required<MedidasFrentes>): string | null {
  if (frente.tipo === 'nenhuma') return null;
  const minimo = LARGURA_MINIMA_FRENTE[frente.tipo];
  for (const w of largurasDasFolhasMm(trabalho, frente, m)) {
    if (w < minimo) return `cada folha precisa de pelo menos ${minimo} mm (esta ficaria com ${Math.floor(w)} mm)`;
  }
  return null;
}

/** Campos de tipo de uma porta pelas opções (1 folha leva o lado; 2 ou mais, não). */
function camposDaPorta(o: OpcoesPorta): Omit<FrenteModulo, 'id' | 'area'> {
  const folhas = o.folhas ?? (o.correr === true ? 2 : 1);
  const dados: Omit<FrenteModulo, 'id' | 'area'> = { tipo: 'porta', folhas };
  if (o.correr === true) dados.correr = true;
  else if (folhas === 1) dados.abre = o.abre === 'direita' ? 'direita' : 'esquerda';
  else dados.correr = false;
  if (o.sobreposicao !== undefined) dados.sobreposicao = o.sobreposicao;
  if (o.folga !== undefined) dados.folga = o.folga;
  // Ferragens por imagem (E10): a porta desenhada já nasce com a escolha feita.
  if (o.puxador !== undefined) dados.puxador = o.puxador;
  if (o.dobradica !== undefined) dados.dobradica = o.dobradica;
  if (o.puxadorSentido !== undefined) dados.puxadorSentido = o.puxadorSentido;
  if (o.puxadorDistancia !== undefined) dados.puxadorDistancia = o.puxadorDistancia;
  return dados;
}

/**
 * DESENHAR PORTA: cria a porta sobre o retângulo `ret` (mm) da frente, com os cortes que faltarem nas bordas. Pode cobrir
 * qualquer número de prateleiras e divisórias. As frentes 'nenhuma' e as portas inteiras debaixo do retângulo são
 * substituídas; porta que fica só em parte debaixo dele recusa. Em erro, a caixa não muda.
 */
export function desenharPortaNaFachada(cx: Caixaria, ret: RetanguloMm, opcoes: OpcoesPorta, medidas: MedidasFrentes): ResultadoFachada {
  const m = medidasDe(medidas);
  if (opcoes.folga !== undefined && !(opcoes.folga >= 0 && opcoes.folga <= FOLGA_FRENTES_MAX)) return falha('folga inválida');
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

/**
 * Muda os ajustes de uma porta da fachada: folhas, lado da dobradiça, sobreposição e folga. Campos ausentes em `opcoes`
 * ficam como estão; `limpar` volta a sobreposição ou a folga ao padrão do móvel. Recusa folha estreita demais. Em erro,
 * a caixa não muda.
 */
export function ajustarPortaDaFachada(
  cx: Caixaria,
  frenteId: string,
  opcoes: OpcoesPorta,
  medidas: MedidasFrentes,
  limpar: ReadonlyArray<'sobreposicao' | 'folga' | 'puxador' | 'dobradica' | 'puxadorSentido' | 'puxadorDistancia'> = [],
): string | null {
  const m = medidasDe(medidas);
  const atual = cx.frentes?.frentes.find((f) => f.id === frenteId);
  if (atual === undefined) return 'frente não existe';
  if (atual.tipo !== 'porta') return 'a parte não é uma porta';
  if (opcoes.folga !== undefined && !(opcoes.folga >= 0 && opcoes.folga <= FOLGA_FRENTES_MAX)) return 'folga inválida';
  const trabalho = copiaDoRegistro(cx);
  const alvo = trabalho.frentes!.frentes.find((f) => f.id === frenteId)!;
  const correr = opcoes.correr ?? alvo.correr === true;
  const folhas = opcoes.folhas ?? alvo.folhas ?? (correr ? 2 : 1);
  const novo: FrenteModulo = { id: alvo.id, area: alvo.area, tipo: 'porta', folhas };
  if (correr) novo.correr = true;
  else if (folhas === 1) novo.abre = opcoes.abre ?? (alvo.abre === 'direita' ? 'direita' : 'esquerda');
  else novo.correr = false;
  const sobreposicao = limpar.includes('sobreposicao') ? undefined : (opcoes.sobreposicao ?? alvo.sobreposicao);
  const folga = limpar.includes('folga') ? undefined : (opcoes.folga ?? alvo.folga);
  if (sobreposicao !== undefined) novo.sobreposicao = sobreposicao;
  if (folga !== undefined) novo.folga = folga;
  // Ferragens da porta (E10): mantidas no ajuste; `limpar` devolve ao padrão do móvel.
  const puxador = limpar.includes('puxador') ? undefined : (opcoes.puxador ?? alvo.puxador);
  const dobradica = limpar.includes('dobradica') ? undefined : (opcoes.dobradica ?? alvo.dobradica);
  const puxadorSentido = limpar.includes('puxadorSentido') ? undefined : (opcoes.puxadorSentido ?? alvo.puxadorSentido);
  const puxadorDistancia = limpar.includes('puxadorDistancia') ? undefined : (opcoes.puxadorDistancia ?? alvo.puxadorDistancia);
  if (puxador !== undefined) novo.puxador = puxador;
  if (dobradica !== undefined) novo.dobradica = dobradica;
  if (puxadorSentido !== undefined) novo.puxadorSentido = puxadorSentido;
  if (puxadorDistancia !== undefined) novo.puxadorDistancia = puxadorDistancia;
  const g = gradeMm(trabalho, m);
  const erro = definirFrente(trabalho, novo, g.xs.length - 1, g.zs.length - 1);
  if (erro !== null) return erro;
  const erroLarg = erroDeLargura(trabalho, novo, m);
  if (erroLarg !== null) return erroLarg;
  cx.frentes = trabalho.frentes;
  return null;
}

/** Parte da fachada sob um ponto (mm): a frente que cobre a célula, ou a célula aberta quando não há frente. */
export interface ParteDaFachada {
  /** Frente existente (porta, gavetas ou nenhuma) que cobre o ponto; `null` = célula aberta (nicho). */
  frente: FrenteModulo | null;
  area: AreaFrente;
  /** Retângulo (mm) das células da parte. */
  retangulo: RetanguloMm;
}

/**
 * Parte da fachada no ponto (x, z) em mm do plano da frente (o ponto vem do hit do 3D). Ponto sobre a faixa de uma
 * prateleira ou divisória vai para a célula vizinha mais próxima. Fora da frente: `null`.
 */
export function parteNaPosicao(cx: Caixaria, xMm: number, zMm: number, medidas: MedidasFrentes): ParteDaFachada | null {
  const m = medidasDe(medidas);
  const g = gradeMm(cx, m);
  const achar = (linhas: readonly number[], v: number): number => {
    let k = linhas.findIndex((l, i) => i + 1 < linhas.length && v >= l && v <= linhas[i + 1]!);
    if (k < 0) return -1;
    if (ehFaixa(linhas, k, m.esp)) {
      const meio = (linhas[k]! + linhas[k + 1]!) / 2;
      const alt = v < meio ? k - 1 : k + 1;
      if (alt >= 0 && alt + 1 < linhas.length && !ehFaixa(linhas, alt, m.esp)) k = alt;
      else k = ehFaixa(linhas, k - 1, m.esp) || k - 1 < 0 ? k + 1 : k - 1;
    }
    return k;
  };
  const c = achar(g.xs, xMm);
  const r = achar(g.zs, zMm);
  if (c < 0 || r < 0 || c + 1 >= g.xs.length || r + 1 >= g.zs.length) return null;
  const frente = (cx.frentes?.frentes ?? []).find((f) => f.area.c0 <= c && c <= f.area.c1 && f.area.r0 <= r && r <= f.area.r1) ?? null;
  const area = frente !== null ? frente.area : { id: `area-c${c}-r${r}`, c0: c, c1: c, r0: r, r1: r };
  const retangulo = retanguloDaAreaMm(area, g);
  if (retangulo === null) return null;
  return { frente, area, retangulo };
}

/** Apaga a parte (a frente some; o corte e o interior continuam). */
export function apagarParteFachada(cx: Caixaria, frenteId: string): string | null {
  return removerFrente(cx, frenteId);
}

/**
 * DIVIDIR a parte `frenteId` por um corte em `posMm`: cria o corte (se faltar) e separa a frente em duas, com os mesmos
 * ajustes (tipo, folhas, sobreposição). Posição na faixa de prateleira ou divisória separa nas duas faces dela.
 */
export function dividirParteFachada(cx: Caixaria, frenteId: string, eixo: EixoLinha, posMm: number, medidas: MedidasFrentes): ResultadoFachada {
  const m = medidasDe(medidas);
  const original = cx.frentes?.frentes.find((f) => f.id === frenteId);
  if (original === undefined) return falha('frente não existe');
  const trabalho = copiaDoRegistro(cx);
  const g0 = gradeMm(trabalho, m);
  const linhas0 = eixo === 'x' ? g0.xs : g0.zs;
  const bIni = resolverBordaNaGrade(linhas0, m.esp, posMm, 'ini');
  const bFim = resolverBordaNaGrade(linhas0, m.esp, posMm, 'fim');
  if (bIni.indice === null && bFim.indice === null) {
    const r = inserirCorte(trabalho, eixo, bIni.valorMm, m);
    if (r.erro !== null) return r;
  }
  const g = gradeMm(trabalho, m);
  const linhas = eixo === 'x' ? g.xs : g.zs;
  const fim = resolverBordaNaGrade(linhas, m.esp, posMm, 'fim').indice;
  const ini = resolverBordaNaGrade(linhas, m.esp, posMm, 'ini').indice;
  const reg = trabalho.frentes!;
  const f = reg.frentes.find((x) => x.id === frenteId)!;
  const a = f.area;
  const [a0, a1] = eixo === 'x' ? [a.c0, a.c1] : [a.r0, a.r1];
  if (fim === null || ini === null || fim - 1 < a0 || ini > a1) return falha('o corte não passa por dentro desta parte');
  const esquerda: AreaFrente = eixo === 'x' ? { ...a, c1: fim - 1 } : { ...a, r1: fim - 1 };
  const direita: AreaFrente = eixo === 'x' ? { ...a, c0: ini } : { ...a, r0: ini };
  const idNovo = idLivre(reg.frentes.map((x) => x.id), original.tipo === 'gavetas' ? 'gavetas' : original.tipo === 'porta' ? 'porta' : 'parte');
  f.area = { ...esquerda };
  reg.frentes.push({ ...clonarSeguro(f), id: idNovo, area: { ...direita, id: idNovo } });
  const erro = validarAreas(reg.frentes.map((x) => x.area), g.xs.length - 1, g.zs.length - 1);
  if (erro !== null) return falha(erro);
  for (const x of [f, reg.frentes[reg.frentes.length - 1]!]) {
    const e = erroDeLargura(trabalho, x, m);
    if (e !== null) return falha(e);
  }
  cx.frentes = trabalho.frentes;
  return { erro: null, id: idNovo };
}

/** MESCLAR duas partes vizinhas numa só (a primeira dá os ajustes). Recusa se a união não for um retângulo de células. */
export function mesclarPartesFachada(cx: Caixaria, idA: string, idB: string, medidas: MedidasFrentes): ResultadoFachada {
  const m = medidasDe(medidas);
  const a = cx.frentes?.frentes.find((f) => f.id === idA);
  const b = cx.frentes?.frentes.find((f) => f.id === idB);
  if (a === undefined || b === undefined || idA === idB) return falha('frente não existe');
  const c0 = Math.min(a.area.c0, b.area.c0);
  const c1 = Math.max(a.area.c1, b.area.c1);
  const r0 = Math.min(a.area.r0, b.area.r0);
  const r1 = Math.max(a.area.r1, b.area.r1);
  const tamanho = (x: AreaFrente): number => (x.c1 - x.c0 + 1) * (x.r1 - x.r0 + 1);
  if ((c1 - c0 + 1) * (r1 - r0 + 1) !== tamanho(a.area) + tamanho(b.area)) return falha('as partes não formam um retângulo');
  const trabalho = copiaDoRegistro(cx);
  const reg = trabalho.frentes!;
  reg.frentes = reg.frentes.filter((f) => f.id !== idB);
  const f = reg.frentes.find((x) => x.id === idA)!;
  f.area = { ...f.area, c0, c1, r0, r1 };
  const g = gradeMm(trabalho, m);
  const erro = validarAreas(reg.frentes.map((x) => x.area), g.xs.length - 1, g.zs.length - 1);
  if (erro !== null) return falha(erro);
  cx.frentes = trabalho.frentes;
  return { erro: null, id: idA };
}

/** Vãos (folha ou com divisão) que têm porta própria: o sistema antigo, por espaço. */
function vaosComPorta(vao: Vao, saida: Vao[]): void {
  if (vao.preenchimento?.tipo === 'porta') saida.push(vao);
  for (const f of vao.filhos ?? []) vaosComPorta(f, saida);
}

/** Ids das folhas (vãos sem divisão) debaixo de um vão, ele mesmo incluído quando é folha. */
function idsDasFolhas(vao: Vao, saida: string[]): void {
  if (vao.divisao !== undefined && vao.filhos !== undefined && vao.filhos.length > 0) {
    for (const f of vao.filhos) idsDasFolhas(f, saida);
    return;
  }
  saida.push(vao.id);
}

/** Ids dos espaços que ainda têm porta própria (sistema antigo, por espaço). */
export function espacosComPortaPropria(cx: Caixaria): string[] {
  const saida: Vao[] = [];
  vaosComPorta(cx.raiz, saida);
  return saida.map((v) => v.id);
}

/**
 * MIGRAÇÃO: passa as portas por espaço (giro de 1, 2 ou N folhas e correr) para partes da fachada, uma por espaço, com a
 * mesma sobreposição, folga, folhas e lado. A frente nasce com a área do espaço; o espaço fica sem preenchimento. Basculante
 * fica como está (não existe na fachada). Devolve quantas portas passaram. A família que nunca usou a fachada não muda
 * enquanto isto não for chamado.
 */
export function migrarPortasDosEspacos(cx: Caixaria, medidas: MedidasFrentes): { migradas: number; ignoradas: number } {
  const m = medidasDe(medidas);
  const trabalho = copiaDoRegistro(cx);
  const raiz = clonarSeguro(cx.raiz);
  const vistos: Vao[] = [];
  vaosComPorta(raiz, vistos);
  const folhas = folhasDaCaixaria({ ...cx, raiz }, m.L, m.A, m.esp);
  let migradas = 0;
  let ignoradas = 0;
  for (const vao of vistos) {
    const p = vao.preenchimento;
    if (p === undefined || p.tipo !== 'porta') continue;
    if (p.estilo === 'basculante') {
      ignoradas++;
      continue;
    }
    const ids: string[] = [];
    idsDasFolhas(vao, ids);
    const partes = folhas.filter((f) => ids.includes(f.id));
    if (partes.length === 0) {
      ignoradas++;
      continue;
    }
    const ret: RetanguloMm = {
      x0: Math.min(...partes.map((f) => f.x0)),
      x1: Math.max(...partes.map((f) => f.x1)),
      z0: Math.min(...partes.map((f) => f.z0)),
      z1: Math.max(...partes.map((f) => f.z1)),
    };
    const g = gradeMm(trabalho, m);
    const area = areaDoRetanguloExato(g, ret);
    if (area === null) {
      ignoradas++;
      continue;
    }
    const folgaMm = p.folga !== undefined && p.folga >= 0 && p.folga <= FOLGA_FRENTES_MAX ? p.folga : undefined;
    const opcoes: OpcoesPorta = {
      sobreposicao: p.montagem,
      ...(folgaMm !== undefined ? { folga: folgaMm } : {}),
      ...(p.puxador !== undefined ? { puxador: p.puxador } : {}),
      ...(p.dobradica !== undefined ? { dobradica: p.dobradica } : {}),
      ...(p.puxadorSentido !== undefined ? { puxadorSentido: p.puxadorSentido } : {}),
      ...(p.puxadorDistancia !== undefined ? { puxadorDistancia: p.puxadorDistancia } : {}),
    };
    if (p.estilo === 'correr') {
      opcoes.correr = true;
      opcoes.folhas = Math.min(4, Math.max(2, p.folhasCorrer ?? 2));
    } else if (p.estilo === 'giro_2') opcoes.folhas = 2;
    else if (p.estilo === 'giro_n') opcoes.folhas = p.folhas ?? 2;
    else {
      opcoes.folhas = 1;
      opcoes.abre = p.dobradicaLado ?? 'esquerda';
    }
    const id = idLivre(trabalho.frentes!.frentes.map((f) => f.id), 'porta');
    const frente: FrenteModulo = { ...camposDaPorta(opcoes), id, area: { ...area, id } };
    const erroLivre = liberarArea(trabalho, area);
    if (erroLivre !== null) {
      ignoradas++;
      continue;
    }
    if (definirFrente(trabalho, frente, g.xs.length - 1, g.zs.length - 1) !== null) {
      ignoradas++;
      continue;
    }
    vao.preenchimento = { tipo: 'nenhum' };
    migradas++;
  }
  if (migradas > 0) {
    cx.frentes = trabalho.frentes;
    cx.raiz = raiz;
  }
  return { migradas, ignoradas };
}

/** Área de células que cobre exatamente o retângulo de um espaço (centros das células dentro dele). */
function areaDoRetanguloExato(g: GradeMm, r: RetanguloMm): AreaFrente | null {
  const intervalo = (linhas: readonly number[], a: number, b: number): [number, number] | null => {
    let i0 = -1;
    let i1 = -1;
    for (let k = 0; k + 1 < linhas.length; k++) {
      const centro = (linhas[k]! + linhas[k + 1]!) / 2;
      if (centro > a && centro < b) {
        if (i0 < 0) i0 = k;
        i1 = k;
      }
    }
    return i0 < 0 ? null : [i0, i1];
  };
  const cs = intervalo(g.xs, r.x0, r.x1);
  const rs = intervalo(g.zs, r.z0, r.z1);
  if (cs === null || rs === null) return null;
  return { id: `area-c${cs[0]}-r${rs[0]}`, c0: cs[0], c1: cs[1], r0: rs[0], r1: rs[1] };
}


/**
 * Espaços com gaveta completa (por espaço) que ficam atrás de uma porta da fachada. A gaveta continua existindo, mas a
 * porta a esconde: o editor avisa em vez de duplicar a frente. Ids dos vãos, na ordem da árvore.
 */
export function gavetasAtrasDePortas(cx: Caixaria, medidas: MedidasFrentes): string[] {
  const portas = (cx.frentes?.frentes ?? []).filter((f) => f.tipo === 'porta');
  if (portas.length === 0) return [];
  const m = medidasDe(medidas);
  const g = gradeMm(cx, m);
  const comGavetas: Vao[] = [];
  const coleta = (v: Vao): void => {
    if (v.preenchimento?.tipo === 'gavetas') comGavetas.push(v);
    for (const f of v.filhos ?? []) coleta(f);
  };
  coleta(cx.raiz);
  const folhas = folhasDaCaixaria(cx, m.L, m.A, m.esp);
  const saida: string[] = [];
  for (const v of comGavetas) {
    const ids: string[] = [];
    idsDasFolhas(v, ids);
    const partes = folhas.filter((f) => ids.includes(f.id));
    if (partes.length === 0) continue;
    const area = areaDoRetanguloExato(g, {
      x0: Math.min(...partes.map((f) => f.x0)),
      x1: Math.max(...partes.map((f) => f.x1)),
      z0: Math.min(...partes.map((f) => f.z0)),
      z1: Math.max(...partes.map((f) => f.z1)),
    });
    if (area !== null && portas.some((p) => areasSeSobrepoem(p.area, area))) saida.push(v.id);
  }
  return saida;
}

/**
 * Apoio interno para `fachadaGaveta.ts` (desenhar gavetas, completar, ajustar): as mesmas rotinas da porta, sem repetir
 * código. Não faz parte da API pública da fachada.
 */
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
