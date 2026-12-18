import { pointInPolygon, type Polygon, type Vec2 } from '@hestia/geom';
import { isComponent, type Component, type Id, type Project } from '@hestia/model';
import { resolverComponente } from '../componentes/instancia.ts';
import { FAMILIA_ABRIGO_GAS } from './abrigoGas.ts';
import { ambientesDoNivel, type AmbienteDoNivel } from './ambientes.ts';
import { notaPreventivo } from './notas.ts';
import type { AvisoPreventivo } from './tipos.ts';

/*
 * VENTILAÇÃO PERMANENTE (0.3.0): a abertura em parede tem área livre calculada pela família (cm²). O programa CONFERE, por
 * ambiente com aparelho ou botijão a gás, se a soma das aberturas do ambiente atinge a área mínima editável da nota.
 * Código: `ventilacao_area_insuficiente` (valor = área livre em cm², limite = nota em cm², `ambientes` = id do ambiente).
 * Função pura; nunca lança.
 */

export const FAMILIA_VENTILACAO_PERMANENTE = 'fam_inc_ventilacao_permanente';
/** Famílias que representam aparelho ou botijão a gás para a conferência por ambiente. */
const FAMILIAS_COM_GAS = new Set<string>([
  FAMILIA_ABRIGO_GAS,
  'fam_aquecedor_gas_passagem',
  'fam_fogao',
  'fam_cooktop',
  'fam_churrasqueira_bancada',
]);
const TOLERANCIA = 1e-6;
const ALCANCE_PAREDE_M = 0.75;

const numero = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

const ehAparelhoOuBotijaoGas = (familyId: string): boolean => FAMILIAS_COM_GAS.has(familyId) || /botij|glp/i.test(familyId);

function distanciaAoPoligono(poly: Polygon, q: Vec2): number {
  let menor = Infinity;
  for (const ring of poly) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      const ex = b.x - a.x;
      const ey = b.y - a.y;
      const c2 = ex * ex + ey * ey;
      const t = c2 < 1e-18 ? 0 : Math.min(1, Math.max(0, ((q.x - a.x) * ex + (q.y - a.y) * ey) / c2));
      const d = Math.hypot(q.x - (a.x + ex * t), q.y - (a.y + ey * t));
      if (d < menor) menor = d;
    }
  }
  return menor;
}

/** Ambiente que contém o ponto ou, para peça encostada na parede, o ambiente mais próximo dentro de 0,75 m. */
function ambienteDoComponente(ambientes: readonly AmbienteDoNivel[], c: Component): AmbienteDoNivel | undefined {
  const q = { x: c.x, y: c.y };
  const dentro = ambientes.find((a) => pointInPolygon(q, a.polygon));
  if (dentro) return dentro;
  let melhor: AmbienteDoNivel | undefined;
  let menor = Infinity;
  for (const a of ambientes) {
    const d = distanciaAoPoligono(a.polygon, q);
    if (d < menor) { menor = d; melhor = a; }
  }
  return melhor !== undefined && menor <= ALCANCE_PAREDE_M ? melhor : undefined;
}

/** Área livre (cm²) da abertura: o derivado da família ou, sem resolução, a conta pelas medidas da instância. */
function areaLivreCm2(p: Project, c: Component): number {
  const env = resolverComponente(p, c).env;
  const direto = numero(env.areaLivre);
  if (direto !== undefined) return direto;
  const l = numero(env.L) ?? numero(c.values?.L) ?? 0;
  const a = numero(env.A) ?? numero(c.values?.A) ?? 0;
  const modo = typeof env.modo === 'string' ? env.modo : c.values?.modo === 'unica' ? 'unica' : 'par';
  return (modo === 'par' ? 2 : 1) * l * a / 100;
}

/** Confere a ventilação permanente por ambiente com aparelho ou botijão a gás. Valores em cm²; nunca lança. */
export function verificarVentilacaoPermanente(p: Project, nivelId: Id): AvisoPreventivo[] {
  const out: AvisoPreventivo[] = [];
  try {
    const ambientes = ambientesDoNivel(p, nivelId);
    if (ambientes.length === 0) return out;
    const componentes = Object.values(p.elements).filter((e): e is Component => isComponent(e) && e.levelId === nivelId);
    const comGas = new Set<Id>();
    for (const c of componentes) {
      if (!ehAparelhoOuBotijaoGas(c.familyId)) continue;
      const a = ambienteDoComponente(ambientes, c);
      if (a) comGas.add(a.id);
    }
    if (comGas.size === 0) return out;
    const areaPorAmbiente = new Map<Id, number>();
    for (const c of componentes) {
      if (c.familyId !== FAMILIA_VENTILACAO_PERMANENTE) continue;
      const a = ambienteDoComponente(ambientes, c);
      if (!a) continue;
      areaPorAmbiente.set(a.id, (areaPorAmbiente.get(a.id) ?? 0) + areaLivreCm2(p, c));
    }
    const minima = notaPreventivo(p, 'incendio.ventilacao.areaMinima');
    for (const ambiente of ambientes) {
      if (!comGas.has(ambiente.id)) continue;
      const area = areaPorAmbiente.get(ambiente.id) ?? 0;
      if (area + TOLERANCIA < minima) {
        out.push({
          codigo: 'ventilacao_area_insuficiente',
          nivelId,
          valor: Math.round(area * 10) / 10,
          limite: minima,
          ambientes: [ambiente.id],
        });
      }
    }
  } catch {
    return out;
  }
  return out;
}
