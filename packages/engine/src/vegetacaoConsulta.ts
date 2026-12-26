import { convexHull, type Vec2 } from '@hestia/geom';
import {
  isEspalhamento,
  isPlanta,
  isTerrain,
  isTerrainRegion,
  MATERIAL_TERRENO_PADRAO,
  materialExplicitoDaRegiao,
  materialExplicitoDoTerreno,
  portePorAltura,
  type Espalhamento,
  type Id,
  type Planta,
  type PortePlanta,
  type Project,
  type Terrain,
} from '@hestia/model';
import { ServicoTerreno, servicoTerreno } from './kernelTerrenoServico.ts';
import { areaDoEspalhamento, areaPoligono, plantasDoProjeto, type PlantaDoProjeto } from './vegetacao.ts';

/** Linha do quantitativo de vegetação por espécie. */
export interface LinhaQuantitativoVegetacao {
  especieId: string;
  quantidade: number;
  porte: PortePlanta;
  alturaMedia: number;
  copaMedia: number;
}

export interface QuantitativoVegetacao {
  linhas: LinhaQuantitativoVegetacao[];
  total: number;
  /** Área (m²) coberta por forração (espalhamento de plantas de porte pequeno): soma das áreas das regiões e faixas. */ // units-ok: comentário do código, não é texto de interface
  areaForracao: number;
  /** Área (m²) de grama da superfície do terreno e das regiões de terreno com material de grama (`mat_grama`). */ // units-ok: comentário do código, não é texto de interface
  areaGrama: number;
}

function areaDaBordaTerreno(t: Terrain): number {
  const pts: Vec2[] = [];
  if (t.borda && t.borda.length >= 6) {
    for (let i = 0; i + 1 < t.borda.length; i += 2) pts.push({ x: t.borda[i]!, y: t.borda[i + 1]! });
    return areaPoligono(pts);
  }
  for (let i = 0; i + 2 < t.pontos.length; i += 3) pts.push({ x: t.pontos[i]!, y: t.pontos[i + 1]! });
  for (const c of t.curvas) for (let i = 0; i + 1 < c.xy.length; i += 2) pts.push({ x: c.xy[i]!, y: c.xy[i + 1]! });
  for (const q of t.quebras) for (let i = 0; i + 2 < q.xyz.length; i += 3) pts.push({ x: q.xyz[i]!, y: q.xyz[i + 1]! });
  const h = convexHull(pts);
  return h.length >= 3 ? areaPoligono(h) : 0;
}

function areaGramaDoProjeto(p: Project): number {
  const regioes = Object.values(p.elements).filter(isTerrainRegion);
  let total = 0;
  for (const t of Object.values(p.elements).filter(isTerrain)) {
    const areaTerreno = areaDaBordaTerreno(t);
    const materialTerreno = materialExplicitoDoTerreno(p, t) ?? MATERIAL_TERRENO_PADRAO;
    const regs = regioes.filter((r) => r.terrenoId === t.id);
    const areaRegiao = (r: (typeof regs)[number]): number => areaPoligono(r.contorno);
    const materialRegiao = (r: (typeof regs)[number]): string => materialExplicitoDaRegiao(p, r) ?? MATERIAL_TERRENO_PADRAO;
    if (materialTerreno === MATERIAL_TERRENO_PADRAO) {
      const naoGrama = regs.filter((r) => materialRegiao(r) !== MATERIAL_TERRENO_PADRAO).reduce((s, r) => s + areaRegiao(r), 0);
      total += Math.max(0, areaTerreno - naoGrama);
    } else {
      total += regs.filter((r) => materialRegiao(r) === MATERIAL_TERRENO_PADRAO).reduce((s, r) => s + areaRegiao(r), 0);
    }
  }
  return total;
}

