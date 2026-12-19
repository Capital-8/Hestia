import { addAfim, afim, avaliarAfim, calcularCaixaRaizAfim, dimensoesDeFrente, dividirIntervaloAfim, scaleAfim, subAfim, type Afim, type CaixaAfim } from './caixariaCompilar.ts';
import {
  ordenarEixo,
  retanguloDaArea,
  validarAreas,
  type AreaFrente,
  type LinhaFrente,
  type PosicaoGrade,
} from './frentesGrade.ts';
import type { FrenteModulo, RegistroFrentes, SobreposicaoFrente } from './frentesModulo.ts';
import type { Familia } from './tipos.ts';
import type { Caixaria, Vao } from './tiposCaixaria.ts';

/** Grade de frentes em fórmulas: posições de `xs` (x) e `zs` (z), em ordem crescente. */
export interface GradeAfim {
  xs: Afim[];
  zs: Afim[];
}

/** Grade em mm: posições de x e z, em ordem crescente. */
export type GradeMm = { xs: number[]; zs: number[] };

/** Medidas para posicionar a grade (linhas em mm e folhas de frente): `L`, `A` e espessura (padrão 18 mm). */
export interface MedidasFrentes {
  L: number;
  A: number;
  esp?: number;
}

/** Sobreposição padrão do móvel quando nem a frente nem o registro dizem outra. */
export const SOBREPOSICAO_PADRAO: SobreposicaoFrente = 'sobreposta';
export const SOBREPOSICOES: readonly SobreposicaoFrente[] = ['sobreposta', 'meia', 'embutida'];
const MODOS_LINHA: readonly LinhaFrente['modo'][] = ['proporcional', 'fixo_inicio', 'fixo_fim'];

/** Espessura do corpo usada quando o chamador não informa (chapa MDF 18 mm, padrão da família). */
export const ESPESSURA_PADRAO = 18;

/** Folga padrão (mm) entre frentes e até a face da caixa. */
export const FOLGA_FRENTES_PADRAO = 2;
/** Maior folga aceita (mm); a menor é 0. */
export const FOLGA_FRENTES_MAX = 10;
/** Largura mínima (mm) de cada folha de porta (inclui correr, por folha) e de cada gaveta. */
export const LARGURA_MINIMA_FRENTE: Readonly<Record<'porta' | 'gavetas', number>> = { porta: 150, gavetas: 150 };
/** Sobreposição (mm) entre folhas de correr vizinhas: é o trilho onde elas correm. */
export const SOBREPOSICAO_CORRER = 15;
/** Folga central (mm) entre as duas folhas do giro duplo. */
export const FOLGA_CENTRAL_GIRO = 1;

const EPS_AFIM = 1e-9;

const garantirReg = (cx: Caixaria): RegistroFrentes => {
  cx.frentes ??= { linhasExtras: [], frentes: [] };
  return cx.frentes;
};

/** Linhas da grade em fórmula (`Afim`), com a posição de referência de cada uma para ordenar e fundir. */
type LinhasAfim = { xs: PosicaoGrade<Afim>[]; zs: PosicaoGrade<Afim>[] };

/** Posição, como fórmula, de uma linha extra entre `inicio` e `fim` (mesma regra de `posicoesDaLinha`). */
function posicaoLinhaAfim(linha: LinhaFrente, inicio: Afim, fim: Afim): Afim {
  if (linha.modo === 'proporcional') return addAfim(inicio, scaleAfim(subAfim(fim, inicio), linha.valor));
  if (linha.modo === 'fixo_inicio') return addAfim(inicio, afim(0, 0, linha.valor));
  return subAfim(fim, afim(0, 0, linha.valor));
}

/**
 * Faces (fórmulas) das divisórias do vão, recursivo pela árvore. `L`, `A` e `esp` só dão a referência de ordem.
 * `aoFolha` recebe cada folha (vão sem divisão) com a sua caixa; a grade não o usa.
 */
