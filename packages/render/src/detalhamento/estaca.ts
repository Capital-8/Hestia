import { findPileType, gerarArmaduraEstrutural, isPile, pileElevationSpan, type Project } from '@hestia/model';
import type { ContextoSapata } from './sapataContexto.ts';
import type { Vec2 } from '@hestia/geom';
import { chaveOpcoes, comCache } from './cacheDetalhe.ts';
import { chamadaDaPosicao } from './chamadas.ts';
import { extensao, montarBase, quadroPlanta, type BaseElemento, type BarraLocal } from './baseElemento.ts';
import { ESTILO_DESENHO_DETALHAMENTO, textoCota, textoCotaMm } from './estilo.ts';
import { desenhosDeDobramento } from './formaDetalhe.ts';
import { Pincel } from './pincel.ts';
import { cruzaEmZ } from './pilarSecao.ts';
import { desenhosDasTabelas } from './tabelaFerrosDesenho.ts';
import { blocoDe, comporBlocosEmLinhas, comporBlocosQuebrando } from './compor.ts';
import { legendarPontos, marcaNivel, type PontoLegenda } from './simbolos.ts';
import { textoEscalaImpresso, tx } from './textos.ts';
import type { DesenhoDetalhe, DetalheElemento, OpcoesDetalhe } from './tipos.ts';
import { opcoesComEscalasDaPeca } from './escalasDetalhamento.ts';
import { espacamentoNominalCm, zonasDeEstribo } from './vigaDados.ts';
import { comoProjetada } from './pilarContexto.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;
/** Trechos desenhados da estaca (m): parte de cima e parte da ponta; o meio vai por ruptura com a cota real do comprimento. */
const TOPO_VISIVEL_M = 1.4;
const PONTA_VISIVEL_M = 0.7;

interface ContextoEstaca {
  base: BaseElemento;
  raio: number;
  comprimento: number;
  zTopo: number;
  zPonta: number;
  recobrimentoMm: number;
}

function montarContexto(project: Project, id: string, opcoes: OpcoesDetalhe): ContextoEstaca | null {
  const pile = project.elements[id];
  if (!pile || !isPile(pile)) return null;
  const tipo = findPileType(project, pile.typeId);
  const span = pileElevationSpan(project, pile);
  const base = montarBase(project, pile, pile.marca ?? (pile.mark || pile.id), quadroPlanta(pile.at, pile.rotation, span.z0), opcoes);
  const rec = base.barras.find((b) => b.barra.recobrimentoMm !== undefined)?.barra.recobrimentoMm ?? tipo.recobrimentoMm ?? 25;
  return { base, raio: tipo.radiusM, comprimento: span.length, zTopo: span.z1, zPonta: span.z0, recobrimentoMm: rec };
}

const raioDe = (b: BarraLocal): number => b.barra.raioM ?? b.barra.bitolaMm / 2000;

