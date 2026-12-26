import {
  beamsOnLevel,
  columnsOnLevel,
  footingsOnLevel,
  levelElevation,
  viewRangeOf,
  type Beam,
  type Column,
  type Element,
  type Id,
  type Project,
} from '@hestia/model';
import { armaduraDoElementoCache } from './cache.ts';
import {
  EPS,
  barraMaisProximaDeZ,
  comprimento2D,
  eixoVertical,
  extremosDoSegmento,
  projetarXY,
  type ChamadaPlantaArmadura,
  type EstatisticasProjecaoPlantaArmadura,
  type OpcoesProjecaoArmadurasPlanta,
  type PrimitivaPlantaArmadura,
  type PrimitivaPlantaDot,
  type PrimitivaPlantaLinha,
  type ResultadoProjecaoArmadurasPlanta,
} from './plantaComum.ts';
import { primitivasDaSapata } from './plantaSapata.ts';

export type {
  ChamadaPlantaArmadura,
  EstatisticasProjecaoPlantaArmadura,
  OpcoesProjecaoArmadurasPlanta,
  PontoPlantaArmadura,
  PrimitivaPlantaArmadura,
  PrimitivaPlantaBase,
  PrimitivaPlantaDot,
  PrimitivaPlantaLinha,
  ResultadoProjecaoArmadurasPlanta,
} from './plantaComum.ts';

/**
 * Projeção pura das armaduras na PLANTA (vista horizontal): devolve geometria em metros de mundo (x, y), sem THREE ou DOM.
 *
 * - Pilar: seção com o estribo mais próximo do plano de corte (polilinha com gancho) e(os) longitudinal(is) como círculos.
 * - Viga: longitudinais superior/inferior projetadas em linhas e estribos como traços transversais.
 * - Sapata/bloco: malha inferior (e superior) com ganchos, arranque do pilar e, no bloco, estacas com a gaiola em seção.
 *
 * O desenho é só do que o usuário montou (`gerarArmaduraEstrutural`): sem cálculo, sem verificação e sem norma.
 */

const MAX_BARRAS_PLANTA = 20_000;

let geometrias = 0;
let geometriasReaproveitadas = 0;
const cachePorProjeto = new WeakMap<Project, Map<string, ResultadoProjecaoArmadurasPlanta>>();

export function zerarEstatisticasProjecaoPlantaArmadura(): void {
  geometrias = 0;
  geometriasReaproveitadas = 0;
}

export function estatisticasProjecaoPlantaArmadura(): EstatisticasProjecaoPlantaArmadura {
  return { geometrias, geometriasReaproveitadas };
}

function primitivasDaColuna(
  project: Project,
  col: Column,
  planoZ: number,
  out: { primitivas: PrimitivaPlantaArmadura[]; avisos: string[] },
): void {
  const arm = armaduraDoElementoCache(project, col);
  out.avisos.push(...arm.avisos);
  const longitudinais = arm.barras.filter((b) => b.papel === 'longitudinal');
  for (const b of longitudinais) {
    const eixo = eixoVertical(b);
    if (!eixo) continue;
    const diametroM = b.bitolaMm / 1000;
    out.primitivas.push({
      tipo: 'dot',
      id: `${b.id}:planta:dot`,
      barraId: b.id,
      elementoId: col.id,
      elementoKind: 'column',
      papel: b.papel,
      ...(b.face !== undefined ? { face: b.face } : {}),
      bitolaMm: b.bitolaMm,
      material: b.material,
      x: eixo.x,
      y: eixo.y,
      diametroM,
    });
  }
  const estribos = arm.barras.filter((b) => b.papel === 'estribo' || b.papel === 'estriboVertical');
  const estribo = barraMaisProximaDeZ(estribos, planoZ);
  if (estribo) {
    const pts = projetarXY(estribo);
    if (pts.length >= 2) {
      out.primitivas.push({
        tipo: 'linha',
        id: `${estribo.id}:planta:estribo`,
        barraId: estribo.id,
        elementoId: col.id,
        elementoKind: 'column',
        papel: estribo.papel,
        ...(estribo.face !== undefined ? { face: estribo.face } : {}),
        bitolaMm: estribo.bitolaMm,
        material: estribo.material,
        pontos: pts,
        fechada: false,
        espessuraM: estribo.bitolaMm / 1000,
      });
    }
  }
}