function coletarDivisoes(
  vao: Vao,
  caixa: CaixaAfim,
  L: number,
  A: number,
  esp: number,
  saida: LinhasAfim,
  aoFolha?: (vao: Vao, caixa: CaixaAfim) => void,
): void {
  const div = vao.divisao;
  const filhos = vao.filhos;
  if (!div || !filhos || div.itens.length === 0 || filhos.length !== div.itens.length + 1) {
    aoFolha?.(vao, caixa);
    return;
  }

  const eixoZ = div.eixo === 'z';
  const [a, b] = eixoZ ? [caixa.z0, caixa.z1] : [caixa.x0, caixa.x1];
  const dimensao = eixoZ ? A : L;
  const destino = eixoZ ? saida.zs : saida.xs;
  const { posicoes, intervalos } = dividirIntervaloAfim(a, b, div.itens);
  for (const p of posicoes) {
    for (const face of [p, addAfim(p, afim(0, 1, 0))]) {
      destino.push({ v: avaliarAfim(face, dimensao, esp), item: face });
    }
  }
  intervalos.forEach(([s0, s1], c) => {
    const sub = eixoZ ? { ...caixa, z0: s0, z1: s1 } : { ...caixa, x0: s0, x1: s1 };
    coletarDivisoes(filhos[c]!, sub, L, A, esp, saida, aoFolha);
  });
}

/** Grade de frentes da caixa como FÓRMULAS (`Afim` em L, A, esp), com os extremos x 0..L e z `zRodape`..A. */
export function gradeAfimDaCaixaria(cx: Caixaria, L: number, A: number, esp: number = ESPESSURA_PADRAO): GradeAfim {
  const info = calcularCaixaRaizAfim(cx);
  const saida: LinhasAfim = { xs: [], zs: [] };
  coletarDivisoes(cx.raiz, info.raiz, L, A, esp, saida);
  const inicioX = afim(0, 0, 0);
  const fimX = afim(1, 0, 0);
  const inicioZ = afim(0, 0, info.zRodape);
  for (const linha of cx.frentes?.linhasExtras ?? []) {
    if (linha.eixo === 'x') {
      const item = posicaoLinhaAfim(linha, inicioX, fimX);
      saida.xs.push({ v: avaliarAfim(item, L, esp), item });
    } else {
      const item = posicaoLinhaAfim(linha, inicioZ, fimX);
      saida.zs.push({ v: avaliarAfim(item, A, esp), item });
    }
  }
  return {
    xs: ordenarEixo({ v: 0, item: inicioX }, { v: L, item: fimX }, saida.xs),
    zs: ordenarEixo({ v: info.zRodape, item: inicioZ }, { v: A, item: fimX }, saida.zs),
  };
}

/** Grade (mm) de frentes da caixa, nos valores de `L`, `A` e `esp` dados. */
export function gradeDaCaixaria(
  cx: Caixaria,
  L: number,
  A: number,
  P: number,
  esp: number = ESPESSURA_PADRAO,
): GradeMm {
  void P;
  return gradeMmDireta(cx, L, A, esp);
}

/** Grade em mm (x e z), arredondada. */
export function gradeMmDireta(cx: Caixaria, L: number, A: number, esp: number): GradeMm {
  const grade = gradeAfimDaCaixaria(cx, L, A, esp);
  return {
    xs: grade.xs.map((a) => arredondarMm(avaliarAfim(a, L, esp))),
    zs: grade.zs.map((a) => arredondarMm(avaliarAfim(a, A, esp))),
  };
}

const arredondarMm = (v: number): number => {
  const r = Math.round(v * 1000) / 1000;
  return r === 0 ? 0 : r;
};

