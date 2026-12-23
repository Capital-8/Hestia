import { multiArea, type Vec2 } from '@hestia/geom';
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
  type Project,
  type Stair,
  type StairLanding,
  type StairRun,
  type StairType,
} from '@hestia/model';
import { chaveOpcoes, comCache } from './cacheDetalhe.ts';
import { chamadaDaPosicao } from './chamadas.ts';
import { desenharCorteEscada } from './escadaCorte.ts';
import {
  espessuraDaEscada,
  espessuraDoPatamar,
  frameDoLance,
  pontosDasCurvas,
  type CorteMontado,
  type DadosComponente,
  type Tramo,
} from './escadaGeometria.ts';
import { blocoDe, comporBlocosEmLinhas, comporBlocosQuebrando } from './compor.ts';
import { ESTILO_DESENHO_DETALHAMENTO } from './estilo.ts';
import { desenhosDeDobramento } from './formaDetalhe.ts';
import { Pincel } from './pincel.ts';
import { marcaCorteGen } from './simbolos.ts';
import { desenhosDasTabelas, desenharTabelaFerros, desenharTabelaPesos, type DadosTabelaElemento } from './tabelaFerrosDesenho.ts';
import { textoEscalaImpresso, tx } from './textos.ts';
import type { DesenhoDetalhe, DetalheElemento, OpcoesDetalhe } from './tipos.ts';
import { opcoesComEscalasDaPeca } from './escalasDetalhamento.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;
const LARGURA_ALVO_MM = 420;

/** Marca exibida da escada: `marca` do elemento (se houver), `mark`, senão o id. */
function marcaDaEscada(stair: Stair): string {
  const marca = (stair as { marca?: string }).marca;
  if (typeof marca === 'string' && marca.trim() !== '') return marca.trim();
  if (typeof stair.mark === 'string' && stair.mark.trim() !== '') return stair.mark.trim();
  return stair.id;
}

/** Elevações relativas (m) de cada componente: base/topo do lance e cota do patamar. */
function dadosDosComponentes(stair: Stair, z0: number, z1: number): DadosComponente[] {
  const total = Math.max(1, stair.components.reduce((n, c) => n + (c.kind === 'run' ? c.risers.length : 0), 0));
  const rise = (z1 - z0) / total;
  let risers = 0;
  return stair.components.map((comp) => {
    if (comp.kind === 'run') {
      const n = Math.max(1, comp.risers.length);
      const zA = z0 + risers * rise;
      const zB = z0 + (risers + n) * rise;
      risers += n;
      return { comp, tipo: 'run' as const, risers: n, zA, zB };
    }
    const z = z0 + risers * rise;
    return { comp, tipo: 'landing' as const, risers: 0, zA: z, zB: z };
  });
}

function montarCortes(stair: Stair, z0: number, z1: number): CorteMontado[] {
  const dados = dadosDosComponentes(stair, z0, z1);
  const out: CorteMontado[] = [];
  let runIndex = 0;
  for (let ci = 0; ci < dados.length; ci++) {
    const d = dados[ci]!;
    if (d.tipo !== 'run') continue;
    const run = d.comp as StairRun;
    const frame = frameDoLance(run);
    const letra = String.fromCharCode(65 + (runIndex % 26));
    const idx = runIndex;
    runIndex += 1;
    if (!frame) continue;
    const { origin, axis, length } = frame;
    const projS = (p: Vec2): number => (p.x - origin.x) * axis.x + (p.y - origin.y) * axis.y;
    const tramos: Tramo[] = [];
    const prev = dados[ci - 1];
    if (prev && prev.tipo === 'landing') {
      const pts = pontosDasCurvas((prev.comp as StairLanding).boundary);
      if (pts.length >= 3) {
        const ss = pts.map(projS);
        const s0 = Math.min(0, Math.min(...ss));
        const z = prev.zA - z0;
        tramos.push({ tipo: 'landing', s0, s1: 0, z0: z, z1: z, risers: 0, tread: 0, rise: 0, axis, origin });
      }
    }
    const za = d.zA - z0;
    const zb = d.zB - z0;
    const nR = Math.max(1, d.risers);
    tramos.push({
      tipo: 'run',
      s0: 0,
      s1: length,
      z0: za,
      z1: zb,
      risers: nR,
      tread: length / nR,
      rise: (zb - za) / nR,
      axis,
      origin,
    });
    const next = dados[ci + 1];
    if (next && next.tipo === 'landing') {
      const pts = pontosDasCurvas((next.comp as StairLanding).boundary);
      if (pts.length >= 3) {
        const ss = pts.map(projS);
        const s1 = Math.max(length, Math.max(...ss));
        const z = next.zA - z0;
        tramos.push({ tipo: 'landing', s0: length, s1, z0: z, z1: z, risers: 0, tread: 0, rise: 0, axis, origin });
      }
    }
    out.push({ tramos, runIndex: idx, letra, origin, axis });
  }
  return out;
}

