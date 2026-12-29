import { isComponent, isWall, levelElevation, notaDe, type Id, type Project } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import { resolverComponente } from '../componentes/instancia.ts';
import { ligacaoNoMundo } from '../componentes/ligacoesEncaixe.ts';
import { ALTURA_MINIMA_DO_TETO_M, conferirDentroDaConstrucao, lajeAcima, lajesEstruturais, paredesComVaos, pontoNaLaje, type LajeAcima } from './lajeSobre.ts';
import { dentroDoCorpo, modeloDaParede, type V3 } from './rotaPorTuboBase.ts';
import { ajustarAoRaio } from './raioNaLaje.ts';
import { afastarParalelos, desviarNaLaje, type Obstaculo } from './desvioNaLaje.ts';
import type { PontoDeEletroduto } from './eletrodutoEmbutido.ts';

/*
 * Rota do eletroduto FLEXÍVEL pela laje de concreto: sai da porta, entra na laje (subindo por dentro da parede quando a porta está
 * numa), corre dentro da faixa estrutural contornando furos e bordas, cruza os outros eletrodutos com um desvio de cota e desce ao
 * destino. Pontas em lajes de alturas diferentes passam de uma à outra por dentro de uma parede que alcance as duas. Sem laje sobre
 * nenhuma das pontas devolve `null` (quem chama usa a rota de sempre). Pontos no sistema local do pavimento (z sem a cota do nível).
 */

/** Cobrimento mínimo (m) entre o eletroduto e as faces da estrutura. */
const COBRIMENTO_M = 0.012;
/** Afastamento (m) do eixo às bordas e furos da laje. */
const MARGEM_BORDA_M = 0.07;
const DESCONTO_LAJE_PADRAO_MM = 100;

/** Cota (absoluta) do eixo na laje: topo menos o desconto da nota, sem sair da faixa estrutural. */
export function cotaNaLaje(p: Project, laje: LajeAcima, raio: number): number {
  const nota = notaDe(p, 'eletroduto.descontoLaje');
  const alvo = laje.topo - (Number.isFinite(nota) ? nota : DESCONTO_LAJE_PADRAO_MM) / 1000;
  const [min, max] = faixaDoEixo(laje, raio);
  return Math.min(max, Math.max(min, alvo));
}

export function faixaDoEixo(laje: LajeAcima, raio: number): [number, number] {
  const min = laje.estruturaFundo + raio + COBRIMENTO_M;
  const max = laje.estruturaTopo - raio - COBRIMENTO_M;
  const meio = (laje.estruturaFundo + laje.estruturaTopo) / 2;
  return min <= max ? [min, max] : [meio, meio];
}

/** O ponto está sobre alguma laje da mesma altura de `laje`, com folga para as bordas e furos. */
function sobreAPlaca(p: Project, laje: LajeAcima, q: Vec2, margem: number): boolean {
  const mesmas = lajesEstruturais(p).filter((f) => Math.abs(f.fundo - laje.fundo) < 0.05);
  const dentro = (x: number, y: number): boolean => mesmas.some((f) => pontoNaLaje(f.slab, { x, y }));
  if (!dentro(q.x, q.y)) return false;
  if (margem <= 0) return true;
  return dentro(q.x - margem, q.y) && dentro(q.x + margem, q.y) && dentro(q.x, q.y - margem) && dentro(q.x, q.y + margem);
}

/** Sobre a placa ou a até 10 cm dela (eixo de parede na borda da laje). */
const naBeira = (p: Project, laje: LajeAcima, q: Vec2): boolean =>
  [[0, 0], [0.1, 0], [-0.1, 0], [0, 0.1], [0, -0.1]].some(([dx, dy]) => sobreAPlaca(p, laje, { x: q.x + dx!, y: q.y + dy! }, 0));

function segmentoNaPlaca(p: Project, laje: LajeAcima, a: Vec2, b: Vec2): boolean {
  const l = Math.hypot(b.x - a.x, b.y - a.y);
  const n = Math.max(1, Math.ceil(l / 0.05));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const q = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    // Junto das pontas (saída de parede na beira da laje) basta estar sobre a placa.
    const beira = Math.min(t, 1 - t) * l < 0.25;
    if (beira ? !naBeira(p, laje, q) : !sobreAPlaca(p, laje, q, MARGEM_BORDA_M)) return false;
  }
  return true;
}

