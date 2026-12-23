import type { Vec2 } from '@hestia/geom';
import {
  barrasDoElemento,
  chavePosicaoBarra,
  gerarArmaduraEstrutural,
  isStair,
  posicoesComBarrasDoElemento,
  posicoesDoElemento,
  stairBaseZ,
  stairTopZ,
  type ArmaduraBarra,
  type PosicaoBarra,
  type Project,
  type Stair,
  type StairRun,
  type StairType,
} from '@hestia/model';
import { chaveOpcoes, comCache } from './cacheDetalhe.ts';
import { chamadaDaPosicao } from './chamadas.ts';
import { blocoDe, comporBlocosEmLinhas, comporBlocosQuebrando } from './compor.ts';
import { ESTILO_DESENHO_DETALHAMENTO, larguraTextoMm, textoCota } from './estilo.ts';
import { desenhosDeDobramento } from './formaDetalhe.ts';
import { Pincel } from './pincel.ts';
import { desenhosDasTabelas, desenharTabelaFerros, desenharTabelaPesos, type DadosTabelaElemento } from './tabelaFerrosDesenho.ts';
import { textoEscalaImpresso, tx } from './textos.ts';
import type { DesenhoDetalhe, DetalheElemento, OpcoesDetalhe } from './tipos.ts';
import { opcoesComEscalasDaPeca } from './escalasDetalhamento.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;
const LARGURA_ALVO_MM = 420;

interface Tramo {
  tipo: 'run' | 'landing';
  s0: number;
  s1: number;
  z0: number;
  z1: number;
  risers: number;
  tread: number;
  rise: number;
  axis: Vec2;
  origin: Vec2;
}

/** Marca exibida da escada: `marca` do elemento (se houver), `mark`, senão o id. */
function marcaDaEscada(stair: Stair): string {
  const marca = (stair as { marca?: string }).marca;
  if (typeof marca === 'string' && marca.trim() !== '') return marca.trim();
  if (typeof stair.mark === 'string' && stair.mark.trim() !== '') return stair.mark.trim();
  return stair.id;
}

/** Tramos da escada em coordenadas locais (s ao longo do lance, z acima da base), com o número de espelhos de cada um. */
function montarTramos(stair: Stair, z0: number, z1: number): { tramos: Tramo[]; total: number } {
  const total = Math.max(1, stair.components.reduce((n, c) => n + (c.kind === 'run' ? c.risers.length : 0), 0));
  const rise = (z1 - z0) / total;
  let s = 0;
  let risers = 0;
  const tramos: Tramo[] = [];
  for (const comp of stair.components) {
    if (comp.kind === 'run') {
      const run = comp as StairRun;
      const l0 = run.boundaryLeft[0];
      const l1 = run.boundaryLeft[run.boundaryLeft.length - 1];
      if (!l0 || !l1) continue;
      const a = l0.a;
      const b = l1.b ?? l1.a;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const L = Math.hypot(dx, dy);
      if (!(L > 1e-6)) continue;
      const n = Math.max(1, run.risers.length);
      const za = z0 + risers * rise;
      const zb = z0 + (risers + n) * rise;
      tramos.push({ tipo: 'run', s0: s, s1: s + L, z0: za, z1: zb, risers: n, tread: L / n, rise, axis: { x: dx / L, y: dy / L }, origin: a });
      s += L;
      risers += n;
    } else {
      const pts = comp.boundary.flatMap((c) => [c.a, c.b]);
      if (pts.length < 3) continue;
      const xs = pts.map((q) => q.x);
      const ys = pts.map((q) => q.y);
      const L = Math.max(0.3, Math.max(...xs) - Math.min(...xs));
      const z = z0 + risers * rise;
      tramos.push({ tipo: 'landing', s0: s, s1: s + L, z0: z, z1: z, risers: 0, tread: 0, rise, axis: { x: 1, y: 0 }, origin: { x: Math.min(...xs), y: Math.min(...ys) } });
      s += L;
    }
  }
  return { tramos, total };
}

function volumeDaEscada(stair: Stair, tipo: StairType, tramos: readonly Tramo[]): number {
  const th = tipo.structuralDepth > 0 ? tipo.structuralDepth : tipo.treadThickness > 0 ? tipo.treadThickness : 0.15;
  let area = 0;
  for (const t of tramos) if (t.tipo === 'run') area += (t.s1 - t.s0) * (Math.hypot(t.s1 - t.s0, t.z1 - t.z0) > 0 ? 1 : 1);
  // Largura média do primeiro lance (aproximação de apresentação para o volume do resumo).
  const firstRun = stair.components.find((c): c is StairRun => c.kind === 'run');
  const w = firstRun ? Math.hypot((firstRun.boundaryRight[0]?.a.x ?? 0) - (firstRun.boundaryLeft[0]?.a.x ?? 0), (firstRun.boundaryRight[0]?.a.y ?? 0) - (firstRun.boundaryLeft[0]?.a.y ?? 0)) : 0.9;
  return area * Math.max(0.1, w) * th;
}

