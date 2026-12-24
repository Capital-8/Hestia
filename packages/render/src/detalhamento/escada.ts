import type { Vec2 } from '@hestia/geom';
import {
  barrasDoElemento,
  chavePosicaoBarra,
  contornoDoPatamar,
  gerarArmaduraEstrutural,
  lancesDaEscada,
  vizinhosDaEscada,
  volumeConcretoEscada,
  isStair,
  posicoesComBarrasDoElemento,
  posicoesDoElemento,
  stairBaseZ,
  stairTopZ,
  type ArmaduraBarra,
  type LanceEscada,
  type Project,
  type Stair,
} from '@hestia/model';
import { chaveOpcoes, comCache } from './cacheDetalhe.ts';
import { chamadaDaPosicao } from './chamadas.ts';
import { desenharCorteEscada } from './escadaCorte.ts';
import { blocoDe, comporBlocosEmLinhas, comporBlocosQuebrando } from './compor.ts';
import { ESTILO_DESENHO_DETALHAMENTO } from './estilo.ts';
import { desenhosDeDobramento } from './formaDetalhe.ts';
import { Pincel } from './pincel.ts';
import { marcaCorteGen } from './simbolos.ts';
import { desenhosDasTabelas, desenharTabelaFerros, desenharTabelaPesos, type DadosTabelaElemento } from './tabelaFerrosDesenho.ts';
import { textoEscalaImpresso, tx } from './textos.ts';
import type { DesenhoDetalhe, DetalheElemento, OpcoesDetalhe } from './tipos.ts';
import { marcasDeExibicao } from './marcas.ts';
import { opcoesComEscalasDaPeca } from './escalasDetalhamento.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;
const LARGURA_ALVO_MM = 420;

function desenharPlantaEscada(
  project: Project,
  stair: Stair,
  marca: string,
  opcoes: OpcoesDetalhe,
  lances: readonly LanceEscada[],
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
  for (const l of lances) {
    const poly = [l.ponto(0, 0), l.ponto(l.L, 0), l.ponto(l.L, 1), l.ponto(0, 1)];
    for (const q of poly) considerar(q);
    poligonos.push(poly);
  }
  for (const c of stair.components) {
    if (c.kind !== 'landing') continue;
    const poly = contornoDoPatamar(c);
    if (poly.length < 3) continue;
    for (const q of poly) considerar(q);
    poligonos.push(poly);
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
  for (const l of lances) {
    const c0 = plano(l.ponto(0, 0.5));
    const c1 = plano(l.ponto(l.L, 0.5));
    const letra = String.fromCharCode(65 + (l.indice % 26));
    // Junto de um patamar a marca fica para dentro do lance, para as letras dos dois cortes não se sobreporem.
    const extNa = (lado: -1 | 1): number => (stair.components[l.ci + lado]?.kind === 'landing' ? -p.m(E.simbolo.marcaCorteMm + 1) : p.m(7));
    const extA = extNa(-1);
    const extB = extNa(1);
    const aExt = { x: c0.x - l.eixo.x * extA, y: c0.y - l.eixo.y * extA };
    const bExt = { x: c1.x + l.eixo.x * extB, y: c1.y + l.eixo.y * extB };
    p.linha('simbolo-corte', [aExt, bExt], { mm: 0.18 });
    const seta = { x: -l.eixo.y, y: l.eixo.x };
    marcaCorteGen(p, aExt, { x: -l.eixo.x, y: -l.eixo.y }, seta, letra);
    marcaCorteGen(p, bExt, { x: l.eixo.x, y: l.eixo.y }, seta, letra);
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
  const marca = marcasDeExibicao(project).get(stair.id) ?? stair.id;
  // O corte mostra as vigas, lajes e pisos reais: mexer neles refaz a folha.
  const vizinhos = tipo ? vizinhosDaEscada(project, stair, stairBaseZ(project, stair), stairTopZ(project, stair)) : null;
  return comCache(stair, chaveOpcoes(opcoes, project), [stair, tipo, armadura, project.levels, project.stairTypes, ...(vizinhos?.deps ?? [])], () => {
    if (!tipo || !vizinhos) return { elementoId: escadaId, marca, desenhos: [], avisos: ['sem-armadura'] };
    const z0 = stairBaseZ(project, stair);
    const z1 = stairTopZ(project, stair);
    const lances = lancesDaEscada(stair, tipo, z0, z1);
    const planta = desenharPlantaEscada(project, stair, marca, opcoes, lances);
    const cortes = lances.map((l) => desenharCorteEscada(project, stair, tipo, marca, opcoes, l, lances, vizinhos));
    const volume = volumeConcretoEscada(stair, tipo, z0, z1);
    const resto: DesenhoDetalhe[] = [];
    // As barras dos lances já saem desdobradas junto do corte: aqui só o que não estiver lá.
    const noCorte = new Set(barrasDoElemento(project, escadaId).filter((b) => b.lanceIndice !== undefined).map((b) => chavePosicaoBarra(b)));
    const formas = desenhosDeDobramento(project, escadaId, opcoes.lang ?? project.lang ?? 'pt', opcoes.perfil ?? 'mono', undefined, opcoes.escalaForma);
    const numeros = new Set(posicoesComBarrasDoElemento(project, escadaId).filter((x) => noCorte.has(x.posicao.chave)).map((x) => `forma-N${x.posicao.numero}`));
    resto.push(...formas.filter((d) => !numeros.has(d.id)));
    resto.push(...tabelasDaEscada(project, escadaId, marca, opcoes.lang, opcoes.perfil, opcoes.perdaPct, volume, opcoes.escalaGanchos));
    const linhas = [[blocoDe(planta), ...cortes.map(blocoDe)], ...comporBlocosQuebrando(resto.map(blocoDe), LARGURA_ALVO_MM)];
    const { desenhos, composicao } = comporBlocosEmLinhas(linhas);
    return { elementoId: escadaId, marca, desenhos, composicao, avisos: [] };
  });
}