/** Menor caminho em planta dentro da placa (grafo de visibilidade pelos cantos recuados); `null` sem caminho. */
export function caminhoNaPlaca(p: Project, laje: LajeAcima, a: Vec2, b: Vec2, curva = 0): Vec2[] | null {
  if (segmentoNaPlaca(p, laje, a, b)) return [a, b];
  const nos: Vec2[] = [a, b];
  // Recuo maior que o raio de curvatura: a curva no canto não passa por cima do furo.
  const d = Math.max(MARGEM_BORDA_M + 0.05, curva + 0.07);
  for (const f of lajesEstruturais(p)) {
    if (Math.abs(f.fundo - laje.fundo) >= 0.05) continue;
    for (const v of [f.slab.boundary, ...f.slab.holes].flat()) {
      for (const [dx, dy] of [[d, d], [-d, d], [d, -d], [-d, -d]] as const) {
        const q = { x: v.x + dx, y: v.y + dy };
        if (sobreAPlaca(p, laje, q, MARGEM_BORDA_M)) nos.push(q);
      }
    }
  }
  const dist = nos.map(() => Infinity);
  const pai = nos.map(() => -1);
  const feito = nos.map(() => false);
  dist[0] = 0;
  for (;;) {
    let u = -1;
    for (let i = 0; i < nos.length; i++) if (!feito[i] && dist[i]! < Infinity && (u < 0 || dist[i]! < dist[u]!)) u = i;
    if (u < 0) return null;
    if (u === 1) break;
    feito[u] = true;
    for (let v = 0; v < nos.length; v++) {
      if (feito[v]) continue;
      const nd = dist[u]! + Math.hypot(nos[v]!.x - nos[u]!.x, nos[v]!.y - nos[u]!.y) + 0.02;
      if (nd < dist[v]! && segmentoNaPlaca(p, laje, nos[u]!, nos[v]!)) {
        dist[v] = nd;
        pai[v] = u;
      }
    }
  }
  const out: Vec2[] = [];
  for (let i = 1; i >= 0; i = pai[i]!) out.push(nos[i]!);
  return out.reverse();
}

/** Eletrodutos e caixas já no projeto que ocupam a laje (cotas absolutas): a rota nova passa por cima ou por baixo deles. */
function obstaculos(p: Project, ignorar: ReadonlySet<Id>): Obstaculo[] {
  const out: Obstaculo[] = [];
  for (const c of Object.values(p.elements)) {
    if (!isComponent(c) || ignorar.has(c.id)) continue;
    const tubo = /^fam_(eletrica_tubo|eletroduto)/.test(c.familyId);
    const caixa = c.familyId === 'fam_caixa_octogonal';
    if (!tubo && !caixa) continue;
    const base = levelElevation(p, c.levelId);
    const portas = (resolverComponente(p, c).ligacoes ?? []).filter((l) => l.dominio === 'eletroduto').map((l) => ({ m: ligacaoNoMundo(l, c).posicaoMundo, r: l.diametro / 2 }));
    if (tubo && portas.length >= 2) {
      const [u, v] = portas as [(typeof portas)[number], (typeof portas)[number]];
      out.push({ a: [u.m[0]!, u.m[1]!, base + u.m[2]!], b: [v.m[0]!, v.m[1]!, base + v.m[2]!], raio: u.r });
    } else if (caixa && portas.length > 0) {
      // A caixa como um disco: centro nas entradas laterais, do tamanho dela.
      const xs = portas.map((q) => q.m[0]!);
      const ys = portas.map((q) => q.m[1]!);
      const meio: V3 = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2, base + c.z + 0.025];
      out.push({ a: meio, b: [meio[0] + 1e-3, meio[1], meio[2]], raio: 0.05, alturaMeia: 0.025 });
    }
  }
  return out;
}

interface Ponta {
  porta: V3;
  /** Pontos da porta até a entrada na laje (inclusive os dois). */
  trecho: V3[];
  laje: LajeAcima;
}