/** Quantitativo por espécie, com porte pela altura média; a área de forração soma espalhamentos de porte pequeno. */
export function quantitativoVegetacao(p: Project, levelId?: Id): QuantitativoVegetacao {
  const mapa = new Map<string, { n: number; h: number; c: number }>();
  for (const pl of plantasDoProjeto(p, levelId)) {
    const m = mapa.get(pl.especieId) ?? { n: 0, h: 0, c: 0 };
    m.n += 1;
    m.h += pl.altura;
    m.c += pl.copa;
    mapa.set(pl.especieId, m);
  }
  const linhas = [...mapa.entries()]
    .map(([especieId, m]) => ({ especieId, quantidade: m.n, porte: portePorAltura(m.h / m.n), alturaMedia: m.h / m.n, copaMedia: m.c / m.n }))
    .sort((a, b) => (a.especieId < b.especieId ? -1 : 1));
  let areaForracao = 0;
  for (const e of Object.values(p.elements)) {
    if (!isEspalhamento(e) || (levelId && e.levelId !== levelId)) continue;
    const alt = e.mistura.reduce((s, m) => s + m.altura * m.peso, 0) / e.mistura.reduce((s, m) => s + m.peso, 0);
    if (e.forma !== 'cerca' && portePorAltura(alt) === 'pequeno') areaForracao += areaDoEspalhamento(e);
  }
  return { linhas, total: linhas.reduce((s, l) => s + l.quantidade, 0), areaForracao, areaGrama: areaGramaDoProjeto(p) };
}

/**
 * Plantas do projeto já assentadas no terreno: quem está no terreno (planta com hospedeiro 'terreno' e espalhamento sem
 * laje) ganha a cota do terreno no ponto, pelo kernel de terreno; sem terreno ou sem kernel, vale a cota do nível.
 * Plantas em laje ou vaso mantêm a cota calculada. Uma consulta em lote para todos os pontos.
 */
interface CacheAssentada {
  levelId?: Id;
  ocultos?: ReadonlySet<Id>;
  lista: PlantaDoProjeto[];
}
const CACHE_ASSENTADAS = new WeakMap<Project, CacheAssentada[]>();

export function plantasAssentadas(p: Project, ocultos?: ReadonlySet<Id>, levelId?: Id): PlantaDoProjeto[] {
  const oc = ocultos && ocultos.size > 0 ? ocultos : undefined;
  let porProjeto = CACHE_ASSENTADAS.get(p);
  if (porProjeto) {
    const guardada = porProjeto.find((c) => c.levelId === levelId && c.ocultos === oc);
    if (guardada) return guardada.lista;
  } else {
    porProjeto = [];
    CACHE_ASSENTADAS.set(p, porProjeto);
  }
  const guardar = (lista: PlantaDoProjeto[]): PlantaDoProjeto[] => {
    porProjeto!.push({ levelId, ocultos: oc, lista });
    return lista;
  };
  const lista = plantasDoProjeto(p, levelId, oc);
  if (lista.length === 0) return guardar(lista);
  // Sem terreno, o kernel não tem cota para dar: a lista do nível já é a resposta (não paga a consulta em lote).
  if (!ServicoTerreno.temTerreno(p)) return guardar(lista);
  const noTerreno = lista.filter((q) => {
    if (q.origem === 'espalhamento') return !(p.elements[q.id.split('#')[0]!] as Espalhamento | undefined)?.hospedeiroId;
    const e = p.elements[q.id];
    return isPlanta(e) && e.hospedeiro === 'terreno';
  });
  if (noTerreno.length === 0) return guardar(lista);
  let cotas: ReturnType<ReturnType<typeof servicoTerreno>['cotaDoTerreno']> = null;
  try {
    cotas = servicoTerreno().cotaDoTerreno(p, noTerreno.map((q) => q.at), 1);
  } catch {
    cotas = null;
  }
  if (!cotas) return guardar(lista);
  const porId = new Map<string, number>();
  noTerreno.forEach((q, i) => {
    const z = cotas![i]?.z;
    if (typeof z === 'number' && Number.isFinite(z)) porId.set(q.id, z);
  });
  return guardar(lista.map((q) => (porId.has(q.id) ? { ...q, z: porId.get(q.id)! + (p.elements[q.id] && isPlanta(p.elements[q.id]) ? (p.elements[q.id] as Planta).cotaBase : 0) } : q)));
}