/** Folhas da árvore de vãos (mesma recursão de `gradeAfimDaCaixaria`), com o intervalo de cada uma em mm. */
export function folhasDaCaixaria(
  cx: Caixaria,
  L: number,
  A: number,
  esp: number,
): { id: string; x0: number; x1: number; z0: number; z1: number }[] {
  const info = calcularCaixaRaizAfim(cx);
  const saida: { id: string; x0: number; x1: number; z0: number; z1: number }[] = [];
  const vazio: LinhasAfim = { xs: [], zs: [] };
  coletarDivisoes(cx.raiz, info.raiz, L, A, esp, vazio, (vao, caixa) => {
    saida.push({
      id: vao.id,
      x0: avaliarAfim(caixa.x0, L, esp),
      x1: avaliarAfim(caixa.x1, L, esp),
      z0: avaliarAfim(caixa.z0, A, esp),
      z1: avaliarAfim(caixa.z1, A, esp),
    });
  });
  return saida;
}

function valorDeLinhaValido(modo: LinhaFrente['modo'], valor: number): boolean {
  if (!Number.isFinite(valor)) return false;
  if (modo === 'proporcional') return valor > 0 && valor < 1;
  return valor >= 0;
}

function gradeComLinhas(cx: Caixaria, linhas: readonly LinhaFrente[], medidas: MedidasFrentes): GradeMm {
  const sem = { ...cx, frentes: { linhasExtras: [...linhas], frentes: [] } };
  return gradeMmDireta(sem, medidas.L, medidas.A, medidas.esp ?? ESPESSURA_PADRAO);
}

function remapearIntervalo(ini: number, fim: number, i: number, inserir: boolean): [number, number] {
  if (inserir) return [ini >= i ? ini + 1 : ini, fim >= i - 1 ? fim + 1 : fim];
  return [ini >= i ? ini - 1 : ini, fim >= i ? fim - 1 : fim];
}

function indiceDaMudanca(antes: readonly number[], depois: readonly number[]): number {
  let k = 0;
  while (k < antes.length && k < depois.length && antes[k] === depois[k]) k++;
  return k;
}

function remapearAreas(areas: readonly AreaFrente[], antes: GradeMm, depois: GradeMm): AreaFrente[] {
  const mudouX = antes.xs.length !== depois.xs.length;
  const mudouZ = antes.zs.length !== depois.zs.length;
  const iX = indiceDaMudanca(antes.xs, depois.xs);
  const iZ = indiceDaMudanca(antes.zs, depois.zs);
  return areas.map((a) => {
    let { c0, c1, r0, r1 } = a;
    if (mudouX) [c0, c1] = remapearIntervalo(c0, c1, iX, depois.xs.length > antes.xs.length);
    if (mudouZ) [r0, r1] = remapearIntervalo(r0, r1, iZ, depois.zs.length > antes.zs.length);
    return { ...a, c0, c1, r0, r1 };
  });
}

function gravarRemapeamento(cx: Caixaria, linhas: LinhaFrente[], areas: readonly AreaFrente[]): void {
  const registro = garantirReg(cx);
  registro.linhasExtras = linhas;
  registro.frentes = registro.frentes.map((f, k) => ({ ...f, area: areas[k]! }));
}

const TOLERANCIA_LINHA_MM = 0.5, TOLERANCIA_EFETIVO_MM = 0.01;
export interface RetanguloEfetivoMm { x0: number; x1: number; z0: number; z1: number }
export interface AreaFrenteCapturada extends RetanguloEfetivoMm { frenteId: string; area: AreaFrente; efetivo: RetanguloEfetivoMm | null }
export interface CapturaFrentes { medidas: Required<MedidasFrentes>; areas: AreaFrenteCapturada[]; linhasX: number[]; linhasZ: number[] }