/** Saída de uma porta até a cota da laje. `rumo` aponta, em planta, para a outra ponta. */
function sair(p: Project, levelId: Id, q: PontoDeEletroduto, laje: LajeAcima, rumo: Vec2, raio: number, curva: number): Ponta {
  const elev = levelElevation(p, levelId);
  const porta: V3 = [q.xyz[0]!, q.xyz[1]!, q.xyz[2]!];
  const [dx, dy, dz] = [q.direcao?.[0] ?? 0, q.direcao?.[1] ?? 0, q.direcao?.[2] ?? 0];
  const cota = cotaNaLaje(p, laje, raio) - elev;
  const trecho: V3[] = [porta];
  const z = porta[2];
  const naLaje = z + elev >= laje.fundo - 1e-6 && z + elev <= laje.topo;
  const passo = curva + 0.01;
  if (Math.abs(dz) < 0.5) {
    // Entrada lateral: sai reto e só então muda de rumo ou de cota.
    let ultimo: V3 = [porta[0] + dx * passo, porta[1] + dy * passo, z];
    trecho.push(ultimo);
    const comp = Math.hypot(rumo.x - ultimo[0], rumo.y - ultimo[1]) || 1;
    // De costas para o destino: uma perna de lado abre o retorno em duas curvas largas.
    if ((dx * (rumo.x - ultimo[0]) + dy * (rumo.y - ultimo[1])) / comp < -0.1) {
      const lado = dx * (rumo.y - porta[1]) - dy * (rumo.x - porta[0]) >= 0 ? 1 : -1;
      ultimo = [ultimo[0] - dy * lado * passo * 2, ultimo[1] + dx * lado * passo * 2, z];
      trecho.push(ultimo);
    }
    if (!naLaje) trecho.push([ultimo[0], ultimo[1], cota]);
  } else if (dz > 0) {
    const parede = !naLaje && cota < z ? paredeEm(p, levelId, { x: porta[0], y: porta[1] }) : null;
    if (parede) {
      // Saída para cima de um aparelho acima da cota da laje: pescoço largo por dentro da parede, para o raio caber, e desce.
      const s = parede.eixo.x * (rumo.x - porta[0]) + parede.eixo.y * (rumo.y - porta[1]) >= 0 ? 1 : -1;
      const lado: V3 = [porta[0] + parede.eixo.x * s * 2 * passo, porta[1] + parede.eixo.y * s * 2 * passo, z + passo];
      trecho.push([porta[0], porta[1], z + passo], lado, [lado[0], lado[1], cota]);
    } else if (!naLaje) trecho.push([porta[0], porta[1], cota]);
  } else if (z < 0.05 && !paredesComVaos(p).some((w) => dentroDoCorpo(w.m, { x: porta[0], y: porta[1] }))) {
    // Aparelho solto no piso: desce para dentro do piso, vai até a parede livre mais próxima e sobe por dentro dela.
    const pe = paredeMaisPerto(p, { x: porta[0], y: porta[1] }, elev, 2 * passo);
    if (pe) trecho.push([porta[0], porta[1], z - passo], [pe.x, pe.y, z - passo], [pe.x, pe.y, cota]);
  } else {
    // Entrada por baixo: desce o mínimo, afasta-se ao longo da parede e sobe.
    const comp = Math.hypot(rumo.x - porta[0], rumo.y - porta[1]) || 1;
    const lat = paredeEm(p, levelId, { x: porta[0], y: porta[1] })?.eixo ?? { x: (rumo.x - porta[0]) / comp, y: (rumo.y - porta[1]) / comp };
    const s = lat.x * (rumo.x - porta[0]) + lat.y * (rumo.y - porta[1]) >= 0 ? 1 : -1;
    const baixo: V3 = [porta[0], porta[1], z - passo];
    const lado: V3 = [porta[0] + lat.x * s * passo * 2, porta[1] + lat.y * s * passo * 2, z - passo];
    trecho.push(baixo, lado, [lado[0], lado[1], cota]);
  }
  return { porta, trecho, laje };
}

/** Ponto de eixo de parede mais perto de `q`, sem porta ou janela junto do piso. */
function paredeMaisPerto(p: Project, q: Vec2, elev: number, minimo: number): Vec2 | null {
  let melhor: { ponto: Vec2; d: number } | null = null;
  for (const w of paredesComVaos(p)) {
    if (w.z0 > elev + 0.2 || w.z1 < elev + 2) continue;
    for (let t = 0.15; t < w.m.comprimento - 0.15; t += 0.2) {
      if (w.vaos.some((v) => Math.abs(t - v.s) < v.meia + 0.1 && v.z0 < elev + 0.3)) continue;
      const ponto = w.m.ponto(t, 0);
      const d = Math.hypot(ponto.x - q.x, ponto.y - q.y);
      // Perto demais não cabem as duas curvas entre descer e subir.
      if (d >= minimo && (!melhor || d < melhor.d)) melhor = { ponto, d };
    }
  }
  return melhor?.ponto ?? null;
}

function paredeEm(p: Project, levelId: Id, q: Vec2): { eixo: Vec2 } | null {
  for (const w of Object.values(p.elements)) {
    if (!isWall(w) || w.levelId !== levelId) continue;
    const m = modeloDaParede(p, w);
    if (m && dentroDoCorpo(m, q)) {
      const l = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1;
      return { eixo: { x: (w.b.x - w.a.x) / l, y: (w.b.y - w.a.y) / l } };
    }
  }
  return null;
}