function areaDoPoligono(poly: readonly Vec2[]): number {
  if (poly.length < 3) return 0;
  return Math.max(0, multiArea([[poly.map((q) => ({ x: q.x, y: q.y }))]]));
}

/** Volume: laje inclinada pelo comprimento real, degraus (cunhas) e patamares pelo contorno real. */
function volumeDaEscada(stair: Stair, tipo: StairType, z0: number, z1: number): number {
  const thLance = espessuraDaEscada(tipo);
  const thPatamar = espessuraDoPatamar(tipo);
  const totalRisers = Math.max(1, stair.components.reduce((n, c) => n + (c.kind === 'run' ? c.risers.length : 0), 0));
  const H = Math.max(0, z1 - z0);
  let volume = 0;
  for (const c of stair.components) {
    if (c.kind === 'run') {
      const frame = frameDoLance(c);
      if (!frame) continue;
      let horizontal = 0;
      for (const q of c.boundaryLeft) horizontal += Math.hypot(q.b.x - q.a.x, q.b.y - q.a.y);
      const width = Math.hypot(frame.rightStart.x - frame.origin.x, frame.rightStart.y - frame.origin.y);
      if (!(horizontal > 1e-9) || !(width > 1e-9)) continue;
      const n = Math.max(1, c.risers.length);
      const altura = (H * n) / totalRisers;
      const inclinado = Math.hypot(horizontal, altura);
      const degraus = (0.5 * horizontal * altura) / n;
      volume += (inclinado * thLance + degraus) * width;
    } else {
      const poly = pontosDasCurvas(c.boundary);
      volume += areaDoPoligono(poly) * thPatamar;
    }
  }
  return volume;
}

function desenharPlantaEscada(
  project: Project,
  stair: Stair,
  tipo: StairType,
  marca: string,
  opcoes: OpcoesDetalhe,
  cortes: readonly CorteMontado[],
): DesenhoDetalhe {
  const lang = opcoes.lang ?? project.lang ?? 'pt';
  const perfil = opcoes.perfil ?? 'mono';
  const escala = opcoes.escalaPlanta ?? 50;
  const p = new Pincel(escala, perfil);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const considerar = (q: Vec2): void => {
    if (q.x < minX) minX = q.x;
    if (q.y < minY) minY = q.y;
    if (q.x > maxX) maxX = q.x;
    if (q.y > maxY) maxY = q.y;
  };
  const poligonos: Vec2[][] = [];
  for (const c of stair.components) {
    if (c.kind === 'run') {
      const f = frameDoLance(c);
      if (!f) continue;
      const poly = [f.origin, f.leftEnd, f.rightEnd, f.rightStart];
      for (const q of poly) considerar(q);
      poligonos.push(poly);
    } else {
      const poly = pontosDasCurvas(c.boundary);
      if (poly.length < 3) continue;
      for (const q of poly) considerar(q);
      poligonos.push(poly);
    }
  }
  if (!Number.isFinite(minX)) return { id: 'planta', tipo: 'planta', titulo: `${marca} ${tx(lang, 'planta')}`, escala, textoEscala: textoEscalaImpresso(lang, escala), lista: p.lista(), caixa: p.caixa() };
  const ox = minX;
  const oy = minY;
  const plano = (q: Vec2): Vec2 => ({ x: q.x - ox, y: q.y - oy });
  for (const poly of poligonos) {
    const pp = poly.map(plano);
    p.preencher(pp, p.paleta.concreto);
    p.linha('contorno-concreto', pp, { closed: true });
  }
  // Barras em planta (uma linha por barra, projetada em XY).
  const barras = barrasDoElemento(project, stair.id);
  const porChave = new Map<string, ArmaduraBarra[]>();
  for (const b of barras) {
    const k = chavePosicaoBarra(b);
    const l = porChave.get(k);
    if (l) l.push(b);
    else porChave.set(k, [b]);
  }
  const posicoes = posicoesComBarrasDoElemento(project, stair.id);
  const alvos: { texto: string; ponto: Vec2 }[] = [];
  for (const { posicao } of posicoes) {
    const lista = porChave.get(posicao.chave) ?? [];
    if (lista.length === 0) continue;
    const superior = lista[0]?.face === 'superior';
    const papelLinha = posicao.papel === 'estribo' || posicao.papel === 'estriboVertical' ? 'estribo-corte' : superior ? 'barra-negativa' : 'barra';
    let alvo: Vec2 | null = null;
    for (const b of lista) {
      const pts: Vec2[] = [];
      for (const q of b.pontos) {
        const q2 = plano({ x: q[0], y: q[1] });
        const ult = pts[pts.length - 1];
        if (!ult || Math.hypot(q2.x - ult.x, q2.y - ult.y) > 1e-9) pts.push(q2);
      }
      if (pts.length < 2) continue;
      p.linha(papelLinha, pts);
      if (!alvo) {
        const a = pts[0]!;
        const b2 = pts[Math.floor(pts.length / 2)]!;
        alvo = { x: (a.x + b2.x) / 2, y: (a.y + b2.y) / 2 };
      }
    }
    if (alvo) alvos.push({ texto: chamadaDaPosicao(posicao, lang, posicao.quantidade), ponto: alvo });
  }
  // Indicação do corte longitudinal de cada lance (linha de corte e letra no plano).
  for (const corte of cortes) {
    const run = stair.components.filter((c): c is StairRun => c.kind === 'run')[corte.runIndex];
    if (!run) continue;
    const f = frameDoLance(run);
    if (!f) continue;
    const c0 = plano({ x: (f.origin.x + f.rightStart.x) / 2, y: (f.origin.y + f.rightStart.y) / 2 });
    const c1 = plano({ x: (f.leftEnd.x + f.rightEnd.x) / 2, y: (f.leftEnd.y + f.rightEnd.y) / 2 });
    const ext = p.m(7);
    const aExt = { x: c0.x - f.axis.x * ext, y: c0.y - f.axis.y * ext };
    const bExt = { x: c1.x + f.axis.x * ext, y: c1.y + f.axis.y * ext };
    p.linha('simbolo-corte', [aExt, bExt], { mm: 0.18 });
    const seta = { x: -f.axis.y, y: f.axis.x };
    marcaCorteGen(p, aExt, { x: -f.axis.x, y: -f.axis.y }, seta, corte.letra);
    marcaCorteGen(p, bExt, { x: f.axis.x, y: f.axis.y }, seta, corte.letra);
  }
  // Chamadas à direita da planta, empilhadas sem sobreposição.
  const larguraPlanta = maxX - minX;
  const xTxt = larguraPlanta + p.m(16);
  const passo = p.m(E.texto.corpoMm * 1.5);
  alvos.sort((a, b) => b.ponto.y - a.ponto.y);
  let yAnt = Infinity;
  for (const a of alvos) {
    const y0 = Math.min(a.ponto.y, yAnt - passo);
    const cands: Vec2[] = [
      { x: xTxt, y: y0 },
      { x: xTxt, y: y0 + passo },
      { x: xTxt, y: y0 - passo },
      { x: xTxt, y: y0 + 2 * passo },
      { x: xTxt, y: y0 - 2 * passo },
    ];
    const caixa = p.textoEmLugar(a.texto, cands, {});
    const yLig = (caixa.y0 + caixa.y1) / 2;
    const xFora = caixa.x0 - p.m(1.5);
    const xSem = Math.max(larguraPlanta + p.m(2), Math.min(xFora - p.m(1), xTxt - p.m(6)));
    p.linha('lider', [a.ponto, { x: xSem, y: a.ponto.y }, { x: xFora, y: yLig }]);
    yAnt = caixa.y0 - p.m(1);
  }
  const nome = `${marca} ${tx(lang, 'planta')}`;
  const cb = p.caixa();
  p.titulo({ x: cb.minX, y: cb.maxY + p.m(E.texto.tituloMm + 6) }, nome, textoEscalaImpresso(lang, escala));
  return {
    id: 'planta',
    tipo: 'planta',
    titulo: nome,
    escala,
    textoEscala: textoEscalaImpresso(lang, escala),
    lista: p.lista(),
    caixa: p.caixa(),
  };
}