const retanguloDaAreaGradeMm = (area: AreaFrente, grade: GradeMm): RetanguloEfetivoMm | null => {
  const r = retanguloDaArea(area, grade);
  return r === null ? null : { x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z1 };
};
const retanguloEfetivoDaFrenteMm = (cx: Caixaria, frente: FrenteModulo, m: Required<MedidasFrentes>): RetanguloEfetivoMm | null => {
  const g = gradeAfimDaCaixaria(cx, m.L, m.A, m.esp);
  const r = retanguloEfetivo(frente.area, g, folgaDaFrente(frente, cx.frentes), sobreposicaoDaFrente(frente, cx.frentes));
  return r === null ? null : { x0: avaliarAfim(r.x0, m.L, m.esp), x1: avaliarAfim(r.x1, m.L, m.esp), z0: avaliarAfim(r.z0, m.A, m.esp), z1: avaliarAfim(r.z1, m.A, m.esp) };
};
const medidasDaFamilia = (f: Familia): Required<MedidasFrentes> => {
  const [L, A, , esp] = dimensoesDeFrente(f);
  return { L, A, esp };
};

/** Fotografa áreas e retângulos efetivos das frentes antes de uma operação que mude as divisões do móvel. */
export function capturarFrentesParaRemapear(f: Familia): CapturaFrentes | string | null {
  const cx = f.caixaria, reg = cx?.frentes;
  if (cx === undefined || reg === undefined || reg.frentes.length === 0) return null;
  const medidas = medidasDaFamilia(f), grade = gradeMmDireta(cx, medidas.L, medidas.A, medidas.esp);
  const faixa = (ls: readonly number[]): boolean[] => ls.slice(1).map((l, k) => Math.abs(l - ls[k]! - medidas.esp) <= TOLERANCIA_LINHA_MM);
  const faixasX = faixa(grade.xs), faixasZ = faixa(grade.zs), linhasX = new Set<number>(), linhasZ = new Set<number>(), areas: AreaFrenteCapturada[] = [];
  for (const frente of reg.frentes) {
    const r = retanguloDaAreaGradeMm(frente.area, grade);
    if (r === null) return `não foi possível manter as frentes: a área da frente “${frente.id}” está fora da grade`;
    const efetivo = frente.tipo === 'nenhuma' ? null : retanguloEfetivoDaFrenteMm(cx, frente, medidas);
    if (frente.tipo !== 'nenhuma' && efetivo === null) return `não foi possível manter a frente “${frente.id}”: a área dela está fora da grade`;
    areas.push({ frenteId: frente.id, area: { ...frente.area }, ...r, efetivo });
    if (efetivo !== null) continue;
    linhasX.add(r.x0); linhasX.add(r.x1); linhasZ.add(r.z0); linhasZ.add(r.z1);
    const { c0, c1, r0, r1 } = frente.area;
    if (c0 >= 1 && faixasX[c0 - 1]) linhasX.add(grade.xs[c0 - 1]!);
    if (c1 + 2 < grade.xs.length && faixasX[c1 + 1]) linhasX.add(grade.xs[c1 + 2]!);
    if (r0 >= 1 && faixasZ[r0 - 1]) linhasZ.add(grade.zs[r0 - 1]!);
    if (r1 + 2 < grade.zs.length && faixasZ[r1 + 1]) linhasZ.add(grade.zs[r1 + 2]!);
  }
  return { medidas, areas, linhasX: [...linhasX], linhasZ: [...linhasZ] };
}
const indiceLinhaEm = (linhas: readonly number[], pos: number): number => {
  let melhor = -1, dist = Infinity;
  linhas.forEach((l, k) => { const d = Math.abs(l - pos); if (d < dist) { dist = d; melhor = k; } });
  return dist <= TOLERANCIA_LINHA_MM ? melhor : -1;
};
const idLinhaDeRemapeamento = (usadas: ReadonlySet<string>, eixo: 'x' | 'z'): string => {
  let n = 1;
  while (usadas.has(`remap-${eixo}-${n}`)) n++;
  return `remap-${eixo}-${n}`;
};
const deslocamentoDaBordaMm = (tipo: TipoBorda, ini: boolean, folga: number, sobreposicao: SobreposicaoFrente, esp: number): number => {
  const a = deslocamentoDaBorda(tipo, ini, folga, sobreposicao);
  return a.kE * esp + a.kC;
};
/** Linha (mm) que dá o retângulo efetivo pedido: no extremo externo se casar; senão uma linha de corte de meia folga. */
function linhaDaBordaEfetiva(linhas: readonly number[], alvo: number, ini: boolean, folga: number, sobreposicao: SobreposicaoFrente, esp: number): number {
  const extremo = ini ? linhas[0]! : linhas[linhas.length - 1]!;
  if (Math.abs(extremo + deslocamentoDaBordaMm('externa', ini, folga, sobreposicao, esp) - alvo) <= TOLERANCIA_EFETIVO_MM) return extremo;
  return arredondarMm(alvo - deslocamentoDaBordaMm('linha', ini, folga, sobreposicao, esp));
}

