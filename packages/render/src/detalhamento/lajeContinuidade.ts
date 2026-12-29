import { faixaEstrutural, findBeamType, isBeam, isSlab, type Beam, type Project, type Slab } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import { chamadaDaPosicao, corDaMalha } from './chamadas.ts';
import { extensao, type GrupoBarras } from './baseElemento.ts';
import { ESTILO_DESENHO_DETALHAMENTO, textoCota, textoCotaMm } from './estilo.ts';
import { Pincel } from './pincel.ts';
import { direcaoDoGrupo, malhasPorDirecao } from './sapataContexto.ts';
import { tx } from './textos.ts';
import type { DesenhoDetalhe } from './tipos.ts';
import type { ContextoLaje } from './laje.ts';
import { marcaDaPeca } from './iguais.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;
const VISIVEL = 0.6;

interface Apoio {
  /** Eixo da seção: 'u' quando o apoio corre ao longo de v (a seção corta em u), ou 'v'. */
  corte: 'u' | 'v';
  /** Posição do eixo do apoio no eixo de corte (coordenada local) e lado da laje: -1 laje à esquerda do apoio, +1 à direita. */
  eixo: number;
  lado: -1 | 1;
  viga: { marca: string; largura: number; altura: number } | null;
  vizinha: { marca: string; espessura: number } | null;
}

const marcaDe = (project: Project, e: Parameters<typeof marcaDaPeca>[0]): string => marcaDaPeca(e, project);

/**
 * Procura o apoio da laje: a viga do mesmo nível que corre ao longo de uma borda do retângulo envolvente (até 25 cm) e a laje
 * vizinha que toca a mesma borda. Sem viga nem vizinha, a borda mais distante da origem vira um apoio genérico.
 */
function acharApoio(project: Project, slab: Slab, c: ContextoLaje): Apoio {
  const W = c.larguraU;
  const H = c.larguraV;
  const bordas: { corte: 'u' | 'v'; coord: number; lado: -1 | 1 }[] = [
    { corte: 'u', coord: W, lado: -1 },
    { corte: 'u', coord: 0, lado: 1 },
    { corte: 'v', coord: H, lado: -1 },
    { corte: 'v', coord: 0, lado: 1 },
  ];
  const vigas = Object.values(project.elements).filter((e): e is Beam => isBeam(e) && e.levelId === slab.levelId);
  const outras = Object.values(project.elements).filter((e): e is Slab => isSlab(e) && e.id !== slab.id && e.levelId === slab.levelId);
  let melhor: Apoio | null = null;
  let melhorDist = Infinity;
  for (const b of bordas) {
    for (const v of vigas) {
      const [la, lb] = [c.local(v.a), c.local(v.b)];
      const ax = [la.x, la.y];
      const bx = [lb.x, lb.y];
      // A viga corre ao longo da borda: nos dois pontos a coordenada do eixo de corte é praticamente a mesma.
      const k = b.corte === 'u' ? 0 : 1;
      const paralelo = Math.abs(ax[k]! - bx[k]!) < 0.05;
      const dist = Math.abs(ax[k]! - b.coord);
      if (paralelo && dist < 0.25 && dist < melhorDist) {
        const tipo = findBeamType(project, v.typeId);
        melhorDist = dist;
        melhor = { corte: b.corte, eixo: ax[k]!, lado: b.lado, viga: { marca: marcaDe(project, v), largura: tipo.width, altura: tipo.depth }, vizinha: null };
      }
    }
  }
  const escolhido: Apoio = melhor ?? { corte: bordas[0]!.corte, eixo: bordas[0]!.coord, lado: bordas[0]!.lado, viga: null, vizinha: null };
  // Laje vizinha: tem vértice sobre a reta do apoio, do outro lado.
  for (const o of outras) {
    const cotas = o.boundary.map((q) => (escolhido.corte === 'u' ? c.local(q).x : c.local(q).y) - escolhido.eixo);
    const toca = cotas.some((d) => Math.abs(d) < 0.3);
    const lado = cotas.some((d) => d * escolhido.lado < -0.2);
    if (toca && lado) {
      const tipo = project.slabTypes[o.typeId];
      escolhido.vizinha = { marca: marcaDe(project, o), espessura: tipo ? faixaEstrutural(tipo).espessura : c.espessura };
      break;
    }
  }
  return escolhido;
}