/** Tabelas da escada: usa a tabela do projeto quando ela tem marca; senão monta direto das posições do próprio elemento. */
function tabelasDaEscada(
  project: Project,
  stairId: string,
  marca: string,
  lang: OpcoesDetalhe['lang'],
  perfil: OpcoesDetalhe['perfil'],
  perdaPct = 0,
  volume = 0,
  escalaGanchos?: number,
): DesenhoDetalhe[] {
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
 * Folha de detalhamento de uma escada: planta com barras/cortes, um corte longitudinal por lance com barras, degraus e
 * posições N, formas desdobradas e tabelas de ferros e pesos. Função pura com cache por elemento/opções.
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
    const cortesMontados = montarCortes(stair, z0, z1);
    const planta = desenharPlantaEscada(project, stair, tipo, marca, opcoes, cortesMontados);
    const cortes = cortesMontados
      .map((c) => desenharCorteEscada(project, stair, tipo, marca, opcoes, c))
      .filter((d): d is DesenhoDetalhe => d !== null);
    const volume = volumeDaEscada(stair, tipo, z0, z1);
    const resto: DesenhoDetalhe[] = [];
    resto.push(...desenhosDeDobramento(project, escadaId, opcoes.lang ?? project.lang ?? 'pt', opcoes.perfil ?? 'mono', undefined, opcoes.escalaForma));
    resto.push(...tabelasDaEscada(project, escadaId, marca, opcoes.lang, opcoes.perfil, opcoes.perdaPct, volume, opcoes.escalaGanchos));
    const linhas = [[blocoDe(planta), ...cortes.map(blocoDe)], ...comporBlocosQuebrando(resto.map(blocoDe), LARGURA_ALVO_MM)];
    const { desenhos, composicao } = comporBlocosEmLinhas(linhas);
    return { elementoId: escadaId, marca, desenhos, composicao, avisos: [] };
  });
}