/** Ponto de parede por onde passar da laje `baixa` para a `alta`: o que menos alonga o caminho entre `a` e `b`. */
function prumada(p: Project, baixa: LajeAcima, alta: LajeAcima, a: Vec2, b: Vec2, raio: number): Vec2 | null {
  const paredes = paredesComVaos(p).filter((w) => w.m.meia >= 0.05 && w.m.meia < 0.3);
  const zIni = cotaNaLaje(p, baixa, raio);
  const zFim = cotaNaLaje(p, alta, raio);
  const serve = (q: Vec2): boolean => {
    if (!naBeira(p, baixa, q) || !sobreAPlaca(p, alta, q, 0)) return false;
    for (let z = zIni; z <= zFim; z += 0.1) {
      const aqui = paredes.filter((w) => z >= w.z0 - 0.35 && z <= w.z1 + 0.05 && dentroDoCorpo(w.m, q, -0.01));
      if (aqui.length === 0) return false;
      if (aqui.some((w) => { const s = w.m.proj(q).t; return w.vaos.some((v) => z > v.z0 && z < v.z1 && Math.abs(s - v.s) < v.meia + 0.1); })) return false;
    }
    return true;
  };
  const custo = (q: Vec2): number => Math.hypot(q.x - a.x, q.y - a.y) + Math.hypot(q.x - b.x, q.y - b.y);
  const eixo = paredes.flatMap((w) => Array.from({ length: Math.max(0, Math.floor((w.m.comprimento - 0.3) / 0.25)) }, (_, i) => w.m.ponto(0.3 + 0.25 * i, 0)));
  return eixo.sort((x, y) => custo(x) - custo(y)).find(serve) ?? null;
}

/**
 * Aparelho de parede sob um pé-direito duplo, ligado a uma laje mais baixa que não passa sobre ele: sobe só até a cota dela e
 * segue por dentro da própria parede até a placa, em vez de ir à laje de cima e voltar.
 */
function porDentroDaParede(p: Project, levelId: Id, q: PontoDeEletroduto, ponta: Ponta, outra: LajeAcima, raio: number): Ponta | null {
  const elev = levelElevation(p, levelId);
  const cota = cotaNaLaje(p, outra, raio) - elev;
  const [x, y, z] = [q.xyz[0]!, q.xyz[1]!, q.xyz[2]!];
  if (ponta.laje.fundo - outra.fundo < 1 || z >= cota || naBeira(p, outra, { x, y }) || Math.abs(q.direcao?.[2] ?? 0) < 0.5) return null;
  for (const w of paredesComVaos(p)) {
    if (!dentroDoCorpo(w.m, { x, y }) || w.z0 > elev + z || w.z1 + 0.4 < elev + cota) continue;
    const { t } = w.m.proj({ x, y });
    for (let d = 0.1; d <= 3; d += 0.1) {
      for (const s of [d, -d]) {
        if (t + s < 0.1 || t + s > w.m.comprimento - 0.1) continue;
        const fim = w.m.ponto(t + s, 0);
        if (!naBeira(p, outra, fim)) continue;
        const trecho: V3[] = [[x, y, z], [x, y, cota], [fim.x, fim.y, cota]];
        const trechos = trecho.slice(1).map((b, i) => ({ a: trecho[i]!, b }));
        if (conferirDentroDaConstrucao(p, levelId, trechos, raio) === null) return { porta: trecho[0]!, trecho, laje: outra };
      }
    }
  }
  return null;
}

/** Tira pontos repetidos e colineares. */
function limpar(pts: readonly V3[]): V3[] {
  const semDup = pts.filter((q, i) => i === 0 || Math.hypot(q[0] - pts[i - 1]![0], q[1] - pts[i - 1]![1], q[2] - pts[i - 1]![2]) > 0.004);
  const out: V3[] = [];
  semDup.forEach((cur, i) => {
    const ant = out[out.length - 1];
    const prox = semDup[i + 1];
    if (ant && prox) {
      const u = [cur[0] - ant[0], cur[1] - ant[1], cur[2] - ant[2]];
      const v = [prox[0] - cur[0], prox[1] - cur[1], prox[2] - cur[2]];
      const c = (u[0]! * v[0]! + u[1]! * v[1]! + u[2]! * v[2]!) / (Math.hypot(...u) * Math.hypot(...v));
      if (c > 0.9995) return;
    }
    out.push(cur);
  });
  return out;
}

