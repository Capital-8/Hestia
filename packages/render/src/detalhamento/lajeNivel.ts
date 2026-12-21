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
  for (const l of lajes) p.preencher(l.c.slab.boundary.map(loc), p.paleta.concreto);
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
  // Marca e espessura de cada laje primeiro: os textos das barras desviam delas.
  for (const l of lajes) {
    const xs = l.c.slab.boundary.map((q) => loc(q).x);
    const ys = l.c.slab.boundary.map((q) => loc(q).y);
    const x = Math.min(...xs) + (Math.max(...xs) - Math.min(...xs)) * 0.18;
    const y = Math.min(...ys) + (Math.max(...ys) - Math.min(...ys)) * 0.82;
    p.texto({ x, y }, marcaDe(l.c.slab), { center: true });
    p.texto({ x, y: y - p.m(E.texto.corpoMm * 1.2) }, `${tx(lang, 'espessura')}=${textoCotaMm(l.c.espessura * 1000, lang)}`, { center: true, fontMm: E.texto.notaMm });
    ocupadas.push({ x0: x - p.m(8), x1: x + p.m(8), y0: y - p.m(E.texto.corpoMm * 1.4), y1: y + p.m(E.texto.corpoMm) });
  }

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
      // Posição da barra representativa dentro da faixa e do texto ao longo dela: a primeira combinação livre.
      const meio = t.dir === 'u' ? 0.42 : 0.58;
      const fracs = [meio, 0.5, 0.3, 0.7, 0.18, 0.82, 0.06, 0.94];
      let escolhido: { k: number; s: number; caixa: Caixa } | null = null;
      for (const f of fracs) {
        const k = ks[Math.round(f * (ks.length - 1))]! + eixoCruz;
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
        const k = ks[Math.round(meio * (ks.length - 1))]! + eixoCruz;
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
      // Faixa coberta pela posição: linha fina atravessada, com os limites e o ponto na barra representada.
      if (ks.length > 1) {
        const ao = a0 + (a1 - a0) * (t.dir === 'u' ? 0.12 : 0.88);
        p.linha('cota', [P(ao, k0), P(ao, k1)]);
        p.tique(P(ao, k0));
        p.tique(P(ao, k1));
        p.ponto(P(ao, k), 0, p.paleta.cota);
      }
    }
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
