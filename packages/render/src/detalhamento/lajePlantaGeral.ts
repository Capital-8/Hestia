import { cosSenDirecao, faixaEstrutural, findBeamType, grausDirecaoLaje, isBeam, isSlab, type Beam, type Project, type Slab } from '@hestia/model';
import { intersection, type Vec2 } from '@hestia/geom';
import { ESTILO_DESENHO_DETALHAMENTO, larguraTextoMm, textoCota, textoCotaMm } from './estilo.ts';
import type { ContextoLaje } from './laje.ts';
import { centroDaLaje, desenharFurosDaLaje } from './lajePano.ts';
import { Pincel } from './pincel.ts';
import { textoEscalaImpresso, tx } from './textos.ts';
import type { DesenhoDetalhe } from './tipos.ts';
import { marcaDaPeca } from './iguais.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;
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
  const escala = c.escalaPlantaGeral;
  const p = new Pincel(escala, perfil);
  const loc = (q: Vec2): Vec2 => ({ x: q.x - minX, y: q.y - minY });
  p.preencher(slab.boundary.map(loc), p.paleta.concreto);
  p.linha('contorno-concreto', slab.boundary.map(loc), { closed: true });
  desenharFurosDaLaje(project, c, p, (q) => loc(c.mundo(q)), { preencher: true });
  const centroAlvo = loc(c.mundo(centroDaLaje(c)));
  p.texto({ x: centroAlvo.x, y: centroAlvo.y + p.m(1) }, marcaDaPeca(slab, project), { center: true });
  p.texto({ x: centroAlvo.x, y: centroAlvo.y - p.m(E.texto.corpoMm * 0.9) }, `${tx(lang, 'espessura')}=${textoCotaMm(c.espessura * 1000, lang)}`, { center: true, fontMm: E.texto.notaMm });
  // Direção principal da armadura, quando a laje tem uma definida: as outras vistas podem estar giradas em relação a esta.
  if (slab.direcaoArmadura) {
    const { cos, sen } = cosSenDirecao(grausDirecaoLaje(project, slab));
    const u = { x: cos, y: sen };
    const q = centroAlvo;
    const o = { x: q.x, y: q.y - p.m(E.texto.corpoMm * 0.9 + 6) };
    const meia = p.m(9);
    const a = { x: o.x - u.x * meia, y: o.y - u.y * meia };
    const b = { x: o.x + u.x * meia, y: o.y + u.y * meia };
    p.seg('lider', a, b);
    p.seta(a, { x: -u.x, y: -u.y });
    p.seta(b, u);
  }
  // Janela do desenho: a laje com uma margem; vizinhas e vigas são cortadas nela para não esticar a folha.
  const janela = [[[{ x: minX - MARGEM_M, y: minY - MARGEM_M }, { x: maxX + MARGEM_M, y: minY - MARGEM_M }, { x: maxX + MARGEM_M, y: maxY + MARGEM_M }, { x: minX - MARGEM_M, y: maxY + MARGEM_M }]]];
  const dentro = (anel: Vec2[]): Vec2[][] => intersection([[anel]], janela).map((poli) => poli[0]!.map(loc));
  for (const s of vizinhas) {
    for (const parte of dentro(s.boundary)) p.linha('forma', parte, { closed: true, mm: 0.18 });
    const tipo = project.slabTypes[s.typeId];
    const h = tipo ? faixaEstrutural(tipo).espessura : c.espessura;
    const maior = dentro(s.boundary).sort((a, b) => b.length - a.length)[0];
    if (maior) {
      const q = centro(maior);
      p.texto({ x: q.x, y: q.y + p.m(1) }, marcaDaPeca(s, project), { center: true });
      p.texto({ x: q.x, y: q.y - p.m(E.texto.corpoMm * 0.9) }, `${tx(lang, 'espessura')}=${textoCotaMm(h * 1000, lang)}`, { center: true, fontMm: E.texto.notaMm });
    }
  }
  const rotulosDeViga: { anel: Vec2[]; nome: string }[] = [];
  for (const v of vigas) {
    const larg = findBeamType(project, v.typeId).width;
    const d = Math.hypot(v.b.x - v.a.x, v.b.y - v.a.y) || 1;
    const n = { x: (-(v.b.y - v.a.y) / d) * (larg / 2), y: ((v.b.x - v.a.x) / d) * (larg / 2) };
    const ret = [{ x: v.a.x + n.x, y: v.a.y + n.y }, { x: v.b.x + n.x, y: v.b.y + n.y }, { x: v.b.x - n.x, y: v.b.y - n.y }, { x: v.a.x - n.x, y: v.a.y - n.y }];
    const partes = dentro(ret);
    for (const parte of partes) p.linha('contorno-concreto', parte, { closed: true });
    const maior = partes.sort((a, b) => b.length - a.length)[0];
    if (maior) rotulosDeViga.push({ anel: maior, nome: marcaDaPeca(v, project) });
  }
  // Marcas das vigas FORA das linhas: ao lado do trecho (viga deitada: acima; em pé: à esquerda, texto na vertical),
  // deslizando ao longo da própria viga quando outra marca já ocupa o lugar.
  const ocupadas: { x0: number; y0: number; x1: number; y1: number }[] = [];
  for (const r of rotulosDeViga) {
    const rx = r.anel.map((q) => q.x);
    const ry = r.anel.map((q) => q.y);
    const [x0, x1, y0, y1] = [Math.min(...rx), Math.max(...rx), Math.min(...ry), Math.max(...ry)];
    const deitada = x1 - x0 >= y1 - y0;
    const w = p.m(larguraTextoMm(r.nome, E.texto.notaMm));
    const h = p.m(E.texto.notaMm);
    const caixaEm = (t: number): { x0: number; y0: number; x1: number; y1: number } => {
      if (deitada) {
        const cx = x0 + (x1 - x0) * t;
        return { x0: cx - w / 2, y0: y1 + p.m(0.8), x1: cx + w / 2, y1: y1 + p.m(0.8) + h };
      }
      const cy = y0 + (y1 - y0) * t;
      return { x0: x0 - p.m(0.8) - h, y0: cy - w / 2, x1: x0 - p.m(0.8), y1: cy + w / 2 };
    };
    const livre = (c2: { x0: number; y0: number; x1: number; y1: number }): boolean => !ocupadas.some((o) => c2.x0 < o.x1 && c2.x1 > o.x0 && c2.y0 < o.y1 && c2.y1 > o.y0);
    const caixa = [0.5, 0.3, 0.7, 0.15, 0.85].map(caixaEm).find(livre) ?? caixaEm(0.5);
    ocupadas.push(caixa);
    if (deitada) p.texto({ x: (caixa.x0 + caixa.x1) / 2, y: caixa.y0 }, r.nome, { center: true, fontMm: E.texto.notaMm });
    else p.textoVertical(caixa.x1 - p.m(0.2), (caixa.y0 + caixa.y1) / 2, r.nome, { fontMm: E.texto.notaMm });
  }
  p.cotaH(0, maxX - minX, -MARGEM_M - p.m(6), textoCota(maxX - minX), { abaixo: true });
  p.cotaV(0, maxY - minY, -MARGEM_M - p.m(6), textoCota(maxY - minY), { lado: 'esq' });
  const nome = `${tx(lang, 'laje')} ${c.base.marca} - ${tx(lang, 'planta')}`;
  const cb = p.caixa();
  p.titulo({ x: cb.minX, y: cb.maxY + p.m(E.texto.tituloMm + 6) }, nome, textoEscalaImpresso(lang, escala));
  return { id: 'planta-geral', tipo: 'elevacao', titulo: nome, escala, textoEscala: textoEscalaImpresso(lang, escala), lista: p.lista(), caixa: p.caixa() };
}
