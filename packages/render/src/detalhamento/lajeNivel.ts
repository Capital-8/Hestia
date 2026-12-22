import { barrasDoElemento, findBeamType, gerarArmaduraEstrutural, isBeam, isSlab, type Beam, type Project, type Slab } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import { chaveOpcoes, comCache } from './cacheDetalhe.ts';
import { chamadaDaPosicao } from './chamadas.ts';
import { extensao, type BarraLocal, type GrupoBarras } from './baseElemento.ts';
import { blocoDe, comporBlocosEmLinhas } from './compor.ts';
import { ESTILO_DESENHO_DETALHAMENTO, larguraTextoMm, textoCota, textoCotaMm, textoTrecho } from './estilo.ts';
import { cotasComPernas, formaDaPosicao } from './formaTrechos.ts';
import { montarContextoLaje, type ContextoLaje } from './laje.ts';
import { Pincel } from './pincel.ts';
import { direcaoDoGrupo, malhasPorDirecao } from './sapataContexto.ts';
import { textoEscalaImpresso, tx } from './textos.ts';
import type { DesenhoDetalhe, DetalheElemento, OpcoesDetalhe } from './tipos.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;
const ESCALA = 50;

/** Trecho de uma posição: as barras de mesmo comprimento que se sucedem lado a lado (uma faixa da laje). */
interface Trecho {
  grupo: GrupoBarras;
  barras: BarraLocal[];
  dir: 'u' | 'v';
}

const cruzDe = (dir: 'u' | 'v'): 'u' | 'v' => (dir === 'u' ? 'v' : 'u');

/** Divide as barras de um grupo em faixas contínuas: mesmo começo e fim ao longo da barra e sem vão maior que o espaçamento. */
function faixasDoGrupo(g: GrupoBarras): Trecho[] {
  const dir = direcaoDoGrupo(g);
  const cruz = cruzDe(dir);
  const porExtensao = new Map<string, BarraLocal[]>();
  for (const b of g.barras) {
    const e = extensao(b, dir);
    const k = `${Math.round(e.min * 10)}|${Math.round(e.max * 10)}`;
    const l = porExtensao.get(k);
    if (l) l.push(b);
    else porExtensao.set(k, [b]);
  }
  const passo = (g.posicao.espacamentoCm ?? 20) / 100;
  const out: Trecho[] = [];
  for (const lista of porExtensao.values()) {
    const ord = [...lista].sort((a, b) => extensao(a, cruz).min - extensao(b, cruz).min);
    let atual: BarraLocal[] = [];
    for (const b of ord) {
      const ant = atual[atual.length - 1];
      if (ant && extensao(b, cruz).min - extensao(ant, cruz).min > passo * 1.6) {
        out.push({ grupo: g, barras: atual, dir });
        atual = [];
      }
      atual.push(b);
    }
    if (atual.length) out.push({ grupo: g, barras: atual, dir });
  }
  return out;
}

interface Caixa {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const cruza = (a: Caixa, b: Caixa): boolean => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

interface LajeDoNivel {
  c: ContextoLaje;
  /** Deslocamento do quadro local da laje para o quadro da planta. */
  origem: Vec2;
}

const marcaDe = (e: { marca?: string; mark?: string; id: string }): string => e.marca ?? (e.mark ? e.mark : e.id);

const ehSuperior = (b: BarraLocal): boolean => b.barra.face === 'superior' || (b.barra.face !== 'inferior' && b.pts.reduce((a, q) => a + q.z, 0) / b.pts.length > 0.06);

/** Quanto a barra `a0..a1` sobrepõe uma já posta, quando é emenda (sobreposição curta nas pontas, não barras paralelas). */
function sobreposicao(o: { a0: number; a1: number }, a0: number, a1: number): number {
  const s = Math.min(a1, o.a1) - Math.max(a0, o.a0);
  return s > 0.05 && s < 1.6 && (a0 > o.a0 + 1) === (a1 > o.a1 + 1) && Math.abs(a0 - o.a0) > 1 ? s : 0;
}

function pontoNoContorno(q: Vec2, anel: readonly Vec2[]): boolean {
  let dentro = false;
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const a = anel[i]!;
    const b = anel[j]!;
    if (a.y > q.y !== b.y > q.y && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) dentro = !dentro;
  }
  return dentro;
}