/** Seção circular da estaca 1:20: fuste, gaiola, barras em pontos, diâmetro, cobrimento e diâmetro da gaiola. */
function desenharSecao(c: ContextoEstaca, escalaCorte?: number): DesenhoDetalhe {
  const { lang, perfil } = c.base;
  // Escala da seção: 1:20, ou 1:10 quando a barra mais fina não sai legível no diâmetro real.
  const menorRaio = Math.min(0.00625, ...c.base.barras.filter((b) => b.barra.papel !== 'estribo').map(raioDe));
  const escala = typeof escalaCorte === 'number' && Number.isFinite(escalaCorte) && escalaCorte > 0
    ? escalaCorte
    : (menorRaio * 1000) / 20 >= E.simbolo.barraSecaoMinMm ? 20 : 10;
  const p = new Pincel(escala, perfil);
  const r = c.raio;
  const circulo = p.pontosArco({ x: 0, y: 0 }, r, 0, 360, 48);
  p.preencher(circulo, p.paleta.concreto);
  p.linha('contorno-concreto', circulo, { closed: true });
  const est = c.base.grupos.find((g) => g.posicao.forma.codigo === 'estriboCircular');
  const zMeio = c.comprimento / 2;
  let diametroGaiolaM = 0;
  if (est) {
    const b = est.barras.reduce((m, q) => (Math.abs(q.pts[0]!.z - zMeio) < Math.abs(m.pts[0]!.z - zMeio) ? q : m), est.barras[0]!);
    p.linha('estribo-corte', b.pts.map((q) => ({ x: q.u, y: q.v })));
    diametroGaiolaM = (est.posicao.forma.cotasMm[0] ?? 0) / 1000;
  }
  const pts: PontoLegenda[] = [];
  for (const b of c.base.barras) {
    if (b.barra.papel === 'estribo') continue;
    const q = cruzaEmZ(b, zMeio);
    if (!q) continue;
    // Um símbolo por barra, no diâmetro real (com um mínimo legível).
    const rs = Math.max(raioDe(b), p.m(E.simbolo.barraSecaoMinMm));
    const anelBarra = p.pontosArco(q, rs, 0, 360, 16).slice(0, 16);
    p.preencher(anelBarra, p.paleta.barra);
    p.linha('barra', anelBarra, { closed: true, mm: 0.18, cor: p.paleta.texto });
    const numero = c.base.grupos.find((g) => g.barras.some((o) => o.barra === b.barra))?.posicao.numero;
    pts.push({ x: q.x, y: q.y, bitolaMm: b.barra.bitolaMm, raio: rs, ...(numero !== undefined ? { numero } : {}) });
  }
  p.cotaH(-r, r, -r - p.m(5), `ø${textoCota(2 * r)}`, { abaixo: true });
  // Cobrimento (cotado na estaca) à esquerda e diâmetro da gaiola.
  const cob = c.recobrimentoMm / 1000;
  p.tique({ x: -r, y: 0 });
  p.tique({ x: -r + cob, y: 0 });
  p.linha('lider', [{ x: -r + cob, y: 0 }, { x: -r - p.m(5), y: p.m(2) }]);
  p.texto({ x: -r - p.m(5) - p.m(3), y: p.m(2) }, String(Math.round(c.recobrimentoMm / 10)));
  if (diametroGaiolaM > 0) p.texto({ x: -r, y: r + p.m(12) }, `${tx(lang, 'estribos')} ø${textoCotaMm(diametroGaiolaM * 1000, lang)}`, { fontMm: E.texto.notaMm });
  legendarPontos(p, pts, lang, r, true);
  const nome = `${tx(lang, 'secao')} ${c.base.marca}`;
  const cb = p.caixa();
  p.titulo({ x: 0, y: cb.maxY + p.m(E.texto.tituloMm + 6) }, nome, textoEscalaImpresso(lang, escala), { center: true });
  return { id: 'secao', tipo: 'corte', titulo: nome, escala, textoEscala: textoEscalaImpresso(lang, escala), lista: p.lista(), caixa: p.caixa() };
}