type PlanoArea = { frente: FrenteModulo; area: AreaFrente; x0: number; x1: number; z0: number; z1: number };

/**
 * Remapeia as frentes capturadas para a grade atual depois da operação nas divisões: cada frente continua cobrindo
 * o mesmo retângulo físico em mm. Se uma borda antiga sumiu da grade, entra como linha extra no mesmo lugar.
 * Devolve `null` quando deu certo ou a mensagem do motivo (sem deixar alteração parcial neste registro).
 */
export function remapearFrentesParaGrade(f: Familia, captura: CapturaFrentes): string | null {
  const cx = f.caixaria;
  if (cx === undefined) return 'não foi possível manter as frentes: a família perdeu a caixaria';
  if (captura.areas.length === 0) return null;
  const reg = cx.frentes;
  if (reg === undefined) return 'não foi possível manter as frentes: o registro de frentes desapareceu';
  if (reg.frentes.length !== captura.areas.length) return 'não foi possível manter as frentes: a lista de frentes mudou';
  const { medidas } = captura;
  let linhas = reg.linhasExtras.map((l) => ({ ...l }));
  let grade = gradeComLinhas(cx, linhas, medidas);
  const capturadas = new Map(captura.areas.map((a) => [a.frenteId, a]));
  const planos: PlanoArea[] = [];
  for (const frente of reg.frentes) {
    const antes = capturadas.get(frente.id);
    if (antes === undefined) return `não foi possível manter a frente “${frente.id}”: a frente mudou`;
    if (frente.tipo === 'nenhuma' || antes.efetivo === null) {
      planos.push({ frente, area: antes.area, x0: antes.x0, x1: antes.x1, z0: antes.z0, z1: antes.z1 });
      continue;
    }
    const folga = folgaDaFrente(frente, reg), sobre = sobreposicaoDaFrente(frente, reg);
    planos.push({
      frente, area: antes.area,
      x0: linhaDaBordaEfetiva(grade.xs, antes.efetivo.x0, true, folga, sobre, medidas.esp),
      x1: linhaDaBordaEfetiva(grade.xs, antes.efetivo.x1, false, folga, sobre, medidas.esp),
      z0: linhaDaBordaEfetiva(grade.zs, antes.efetivo.z0, true, folga, sobre, medidas.esp),
      z1: linhaDaBordaEfetiva(grade.zs, antes.efetivo.z1, false, folga, sobre, medidas.esp),
    });
  }
  const faltam: Array<{ eixo: 'x' | 'z'; pos: number }> = [];
  const pedirLinha = (eixo: 'x' | 'z', pos: number): void => {
    const linhasEixo = eixo === 'x' ? grade.xs : grade.zs;
    if (linhasEixo.some((l) => Math.abs(l - pos) <= TOLERANCIA_LINHA_MM)) return;
    if (!faltam.some((x) => x.eixo === eixo && Math.abs(x.pos - pos) <= TOLERANCIA_LINHA_MM)) faltam.push({ eixo, pos });
  };
  for (const x of captura.linhasX) pedirLinha('x', x);
  for (const z of captura.linhasZ) pedirLinha('z', z);
  for (const p of planos) {
    pedirLinha('x', p.x0); pedirLinha('x', p.x1); pedirLinha('z', p.z0); pedirLinha('z', p.z1);
  }
  if (faltam.length > 0) {
    const usadas = new Set(reg.linhasExtras.map((l) => l.id));
    const origemX = grade.xs[0] ?? 0, origemZ = grade.zs[0] ?? 0;
    const adicionadas = faltam.map((falta): LinhaFrente => {
      const id = idLinhaDeRemapeamento(usadas, falta.eixo);
      usadas.add(id);
      return { id, eixo: falta.eixo, modo: 'fixo_inicio', valor: arredondarMm(falta.pos - (falta.eixo === 'x' ? origemX : origemZ)) };
    });
    linhas = [...reg.linhasExtras, ...adicionadas];
    grade = gradeComLinhas(cx, linhas, medidas);
  }
  const novasAreas = new Map<string, AreaFrente>();
  const cxDepois: Caixaria = { ...cx, frentes: { ...reg, linhasExtras: linhas } };
  for (const p of planos) {
    const c0 = indiceLinhaEm(grade.xs, p.x0), c1Fim = indiceLinhaEm(grade.xs, p.x1);
    const r0 = indiceLinhaEm(grade.zs, p.z0), r1Fim = indiceLinhaEm(grade.zs, p.z1);
    if (c0 < 0 || c1Fim < 0 || r0 < 0 || r1Fim < 0 || c1Fim <= c0 || r1Fim <= r0) {
      return `não foi possível manter a frente “${p.frente.id}”: a região dela não existe mais`;
    }
    novasAreas.set(p.frente.id, { ...p.area, c0, c1: c1Fim - 1, r0, r1: r1Fim - 1 });
  }
  const lista = reg.frentes.map((frente) => {
    const area = novasAreas.get(frente.id);
    return area === undefined ? frente : { ...frente, area };
  });
  const erro = validarAreas(lista.map((f) => f.area), grade.xs.length - 1, grade.zs.length - 1);
  if (erro !== null) return `não foi possível manter as frentes depois de mudar as divisões: ${erro}`;
  for (const frente of lista) {
    const antes = capturadas.get(frente.id);
    if (antes === undefined || antes.efetivo === null) continue;
    const depois = retanguloEfetivoDaFrenteMm(cxDepois, frente, medidas);
    const mudou = depois === null || (Object.keys(antes.efetivo) as Array<keyof RetanguloEfetivoMm>).some((k) => Math.abs(depois[k] - antes.efetivo![k]) > 0.01);
    if (mudou) return `não foi possível manter a frente “${frente.id}”: a geometria dela mudaria com estas divisões`;
  }
  if (faltam.length > 0) reg.linhasExtras = linhas;
  reg.frentes = lista;
  return null;
}