/** Planta de uma face com todas as lajes do nível: uma barra representativa por faixa, cotada, com a faixa que ela cobre. */
function desenharFace(project: Project, lajes: readonly LajeDoNivel[], vigas: readonly Beam[], face: 'inf' | 'sup', nomeNivel: string, base: Vec2, lang: ContextoLaje['base']['lang'], perfil: ContextoLaje['base']['perfil']): DesenhoDetalhe | null {
  const trechos = lajes.map((l) => ({
    l,
    faixas: malhasPorDirecao(l.c.base.grupos)
      .filter((g) => ehSuperior(g.barras[0]!) === (face === 'sup'))
      .flatMap(faixasDoGrupo),
  }));
  if (trechos.every((t) => t.faixas.length === 0)) return null;
  const p = new Pincel(ESCALA, perfil);
  const loc = (q: Vec2): Vec2 => ({ x: q.x - base.x, y: q.y - base.y });
  for (const v of vigas) {
    const larg = findBeamType(project, v.typeId).width;
    const d = Math.hypot(v.b.x - v.a.x, v.b.y - v.a.y) || 1;
    const n = { x: (-(v.b.y - v.a.y) / d) * (larg / 2), y: ((v.b.x - v.a.x) / d) * (larg / 2) };
    const ret = [{ x: v.a.x + n.x, y: v.a.y + n.y }, { x: v.b.x + n.x, y: v.b.y + n.y }, { x: v.b.x - n.x, y: v.b.y - n.y }, { x: v.a.x - n.x, y: v.a.y - n.y }].map(loc);
    p.linha('contorno-concreto', ret, { closed: true, mm: 0.18 });
  }
  for (const l of lajes) p.linha('contorno-concreto', l.c.slab.boundary.map(loc), { closed: true });

  const ocupadas: Caixa[] = [];
  const livre = (c: Caixa): boolean => !ocupadas.some((o) => cruza(c, o));
  /** Barras representativas já postas (quadro da planta): para os rótulos desviarem e para achar as emendas. */
  const postas: { dir: 'u' | 'v'; a0: number; a1: number; k: number; k0: number; k1: number; bitola: number; laje: Slab }[] = [];

  const papel = face === 'sup' ? 'barra-negativa' : 'barra';
  for (const { l, faixas } of trechos) {
    for (const t of faixas) {
      const cruz = cruzDe(t.dir);
      const ks = t.barras.map((b) => extensao(b, cruz).min).sort((a, b) => a - b);
      const eixoBarra = t.dir === 'u' ? l.origem.x : l.origem.y;
      const eixoCruz = t.dir === 'u' ? l.origem.y : l.origem.x;
      const e = extensao(t.barras[0]!, t.dir);
      const a0 = e.min + eixoBarra;
      const a1 = e.max + eixoBarra;
      const k0 = ks[0]! + eixoCruz;
      const k1 = ks[ks.length - 1]! + eixoCruz;
      const txt = chamadaDaPosicao(t.grupo.posicao, lang, t.barras.length);
      const cotas = cotasComPernas(formaDaPosicao(t.barras[0]!.barra, t.grupo.posicao.comprimentoUnitarioCm));
      const somaTrechos = cotas
        ? [cotas.inicio, cotas.principal, cotas.fim].filter((v): v is number => v !== undefined).map((v) => textoTrecho(v, lang)).join(' + ')
        : '';
      // A numeração é a de cada laje (a das tabelas dela): com mais de uma laje na planta, o trecho diz de qual é.
      const trechoTxt = lajes.length > 1 ? [somaTrechos, marcaDe(l.c.slab)].filter(Boolean).join('  ·  ') : somaTrechos;
      const larg = p.m(Math.max(larguraTextoMm(txt, E.texto.corpoMm), larguraTextoMm(trechoTxt, E.texto.notaMm)));
      // Barra que emenda numa já posta: representada logo ao lado dela, para o transpasse aparecer e ser cotado.
      const bitola = t.grupo.posicao.bitolaMm;
      const emendada = postas.find((o) => o.dir === t.dir && o.laje === l.c.slab && o.bitola === bitola && o.k0 < k1 + 0.05 && o.k1 > k0 - 0.05 && sobreposicao(o, a0, a1) > 0);
      const kEmenda = emendada ? Math.min(k1, Math.max(k0, emendada.k + p.m(2.4))) : null;
      // Posição da barra representativa dentro da faixa e do texto ao longo dela: a primeira combinação livre.
      const meio = t.dir === 'u' ? 0.42 : 0.58;
      const fracs = [meio, 0.5, 0.3, 0.7, 0.18, 0.82, 0.06, 0.94];
      let escolhido: { k: number; s: number; caixa: Caixa } | null = null;
      for (const f of fracs) {
        const k = kEmenda ?? ks[Math.round(f * (ks.length - 1))]! + eixoCruz;
        for (const g of [0.5, 0.3, 0.7, 0.2, 0.8]) {
          const s = a0 + (a1 - a0) * g;
          const caixa: Caixa =
            t.dir === 'u'
              ? { x0: s - larg / 2, x1: s + larg / 2, y0: k - p.m(E.texto.notaMm + 1.4), y1: k + p.m(E.texto.corpoMm + 1) }
              : { x0: k - p.m(E.texto.corpoMm + 1), x1: k + p.m(E.texto.notaMm + 1.4), y0: s - larg / 2, y1: s + larg / 2 };
          if (livre(caixa)) {
            escolhido = { k, s, caixa };
            break;
          }
        }
        if (escolhido) break;
      }
      if (!escolhido) {
        const k = kEmenda ?? ks[Math.round(meio * (ks.length - 1))]! + eixoCruz;
        const s = (a0 + a1) / 2;
        escolhido = { k, s, caixa: { x0: s, x1: s, y0: k, y1: k } };
      }
      ocupadas.push(escolhido.caixa);
      const { k, s } = escolhido;
      const P = (ao: number, cr: number): Vec2 => loc(t.dir === 'u' ? { x: ao, y: cr } : { x: cr, y: ao });
      p.linha(papel, [P(a0, k), P(a1, k)]);
      // Dobra nas pontas, rebatida no plano (só a marca da perna; o valor está no texto).
      if (cotas?.inicio !== undefined) p.linha(papel, [P(a0, k), P(a0, k - p.m(2))]);
      if (cotas?.fim !== undefined) p.linha(papel, [P(a1, k), P(a1, k - p.m(2))]);
      const q = P(s, k);
      if (t.dir === 'u') {
        p.texto({ x: q.x, y: q.y + p.m(0.9) }, txt, { center: true });
        if (trechoTxt) p.texto({ x: q.x, y: q.y - p.m(E.texto.notaMm + 0.4) }, trechoTxt, { center: true, fontMm: E.texto.notaMm });
      } else {
        p.textoVertical(q.x - p.m(E.texto.corpoMm * 0.6 + 0.6), q.y, txt);
        if (trechoTxt) p.textoVertical(q.x + p.m(E.texto.notaMm * 0.6 + 0.6), q.y, trechoTxt, { fontMm: E.texto.notaMm });
      }
      // Transpasse com a barra em que emenda: os limites do trecho sobreposto e o comprimento.
      if (emendada) {
        const de = Math.max(a0, emendada.a0);
        const ate = Math.min(a1, emendada.a1);
        const alto = Math.max(k, emendada.k) + p.m(1.4);
        p.linha('cota', [P(de, alto), P(ate, alto)]);
        for (const x of [de, ate]) {
          p.linha('cota', [P(x, Math.min(k, emendada.k) - p.m(0.8)), P(x, alto + p.m(0.8))]);
          p.tique(P(x, alto));
        }
        const rotulo = `${tx(lang, 'emenda')} ${textoCota(ate - de)}`;
        if (t.dir === 'u') {
          const c = P((de + ate) / 2, alto);
          p.texto({ x: c.x, y: c.y + p.m(0.7) }, rotulo, { center: true, fontMm: E.texto.notaMm });
        } else {
          const c = P((de + ate) / 2, alto);
          p.textoVertical(c.x + p.m(E.texto.notaMm * 0.8 + 0.4), c.y, rotulo, { fontMm: E.texto.notaMm });
        }
      }
      postas.push({ dir: t.dir, a0, a1, k, k0, k1, bitola, laje: l.c.slab });
      // Faixa coberta pela posição: linha fina atravessada, com os limites, a largura e o ponto na barra representada.
      if (ks.length > 1) {
        const ao = a0 + (a1 - a0) * (t.dir === 'u' ? 0.12 : 0.88);
        p.linha('cota', [P(ao, k0), P(ao, k1)]);
        p.tique(P(ao, k0));
        p.tique(P(ao, k1));
        p.ponto(P(ao, k), 0, p.paleta.cota);
        const largura = textoCota(k1 - k0);
        const meia = p.m(larguraTextoMm(largura, E.texto.notaMm)) / 2;
        const alt = p.m(E.texto.notaMm + 0.6);
        for (const f of [0.28, 0.72, 0.5, 0.12, 0.88]) {
          const c = k0 + (k1 - k0) * f;
          const caixa: Caixa = t.dir === 'u' ? { x0: ao - alt, x1: ao, y0: c - meia, y1: c + meia } : { x0: c - meia, x1: c + meia, y0: ao, y1: ao + alt };
          if (Math.abs(c - k) < p.m(3) || (!livre(caixa) && f !== 0.88)) continue;
          ocupadas.push(caixa);
          const q2 = P(ao, c);
          if (t.dir === 'u') p.textoVertical(q2.x - p.m(E.texto.notaMm * 0.6), q2.y, largura, { fontMm: E.texto.notaMm });
          else p.texto({ x: q2.x, y: q2.y + p.m(0.7) }, largura, { center: true, fontMm: E.texto.notaMm });
          break;
        }
      }
    }
  }

  // Marca e espessura de cada laje num ponto sem barra, viga nem texto.
  const caixasDasVigas: Caixa[] = vigas.map((v) => {
    const meia = findBeamType(project, v.typeId).width / 2;
    return { x0: Math.min(v.a.x, v.b.x) - meia, x1: Math.max(v.a.x, v.b.x) + meia, y0: Math.min(v.a.y, v.b.y) - meia, y1: Math.max(v.a.y, v.b.y) + meia };
  });
  for (const l of lajes) {
    const xs = l.c.slab.boundary.map((q) => q.x);
    const ys = l.c.slab.boundary.map((q) => q.y);
    const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const meiaL = p.m(6);
    const acima = p.m(E.texto.corpoMm + 0.6);
    const abaixo = p.m(E.texto.corpoMm * 1.6);
    let lugar: Vec2 | null = null;
    for (const fy of [0.82, 0.68, 0.3, 0.18, 0.55, 0.9, 0.42]) {
      for (const fx of [0.18, 0.32, 0.68, 0.82, 0.5, 0.08, 0.92]) {
        const q = { x: minX + (maxX - minX) * fx, y: minY + (maxY - minY) * fy };
        if (!pontoNoContorno(q, l.c.slab.boundary)) continue;
        const caixa: Caixa = { x0: q.x - meiaL, x1: q.x + meiaL, y0: q.y - abaixo, y1: q.y + acima };
        const cortaBarra = postas.some((o) =>
          o.dir === 'u' ? o.k > caixa.y0 && o.k < caixa.y1 && o.a0 < caixa.x1 && o.a1 > caixa.x0 : o.k > caixa.x0 && o.k < caixa.x1 && o.a0 < caixa.y1 && o.a1 > caixa.y0,
        );
        if (!cortaBarra && livre(caixa) && !caixasDasVigas.some((v) => cruza(caixa, v))) {
          lugar = q;
          break;
        }
      }
      if (lugar) break;
    }
    const q = loc(lugar ?? { x: minX + (maxX - minX) * 0.18, y: minY + (maxY - minY) * 0.82 });
    p.texto(q, marcaDe(l.c.slab), { center: true });
    p.texto({ x: q.x, y: q.y - p.m(E.texto.corpoMm * 1.2) }, `${tx(lang, 'espessura')}=${textoCotaMm(l.c.espessura * 1000, lang)}`, { center: true, fontMm: E.texto.notaMm });
  }

  const todos = lajes.flatMap((l) => l.c.slab.boundary.map(loc));
  const minX = Math.min(...todos.map((q) => q.x));
  const maxX = Math.max(...todos.map((q) => q.x));
  const minY = Math.min(...todos.map((q) => q.y));
  const maxY = Math.max(...todos.map((q) => q.y));
  p.cotaH(minX, maxX, minY - p.m(8), textoCota(maxX - minX), { abaixo: true });
  p.cotaV(minY, maxY, minX - p.m(8), textoCota(maxY - minY), { lado: 'esq' });
  const nome = `${tx(lang, face === 'inf' ? 'armacaoPositiva' : 'armacaoNegativa')} - ${nomeNivel.toUpperCase()}`;
  const cb = p.caixa();
  p.titulo({ x: cb.minX, y: cb.maxY + p.m(E.texto.tituloMm + 6) }, nome, textoEscalaImpresso(lang, ESCALA), { elemento: true });
  return { id: face === 'inf' ? 'nivel-positiva' : 'nivel-negativa', tipo: 'elevacao', titulo: nome, escala: ESCALA, textoEscala: textoEscalaImpresso(lang, ESCALA), lista: p.lista(), caixa: p.caixa() };
}