/** Vista longitudinal da estaca 1:25: fuste com ruptura, barras verticais, estribos horizontais, arrasamento, ponta e comprimento. */
function desenharVista(c: ContextoEstaca, escalaElevacao?: number): DesenhoDetalhe {
  const { lang, perfil } = c.base;
  const escala = typeof escalaElevacao === 'number' && Number.isFinite(escalaElevacao) && escalaElevacao > 0 ? escalaElevacao : 25;
  const p = new Pincel(escala, perfil);
  const r = c.raio;
  const L = c.comprimento;
  const corta = L > TOPO_VISIVEL_M + PONTA_VISIVEL_M + 0.3;
  // Altura desenhada: topo [L - TOPO, L] e ponta [0, PONTA]; o vão cortado desaparece e o resto desce.
  const vao = corta ? L - TOPO_VISIVEL_M - PONTA_VISIVEL_M : 0;
  const yDe = (z: number): number => (corta && z > PONTA_VISIVEL_M ? z - vao : z);
  const Ld = L - vao;
  const fuste: Vec2[] = [{ x: -r, y: 0 }, { x: r, y: 0 }, { x: r, y: Ld }, { x: -r, y: Ld }];
  p.preencher(fuste, p.paleta.concreto);
  p.linha('contorno-concreto', fuste, { closed: true });
  if (corta) {
    const ym = PONTA_VISIVEL_M + 0.001;
    p.preencher([{ x: -r - p.m(2), y: ym - p.m(2) }, { x: r + p.m(2), y: ym - p.m(2) }, { x: r + p.m(2), y: ym + p.m(2) }, { x: -r - p.m(2), y: ym + p.m(2) }], p.paleta.papel);
    p.ruptura(-r - p.m(2), r + p.m(2), ym - p.m(1.4));
    p.ruptura(-r - p.m(2), r + p.m(2), ym + p.m(1.4));
  }
  const zonaVazia = (z: number): boolean => corta && z > PONTA_VISIVEL_M && z < PONTA_VISIVEL_M + vao;
  const longs = c.base.grupos.filter((g) => g.posicao.papel === 'longitudinal');
  const vistos = new Set<number>();
  for (const g of longs) {
    for (const b of g.barras) {
      const x = b.pts[0]!.u;
      const k = Math.round(x * 1000);
      if (vistos.has(k)) continue;
      vistos.add(k);
      const e = extensao(b, 'z');
      const z0 = e.min;
      const z1 = e.max;
      if (!corta) p.seg('barra', { x, y: z0 }, { x, y: z1 });
      else {
        p.seg('barra', { x, y: Math.max(0, z0) }, { x, y: PONTA_VISIVEL_M - p.m(1.4) });
        p.seg('barra', { x, y: PONTA_VISIVEL_M + p.m(1.4) }, { x, y: yDe(z1) });
      }
    }
  }
  const est = c.base.grupos.find((g) => g.posicao.forma.codigo === 'estriboCircular');
  const zonas = est ? zonasDeEstribo(est.barras.map(comoProjetada)) : [];
  if (est) {
    for (const b of est.barras) {
      const z = b.pts.reduce((a, q) => a + q.z, 0) / b.pts.length;
      if (zonaVazia(z)) continue;
      const e = extensao(b, 'u');
      p.seg('estribo', { x: e.min, y: yDe(z) }, { x: e.max, y: yDe(z) });
    }
  }

  // Níveis de arrasamento (topo) e ponta, comprimento total cotado com a ruptura entre os dois trechos.
  const nv = (z: number): string => String(Math.round(z * 100));
  marcaNivel(p, -r - p.m(30), -r, Ld, `${tx(lang, 'arrasamento')} ${nv(c.zTopo)}`, -1);
  marcaNivel(p, -r - p.m(30), -r, 0, `${tx(lang, 'ponta')} ${nv(c.zPonta)}`, -1);
  p.cotaVSetas(0, Ld, -r - p.m(9), textoCota(L), { lado: 'esq' });
  p.cotaH(-r, r, -p.m(6), `ø${textoCota(2 * r)}`, { abaixo: true });
  // Chamadas: ferragem vertical (FV) e horizontal (FH).
  const xd = r + p.m(6);
  let yT = Ld - p.m(4);
  const passo = p.m(E.texto.corpoMm * 1.8);
  for (const g of longs) {
    const x = g.barras[0]!.pts[0]!.u;
    p.linha('lider', [{ x, y: yDe(Math.max(...g.barras[0]!.pts.map((q) => q.z))) - p.m(3) }, { x: xd, y: yT + p.m(E.texto.corpoMm * 0.37) }]);
    p.texto({ x: xd + p.m(1), y: yT }, `${tx(lang, 'verticais')}: ${chamadaDaPosicao(g.posicao, lang)}`);
    yT -= passo;
  }
  if (est) {
    // No bloco, a posição reúne os estribos de TODAS as estacas do tipo: a vista usa a mesma quantidade total da tabela.
    const porEstaca = est.barras.length;
    const fator = porEstaca > 0 && est.posicao.quantidade >= porEstaca ? est.posicao.quantidade / porEstaca : 1;
    for (const z of zonas) {
      const z0 = yDe(z.sIni);
      const z1 = yDe(z.sFim);
      const qtd = Math.max(1, Math.round(z.n * fator));
      p.cotaV(Math.min(z0, z1), Math.max(z0, z1, Math.min(z0, z1) + 0.05), xd + p.m(1), `${tx(lang, 'horizontais')}: ${chamadaDaPosicao(est.posicao, lang, qtd, espacamentoNominalCm(z, est.posicao.espacamentoCm))}`);
    }
  }
  const nome = `${c.base.tituloMarca} ${tx(lang, 'vista')}`;
  const cb = p.caixa();
  p.titulo({ x: -r, y: cb.maxY + p.m(E.texto.tituloMm + 6) }, nome, textoEscalaImpresso(lang, escala));
  return { id: 'vista', tipo: 'elevacao', titulo: nome, escala, textoEscala: textoEscalaImpresso(lang, escala), lista: p.lista(), caixa: p.caixa() };
}