export function planejarRotaNaLaje(
  p: Project,
  levelId: Id,
  de: PontoDeEletroduto & { componentId?: Id },
  para: PontoDeEletroduto & { componentId?: Id },
  raio: number,
  curva: number,
): V3[] | null {
  const elev = levelElevation(p, levelId);
  const lajeDa = (q: PontoDeEletroduto): LajeAcima | null => {
    // Caixa de teto: a porta já está dentro da laje dela.
    const xy = { x: q.xyz[0]!, y: q.xyz[1]! };
    return lajeAcima(p, xy, Math.max(elev + ALTURA_MINIMA_DO_TETO_M, elev + q.xyz[2]! - 0.1));
  };
  let la = lajeDa(de);
  let lb = lajeDa(para);
  // Aparelho de parede entre duas lajes: desce (ou sobe) pela parede até a da outra ponta quando é o caminho mais curto.
  const maisPerto = (q: PontoDeEletroduto, propria: LajeAcima | null, outra: LajeAcima | null): LajeAcima | null => {
    const z = elev + q.xyz[2]!;
    if (!propria || !outra || outra.fundo >= propria.fundo || z >= propria.fundo || z - outra.topo <= 0 || z - outra.topo >= propria.fundo - z) return propria;
    return paredeEm(p, levelId, { x: q.xyz[0]!, y: q.xyz[1]! }) ? outra : propria;
  };
  [la, lb] = [maisPerto(de, la, lb), maisPerto(para, lb, la)];
  let lajeDe = la ?? lb;
  let lajePara = lb ?? la;
  if (!lajeDe || !lajePara) return null;
  const a2 = { x: de.xyz[0]!, y: de.xyz[1]! };
  const b2 = { x: para.xyz[0]!, y: para.xyz[1]! };
  let A = sair(p, levelId, de, lajeDe, b2, raio, curva);
  let B = sair(p, levelId, para, lajePara, a2, raio, curva);
  A = porDentroDaParede(p, levelId, de, A, B.laje, raio) ?? A;
  B = porDentroDaParede(p, levelId, para, B, A.laje, raio) ?? B;
  [lajeDe, lajePara] = [A.laje, B.laje];
  const fimA = A.trecho[A.trecho.length - 1]!;
  const fimB = B.trecho[B.trecho.length - 1]!;
  const ignorar = new Set<Id>([de.componentId, para.componentId].filter((x): x is Id => x !== undefined));
  const obst = obstaculos(p, ignorar);

  /** Corre na placa entre dois pontos locais, na cota dela e desviando do que já está lá. */
  const correr = (laje: LajeAcima, ini: V3, fim: V3): V3[] | null => {
    const curto = caminhoNaPlaca(p, laje, { x: ini[0], y: ini[1] }, { x: fim[0], y: fim[1] }, curva) ?? caminhoNaPlaca(p, laje, { x: ini[0], y: ini[1] }, { x: fim[0], y: fim[1] });
    if (!curto) return null;
    const plano = afastarParalelos(curto, obst, raio, cotaNaLaje(p, laje, raio), (u, v) => segmentoNaPlaca(p, laje, u, v));
    const cota = cotaNaLaje(p, laje, raio);
    const [zMin, zMax] = faixaDoEixo(laje, raio);
    const comZ = desviarNaLaje(plano, { inicio: ini[2] + elev, fim: fim[2] + elev, cota, zMin, zMax, raio, curva }, obst);
    return comZ.map((q): V3 => [q[0], q[1], q[2] - elev]);
  };

  let meio: V3[] | null;
  if (Math.abs(lajeDe.fundo - lajePara.fundo) < 0.05) {
    meio = correr(lajeDe, fimA, fimB);
  } else {
    const deBaixo = lajeDe.fundo < lajePara.fundo;
    const [baixa, alta] = deBaixo ? [lajeDe, lajePara] : [lajePara, lajeDe];
    const [ini, fim] = deBaixo ? [fimA, fimB] : [fimB, fimA];
    const q = prumada(p, baixa, alta, { x: ini[0], y: ini[1] }, { x: fim[0], y: fim[1] }, raio);
    if (!q) return null;
    const pe: V3 = [q.x, q.y, cotaNaLaje(p, baixa, raio) - elev];
    const topo: V3 = [q.x, q.y, cotaNaLaje(p, alta, raio) - elev];
    const c1 = correr(baixa, ini, pe);
    const c2 = correr(alta, topo, fim);
    meio = c1 && c2 ? [...c1, ...c2] : null;
    if (meio && !deBaixo) meio.reverse();
  }
  if (!meio) return null;
  const rota = limpar([...A.trecho, ...meio, ...[...B.trecho].reverse()]);
  const valida = (r: readonly V3[]): boolean => conferirDentroDaConstrucao(p, levelId, r.slice(1).map((b, i) => ({ a: r[i]!, b })), raio) === null;
  return ajustarAoRaio(rota, curva, valida);
}