/** Define (ou substitui pelo mesmo id) uma linha extra da grade e remapeia áreas existentes. */
export function definirLinhaExtra(cx: Caixaria, linha: LinhaFrente, medidas: MedidasFrentes): string | null {
  if (typeof linha.id !== 'string' || linha.id.length === 0) return 'id da linha inválido';
  if (linha.eixo !== 'x' && linha.eixo !== 'z') return 'eixo da linha inválido';
  if (!MODOS_LINHA.includes(linha.modo)) return 'modo da linha inválido';
  if (!valorDeLinhaValido(linha.modo, linha.valor)) return 'valor da linha inválido';

  if ((cx.frentes?.linhasExtras ?? []).some((l) => l.id === linha.id)) {
    const erro = removerLinhaExtra(cx, linha.id, medidas);
    if (erro !== null) return erro;
  }
  const atual = cx.frentes ?? { linhasExtras: [], frentes: [] };
  const linhas = [...atual.linhasExtras, { id: linha.id, eixo: linha.eixo, modo: linha.modo, valor: linha.valor }];
  const antes = gradeComLinhas(cx, atual.linhasExtras, medidas);
  const depois = gradeComLinhas(cx, linhas, medidas);
  const areas = remapearAreas(atual.frentes.map((f) => f.area), antes, depois);
  const erro = validarAreas(areas, depois.xs.length - 1, depois.zs.length - 1);
  if (erro !== null) return erro;
  gravarRemapeamento(cx, linhas, areas);
  return null;
}