const zMedio = (g: GrupoBarras): number => {
  const b = g.barras[0]!;
  return b.pts.reduce((a, q) => a + q.z, 0) / b.pts.length;
};

const ehSuperior = (g: GrupoBarras): boolean => g.barras[0]!.barra.face === 'superior' || (g.barras[0]!.barra.face !== 'inferior' && zMedio(g) > 0.06);

/**
 * Detalhe da armadura superior sobre o apoio da laje, como o detalhe típico da referência: vista frontal com a laje, a viga
 * de apoio (e a laje vizinha, quando existe no modelo), a barra negativa em linha grossa com o gancho e a armadura da outra
 * direção em pontos, e a planta baixa com as mesmas barras. Só mostra a armadura que o app gera; devolve `null` sem armadura
 * superior.
 */
export function desenharContinuidade(project: Project, c: ContextoLaje): DesenhoDetalhe | null {
  const { lang, perfil } = c.base;
  const escala = c.escalaContinuidade;
  const sup = malhasPorDirecao(c.base.grupos).filter((g) => ehSuperior(g));
  if (sup.length === 0) return null;
  const ap = acharApoio(project, c.slab, c);
  // Só as barras que de fato chegam ao apoio entram no detalhe (a primeira do grupo pode estar longe dele).
  const noApoio = (g: GrupoBarras): GrupoBarras['barras'][number] | undefined =>
    g.barras.find((b) => {
      const e = extensao(b, ap.corte);
      return e.min <= ap.eixo + 0.3 && e.max >= ap.eixo - 0.3;
    });
  const atravessam = sup.filter((g) => direcaoDoGrupo(g) === ap.corte && noApoio(g));
  const distribuicao = sup.filter((g) => direcaoDoGrupo(g) !== ap.corte);
  const p = new Pincel(escala, perfil);
  const T = c.espessura;
  const bw = ap.viga?.largura ?? 0.15;
  const bd = ap.viga ? Math.max(ap.viga.altura, T + 0.05) : 0;
  const lado = ap.lado;
  const X = (q: number): number => (q - ap.eixo);
  // Contorno da seção: laje do lado `lado`, viga embaixo e, se houver, a laje vizinha do outro lado.
  const far = lado * VISIVEL;
  const perto = lado * (bw / 2);
  const outra = ap.vizinha ? -lado * VISIVEL : -perto;
  const Tv = ap.vizinha ? ap.vizinha.espessura : T;
  const fundo: Vec2[] = [{ x: far, y: 0 }, { x: perto, y: 0 }, ...(ap.viga ? [{ x: perto, y: T - bd }, { x: -perto, y: T - bd }] : []), { x: -perto, y: 0 }, { x: outra, y: 0 }];
  p.preencher([...fundo, { x: outra, y: Tv }, { x: far, y: T }], p.paleta.concreto);
  p.linha('contorno-concreto', fundo);
  p.linha('contorno-concreto', [{ x: far, y: T }, { x: outra, y: Tv }]);
  p.linha('contorno-concreto', [{ x: outra, y: 0 }, { x: outra, y: Tv }]);
  // O eixo começa no fundo da viga: não cruza a cota da largura (posta abaixo dela).
  if (ap.viga) p.tracoPonto({ x: 0, y: T - bd }, { x: 0, y: T + p.m(10) });

  // Barras que atravessam o apoio (negativas): linha grossa, com a perna do gancho para baixo no fim junto ao apoio.
  const alvos: { texto: string; ponto: Vec2 }[] = [];
  for (const g of atravessam) {
    const b = noApoio(g)!;
    const e = extensao(b, ap.corte);
    const z = zMedio(g);
    const x0 = Math.max(X(e.min), -VISIVEL);
    const x1 = Math.min(X(e.max), VISIVEL);
    const perna = Math.min(...g.posicao.forma.cotasMm) / 1000;
    const proximo = lado === -1 ? x1 : x0;
    const gancho = g.posicao.forma.codigo !== 'reta' && perna > 0 ? [{ x: proximo, y: z - perna }] : [];
    const linha = lado === -1 ? [{ x: x0, y: z }, { x: x1, y: z }, ...gancho] : [...gancho, { x: x0, y: z }, { x: x1, y: z }];
    p.linha(corDaMalha(g), linha);
    alvos.push({ texto: chamadaDaPosicao(g.posicao, lang, g.barras.length), ponto: { x: lado === -1 ? x0 + (x1 - x0) * 0.3 : x1 - (x1 - x0) * 0.3, y: z } });
  }
  // Barras da outra direção: aparecem em ponto, nas posições em que cruzam o corte.
  for (const g of distribuicao) {
    const z = zMedio(g);
    const raio = g.barras[0]!.barra.raioM ?? g.barras[0]!.barra.bitolaMm / 2000;
    let ultimo: Vec2 | null = null;
    for (const b of g.barras) {
      const q = b.pts[0]![ap.corte];
      const x = X(q);
      if (Math.abs(x) <= VISIVEL && x * lado >= 0) {
        p.ponto({ x, y: z }, raio, corDaMalha(g) === 'barra-negativa' ? p.paleta.negativa : p.paleta.barra);
        ultimo = { x, y: z };
      }
    }
    if (ultimo) alvos.push({ texto: chamadaDaPosicao(g.posicao, lang, g.barras.length), ponto: ultimo });
  }
  alvos.sort((a, b) => b.ponto.y - a.ponto.y);
  const passo = p.m(E.texto.corpoMm * 1.8);
  const xTxt = VISIVEL + p.m(16);
  alvos.forEach((a, i) => {
    const y = T + p.m(8) + (alvos.length - 1 - i) * passo;
    p.linha('lider', [a.ponto, { x: xTxt - p.m(1), y: y + p.m(E.texto.corpoMm * 0.37) }]);
    p.texto({ x: xTxt, y }, a.texto);
  });
  // Nomes: laje, vizinha e viga; cotas da espessura e da viga.
  const nomeLaje = `${tx(lang, 'laje')} ${c.base.marca}`;
  p.texto({ x: far * 0.5, y: -p.m(E.texto.corpoMm + 2) }, nomeLaje, { center: true, fontMm: E.texto.notaMm });
  if (ap.vizinha) p.texto({ x: outra * 0.5, y: -p.m(E.texto.corpoMm + 2) }, `${tx(lang, 'laje')} ${ap.vizinha.marca}`, { center: true, fontMm: E.texto.notaMm });
  const xEsq = Math.min(far, outra);
  // Espessura com o mesmo valor da planta e do corte (14,5 não arredonda para 15).
  p.cotaV(0, T, xEsq - p.m(5), textoCotaMm(T * 1000, lang), { lado: 'esq' });
  if (ap.viga) {
    p.texto({ x: bw / 2 + p.m(2), y: T - bd + p.m(1) }, `${tx(lang, 'viga')} ${ap.viga.marca}`, { fontMm: E.texto.notaMm });
    p.cotaH(-bw / 2, bw / 2, T - bd - p.m(4), textoCota(bw), { abaixo: true });
  } else p.texto({ x: 0, y: -p.m(E.texto.corpoMm + 2) }, tx(lang, 'apoio'), { center: true, fontMm: E.texto.notaMm });

  // Planta baixa: a mesma faixa de laje vista de cima, com as barras que atravessam e as da outra direção.
  const hP = 0.9;
  const y0 = -(bd > 0 ? bd - T : 0) - p.m(34) - hP;
  const xa = far;
  p.linha('contorno-concreto', [{ x: xa, y: y0 }, { x: outra, y: y0 }, { x: outra, y: y0 + hP }, { x: xa, y: y0 + hP }], { closed: true });
  if (ap.viga) {
    p.linha('contorno-concreto', [{ x: -bw / 2, y: y0 }, { x: -bw / 2, y: y0 + hP }]);
    p.linha('contorno-concreto', [{ x: bw / 2, y: y0 }, { x: bw / 2, y: y0 + hP }]);
  }
  p.tracoPonto({ x: 0, y: y0 - p.m(4) }, { x: 0, y: y0 + hP + p.m(4) });
  for (const g of distribuicao) {
    const xs = g.barras.map((b) => X(b.pts[0]![ap.corte])).filter((x) => Math.abs(x) <= VISIVEL && x * lado >= 0);
    for (const x of xs) p.linha('estribo', [{ x, y: y0 }, { x, y: y0 + hP }]);
  }
  const planMaxX = Math.max(xa, outra);
  const planMaxY = y0 + hP;
  // As chamadas da planta ficam fora do concreto e das barras: à direita da faixa, alinhadas à própria barra.
  const xRot = planMaxX + p.m(4);
  atravessam.forEach((g, i) => {
    const e = extensao(noApoio(g)!, ap.corte);
    const yy = y0 + hP * ((i + 1) / (atravessam.length + 1));
    p.linha(corDaMalha(g), [{ x: Math.max(X(e.min), -VISIVEL), y: yy }, { x: Math.min(X(e.max), VISIVEL), y: yy }]);
    p.linha('lider', [{ x: Math.min(X(e.max), VISIVEL), y: yy }, { x: planMaxX + p.m(2), y: yy }, { x: xRot - p.m(1), y: yy }]);
    p.texto({ x: xRot, y: yy - p.m(E.texto.corpoMm * 0.37) }, chamadaDaPosicao(g.posicao, lang, g.barras.length));
  });
  distribuicao.forEach((g, i) => {
    const y = planMaxY + p.m(4 + i * (E.texto.corpoMm + 1.5));
    p.texto({ x: xRot, y }, chamadaDaPosicao(g.posicao, lang, g.barras.length));
  });
  // O nome do eixo fica acima de todas as chamadas da vista frontal (fora da laje, da viga e dos textos).
  if (ap.viga) {
    const topoChamadas = T + p.m(8) + Math.max(0, alvos.length - 1) * passo + p.m(E.texto.corpoMm * 0.8);
    p.texto({ x: far, y: topoChamadas + p.m(5) }, tx(lang, 'eixoViga'), { fontMm: E.texto.notaMm });
  }
  const nome = `${tx(lang, 'continuidadeNegativa')}`;
  const cb = p.caixa();
  p.titulo({ x: cb.minX, y: cb.maxY + p.m(E.texto.tituloMm + 6) }, nome, '');
  p.texto({ x: xEsq, y: y0 - p.m(E.texto.corpoMm + 6) }, tx(lang, 'planta'), { fontMm: E.texto.notaMm });
  // A legenda da vista frontal fica abaixo do fundo da viga/laje, sem cruzar o nome da viga.
  const yFundo = Math.min(0, T - bd);
  p.texto({ x: xEsq, y: yFundo - p.m(E.texto.corpoMm + 8) }, tx(lang, 'vistaFrontal'), { fontMm: E.texto.notaMm });
  return { id: 'continuidade', tipo: 'corte', titulo: nome, escala, textoEscala: `${tx(lang, 'escala')} 1:${escala}`, lista: p.lista(), caixa: p.caixa() };
}