/** Prefixo do id virtual da planta de armação de um nível. */
export const PREFIXO_ARMACAO_NIVEL = 'nivel:';

/**
 * Planta de armação do pavimento: todas as lajes do nível numa planta só, uma para a armadura positiva e outra para a
 * negativa, cada posição cotada por trecho (chamada, comprimentos e faixa coberta). Os detalhes por laje continuam à parte.
 */
export function detalharArmacaoDoNivel(project: Project, levelId: string, opcoes: OpcoesDetalhe = {}): DetalheElemento {
  const id = `${PREFIXO_ARMACAO_NIVEL}${levelId}`;
  const nivel = project.levels.find((l) => l.id === levelId);
  const slabs = Object.values(project.elements).filter((e): e is Slab => isSlab(e) && e.levelId === levelId && barrasDoElemento(project, e).length > 0);
  if (!nivel || slabs.length === 0) return { elementoId: id, marca: nivel?.name ?? levelId, desenhos: [], avisos: ['sem-armadura'] };
  const vigas = Object.values(project.elements).filter((e): e is Beam => isBeam(e) && e.levelId === levelId);
  const deps: unknown[] = [...vigas, project.levels, project.slabTypes, project.beamTypes, ...slabs.flatMap((s) => [s, gerarArmaduraEstrutural(project, s)])];
  return comCache(slabs[0]!, `nivel|${chaveOpcoes(opcoes, project)}`, deps, () => {
    const contextos = slabs.map((s) => montarContextoLaje(project, s.id, opcoes)!);
    const base = { x: Math.min(...slabs.flatMap((s) => s.boundary.map((q) => q.x))), y: Math.min(...slabs.flatMap((s) => s.boundary.map((q) => q.y))) };
    const lajes: LajeDoNivel[] = contextos.map((c) => ({ c, origem: { x: Math.min(...c.slab.boundary.map((q) => q.x)), y: Math.min(...c.slab.boundary.map((q) => q.y)) } }));
    const { lang, perfil } = contextos[0]!.base;
    const desenhos = (['inf', 'sup'] as const).map((f) => desenharFace(project, lajes, vigas, f, nivel.name, base, lang, perfil)).filter((d): d is DesenhoDetalhe => d !== null);
    const { desenhos: postos, composicao } = comporBlocosEmLinhas([desenhos.map(blocoDe)]);
    return { elementoId: id, marca: nivel.name, desenhos: postos, composicao, avisos: [] };
  });
}