/** Remove uma linha extra e remapeia as áreas (inverso de `definirLinhaExtra`). */
export function removerLinhaExtra(cx: Caixaria, id: string, medidas: MedidasFrentes): string | null {
  const registro = cx.frentes;
  if (!registro || !registro.linhasExtras.some((l) => l.id === id)) return 'linha não existe';
  const linhas = registro.linhasExtras.filter((l) => l.id !== id);
  const antes = gradeComLinhas(cx, registro.linhasExtras, medidas);
  const depois = gradeComLinhas(cx, linhas, medidas);
  const areas = remapearAreas(registro.frentes.map((f) => f.area), antes, depois);
  const erro = validarAreas(areas, depois.xs.length - 1, depois.zs.length - 1);
  if (erro === 'áreas sobrepostas') return 'remover a linha deixaria áreas sobrepostas';
  if (erro !== null) return erro;
  gravarRemapeamento(cx, linhas, areas);
  return null;
}

/** Retângulo efetivo de uma frente, em fórmulas: x0/x1 em L, z0/z1 em A. */
export interface RetanguloEfetivo {
  x0: Afim;
  x1: Afim;
  z0: Afim;
  z1: Afim;
}

export const folgaDoRegistro = (registro: RegistroFrentes | undefined): number => registro?.folga ?? FOLGA_FRENTES_PADRAO;
export const folgaDaFrente = (frente: FrenteModulo, registro: RegistroFrentes | undefined): number =>
  frente.folga ?? folgaDoRegistro(registro);

export const sobreposicaoDaFrente = (frente: FrenteModulo, registro: RegistroFrentes | undefined): SobreposicaoFrente =>
  frente.correr === true ? 'sobreposta' : (frente.sobreposicao ?? registro?.sobreposicao ?? SOBREPOSICAO_PADRAO);

export const validarFolga = (folga: number): string | null => (folga >= 0 && folga <= FOLGA_FRENTES_MAX ? null : 'folga inválida');

export function definirSobreposicaoFrentes(cx: Caixaria, sobreposicao: SobreposicaoFrente): string | null {
  if (!SOBREPOSICOES.includes(sobreposicao)) return 'sobreposição inválida';
  garantirReg(cx).sobreposicao = sobreposicao;
  return null;
}
export function definirFolgaFrentes(cx: Caixaria, folga: number): string | null {
  const erro = validarFolga(folga);
  if (erro === null) garantirReg(cx).folga = folga;
  return erro;
}

const celulasDeDivisoria = (linhas: readonly Afim[]): boolean[] => linhas.slice(1).map((l, k) => {
  const d = subAfim(l, linhas[k]!);
  return Math.abs(d.kD) < EPS_AFIM && Math.abs(d.kE - 1) < EPS_AFIM && Math.abs(d.kC) < EPS_AFIM;
});

type TipoBorda = 'externa' | 'divisoria' | 'linha';

const tipoBorda = (faixas: readonly boolean[], face: number, n: number, ini: boolean): TipoBorda =>
  (ini ? face === 0 : face === n - 2) ? 'externa' : (faixas[ini ? face - 1 : face + 1] ? 'divisoria' : 'linha');