function desenharCorteEscada(project: Project, stair: Stair, tipo: StairType, marca: string, opcoes: OpcoesDetalhe): DesenhoDetalhe {
  const lang = opcoes.lang ?? project.lang ?? 'pt';
  const perfil = opcoes.perfil ?? 'mono';
  const escala = opcoes.escalaCorte ?? 25;
  const z0 = stairBaseZ(project, stair);
  const z1 = stairTopZ(project, stair);
  const { tramos } = montarTramos(stair, z0, z1);
  const p = new Pincel(escala, perfil);
  const th = tipo.structuralDepth > 0 ? tipo.structuralDepth : tipo.treadThickness > 0 ? tipo.treadThickness : 0.15;
  // Perfil longitudinal: degraus, laje e patamares (soma dos tramos).
  let maxZ = 0;
  for (const t of tramos) {
    if (t.tipo === 'run') {
      const zBase = t.z0 - th;
      // Laje inclinada (polígono do concreto).
      p.preencher([
        { x: t.s0, y: zBase },
        { x: t.s1, y: t.z1 - th },
        { x: t.s1, y: t.z1 },
        { x: t.s0, y: t.z0 },
      ], p.paleta.concreto);
      p.linha('contorno-concreto', [
        { x: t.s0, y: t.z0 },
        { x: t.s0, y: zBase },
        { x: t.s1, y: t.z1 - th },
        { x: t.s1, y: t.z1 },
      ]);
      // Degraus: piso horizontal e espelho vertical.
      for (let k = 0; k < t.risers; k++) {
        const sA = t.s0 + k * t.tread;
        const sB = sA + t.tread;
        const zA = t.z0 + k * t.rise;
        const zB = zA + t.rise;
        p.linha('contorno-concreto', [{ x: sA, y: zA }, { x: sA, y: zB }, { x: sB, y: zB }]);
        maxZ = Math.max(maxZ, zB);
      }
    } else {
      p.preencher([{ x: t.s0, y: t.z0 - th }, { x: t.s1, y: t.z0 - th }, { x: t.s1, y: t.z0 }, { x: t.s0, y: t.z0 }], p.paleta.concreto);
      p.linha('contorno-concreto', [{ x: t.s0, y: t.z0 - th }, { x: t.s1, y: t.z0 - th }, { x: t.s1, y: t.z0 }, { x: t.s0, y: t.z0 }]);
      maxZ = Math.max(maxZ, t.z0);
    }
  }
  // Barras geradas para a própria escada: projeção no plano longitudinal (s, z) do desenho.
  const ref = tramos[0] ?? { origin: { x: 0, y: 0 }, axis: { x: 1, y: 0 } };
  const paraLocal = (q: readonly [number, number, number]): Vec2 => ({
    x: (q[0] - ref.origin.x) * ref.axis.x + (q[1] - ref.origin.y) * ref.axis.y,
    y: q[2] - z0,
  });
  const barras = barrasDoElemento(project, stair.id);
  const posicoes = posicoesComBarrasDoElemento(project, stair.id);
  const porChave = new Map<string, PosicaoBarra>();
  for (const { posicao } of posicoes) porChave.set(posicao.chave, posicao);
  for (const b of barras) {
    const pts = b.pontos.map(paraLocal);
    if (pts.length < 2) continue;
    const pos = porChave.get(chavePosicaoBarra(b));
    const papel = b.papel === 'estribo' || b.papel === 'estriboVertical'
      ? 'estribo-corte'
      : pos?.papel === 'malha' ? 'barra' : 'barra';
    p.linha(papel, pts);
  }
  // Chamadas das posições à direita, empilhadas sem sobrepor; líder curto até a barra representativa.
  const maxS = Math.max(0, ...tramos.map((t) => t.s1));
  const xTxt = maxS + p.m(10);
  const passo = p.m(E.texto.corpoMm * 1.9);
  let yTop = maxZ + p.m(3);
  const usados = new Set<string>();
  for (const { posicao, barra } of posicoes) {
    if (usados.has(posicao.chave)) continue;
    usados.add(posicao.chave);
    const txt = chamadaDaPosicao(posicao, lang, posicao.quantidade);
    const pts = barra ? barra.pontos.map(paraLocal) : [];
    const alvo = pts.length > 0 ? pts[Math.floor(pts.length / 2)]! : { x: maxS, y: maxZ };
    const larg = p.m(larguraTextoMm(txt, E.texto.corpoMm));
    const cands: Vec2[] = [];
    for (let k = 0; k < 6; k++) cands.push({ x: xTxt, y: yTop - k * passo });
    const caixa = p.textoEmLugar(txt, cands, {}, p.m(0.6));
    p.linha('lider', [alvo, { x: caixa.x0 - p.m(1.5), y: (caixa.y0 + caixa.y1) / 2 }]);
    yTop = Math.min(yTop, caixa.y0 - p.m(1));
    void larg;
  }
  p.cotaH(0, maxS, -p.m(6), textoCota(maxS), { abaixo: true });
  p.cotaV(0, z1 - z0, -p.m(5), textoCota(z1 - z0), { lado: 'esq' });
  const nome = `${marca} ${tx(lang, 'corte')} A-A`;
  const cb = p.caixa();
  p.titulo({ x: cb.minX, y: cb.maxY + p.m(E.texto.tituloMm + 6) }, nome, textoEscalaImpresso(lang, escala));
  return { id: 'corte-A', tipo: 'corte', titulo: nome, escala, textoEscala: textoEscalaImpresso(lang, escala), lista: p.lista(), caixa: p.caixa() };
}