/**
 * O detalhe da estaca de um bloco (seção e vista), um por tipo de estaca, com as posições do próprio bloco: os desenhos
 * do bloco só mostram a ferragem dele, e a da gaiola aparece aqui.
 */
export function desenhosDasEstacasDoBloco(bloco: ContextoSapata, opcoes?: OpcoesDetalhe): DesenhoDetalhe[] {
  const out: DesenhoDetalhe[] = [];
  const feitos = new Set<string>();
  const tipos = (bloco.tipo.piles ?? []).map((q) => q.pileTypeId);
  const varios = new Set(tipos).size > 1;
  bloco.estacas.forEach((e, i) => {
    const chave = tipos[i] ?? '';
    if (feitos.has(chave)) return;
    const local = (b: BarraLocal): BarraLocal => ({ barra: b.barra, pts: b.pts.map((q) => ({ u: q.u - e.u, v: q.v - e.v, z: q.z + e.abaixoM })) });
    const grupos = bloco.base.grupos
      .map((g) => ({ posicao: g.posicao, barras: g.barras.filter((b) => b.barra.estacaIndice === i).map(local) }))
      .filter((g) => g.barras.length > 0);
    if (grupos.length === 0) return;
    feitos.add(chave);
    const marca = `${tx(bloco.base.lang, 'famEstacas')} ${bloco.base.marca}${varios ? ` ø${Math.round(e.raio * 200)}` : ''}`;
    const barras = grupos.flatMap((g) => g.barras);
    const c: ContextoEstaca = {
      base: { ...bloco.base, marca, tituloMarca: marca, grupos, barras },
      raio: e.raio,
      comprimento: e.abaixoM + e.penetracaoM,
      zTopo: bloco.zBase + e.penetracaoM,
      zPonta: bloco.zBase - e.abaixoM,
      recobrimentoMm: barras.find((b) => b.barra.recobrimentoMm !== undefined)?.barra.recobrimentoMm ?? 25,
    };
    out.push(...[desenharSecao(c, opcoes?.escalaCorte), desenharVista(c, opcoes?.escalaElevacao)].map((d) => ({ ...d, id: `estaca-${feitos.size}-${d.id}` })));
  });
  return out;
}

/**
 * Folha de detalhamento de uma estaca: seção circular com gaiola, cobrimento e diâmetro, vista longitudinal com ruptura,
 * arrasamento e ponta, forma do estribo circular e resumo de aço com o volume de concreto. Função pura com cache.
 */
export function detalharEstaca(project: Project, estacaId: string, opcoes: OpcoesDetalhe = {}): DetalheElemento {
  const pile = project.elements[estacaId];
  if (!pile || !isPile(pile)) return { elementoId: estacaId, marca: estacaId, desenhos: [], avisos: ['nao-e-estaca'] };
  opcoes = opcoesComEscalasDaPeca(project, estacaId, opcoes);
  const tipo = findPileType(project, pile.typeId);
  const armadura = gerarArmaduraEstrutural(project, pile);
  return comCache(pile, chaveOpcoes(opcoes, project), [pile, tipo, armadura, project.levels], () => {
    const c = montarContexto(project, estacaId, opcoes);
    if (!c) return { elementoId: estacaId, marca: estacaId, desenhos: [], avisos: ['nao-e-estaca'] };
    if (c.base.avisos.includes('sem-armadura')) return { elementoId: estacaId, marca: c.base.marca, desenhos: [], avisos: c.base.avisos };
    const principais: DesenhoDetalhe[] = [desenharSecao(c, opcoes.escalaCorte), desenharVista(c, opcoes.escalaElevacao)];
    const resto: DesenhoDetalhe[] = [];
    resto.push(...desenhosDeDobramento(project, estacaId, c.base.lang, c.base.perfil, undefined, opcoes.escalaForma));
    resto.push(...desenhosDasTabelas(project, estacaId, c.base.marca, c.base.lang, c.base.perfil, opcoes.perdaPct, Math.PI * c.raio * c.raio * c.comprimento, true, undefined, undefined, opcoes.escalaGanchos));
    const linhas = [principais.map(blocoDe), ...comporBlocosQuebrando(resto.map(blocoDe), 420)];
    const { desenhos, composicao } = comporBlocosEmLinhas(linhas);
    return { elementoId: estacaId, marca: c.base.marca, desenhos, composicao, avisos: c.base.avisos };
  });
}
