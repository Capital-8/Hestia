import { isComponent, type Component, type Id, type Project } from '@hestia/model';
import { ambienteDoPonto, ambientesDoNivel, componentesDoNivel, distanciaAteParedeMm, type AmbienteDoNivel } from './ambientes.ts';
import { entradaAberta } from './hidrantes.ts';
import { FAMILIA_SPRINKLER } from './gradeSprinkler.ts';
import { notaPreventivo } from './notas.ts';
import type { AvisoPreventivo } from './tipos.ts';

/*
 * CONFERÊNCIA de chuveiros automáticos e detectores (ficha M96). Chuveiro é hidráulica; detector é ponto elétrico, então para ele só
 * há conferência: o programa NUNCA coloca nem sugere detector. Códigos de chuveiro: `sprinkler_espacamento_acima`,
 * `sprinkler_longe_da_parede`, `sprinkler_perto_da_parede`, `sprinkler_sem_rede`, `ambiente_sem_sprinkler`. Detector:
 * `detector_espacamento_acima`, `detector_longe_da_parede`, `ambiente_sem_detector`. Valores em mm. O espaçamento é a distância ao
 * vizinho mais próximo do MESMO ambiente (aproximação por cima do espaçamento da grade). Funções puras; nunca lançam.
 */

export const FAMILIAS_DETECTOR = ['fam_inc_detector_fumaca', 'fam_inc_detector_temperatura'] as const;
/** Tolerância (mm) nas comparações de distância, para o arredondamento da grade não gerar aviso. */
const TOLERANCIA_MM = 5;

interface ConjuntoPonto { c: Component; ambiente: AmbienteDoNivel | undefined }

function distribuir(p: Project, nivelId: Id, familias: readonly string[], ambientes: readonly AmbienteDoNivel[]): ConjuntoPonto[] {
  return componentesDoNivel(p, nivelId, familias).map((c) => ({ c, ambiente: ambienteDoPonto(ambientes, { x: c.x, y: c.y }) }));
}

/** Distância (mm) de cada ponto ao vizinho mais próximo do mesmo ambiente; `Infinity` se está sozinho no ambiente. */
function vizinhoMaisProximo(pontos: readonly ConjuntoPonto[], i: number): number {
  const a = pontos[i]!;
  let melhor = Infinity;
  for (let j = 0; j < pontos.length; j++) {
    const b = pontos[j]!;
    if (j === i || !a.ambiente || b.ambiente?.id !== a.ambiente.id) continue;
    melhor = Math.min(melhor, Math.hypot(a.c.x - b.c.x, a.c.y - b.c.y) * 1000);
  }
  return melhor;
}

interface Regras { espacamento: number; paredeMax: number; paredeMin: number | null; ambienteSem: string }

function conferir(p: Project, nivelId: Id, familias: readonly string[], r: Regras, codigos: { espaco: string; longe: string; perto: string | null }): AvisoPreventivo[] {
  const out: AvisoPreventivo[] = [];
  const ambientes = ambientesDoNivel(p, nivelId);
  const pontos = distribuir(p, nivelId, familias, ambientes);
  if (pontos.length === 0) return out;
  pontos.forEach(({ c, ambiente }, i) => {
    const viz = vizinhoMaisProximo(pontos, i);
    if (viz > r.espacamento + TOLERANCIA_MM && Number.isFinite(viz)) out.push({ codigo: codigos.espaco, nivelId, elementId: c.id, valor: Math.round(viz), limite: r.espacamento });
    if (!ambiente) return;
    const parede = distanciaAteParedeMm(ambiente, { x: c.x, y: c.y });
    if (parede > r.paredeMax + TOLERANCIA_MM) out.push({ codigo: codigos.longe, nivelId, elementId: c.id, valor: Math.round(parede), limite: r.paredeMax });
    else if (codigos.perto !== null && r.paredeMin !== null && parede < r.paredeMin - TOLERANCIA_MM) out.push({ codigo: codigos.perto, nivelId, elementId: c.id, valor: Math.round(parede), limite: r.paredeMin });
  });
  const comPonto = new Set(pontos.flatMap((x) => (x.ambiente ? [x.ambiente.id] : [])));
  for (const a of ambientes) if (!comPonto.has(a.id)) out.push({ codigo: r.ambienteSem, nivelId, ambientes: [a.id] });
  return out;
}

