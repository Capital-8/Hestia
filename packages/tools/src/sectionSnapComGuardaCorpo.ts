import { comprimentoDaLinhaDeCorte, emSegmentosDoCorte, ESTILO_CORTE_MASSA, linhasCorteDaMassa, planoDaSecao, recortarPolilinhaX, servicoGuardaCorpo, ServicoGuardaCorpo, type LinhaCorteMassaProjeto, type LinhaVistaGC, type SectionResult } from '@hestia/engine';
import type { Project } from '@hestia/model';
import { buildSnapIndexFromLines, mergeSectionSnapIndex, sectionSnapIndex, type SectionSnapIndex, type SectionSnapLine } from './sectionSnapIndex.ts';

/**
 * Índice de captura da vista de corte/elevação COM o guarda-corpo.
 *
 * O guarda-corpo não está no `SectionResult` (o motor de seção roda no worker, o guarda-corpo é desenhado pelo kernel Rust no
 * processo principal, na camada própria). Aqui as MESMAS linhas que a vista desenha (`servicoGuardaCorpo().corte`, o mesmo
 * resultado memorizado pelo serviço) viram pontos, arestas e trilhas, no mesmo formato do resto do índice. Como é o mesmo
 * resultado, peça cortada e peça vista ao fundo (elevação) entram igual, e o que é oculto na vista sai pelo `hostId`.
 *
 * Cache: o índice do guarda-corpo é feito uma vez por resultado do kernel (o serviço devolve o MESMO objeto enquanto os
 * guarda-corpos e o plano não mudam), e a união com o índice da seção uma vez por par (seção, guarda-corpo). Mover o mouse não
 * reconstrói nada; editar uma parede reconstrói só o da seção.
 */

type CorteGC = { linhas: LinhaVistaGC[]; poligonos: number[] };

/** `temGuardaCorpo` varre todos os elementos: memorizado por projeto (objeto imutável), pois a consulta roda a cada movimento do mouse. */
const temPorProjeto = new WeakMap<Project, boolean>();
function temGuardaCorpo(p: Project): boolean {
  let v = temPorProjeto.get(p);
  if (v === undefined) {
    v = ServicoGuardaCorpo.temGuardaCorpo(p);
    temPorProjeto.set(p, v);
  }
  return v;
}

/**
 * O recorte percorre todas as linhas e a consulta roda a cada movimento do mouse: o resultado é guardado pela identidade do resultado do
 * kernel. Devolver o MESMO objeto também mantém a união dos índices em cache quando alguma linha é recortada.
 */
const recortes = new WeakMap<CorteGC, { comprimento: number; r: CorteGC }>();
function recortarCorte(corte: CorteGC, comprimento: number): CorteGC {
  const guardado = recortes.get(corte);
  if (guardado && guardado.comprimento === comprimento) return guardado.r;
  const r = recortarAoLance(corte, comprimento);
  recortes.set(corte, { comprimento, r });
  return r;
}

/** Trecho de um corte segmentado levado ao eixo `s` da vista, também guardado pela identidade. */
const deslocados = new WeakMap<CorteGC, { offset: number; r: CorteGC }>();
function deslocarCorte(c: CorteGC, offset: number): CorteGC {
  const guardado = deslocados.get(c);
  if (guardado && guardado.offset === offset) return guardado.r;
  const r = { linhas: c.linhas.map((l) => ({ ...l, pontos: l.pontos.map((q) => ({ x: q.x + offset, y: q.y })) })), poligonos: c.poligonos };
  deslocados.set(c, { offset, r });
  return r;
}

/** Junção dos trechos de um corte segmentado, refeita só quando algum trecho (ou o comprimento) muda. */
const juncoes = new WeakMap<CorteGC, { trechos: readonly CorteGC[]; comprimento: number; r: CorteGC }>();

/** Recorta as linhas ao comprimento do lance; sem nada a recortar devolve o próprio `corte`. */
function recortarAoLance(corte: CorteGC, comprimento: number): CorteGC {
  let mudou = false;
  const linhas: LinhaVistaGC[] = [];
  for (const l of corte.linhas) {
    const pedacos = recortarPolilinhaX(l.pontos, l.papel !== 255, 0, comprimento);
    if (pedacos.length === 1 && pedacos[0]!.pts.length === l.pontos.length && pedacos[0]!.closed === (l.papel !== 255)) linhas.push(l);
    else { mudou = true; for (const pedaco of pedacos) linhas.push({ ...l, pontos: pedaco.pts }); }
  }
  return mudou ? { linhas, poligonos: corte.poligonos } : corte;
}

