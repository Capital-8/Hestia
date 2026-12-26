import * as E from '../../engine/src/index.ts';
import { isComponent, levelElevation, type Component, type Id, type Project } from '../../model/src/index.ts';

/*
 * Conferência da instalação elétrica de um projeto gravado, peça a peça e pelo VOLUME (eixo e raio):
 * lugar (laje, parede, piso; nunca no ar, em vão, pilar ou viga), ligação (tudo chega ao quadro, sem ponta solta), conteúdo
 * (ocupação, raio de curvatura) e peça contra peça. Só lê; devolve cada falha com o id e o motivo.
 */

export type MotivoDeFalha =
  | 'no_ar' | 'em_vao' | 'em_revestimento' | 'fora_da_face' | 'em_pilar' | 'em_viga' | 'viga_na_altura_da_laje'
  | 'sem_caminho' | 'ponta_solta' | 'pontas_afastadas' | 'sem_fio' | 'trecho_repetido'
  | 'ocupacao' | 'curvatura' | 'bitola'
  | 'atravessa_peca';

export interface Falha {
  id: Id;
  motivo: MotivoDeFalha;
  /** Outra peça envolvida, ou o ponto (x, y, z absoluto) onde a falha começa. */
  com?: Id;
  em?: [number, number, number];
}

type V3 = [number, number, number];
export interface PecaEletrica { id: Id; nivel: Id; a: V3; b: V3; raio: number; vizinhos: Id[] }

const CONDUTO = /^fam_(eletrica_(tubo|curva|luva)|eletroduto)/;
const PASSO_M = 0.02;
/** Folga (m) para o arredondamento das faces. */
const FOLGA_M = 0.0015;
/** Junto da ligação com um ponto, o tubo está dentro do corpo dele (ou da caixa embutida dele). */
const NA_LIGACAO_M = 0.06;

export const ehConduto = (e: unknown): e is Component => isComponent(e as never) && CONDUTO.test((e as Component).familyId);

function portas(p: Project, c: Component): { xyz: V3; raio: number; id: string }[] {
  const base = levelElevation(p, c.levelId);
  return (E.resolverComponente(p, c).ligacoes ?? []).filter((l) => l.dominio === 'eletroduto').map((l) => {
    const m = E.ligacaoNoMundo(l, c).posicaoMundo;
    return { id: l.id, xyz: [m[0]!, m[1]!, m[2]! + base], raio: l.diametro / 2 };
  });
}

export function pecasDeConduto(p: Project): PecaEletrica[] {
  return Object.values(p.elements).filter(ehConduto).flatMap((c) => {
    const [a, b] = portas(p, c);
    return a && b ? [{ id: c.id, nivel: c.levelId, a: a.xyz, b: b.xyz, raio: a.raio, vizinhos: Object.values(c.ligacoes ?? {}).map((l) => l.componenteId) }] : [];
  });
}

interface Prisma { id: Id; dentro: (q: V3) => boolean }

/** Pilares e vigas (do próprio projeto ou do estrutural dado como referência). */
function estrutura(p: Project): { pilares: Prisma[]; vigas: Prisma[] } {
  const pilares: Prisma[] = [];
  const vigas: Prisma[] = [];
  for (const e of Object.values(p.elements)) {
    if (e.kind === 'column') {
      const t = p.columnTypes?.[e.typeId] as { width?: number; depth?: number } | undefined;
      const [w, d] = [t?.width ?? 0.3, t?.depth ?? 0.3];
      const z0 = levelElevation(p, e.levelId) + (e.baseOffset ?? 0);
      const z1 = e.topLevelId ? levelElevation(p, e.topLevelId) + (e.topOffset ?? 0) : z0 + (e.height ?? 2.8);
      const [c, s] = [Math.cos(e.rotation ?? 0), Math.sin(e.rotation ?? 0)];
      pilares.push({ id: e.id, dentro: (q) => q[2] > z0 && q[2] < z1 && Math.abs((q[0] - e.at.x) * c + (q[1] - e.at.y) * s) < w / 2 && Math.abs(-(q[0] - e.at.x) * s + (q[1] - e.at.y) * c) < d / 2 });
    } else if (e.kind === 'beam') {
      const t = p.beamTypes?.[e.typeId] as { width?: number; depth?: number } | undefined;
      const [w, h] = [t?.width ?? 0.2, t?.depth ?? 0.4];
      const topo = levelElevation(p, e.levelId) + (e.zOffset ?? 0);
      const l = Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y) || 1;
      const [ux, uy] = [(e.b.x - e.a.x) / l, (e.b.y - e.a.y) / l];
      vigas.push({ id: e.id, dentro: (q) => {
        const t2 = (q[0] - e.a.x) * ux + (q[1] - e.a.y) * uy;
        return q[2] > topo - h && q[2] < topo && t2 > 0 && t2 < l && Math.abs(-(q[0] - e.a.x) * uy + (q[1] - e.a.y) * ux) < w / 2;
      } });
    }
  }
  return { pilares, vigas };
}