function deslocamentoDaBorda(tipo: TipoBorda, ini: boolean, folga: number, sobreposicao: SobreposicaoFrente): Afim {
  const s = ini ? 1 : -1;
  if (tipo === 'linha') return afim(0, 0, (s * folga) / 2);
  if (tipo === 'externa') return sobreposicao === 'embutida' ? afim(0, s, s * folga) : sobreposicao === 'meia' ? afim(0, s / 2, 0) : afim(0, 0, s * folga);
  return sobreposicao === 'embutida' ? afim(0, 0, s * folga) : afim(0, -s / 2, (s * folga) / 2);
}

/** Retângulo efetivo (regra da folga) de uma área da grade em fórmulas; `null` se a área sai da grade. */
export function retanguloEfetivo(
  area: AreaFrente,
  grade: GradeAfim,
  folga: number,
  sobreposicao: SobreposicaoFrente = SOBREPOSICAO_PADRAO,
): RetanguloEfetivo | null {
  const r = retanguloDaArea(area, grade);
  if (r === null) return null;
  const fx = celulasDeDivisoria(grade.xs), fz = celulasDeDivisoria(grade.zs), nx = grade.xs.length, nz = grade.zs.length;
  return {
    x0: addAfim(r.x0, deslocamentoDaBorda(tipoBorda(fx, area.c0, nx, true), true, folga, sobreposicao)),
    x1: addAfim(r.x1, deslocamentoDaBorda(tipoBorda(fx, area.c1, nx, false), false, folga, sobreposicao)),
    z0: addAfim(r.z0, deslocamentoDaBorda(tipoBorda(fz, area.r0, nz, true), true, folga, sobreposicao)),
    z1: addAfim(r.z1, deslocamentoDaBorda(tipoBorda(fz, area.r1, nz, false), false, folga, sobreposicao)),
  };
}

/** Largura (fórmula) de cada folha de uma frente de porta ou gaveta, dada a luz útil `util`. */
export function larguraDasFolhas(frente: FrenteModulo, util: Afim): Afim[] {
  const folhas = frente.folhas ?? 1;
  if (frente.tipo !== 'porta') return [util];
  if (frente.correr === true) return Array<Afim>(folhas).fill(scaleAfim(addAfim(util, afim(0, 0, (folhas - 1) * SOBREPOSICAO_CORRER)), 1 / folhas));
  if (!(folhas >= 2)) return [util];
  return Array<Afim>(folhas).fill(scaleAfim(subAfim(util, afim(0, 0, (folhas - 1) * FOLGA_CENTRAL_GIRO)), 1 / folhas));
}

/** Recusa a medida `mm` de L, A ou P se alguma folha de porta ou gaveta ficaria abaixo da largura mínima. */
export function validarMedidaFrentes(f: Familia, id: 'L' | 'A' | 'P', mm: number): string | null {
  const cx = f.caixaria;
  const registro = cx?.frentes;
  if (cx === undefined || registro === undefined || registro.frentes.length === 0) return null;
  const erroFolga = validarFolga(folgaDoRegistro(registro));
  if (erroFolga !== null) return erroFolga;
  const [L0, A0, P0, esp] = dimensoesDeFrente(f);
  const medidas = { L: L0, A: A0, P: P0 };
  medidas[id] = mm;
  const grade = gradeAfimDaCaixaria(cx, medidas.L, medidas.A, esp);
  for (const frente of registro.frentes) {
    if (frente.tipo === 'nenhuma') continue;
    const r = retanguloEfetivo(frente.area, grade, folgaDaFrente(frente, registro), sobreposicaoDaFrente(frente, registro));
    if (r === null) continue;
    const minimo = LARGURA_MINIMA_FRENTE[frente.tipo];
    for (const largura of larguraDasFolhas(frente, subAfim(r.x1, r.x0))) {
      const valor = avaliarAfim(largura, medidas.L, esp);
      if (valor < minimo) return `frente ${frente.id} ficaria com ${String(Math.floor(valor))} mm (mínimo ${minimo} mm)`;
    }
  }
  return null;
}