export function corteGuardaCorpoDaSecao(project: Project, section: SectionResult): CorteGC | null {
  if (!temGuardaCorpo(project)) return null;
  const plano = planoDaSecao(section);
  if (!plano) return null;
  const comprimento = comprimentoDaLinhaDeCorte(plano);
  if (!plano.vertices || plano.vertices.length === 0) {
    const r = servicoGuardaCorpo().corte(project, null, plano.a.x, plano.a.y, plano.b.x - plano.a.x, plano.b.y - plano.a.y, plano.depth);
    return r ? recortarCorte(r, comprimento) : null;
  }
  const itens = emSegmentosDoCorte(
    plano,
    (seg) => {
      const c = servicoGuardaCorpo().corte(project, null, seg.a.x, seg.a.y, seg.b.x - seg.a.x, seg.b.y - seg.a.y, seg.depth);
      return c ? [c] : null;
    },
    deslocarCorte,
    (c, length) => {
      const cc = recortarCorte(c, length);
      return cc.linhas.length > 0 ? [cc] : [];
    },
  );
  if (!itens) return null;
  const chave = itens[0];
  if (!chave) return { linhas: [], poligonos: [] };
  const guardado = juncoes.get(chave);
  if (guardado && guardado.comprimento === comprimento && guardado.trechos.length === itens.length && guardado.trechos.every((c, i) => c === itens[i])) return guardado.r;
  const linhas: LinhaVistaGC[] = [];
  const poligonos: number[] = [];
  for (const it of itens) {
    linhas.push(...it.linhas);
    poligonos.push(...it.poligonos);
  }
  const r = recortarAoLance({ linhas, poligonos }, comprimento);
  juncoes.set(chave, { trechos: itens, comprimento, r });
  return r;
}

/** Contornos de peça (papel 0 a 7) são fechados; o eixo (255) é polilinha aberta. */
export function linhasDeCaptura(linhas: readonly LinhaVistaGC[]): SectionSnapLine[] {
  return linhas.filter((l) => l.pontos.length >= 2).map((l) => ({ hostId: l.guardaId, closed: l.papel !== 255, pts: l.pontos }));
}

const doKernel = new WeakMap<CorteGC, SectionSnapIndex>();
const uniao = new WeakMap<SectionSnapIndex, { gc: CorteGC; indice: SectionSnapIndex }>();

/** Índice do guarda-corpo de um resultado do kernel (cacheado pela identidade do resultado). */
export function indiceDoGuardaCorpo(corte: CorteGC): SectionSnapIndex {
  let idx = doKernel.get(corte);
  if (!idx) {
    idx = buildSnapIndexFromLines(linhasDeCaptura(corte.linhas));
    doKernel.set(corte, idx);
  }
  return idx;
}

const doKernelMassa = new WeakMap<readonly LinhaCorteMassaProjeto[], SectionSnapIndex>();
const uniaoMassa = new WeakMap<SectionSnapIndex, { massa: readonly LinhaCorteMassaProjeto[]; indice: SectionSnapIndex }>();

/**
 * Linhas de captura da massa no corte (E9-2b): as MESMAS linhas que a vista desenha (consulta 143 do kernel, em `(s, z)`). Cortado e projetado
 * são contornos fechados (o kernel repete o primeiro ponto no fim; aqui sai o ponto repetido, senão haveria vértice e aresta em dobro); a feição
 * (estilo 3) é polilinha aberta. Vértices e meios de aresta dessas linhas são os pontos de captura.
 */
export function linhasDeCapturaDaMassa(linhas: readonly LinhaCorteMassaProjeto[]): SectionSnapLine[] {
  const out: SectionSnapLine[] = [];
  for (const l of linhas) {
    if (l.pontos.length < 2) continue;
    const fechada = l.estilo !== ESTILO_CORTE_MASSA.feicao;
    const pts = l.pontos.map((q) => ({ x: q.s, y: q.z }));
    const ultimo = pts[pts.length - 1]!;
    if (fechada && pts.length > 2 && Math.abs(ultimo.x - pts[0]!.x) < 1e-9 && Math.abs(ultimo.y - pts[0]!.y) < 1e-9) pts.pop();
    out.push({ hostId: l.massaId, closed: fechada, pts });
  }
  return out;
}

/** Índice de captura das massas de um resultado do kernel (cacheado pela identidade do resultado). */
export function indiceDaMassa(linhas: readonly LinhaCorteMassaProjeto[]): SectionSnapIndex {
  let idx = doKernelMassa.get(linhas);
  if (!idx) {
    idx = buildSnapIndexFromLines(linhasDeCapturaDaMassa(linhas));
    doKernelMassa.set(linhas, idx);
  }
  return idx;
}

/** Soma ao índice `base` o das massas da vista, uma vez por par (índice, resultado). Sem massa ou sem kernel devolve o próprio `base`. */
function comMassa(base: SectionSnapIndex, section: SectionResult, project: Project): SectionSnapIndex {
  const linhas = linhasCorteDaMassa(project, section);
  if (!linhas || linhas.length === 0) return base;
  const guardado = uniaoMassa.get(base);
  if (guardado && guardado.massa === linhas) return guardado.indice;
  const indice = mergeSectionSnapIndex(base, indiceDaMassa(linhas));
  uniaoMassa.set(base, { massa: linhas, indice });
  return indice;
}

/** Índice da vista com o guarda-corpo e a massa do projeto. Sem eles (ou kernel fora) devolve o próprio índice da seção. */
export function sectionSnapIndexDoProjeto(section: SectionResult, project: Project | undefined): SectionSnapIndex {
  const base = sectionSnapIndex(section);
  if (!project) return base;
  const corte = corteGuardaCorpoDaSecao(project, section);
  let atual = base;
  if (corte && corte.linhas.length > 0) {
    const guardado = uniao.get(base);
    if (guardado && guardado.gc === corte) atual = guardado.indice;
    else {
      atual = mergeSectionSnapIndex(base, indiceDoGuardaCorpo(corte));
      uniao.set(base, { gc: corte, indice: atual });
    }
  }
  return comMassa(atual, section, project);
}