/** Onde está um ponto da superfície do tubo: `null` = dentro de laje (estrutura), parede ou piso. */
export function lugarDoPonto(p: Project, q: V3): Extract<MotivoDeFalha, 'no_ar' | 'em_vao' | 'em_revestimento'> | null {
  const lajes = E.lajesEstruturais(p);
  const sobre = lajes.filter((f) => E.pontoNaLaje(f.slab, { x: q[0], y: q[1] }));
  if (sobre.some((f) => q[2] >= f.estruturaFundo - FOLGA_M && q[2] <= f.estruturaTopo + FOLGA_M)) return null;
  let vao = false;
  for (const w of E.paredesComVaos(p)) {
    const { t, s } = w.m.proj({ x: q[0], y: q[1] });
    if (t < -0.075 || t > w.m.comprimento + 0.075 || Math.abs(s) > w.m.meia + FOLGA_M) continue;
    if (q[2] < w.z0 - 0.3 || q[2] > w.z1 + 0.4) continue;
    if (w.vaos.some((v) => Math.abs(t - v.s) < v.meia - FOLGA_M && q[2] > v.z0 + FOLGA_M && q[2] < v.z1 - FOLGA_M)) vao = true;
    else return null;
  }
  if (vao) return 'em_vao';
  // Sob o piso do pavimento mais baixo (contrapiso e terreno).
  if (q[2] <= Math.min(...p.levels.map((l) => l.elevation)) + FOLGA_M) return null;
  return sobre.some((f) => q[2] > f.fundo && q[2] < f.topo) ? 'em_revestimento' : 'no_ar';
}

/** Eixo e quatro pontos da superfície em cada passo do trecho. */
function* amostras(x: PecaEletrica): Generator<{ eixo: V3; aro: V3[] }> {
  const d: V3 = [x.b[0] - x.a[0], x.b[1] - x.a[1], x.b[2] - x.a[2]];
  const l = Math.hypot(...d);
  const u = d.map((v) => v / (l || 1)) as V3;
  const lado: V3 = Math.hypot(u[0], u[1]) > 1e-6 ? [-u[1] / Math.hypot(u[0], u[1]), u[0] / Math.hypot(u[0], u[1]), 0] : [1, 0, 0];
  const cima: V3 = [u[1] * lado[2] - u[2] * lado[1], u[2] * lado[0] - u[0] * lado[2], u[0] * lado[1] - u[1] * lado[0]];
  const n = Math.max(1, Math.ceil(l / PASSO_M));
  for (let i = 0; i <= n; i++) {
    const eixo = x.a.map((v, k) => v + d[k]! * (i / n)) as V3;
    const aro = [lado, cima].flatMap((e) => [1, -1].map((s) => eixo.map((v, k) => v + e[k]! * s * x.raio) as V3));
    yield { eixo, aro };
  }
}

