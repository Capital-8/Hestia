/**
 * Rampa reta no detalhamento estrutural: é um lance de escada sem degraus. Aqui a rampa vira uma escada de mesmo id,
 * e a armadura, os encontros, a folha e a tabela são os da escada. Nada disto é gravado no projeto.
 */
import type { Ramp, RampType } from './rampTypes.ts';
import type { Stair, StairType } from './stairTypes.ts';
import { defaultStairTypeId, stairTypes } from './stair.ts';
import { isRamp, type Id, type Project } from './types.ts';

/** Escada virtual de uma rampa: os lances não têm degraus e a altura se reparte pelo comprimento. */
export type EscadaDeRampa = Stair & { rampa: true };

export const ehEscadaDeRampa = (s: unknown): s is EscadaDeRampa => (s as { rampa?: unknown } | null)?.rampa === true;

/**
 * Rampa reta: lances e patamares em linha, sem arco. Curva, em L, em U e de trajeto livre ainda não têm detalhamento
 * estrutural (não há armadura nem folha).
 */
export function rampaReta(ramp: Ramp): boolean {
  if (ramp.shape !== 'straight') return false;
  const runs = (ramp.components ?? []).filter((c) => c.kind === 'run');
  if (runs.length === 0) return false;
  return runs.every((c) => c.risers.length === 2 && [...c.boundaryLeft, ...c.boundaryRight].every((q) => Math.abs(q.sag) <= 1e-6));
}

export const MENSAGEM_RAMPA_NAO_RETA = 'Detalhamento estrutural ainda não disponível para rampa curva, em L, em U ou de trajeto livre.';

const TIPOS = new WeakMap<RampType, StairType>();
function tipoVirtual(rampa: RampType): StairType {
  let t = TIPOS.get(rampa);
  if (!t) {
    const base = stairTypes('pt').find((x) => x.id === defaultStairTypeId)!;
    t = {
      ...base,
      id: `rampa:${rampa.id}`,
      name: rampa.name,
      code: rampa.code,
      materialId: rampa.materialId,
      structuralDepth: rampa.structuralDepth,
      landingThickness: rampa.landingThickness,
      treadThickness: 0,
      nosing: 0,
      ...(rampa.armadura !== undefined ? { armadura: rampa.armadura } : {}),
      ...(rampa.recobrimentoMm !== undefined ? { recobrimentoMm: rampa.recobrimentoMm } : {}),
      ...(rampa.extensaoApoioM !== undefined ? { extensaoApoioM: rampa.extensaoApoioM } : {}),
      ...(rampa.armaduraApoioSuperior !== undefined ? { armaduraApoioSuperior: rampa.armaduraApoioSuperior } : {}),
    } as StairType;
    TIPOS.set(rampa, t);
  }
  return t;
}

const ESCADAS = new WeakMap<Ramp, { marca: string; stair: EscadaDeRampa }>();
function escadaVirtual(ramp: Ramp, marca: string): EscadaDeRampa {
  const salvo = ESCADAS.get(ramp);
  if (salvo && salvo.marca === marca) return salvo.stair;
  const { kind: _k, shape: _s, turn: _t, landingDepth: _d, inputMode: _m, slopeTarget: _a, ...resto } = ramp;
  const stair = { ...resto, kind: 'stair', typeId: `rampa:${ramp.typeId}`, mark: marca, rampa: true } as unknown as EscadaDeRampa;
  ESCADAS.set(ramp, { marca, stair });
  return stair;
}

const TABELAS = new WeakMap<Project['stairTypes'], WeakMap<Project['rampTypes'], Project['stairTypes']>>();
const PROJETOS = new WeakMap<Project, Project>();

/** O projeto com cada rampa reta vista como escada; sem rampa reta, o próprio projeto. */
export function projetoComRampas(project: Project): Project {
  const salvo = PROJETOS.get(project);
  if (salvo) return salvo;
  const rampas = Object.values(project.elements).filter(isRamp).sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));
  const retas = rampas.filter((r) => rampaReta(r) && project.rampTypes[r.typeId]);
  let out = project;
  if (retas.length > 0) {
    let porRampa = TABELAS.get(project.stairTypes);
    if (!porRampa) TABELAS.set(project.stairTypes, (porRampa = new WeakMap()));
    let tipos = porRampa.get(project.rampTypes);
    if (!tipos) {
      tipos = { ...project.stairTypes };
      for (const t of Object.values(project.rampTypes)) tipos[`rampa:${t.id}`] = tipoVirtual(t);
      porRampa.set(project.rampTypes, tipos);
    }
    const elements: Record<Id, Project['elements'][string]> = { ...project.elements };
    for (const r of retas) elements[r.id] = escadaVirtual(r, r.mark.trim() || `R${rampas.indexOf(r) + 1}`); // units-ok: número do identificador da rampa (R1, R2), não é moeda
    out = { ...project, elements, stairTypes: tipos };
    PROJETOS.set(out, out);
  }
  PROJETOS.set(project, out);
  return out;
}

/**
 * O projeto e o elemento como o detalhamento os lê: a rampa reta vira a escada virtual. `null` no elemento quando ele é
 * uma rampa sem detalhamento (curva, em L, em U ou de trajeto livre).
 */
export function elementoDoDetalhe<T extends { id: Id }>(project: Project, elemento: T | Id): { project: Project; element: Project['elements'][string] | T | undefined } {
  const p = projetoComRampas(project);
  if (typeof elemento === 'string') {
    const e = p.elements[elemento];
    return { project: p, element: e && isRamp(e) ? undefined : e };
  }
  if ((elemento as { kind?: unknown }).kind !== 'ramp') return { project: p, element: elemento };
  const e = p.elements[elemento.id];
  return { project: p, element: e && isRamp(e) ? undefined : e };
}
