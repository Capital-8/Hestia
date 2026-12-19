import { avaliarAfim, calcularCaixaRaizAfim, dividirIntervaloAfim, type CaixaAfim } from './caixariaAfim.ts';
import { clonarSeguro } from './dependencias.ts';
import {
  areasSeSobrepoem,
  validarAreas,
  type AreaFrente,
  type EixoLinha,
} from './frentesGrade.ts';
import {
  FOLGA_FRENTES_MAX,
  definirFrente,
  folhasDaCaixaria,
  removerFrente,
  type FrenteModulo,
  type GradeMm,
  type MedidasFrentes,
} from './frentesModulo.ts';
import {
  fachadaInterno,
  resolverBordaNaGrade,
  type OpcoesPorta,
  type ResultadoFachada,
  type RetanguloMm,
} from './fachada.ts';
import type { Caixaria, PreenchimentoVao, Vao } from './tiposCaixaria.ts';

const ESP_FAIXA_TOL = 0.5;
const ehFaixa = (linhas: readonly number[], k: number, esp: number): boolean =>
  k >= 0 && k + 1 < linhas.length && Math.abs(linhas[k + 1]! - linhas[k]! - esp) <= ESP_FAIXA_TOL;

function camposDaPortaLocal(o: OpcoesPorta): Omit<FrenteModulo, 'id' | 'area'> {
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

/** Muda os ajustes de uma porta da fachada: folhas, lado da dobradiça, sobreposição, folga e ferragens. */
export function ajustarPortaDaFachada(
  cx: Caixaria,
  frenteId: string,
  opcoes: OpcoesPorta,
  medidas: MedidasFrentes,
  limpar: ReadonlyArray<'sobreposicao' | 'folga' | 'puxador' | 'dobradica' | 'puxadorSentido' | 'puxadorDistancia'> = [],
): string | null {
  const m = fachadaInterno.medidasDe(medidas);
  const atual = cx.frentes?.frentes.find((f) => f.id === frenteId);
  if (atual === undefined) return 'frente não existe';
  if (atual.tipo !== 'porta') return 'a parte não é uma porta';
  if (opcoes.folga !== undefined && !(opcoes.folga >= 0 && opcoes.folga <= FOLGA_FRENTES_MAX)) return 'folga inválida';
  const trabalho = fachadaInterno.copiaDoRegistro(cx);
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
  const puxador = limpar.includes('puxador') ? undefined : (opcoes.puxador ?? alvo.puxador);
  const dobradica = limpar.includes('dobradica') ? undefined : (opcoes.dobradica ?? alvo.dobradica);
  const puxadorSentido = limpar.includes('puxadorSentido') ? undefined : (opcoes.puxadorSentido ?? alvo.puxadorSentido);
  const puxadorDistancia = limpar.includes('puxadorDistancia') ? undefined : (opcoes.puxadorDistancia ?? alvo.puxadorDistancia);
  if (puxador !== undefined) novo.puxador = puxador;
  if (dobradica !== undefined) novo.dobradica = dobradica;
  if (puxadorSentido !== undefined) novo.puxadorSentido = puxadorSentido;
  if (puxadorDistancia !== undefined) novo.puxadorDistancia = puxadorDistancia;
  if (alvo.material !== undefined) novo.material = alvo.material;
  const g = fachadaInterno.gradeMm(trabalho, m);
  const erro = definirFrente(trabalho, novo, g.xs.length - 1, g.zs.length - 1);
  if (erro !== null) return erro;
  const erroLarg = fachadaInterno.erroDeLargura(trabalho, novo, m);
  if (erroLarg !== null) return erroLarg;
  cx.frentes = trabalho.frentes;
  return null;
}

/** Prefixo do id de seleção de uma parte que vem do preenchimento por espaço (porta/gavetas do modelo pronto). */
export const PREFIXO_PARTE_VAO = 'vao:';

export const idDaParteVao = (vaoId: string): string => `${PREFIXO_PARTE_VAO}${vaoId}`;

export const vaoDaParteVao = (parteId: string): string | null =>
  (parteId.startsWith(PREFIXO_PARTE_VAO) ? parteId.slice(PREFIXO_PARTE_VAO.length) : null);

interface CaixaVaoMm {
  vao: Vao;
  ret: RetanguloMm;
}

/** Todos os vãos da árvore com a caixa (mm) em que ficam no plano da frente. */
function caixasDosVaos(cx: Caixaria, m: Required<MedidasFrentes>): CaixaVaoMm[] {
  const info = calcularCaixaRaizAfim(cx);
  const saida: CaixaVaoMm[] = [];
  const rec = (vao: Vao, caixa: CaixaAfim): void => {
    const ret: RetanguloMm = {
      x0: avaliarAfim(caixa.x0, m.L, m.esp),
      x1: avaliarAfim(caixa.x1, m.L, m.esp),
      z0: avaliarAfim(caixa.z0, m.A, m.esp),
      z1: avaliarAfim(caixa.z1, m.A, m.esp),
    };
    saida.push({ vao, ret });
    const div = vao.divisao;
    const filhos = vao.filhos;
    if (!div || !filhos || div.itens.length === 0 || filhos.length !== div.itens.length + 1) return;
    const eixoZ = div.eixo === 'z';
    const [a, b] = eixoZ ? [caixa.z0, caixa.z1] : [caixa.x0, caixa.x1];
    const { intervalos } = dividirIntervaloAfim(a, b, div.itens);
    intervalos.forEach(([s0, s1], i) => {
      const sub = eixoZ ? { ...caixa, z0: s0, z1: s1 } : { ...caixa, x0: s0, x1: s1 };
      rec(filhos[i]!, sub);
    });
  };
  rec(cx.raiz, info.raiz);
  return saida;
}

const ehPreenchimentoDeFrente = (p: PreenchimentoVao | undefined): p is PreenchimentoVao & { tipo: 'porta' | 'gavetas' } =>
  p !== undefined && (p.tipo === 'porta' || p.tipo === 'gavetas');

/** Vão com porta/gavetas de preenchimento sob o ponto (mm): o que está à frente manda (o vão pai antes dos filhos). */
function preenchimentoNoPonto(
  cx: Caixaria,
  xMm: number,
  zMm: number,
  m: Required<MedidasFrentes>,
): { vaoId: string; ret: RetanguloMm; dados: PreenchimentoVao } | null {
  const info = calcularCaixaRaizAfim(cx);
  const rec = (vao: Vao, caixa: CaixaAfim): { vaoId: string; ret: RetanguloMm; dados: PreenchimentoVao } | null => {
    const ret: RetanguloMm = {
      x0: avaliarAfim(caixa.x0, m.L, m.esp),
      x1: avaliarAfim(caixa.x1, m.L, m.esp),
      z0: avaliarAfim(caixa.z0, m.A, m.esp),
      z1: avaliarAfim(caixa.z1, m.A, m.esp),
    };
    if (xMm < ret.x0 - 0.5 || xMm > ret.x1 + 0.5 || zMm < ret.z0 - 0.5 || zMm > ret.z1 + 0.5) return null;
    if (ehPreenchimentoDeFrente(vao.preenchimento)) return { vaoId: vao.id, ret, dados: vao.preenchimento };
    const div = vao.divisao;
    const filhos = vao.filhos;
    if (!div || !filhos || div.itens.length === 0 || filhos.length !== div.itens.length + 1) return null;
    const eixoZ = div.eixo === 'z';
    const [a, b] = eixoZ ? [caixa.z0, caixa.z1] : [caixa.x0, caixa.x1];
    const { intervalos } = dividirIntervaloAfim(a, b, div.itens);
    for (let i = 0; i < filhos.length; i++) {
      const [s0, s1] = intervalos[i]!;
      const coord = eixoZ ? zMm : xMm;
      const dim = eixoZ ? m.A : m.L;
      const lo = avaliarAfim(s0, dim, m.esp);
      const hi = avaliarAfim(s1, dim, m.esp);
      if (coord < lo - 0.5 || coord > hi + 0.5) continue;
      const sub = eixoZ ? { ...caixa, z0: s0, z1: s1 } : { ...caixa, x0: s0, x1: s1 };
      const achado = rec(filhos[i]!, sub);
      if (achado !== null) return achado;
    }
    return null;
  };
  return rec(cx.raiz, info.raiz);
}

/** Retângulo (mm) da parte da fachada pelo id: frente, célula aberta (`area-cC-rR`) ou preenchimento (`vao:<id>`). */
export function retanguloDaParteDaFachada(cx: Caixaria, parteId: string, medidas: MedidasFrentes): RetanguloMm | null {
  const m = fachadaInterno.medidasDe(medidas);
  const vaoId = vaoDaParteVao(parteId);
  if (vaoId !== null) return caixasDosVaos(cx, m).find((x) => x.vao.id === vaoId)?.ret ?? null;
  const celula = /^area-c(\d+)-r(\d+)$/.exec(parteId);
  const area = cx.frentes?.frentes.find((f) => f.id === parteId)?.area
    ?? (celula === null ? null : { id: parteId, c0: Number(celula[1]), c1: Number(celula[1]), r0: Number(celula[2]), r1: Number(celula[2]) });
  if (area === null) return null;
  return fachadaInterno.retanguloDaAreaMm(area, fachadaInterno.gradeMm(cx, m));
}

/** Há preenchimento de algum dos `tipos` em vão que se sobrepõe ao retângulo `ret` (mm)? */
export function conflitoComPreenchimento(
  cx: Caixaria,
  ret: RetanguloMm,
  medidas: MedidasFrentes,
  tipos: readonly ('porta' | 'gavetas')[],
): boolean {
  const m = fachadaInterno.medidasDe(medidas);
  const x0 = Math.min(ret.x0, ret.x1);
  const x1 = Math.max(ret.x0, ret.x1);
  const z0 = Math.min(ret.z0, ret.z1);
  const z1 = Math.max(ret.z0, ret.z1);
  for (const { vao, ret: r } of caixasDosVaos(cx, m)) {
    const p = vao.preenchimento;
    if (p === undefined || (p.tipo !== 'porta' && p.tipo !== 'gavetas') || !tipos.includes(p.tipo)) continue;
    const ox = Math.min(x1, r.x1) - Math.max(x0, r.x0);
    const oz = Math.min(z1, r.z1) - Math.max(z0, r.z0);
    if (ox > 0.5 && oz > 0.5) return true;
  }
  return false;
}

/** Parte da fachada sob um ponto (mm): a frente que cobre a célula, o preenchimento por espaço ou a célula aberta. */
export interface ParteDaFachada {
  /** Id para seleção: id da frente, `vao:<vão>` ou `area-cC-rR`. */
  parteId: string;
  frente: FrenteModulo | null;
  area: AreaFrente;
  retangulo: RetanguloMm;
  /** Dados do vão quando a parte é uma porta/gaveta de preenchimento (modelos prontos). */
  preenchimento?: PreenchimentoVao;
  vaoId?: string;
}

/** Parte da fachada no ponto (x, z) em mm do plano da frente. Fora da frente: `null`. */
export function parteNaPosicao(cx: Caixaria, xMm: number, zMm: number, medidas: MedidasFrentes): ParteDaFachada | null {
  const m = fachadaInterno.medidasDe(medidas);
  const g = fachadaInterno.gradeMm(cx, m);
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
  if (frente === null) {
    const preench = preenchimentoNoPonto(cx, xMm, zMm, m);
    if (preench !== null) {
      const area = areaDoRetanguloExato(g, preench.ret) ?? { id: `area-c${c}-r${r}`, c0: c, c1: c, r0: r, r1: r };
      return {
        parteId: idDaParteVao(preench.vaoId),
        frente: null,
        area,
        retangulo: preench.ret,
        preenchimento: preench.dados,
        vaoId: preench.vaoId,
      };
    }
  }
  const area = frente !== null ? frente.area : { id: `area-c${c}-r${r}`, c0: c, c1: c, r0: r, r1: r };
  const retangulo = fachadaInterno.retanguloDaAreaMm(area, g);
  if (retangulo === null) return null;
  return { parteId: frente !== null ? frente.id : area.id, frente, area, retangulo };
}

/** Apaga a parte (a frente some; o corte e o interior continuam). */
export function apagarParteFachada(cx: Caixaria, frenteId: string): string | null {
  return removerFrente(cx, frenteId);
}

/** DIVIDIR a parte `frenteId` por um corte em `posMm`. */
export function dividirParteFachada(cx: Caixaria, frenteId: string, eixo: EixoLinha, posMm: number, medidas: MedidasFrentes): ResultadoFachada {
  const m = fachadaInterno.medidasDe(medidas);
  const original = cx.frentes?.frentes.find((f) => f.id === frenteId);
  if (original === undefined) return fachadaInterno.falha('frente não existe');
  const trabalho = fachadaInterno.copiaDoRegistro(cx);
  const g0 = fachadaInterno.gradeMm(trabalho, m);
  const linhas0 = eixo === 'x' ? g0.xs : g0.zs;
  const bIni = resolverBordaNaGrade(linhas0, m.esp, posMm, 'ini');
  const bFim = resolverBordaNaGrade(linhas0, m.esp, posMm, 'fim');
  if (bIni.indice === null && bFim.indice === null) {
    const r = fachadaInterno.inserirCorte(trabalho, eixo, bIni.valorMm, m);
    if (r.erro !== null) return r;
  }
  const g = fachadaInterno.gradeMm(trabalho, m);
  const linhas = eixo === 'x' ? g.xs : g.zs;
  const fim = resolverBordaNaGrade(linhas, m.esp, posMm, 'fim').indice;
  const ini = resolverBordaNaGrade(linhas, m.esp, posMm, 'ini').indice;
  const reg = trabalho.frentes!;
  const f = reg.frentes.find((x) => x.id === frenteId)!;
  const a = f.area;
  const [a0, a1] = eixo === 'x' ? [a.c0, a.c1] : [a.r0, a.r1];
  if (fim === null || ini === null || fim - 1 < a0 || ini > a1) return fachadaInterno.falha('o corte não passa por dentro desta parte');
  const esquerda: AreaFrente = eixo === 'x' ? { ...a, c1: fim - 1 } : { ...a, r1: fim - 1 };
  const direita: AreaFrente = eixo === 'x' ? { ...a, c0: ini } : { ...a, r0: ini };
  const idNovo = fachadaInterno.idLivre(reg.frentes.map((x) => x.id), original.tipo === 'gavetas' ? 'gavetas' : original.tipo === 'porta' ? 'porta' : 'parte');
  f.area = { ...esquerda };
  reg.frentes.push({ ...clonarSeguro(f), id: idNovo, area: { ...direita, id: idNovo } });
  const erro = validarAreas(reg.frentes.map((x) => x.area), g.xs.length - 1, g.zs.length - 1);
  if (erro !== null) return fachadaInterno.falha(erro);
  for (const x of [f, reg.frentes[reg.frentes.length - 1]!]) {
    const e = fachadaInterno.erroDeLargura(trabalho, x, m);
    if (e !== null) return fachadaInterno.falha(e);
  }
  cx.frentes = trabalho.frentes;
  return { erro: null, id: idNovo };
}

/** MESCLAR duas partes vizinhas numa só (a primeira dá os ajustes). */
export function mesclarPartesFachada(cx: Caixaria, idA: string, idB: string, medidas: MedidasFrentes): ResultadoFachada {
  const m = fachadaInterno.medidasDe(medidas);
  const a = cx.frentes?.frentes.find((f) => f.id === idA);
  const b = cx.frentes?.frentes.find((f) => f.id === idB);
  if (a === undefined || b === undefined || idA === idB) return fachadaInterno.falha('frente não existe');
  const c0 = Math.min(a.area.c0, b.area.c0);
  const c1 = Math.max(a.area.c1, b.area.c1);
  const r0 = Math.min(a.area.r0, b.area.r0);
  const r1 = Math.max(a.area.r1, b.area.r1);
  const tamanho = (x: AreaFrente): number => (x.c1 - x.c0 + 1) * (x.r1 - x.r0 + 1);
  if ((c1 - c0 + 1) * (r1 - r0 + 1) !== tamanho(a.area) + tamanho(b.area)) return fachadaInterno.falha('as partes não formam um retângulo');
  const trabalho = fachadaInterno.copiaDoRegistro(cx);
  const reg = trabalho.frentes!;
  reg.frentes = reg.frentes.filter((f) => f.id !== idB);
  const f = reg.frentes.find((x) => x.id === idA)!;
  f.area = { ...f.area, c0, c1, r0, r1 };
  const g = fachadaInterno.gradeMm(trabalho, m);
  const erro = validarAreas(reg.frentes.map((x) => x.area), g.xs.length - 1, g.zs.length - 1);
  if (erro !== null) return fachadaInterno.falha(erro);
  cx.frentes = trabalho.frentes;
  return { erro: null, id: idA };
}

function vaosComPorta(vao: Vao, saida: Vao[]): void {
  if (vao.preenchimento?.tipo === 'porta') saida.push(vao);
  for (const f of vao.filhos ?? []) vaosComPorta(f, saida);
}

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

/** MIGRAÇÃO: passa as portas por espaço (giro ou correr) para partes da fachada. */
export function migrarPortasDosEspacos(cx: Caixaria, medidas: MedidasFrentes): { migradas: number; ignoradas: number } {
  const m = fachadaInterno.medidasDe(medidas);
  const trabalho = fachadaInterno.copiaDoRegistro(cx);
  const raiz = clonarSeguro(cx.raiz);
  const vistos: Vao[] = [];
  vaosComPorta(raiz, vistos);
  const folhas = folhasDaCaixaria({ ...cx, raiz }, m.L, m.A, m.esp);
  let migradas = 0;
  let ignoradas = 0;
  for (const vao of vistos) {
    const p = vao.preenchimento;
    if (p === undefined || p.tipo !== 'porta') continue;
    if (p.estilo === 'basculante') { ignoradas++; continue; }
    const ids: string[] = [];
    idsDasFolhas(vao, ids);
    const partes = folhas.filter((f) => ids.includes(f.id));
    if (partes.length === 0) { ignoradas++; continue; }
    const ret: RetanguloMm = {
      x0: Math.min(...partes.map((f) => f.x0)),
      x1: Math.max(...partes.map((f) => f.x1)),
      z0: Math.min(...partes.map((f) => f.z0)),
      z1: Math.max(...partes.map((f) => f.z1)),
    };
    const g = fachadaInterno.gradeMm(trabalho, m);
    const area = areaDoRetanguloExato(g, ret);
    if (area === null) { ignoradas++; continue; }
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
    else { opcoes.folhas = 1; opcoes.abre = p.dobradicaLado ?? 'esquerda'; }
    const id = fachadaInterno.idLivre(trabalho.frentes!.frentes.map((f) => f.id), 'porta');
    const frente: FrenteModulo = { ...camposDaPortaLocal(opcoes), id, area: { ...area, id } };
    if (fachadaInterno.liberarArea(trabalho, area) !== null) { ignoradas++; continue; }
    if (definirFrente(trabalho, frente, g.xs.length - 1, g.zs.length - 1) !== null) { ignoradas++; continue; }
    vao.preenchimento = { tipo: 'nenhum' };
    migradas++;
  }
  if (migradas > 0) { cx.frentes = trabalho.frentes; cx.raiz = raiz; }
  return { migradas, ignoradas };
}

export function areaDoRetanguloExato(g: GradeMm, r: RetanguloMm): AreaFrente | null {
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

/** Espaços com gaveta completa (por espaço) que ficam atrás de uma porta da fachada. */
export function gavetasAtrasDePortas(cx: Caixaria, medidas: MedidasFrentes): string[] {
  const portas = (cx.frentes?.frentes ?? []).filter((f) => f.tipo === 'porta');
  if (portas.length === 0) return [];
  const m = fachadaInterno.medidasDe(medidas);
  const g = fachadaInterno.gradeMm(cx, m);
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