function conferirLugar(p: Project, ref: Project, pecas: readonly PecaEletrica[]): Falha[] {
  const { pilares, vigas } = estrutura(ref);
  const lajes = E.lajesEstruturais(p);
  const falhas: Falha[] = [];
  for (const x of pecas) {
    const pontos = x.vizinhos.flatMap((id) => {
      const c = p.elements[id];
      return isComponent(c) && !ehConduto(c) ? portas(p, c).map((q) => q.xyz) : [];
    });
    const achadas = new Map<MotivoDeFalha, Falha>();
    const anotar = (motivo: MotivoDeFalha, em: V3, com?: Id): void => {
      if (!achadas.has(motivo)) achadas.set(motivo, { id: x.id, motivo, em: em.map((v) => +v.toFixed(3)) as V3, ...(com ? { com } : {}) });
    };
    for (const { eixo, aro } of amostras(x)) {
      if (pontos.some((q) => Math.hypot(q[0] - eixo[0], q[1] - eixo[1], q[2] - eixo[2]) < NA_LIGACAO_M)) continue;
      const centro = lugarDoPonto(p, eixo);
      if (centro) anotar(centro, eixo);
      else if (aro.some((q) => lugarDoPonto(p, q) !== null)) anotar('fora_da_face', eixo);
      for (const c of pilares) if (c.dentro(eixo)) anotar('em_pilar', eixo, c.id);
      for (const v of vigas) {
        if (!v.dentro(eixo)) continue;
        const naLaje = lajes.some((f) => eixo[2] >= f.estruturaFundo - FOLGA_M && eixo[2] <= f.estruturaTopo + FOLGA_M && E.pontoNaLaje(f.slab, { x: eixo[0], y: eixo[1] }));
        anotar(naLaje ? 'viga_na_altura_da_laje' : 'em_viga', eixo, v.id);
      }
    }
    falhas.push(...achadas.values());
  }
  // As caixas, pelo corpo que as entradas delas abraçam.
  for (const c of Object.values(p.elements)) {
    if (!isComponent(c) || !/^fam_caixa_/.test(c.familyId)) continue;
    const q = portas(p, c).map((x) => x.xyz);
    if (q.length === 0) continue;
    const meio = [0, 1, 2].map((k) => (Math.min(...q.map((v) => v[k]!)) + Math.max(...q.map((v) => v[k]!))) / 2) as V3;
    const motivo = lugarDoPonto(p, meio);
    if (motivo) falhas.push({ id: c.id, motivo, em: meio });
  }
  return falhas;
}

/** Menor distância entre dois segmentos. */
export function distanciaEntreSegmentos(a: V3, b: V3, c: V3, d: V3): number {
  const sub = (u: V3, v: V3): V3 => [u[0] - v[0], u[1] - v[1], u[2] - v[2]];
  const dot = (u: V3, v: V3): number => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const [u, v, w] = [sub(b, a), sub(d, c), sub(a, c)];
  const [A, B, C, D, E2] = [dot(u, u), dot(u, v), dot(v, v), dot(u, w), dot(v, w)];
  const lim = (x: number): number => Math.max(0, Math.min(1, x));
  const den = A * C - B * B;
  let s = den > 1e-12 ? lim((B * E2 - C * D) / den) : 0;
  const t = C > 1e-12 ? lim((B * s + E2) / C) : 0;
  s = A > 1e-12 ? lim((B * t - D) / A) : 0;
  return Math.hypot(...([0, 1, 2].map((k) => w[k]! + u[k]! * s - v[k]! * t) as V3));
}

/** Trechos de uma ponta a outra (entre peças que não são conduto), com as peças de cada um. */
export function percursos(p: Project): { pecas: Id[]; pontas: Id[] }[] {
  const vistos = new Set<Id>();
  const out: { pecas: Id[]; pontas: Id[] }[] = [];
  for (const e of Object.values(p.elements)) {
    if (!ehConduto(e) || vistos.has(e.id)) continue;
    const pecas = [e.id];
    const pontas: Id[] = [];
    vistos.add(e.id);
    for (let i = 0; i < pecas.length; i++) {
      for (const l of Object.values((p.elements[pecas[i]!] as Component).ligacoes ?? {})) {
        if (!ehConduto(p.elements[l.componenteId])) pontas.push(l.componenteId);
        else if (!vistos.has(l.componenteId)) { vistos.add(l.componenteId); pecas.push(l.componenteId); }
      }
    }
    out.push({ pecas, pontas: pontas.sort() });
  }
  return out;
}

