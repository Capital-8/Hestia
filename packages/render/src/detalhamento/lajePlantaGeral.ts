import { findBeamType, isBeam, isSlab, slabTypeThickness, type Beam, type Project, type Slab } from '@hestia/model';
import { intersection, type Vec2 } from '@hestia/geom';
import { ESTILO_DESENHO_DETALHAMENTO, textoCota, textoCotaMm } from './estilo.ts';
import type { ContextoLaje } from './laje.ts';
import { Pincel } from './pincel.ts';
import { textoEscalaImpresso, tx } from './textos.ts';
import type { DesenhoDetalhe } from './tipos.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;
const ESCALA = 100;
const MARGEM_M = 1.2;

const centro = (pts: readonly Vec2[]): Vec2 => ({ x: pts.reduce((a, q) => a + q.x, 0) / pts.length, y: pts.reduce((a, q) => a + q.y, 0) / pts.length });

/**
 * Planta geral da laje com as lajes vizinhas e as vigas do mesmo nível que chegam perto dela (até 1,2 m, cortadas na janela do desenho), em 1:100: a laje
 * detalhada em preenchimento, as outras só em contorno, cada uma com marca e espessura, e as vigas com a marca. Só existe
 * quando o modelo tem pelo menos uma laje vizinha ou uma viga ao redor; senão devolve `null`.
 */
export function desenharPlantaGeralLaje(project: Project, c: ContextoLaje): DesenhoDetalhe | null {
  const { lang, perfil } = c.base;
  const slab = c.slab;
  const xs = slab.boundary.map((q) => q.x);
  const ys = slab.boundary.map((q) => q.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const maxX = Math.max(...xs);
  const maxY = Math.max(...ys);
  const perto = (q: Vec2): boolean => q.x >= minX - MARGEM_M && q.x <= maxX + MARGEM_M && q.y >= minY - MARGEM_M && q.y <= maxY + MARGEM_M;
  const todos = Object.values(project.elements);
  const vizinhas = todos.filter((e): e is Slab => isSlab(e) && e.id !== slab.id && e.levelId === slab.levelId && e.boundary.some(perto));
  const vigas = todos.filter((e): e is Beam => isBeam(e) && e.levelId === slab.levelId && (perto(e.a) || perto(e.b)));
  if (vizinhas.length === 0 && vigas.length === 0) return null;
  const p = new Pincel(ESCALA, perfil);
  const loc = (q: Vec2): Vec2 => ({ x: q.x - minX, y: q.y - minY });
  p.preencher(slab.boundary.map(loc), p.paleta.concreto);
  p.linha('contorno-concreto', slab.boundary.map(loc), { closed: true });
  const rotulo = (s: Slab, h: number): void => {
    const q = centro(s.boundary.map(loc));
    p.texto({ x: q.x, y: q.y + p.m(1) }, s.marca ?? (s.mark || s.id), { center: true });
    p.texto({ x: q.x, y: q.y - p.m(E.texto.corpoMm * 0.9) }, `${tx(lang, 'espessura')}=${textoCotaMm(h * 1000, lang)}`, { center: true, fontMm: E.texto.notaMm });
  };
  rotulo(slab, c.espessura);
  // Janela do desenho: a laje com uma margem; vizinhas e vigas são cortadas nela para não esticar a folha.
  const janela = [[[{ x: minX - MARGEM_M, y: minY - MARGEM_M }, { x: maxX + MARGEM_M, y: minY - MARGEM_M }, { x: maxX + MARGEM_M, y: maxY + MARGEM_M }, { x: minX - MARGEM_M, y: maxY + MARGEM_M }]]];
  const dentro = (anel: Vec2[]): Vec2[][] => intersection([[anel]], janela).map((poli) => poli[0]!.map(loc));
  for (const s of vizinhas) {
    for (const parte of dentro(s.boundary)) p.linha('forma', parte, { closed: true, mm: 0.18 });
    const tipo = project.slabTypes[s.typeId];
    const h = tipo ? slabTypeThickness(tipo) : c.espessura;
    const maior = dentro(s.boundary).sort((a, b) => b.length - a.length)[0];
    if (maior) {
      const q = centro(maior);
      p.texto({ x: q.x, y: q.y + p.m(1) }, s.marca ?? (s.mark || s.id), { center: true });
      p.texto({ x: q.x, y: q.y - p.m(E.texto.corpoMm * 0.9) }, `${tx(lang, 'espessura')}=${textoCotaMm(h * 1000, lang)}`, { center: true, fontMm: E.texto.notaMm });
    }
  }
  for (const v of vigas) {
    const larg = findBeamType(project, v.typeId).width;
    const d = Math.hypot(v.b.x - v.a.x, v.b.y - v.a.y) || 1;
    const n = { x: (-(v.b.y - v.a.y) / d) * (larg / 2), y: ((v.b.x - v.a.x) / d) * (larg / 2) };
    const ret = [{ x: v.a.x + n.x, y: v.a.y + n.y }, { x: v.b.x + n.x, y: v.b.y + n.y }, { x: v.b.x - n.x, y: v.b.y - n.y }, { x: v.a.x - n.x, y: v.a.y - n.y }];
    const partes = dentro(ret);
    for (const parte of partes) p.linha('contorno-concreto', parte, { closed: true });
    const maior = partes.sort((a, b) => b.length - a.length)[0];
    if (maior) {
      const topo = maior.reduce((m, q) => (q.y > m.y ? q : m), maior[0]!);
      p.texto({ x: topo.x, y: topo.y + p.m(2.5) }, v.marca ?? (v.mark || v.id), { center: true, fontMm: E.texto.notaMm });
    }
  }
  p.cotaH(0, c.larguraU, -MARGEM_M - p.m(6), textoCota(c.larguraU), { abaixo: true });
  p.cotaV(0, c.larguraV, -MARGEM_M - p.m(6), textoCota(c.larguraV), { lado: 'esq' });
  const nome = `${tx(lang, 'laje')} ${c.base.marca} - ${tx(lang, 'planta')}`;
  const cb = p.caixa();
  p.titulo({ x: cb.minX, y: cb.maxY + p.m(E.texto.tituloMm + 6) }, nome, textoEscalaImpresso(lang, ESCALA));
  return { id: 'planta-geral', tipo: 'elevacao', titulo: nome, escala: ESCALA, textoEscala: textoEscalaImpresso(lang, ESCALA), lista: p.lista(), caixa: p.caixa() };
}