function primitivasDaViga(
  project: Project,
  beam: Beam,
  out: { primitivas: PrimitivaPlantaArmadura[]; avisos: string[] },
): void {
  const arm = armaduraDoElementoCache(project, beam);
  out.avisos.push(...arm.avisos);
  for (const b of arm.barras) {
    if (b.papel === 'longitudinal') {
      const pts = projetarXY(b);
      if (pts.length < 2 || comprimento2D(pts) <= EPS) continue;
      out.primitivas.push({
        tipo: 'linha',
        id: `${b.id}:planta:longitudinal`,
        barraId: b.id,
        elementoId: beam.id,
        elementoKind: 'beam',
        papel: b.papel,
        ...(b.face !== undefined ? { face: b.face } : {}),
        bitolaMm: b.bitolaMm,
        material: b.material,
        pontos: pts,
        fechada: false,
        espessuraM: b.bitolaMm / 1000,
      });
    } else if (b.papel === 'estribo') {
      const pts = projetarXY(b);
      const ext = extremosDoSegmento(pts);
      if (ext) {
        out.primitivas.push({
          tipo: 'linha',
          id: `${b.id}:planta:estribo`,
          barraId: b.id,
          elementoId: beam.id,
          elementoKind: 'beam',
          papel: b.papel,
          ...(b.face !== undefined ? { face: b.face } : {}),
          bitolaMm: b.bitolaMm,
          material: b.material,
          pontos: [ext[0], ext[1]],
          fechada: false,
          espessuraM: b.bitolaMm / 1000,
        });
      }
    }
  }
}

function elementosDoNivel(project: Project, levelId: Id): Element[] {
  const out: Element[] = [];
  for (const c of columnsOnLevel(project, levelId)) out.push(c);
  for (const b of beamsOnLevel(project, levelId)) out.push(b);
  for (const f of footingsOnLevel(project, levelId)) out.push(f);
  return out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * Projeta as armaduras de um nível na planta. Resultado memoizado por projeto/nível/plano de corte (o projeto é imutável);
 * edições preservam o cache por elemento das barras, então só o que mudou é regerado.
 */
export function projetarArmadurasPlanta(
  project: Project,
  opts: OpcoesProjecaoArmadurasPlanta,
): ResultadoProjecaoArmadurasPlanta {
  const nivel = project.levels.find((l) => l.id === opts.levelId);
  const planoZ =
    typeof opts.planoZ === 'number' && Number.isFinite(opts.planoZ)
      ? opts.planoZ
      : levelElevation(project, opts.levelId) + viewRangeOf(project, opts.levelId).cut;
  const chave = `${opts.levelId}|${planoZ.toFixed(6)}`; // units-ok: chave de cache ou de deduplicação em memória, nunca exibida
  let porChave = cachePorProjeto.get(project);
  if (!porChave) {
    porChave = new Map();
    cachePorProjeto.set(project, porChave);
  }
  const salvo = porChave.get(chave);
  if (salvo) {
    geometriasReaproveitadas += 1;
    return salvo;
  }
  geometrias += 1;
  const maxBarras =
    typeof opts.maxBarras === 'number' && Number.isFinite(opts.maxBarras) && opts.maxBarras >= 0
      ? Math.floor(opts.maxBarras)
      : MAX_BARRAS_PLANTA;
  const primitivas: PrimitivaPlantaArmadura[] = [];
  const chamadas: ChamadaPlantaArmadura[] = [];
  const avisos: string[] = [];
  const elementos: Id[] = [];
  let barrasProcessadas = 0;
  let truncado = false;

  if (nivel) {
    const ctx = { primitivas, chamadas, avisos };
    for (const el of elementosDoNivel(project, opts.levelId)) {
      if (truncado) break;
      if (el.kind !== 'column' && el.kind !== 'beam' && el.kind !== 'footing') continue;
      const arm = armaduraDoElementoCache(project, el);
      if (arm.barras.length === 0) continue;
      if (barrasProcessadas + arm.barras.length > maxBarras) {
        truncado = true;
        avisos.push(`Projeção de armaduras na planta truncada em ${maxBarras} barra(s).`);
        break;
      }
      barrasProcessadas += arm.barras.length;
      elementos.push(el.id);
      if (el.kind === 'column') primitivasDaColuna(project, el, planoZ, ctx);
      else if (el.kind === 'beam') primitivasDaViga(project, el, ctx);
      else primitivasDaSapata(project, el, ctx);
    }
  }

  const linhas = primitivas.filter((p): p is PrimitivaPlantaLinha => p.tipo === 'linha');
  const dots = primitivas.filter((p): p is PrimitivaPlantaDot => p.tipo === 'dot');
  const resultado: ResultadoProjecaoArmadurasPlanta = {
    primitivas,
    linhas,
    dots,
    chamadas,
    elementos,
    barrasProcessadas,
    avisos: [...new Set(avisos)],
    truncado,
  };
  porChave.set(chave, resultado);
  return resultado;
}