/** Peças de percursos diferentes que ocupam o mesmo lugar (fora da entrada de uma caixa comum). */
function conferirCruzamentos(p: Project, pecas: readonly PecaEletrica[]): Falha[] {
  const percurso = new Map<Id, number>();
  const pontas: Id[][] = [];
  percursos(p).forEach((x, i) => { x.pecas.forEach((id) => percurso.set(id, i)); pontas.push(x.pontas); });
  const comuns = new Map<string, V3[]>();
  const juntoDe = (i: number, j: number): V3[] => {
    const chave = `${i} ${j}`;
    let out = comuns.get(chave);
    if (!out) {
      out = pontas[i]!.filter((id) => pontas[j]!.includes(id)).flatMap((id) => {
        const c = p.elements[id];
        return isComponent(c) ? portas(p, c).map((q) => q.xyz) : [];
      });
      comuns.set(chave, out);
    }
    return out;
  };
  const falhas: Falha[] = [];
  const caixas = pecas.map((x) => [0, 1, 2].map((k) => [Math.min(x.a[k]!, x.b[k]!) - x.raio, Math.max(x.a[k]!, x.b[k]!) + x.raio]));
  for (let i = 0; i < pecas.length; i++) {
    for (let j = i + 1; j < pecas.length; j++) {
      const [x, y] = [pecas[i]!, pecas[j]!];
      const [pi, pj] = [percurso.get(x.id)!, percurso.get(y.id)!];
      if (pi === pj || caixas[i]!.some(([min, max], k) => min! > caixas[j]![k]![1]! || max! < caixas[j]![k]![0]!)) continue;
      if (distanciaEntreSegmentos(x.a, x.b, y.a, y.b) >= x.raio + y.raio - 0.002) continue;
      const portasComuns = juntoDe(pi, pj);
      if (portasComuns.some((q) => distanciaEntreSegmentos(q, q, x.a, x.b) < 0.12 && distanciaEntreSegmentos(q, q, y.a, y.b) < 0.12)) continue;
      falhas.push({ id: x.id, motivo: 'atravessa_peca', com: y.id, em: x.a });
    }
  }
  return falhas;
}

function conferirLigacao(p: Project, pecas: readonly PecaEletrica[]): Falha[] {
  const falhas: Falha[] = [];
  const fiacao = E.fiacaoDoProjeto(p);
  for (const s of fiacao.semCaminho) falhas.push({ id: s.componenteId, motivo: 'sem_caminho' });
  for (const x of pecas) {
    const c = p.elements[x.id] as Component;
    const minhas = portas(p, c);
    for (const porta of minhas) {
      const l = c.ligacoes?.[porta.id];
      const outro = l ? p.elements[l.componenteId] : undefined;
      if (!l || !isComponent(outro)) { falhas.push({ id: x.id, motivo: 'ponta_solta', em: porta.xyz }); continue; }
      const la = portas(p, outro).find((q) => q.id === l.ligacaoId);
      if (la && Math.hypot(la.xyz[0] - porta.xyz[0], la.xyz[1] - porta.xyz[1], la.xyz[2] - porta.xyz[2]) > 0.005) {
        falhas.push({ id: x.id, motivo: 'pontas_afastadas', com: outro.id, em: porta.xyz });
      }
    }
  }
  for (const d of E.diagnosticarRede(p)) {
    if (d.codigo === 'conexao_afastada') falhas.push({ id: d.elementId, motivo: 'pontas_afastadas' });
    if (d.codigo === 'curvatura_fechada') falhas.push({ id: d.elementId, motivo: 'curvatura' });
    if ((d.codigo === 'incompativel' || d.codigo === 'dn_incoerente') && ehConduto(p.elements[d.elementId])) falhas.push({ id: d.elementId, motivo: 'bitola' });
  }
  const feitos = new Set<string>();
  for (const { pecas: ids, pontas } of percursos(p)) {
    if (ids.every((id) => !fiacao.trechos[id]?.condutores.length)) falhas.push({ id: ids[0]!, motivo: 'sem_fio' });
    const chave = pontas.join(' ');
    if (feitos.has(chave)) falhas.push({ id: ids[0]!, motivo: 'trecho_repetido' });
    feitos.add(chave);
  }
  for (const a of E.avisosDeOcupacao(p)) falhas.push({ id: a.elementId, motivo: 'ocupacao' });
  return falhas;
}

/** Todas as falhas do projeto. `estrutural` é o modelo de onde vêm pilares e vigas, quando não estão no próprio. */
export function conferirEletrica(p: Project, estrutural: Project = p): Falha[] {
  const pecas = pecasDeConduto(p);
  return [...conferirLugar(p, estrutural, pecas), ...conferirLigacao(p, pecas), ...conferirCruzamentos(p, pecas)];
}

/** Os fios de cada percurso (circuito, papel, seção), por par de pontas: a troca de eletroduto não pode mudá-los. */
export function fiosPorPercurso(p: Project): Map<string, string[]> {
  const fiacao = E.fiacaoDoProjeto(p);
  const out = new Map<string, string[]>();
  for (const { pecas, pontas } of percursos(p)) {
    const fios = pecas.map((id) => (fiacao.trechos[id]?.condutores ?? []).map((c) => `${c.circuitoId} ${c.papel} ${c.secaoMm2}`).sort());
    const maior = fios.sort((a, b) => b.length - a.length)[0] ?? [];
    const chave = pontas.join(' ');
    out.set(chave, [...(out.get(chave) ?? []), ...maior].sort());
  }
  return out;
}