/** Tabelas da escada: usa a tabela do projeto quando ela tem marca; senão monta direto das posições do próprio elemento. */
function tabelasDaEscada(project: Project, stairId: string, marca: string, lang: OpcoesDetalhe['lang'], perfil: OpcoesDetalhe['perfil'], perdaPct = 0, volume = 0, escalaGanchos?: number): DesenhoDetalhe[] {
  const l = lang ?? project.lang ?? 'pt';
  const pf = perfil ?? 'mono';
  const tabela = desenhosDasTabelas(project, stairId, marca, l, pf, perdaPct, volume > 0 ? volume : undefined, true, undefined, undefined, escalaGanchos);
  if (tabela.length >= 2) return tabela;
  const posicoes = posicoesDoElemento(project, stairId);
  if (posicoes.length === 0) return tabela;
  const barras = new Map<string, ArmaduraBarra>();
  for (const b of barrasDoElemento(project, stairId)) barras.set(chavePosicaoBarra(b), b);
  const d: DadosTabelaElemento = {
    marca,
    pecas: 1,
    posicoes,
    volumeM3: volume > 0 ? volume : null,
    areaFormaM2: null,
    barras,
  };
  const out: DesenhoDetalhe[] = [desenharTabelaFerros(d, l, pf), desenharTabelaPesos(d, l, pf, perdaPct)];
  return out;
}

/**
 * Folha de detalhamento de uma escada: corte longitudinal com degraus, laje, barras e posições N, além das tabelas de
 * ferros e de pesos (e formas quando o gerador as produz). Função pura com cache por elemento/opções.
 */
export function detalharEscada(project: Project, escadaId: string, opcoes: OpcoesDetalhe = {}): DetalheElemento {
  const stair = project.elements[escadaId];
  if (!stair || !isStair(stair)) return { elementoId: escadaId, marca: escadaId, desenhos: [], avisos: ['nao-e-escada'] };
  opcoes = opcoesComEscalasDaPeca(project, escadaId, opcoes);
  const tipo = project.stairTypes[stair.typeId];
  const armadura = gerarArmaduraEstrutural(project, stair);
  const marca = marcaDaEscada(stair);
  return comCache(stair, chaveOpcoes(opcoes, project), [stair, tipo, armadura, project.levels, project.stairTypes], () => {
    if (!tipo) return { elementoId: escadaId, marca, desenhos: [], avisos: ['sem-armadura'] };
    const z0 = stairBaseZ(project, stair);
    const z1 = stairTopZ(project, stair);
    const { tramos } = montarTramos(stair, z0, z1);
    const corte = desenharCorteEscada(project, stair, tipo, marca, opcoes);
    const volume = volumeDaEscada(stair, tipo, tramos);
    const resto: DesenhoDetalhe[] = [];
    resto.push(...desenhosDeDobramento(project, escadaId, opcoes.lang ?? project.lang ?? 'pt', opcoes.perfil ?? 'mono', undefined, opcoes.escalaForma));
    resto.push(...tabelasDaEscada(project, escadaId, marca, opcoes.lang, opcoes.perfil, opcoes.perdaPct, volume, opcoes.escalaGanchos));
    const linhas = [corte ? [blocoDe(corte)] : [], ...comporBlocosQuebrando(resto.map(blocoDe), LARGURA_ALVO_MM)];
    const { desenhos, composicao } = comporBlocosEmLinhas(linhas);
    return { elementoId: escadaId, marca, desenhos, composicao, avisos: [] };
  });
}