/** Confere os chuveiros do nível. */
export function verificarSprinklers(p: Project, nivelId: Id): AvisoPreventivo[] {
  try {
    const out = conferir(
      p, nivelId, [FAMILIA_SPRINKLER],
      { espacamento: notaPreventivo(p, 'incendio.sprinkler.espacamentoMax'), paredeMax: notaPreventivo(p, 'incendio.sprinkler.afastamentoParedeMax'), paredeMin: notaPreventivo(p, 'incendio.sprinkler.afastamentoParedeMin'), ambienteSem: 'ambiente_sem_sprinkler' },
      { espaco: 'sprinkler_espacamento_acima', longe: 'sprinkler_longe_da_parede', perto: 'sprinkler_perto_da_parede' },
    );
    for (const c of componentesDoNivel(p, nivelId, [FAMILIA_SPRINKLER])) if (entradaAberta(p, c)) out.push({ codigo: 'sprinkler_sem_rede', nivelId, elementId: c.id });
    return out;
  } catch {
    return [];
  }
}

export interface CoberturaDetector {
  elementId: Id;
  familiaId: string;
  x: number;
  y: number;
  /** Raio de alcance (mm) do detector, pelas notas do projeto. */
  raioMm: number;
}

export interface CoberturaDetectores {
  raioMm: number;
  detectores: CoberturaDetector[];
  total: number;
}

/**
 * Alcance dos detectores de fumaça e temperatura do nível (0.3.0): mesmo ponto de partida e mesmas notas da conferência
 * (`incendio.detector.espacamento` e `incendio.detector.afastamentoParede`). O raio é a metade do espaçamento limitada pelo
 * afastamento máximo da parede; é só leitura geométrica, o programa não posiciona detectores. Nunca lança.
 */
export function coberturaDeDetectores(p: Project, nivelId: Id): CoberturaDetectores {
  try {
    const espacamento = notaPreventivo(p, 'incendio.detector.espacamento');
    const parede = notaPreventivo(p, 'incendio.detector.afastamentoParede');
    const raioMm = Math.max(0, Math.min(espacamento / 2, parede));
    const detectores = componentesDoNivel(p, nivelId, FAMILIAS_DETECTOR).map((c): CoberturaDetector => ({
      elementId: c.id, familiaId: c.familyId, x: c.x, y: c.y, raioMm,
    }));
    return { raioMm, detectores, total: detectores.length };
  } catch {
    return { raioMm: 0, detectores: [], total: 0 };
  }
}

/** Confere os detectores do nível: só avisos; nenhum detector é colocado ou sugerido pelo programa. */
export function verificarDetectores(p: Project, nivelId: Id): AvisoPreventivo[] {
  try {
    return conferir(
      p, nivelId, FAMILIAS_DETECTOR,
      { espacamento: notaPreventivo(p, 'incendio.detector.espacamento'), paredeMax: notaPreventivo(p, 'incendio.detector.afastamentoParede'), paredeMin: null, ambienteSem: 'ambiente_sem_detector' },
      { espaco: 'detector_espacamento_acima', longe: 'detector_longe_da_parede', perto: null },
    );
  } catch {
    return [];
  }
}

/** Há algum detector ou chuveiro (de qualquer família conhecida) neste nível? */
export const temSprinklerOuDetector = (p: Project, nivelId: Id): boolean =>
  Object.values(p.elements).some((e) => isComponent(e) && e.levelId === nivelId && (e.familyId === FAMILIA_SPRINKLER || (FAMILIAS_DETECTOR as readonly string[]).includes(e.familyId)));
