import { polygonArea, type Polygon, type Vec2 } from '@hestia/geom';
import {
  FAMILIA_PISO_ANTIDERRAPANTE,
  classePisoAntiderrapanteDe,
  isRamp,
  isRoom,
  isStair,
  itensLegendaPreventivo,
  levelRoomSeparators,
  linhasQuantitativoPreventivo,
  rotuloPisoAntiderrapante,
  type Id,
  type Lang,
  type LinhaQuantitativoPreventivo,
  type OpcoesLegendaPreventivo,
  type Project,
  type Ramp,
  type Room,
  type Stair,
} from '@hestia/model';
import { csvDocument, csvText, formatDecimal } from '../csv.ts';
import { wallsSignature } from '../enclosed.ts';
import { rampBody } from '../rampBody.ts';
import { rampQuantities } from '../rampQuantities.ts';
import { resolveRampOne } from '../ramps.ts';
import { roomRegionAt } from '../rooms.ts';
import { resolveStairOne } from '../stairs.ts';
import { stairQuantities } from '../stairQuantities.ts';

/*
 * Piso antiderrapante do preventivo (0.3.0): área dos ambientes, escadas e rampas marcados com classe. A área do
 * ambiente vem do contorno resolvido; a da escada, da área em planta; a da rampa, da área real da superfície.
 * Funções puras sobre o projeto: não alteram nem lançam. O resultado por elemento fica em cache fraco para que
 * mover, selecionar ou inserir um elemento não recalcule a área dos outros.
 */

export type TipoElementoPisoAntiderrapante = 'room' | 'ramp' | 'stair';

export interface LinhaPisoAntiderrapante {
  elementId: Id;
  tipo: TipoElementoPisoAntiderrapante;
  nome: string;
  nivelId: Id;
  nivelNome: string;
  classe: string;
  areaM2: number;
}

export interface TotalClassePisoAntiderrapante {
  classe: string;
  quantidade: number;
  areaM2: number;
}

export interface RelatorioPisoAntiderrapante {
  linhas: LinhaPisoAntiderrapante[];
  porClasse: TotalClassePisoAntiderrapante[];
  totalM2: number;
}

const estatisticas = { areasCalculadas: 0, relatorios: 0 };

/** Contadores para os testes de fluidez: áreas de elemento calculadas e relatórios montados. */
export function estatisticasPisoAntiderrapante(): { areasCalculadas: number; relatorios: number } {
  return { ...estatisticas };
}

export function zerarEstatisticasPisoAntiderrapante(): void {
  estatisticas.areasCalculadas = 0;
  estatisticas.relatorios = 0;
}

interface AreaEmCache {
  area: number;
  polygon?: Polygon | null;
}

const cacheArea = new WeakMap<object, Map<string, AreaEmCache>>();

function areaDoElemento(elemento: object, chave: string, calcula: () => AreaEmCache | null): AreaEmCache | null {
  let porChave = cacheArea.get(elemento);
  if (!porChave) {
    porChave = new Map();
    cacheArea.set(elemento, porChave);
  }
  const guardado = porChave.get(chave);
  if (guardado !== undefined) return guardado;
  estatisticas.areasCalculadas += 1;
  const valor = calcula();
  if (valor !== null) porChave.set(chave, valor);
  return valor;
}

const chaveNiveis = (p: Project): string => JSON.stringify(p.levels.map((l) => [l.id, l.elevation]));

function pontoDoRoom(room: Room): Vec2 | null {
  const point = room.point as Vec2 | undefined;
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
  return point;
}

function chaveRoom(p: Project, room: Room): string {
  const seps = JSON.stringify(levelRoomSeparators(p, room.levelId));
  const point = pontoDoRoom(room);
  const ponto = point ? `${point.x},${point.y}` : 'sem-ponto';
  return `${room.levelId}|${ponto}|${wallsSignature(p, room.levelId)}|${seps}`;
}

function chaveStair(p: Project, stair: Stair): string {
  const geom = JSON.stringify([stair.levelId, stair.topLevelId, stair.topOffset, stair.baseOffset, stair.height, stair.typeId, stair.components, stair.freePath ?? null, stair.manualLandings ?? null]);
  return `${geom}|${chaveNiveis(p)}`;
}

function chaveRamp(p: Project, ramp: Ramp): string {
  const geom = JSON.stringify([ramp.levelId, ramp.topLevelId, ramp.topOffset, ramp.baseOffset, ramp.height, ramp.typeId, ramp.shape, ramp.turn, ramp.landingDepth, ramp.components, ramp.freePath ?? null, ramp.manualLandings ?? null]);
  return `${geom}|${chaveNiveis(p)}`;
}

function chaveProjetoRelatorio(levelId?: Id): string {
  // Só a identidade do projeto (imutável) e o nível filtrado definem o relatório; o cache é WeakMap por projeto.
  return levelId ?? '*';
}

const cacheRelatorio = new WeakMap<Project, Map<string, RelatorioPisoAntiderrapante>>();
const cacheRelatorioConteudo = new Map<string, { fontes: readonly unknown[]; valor: RelatorioPisoAntiderrapante }>();

function mesmasFontesRelatorio(a: readonly unknown[], b: readonly unknown[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * Fontes do relatório: os elementos marcados (ambiente, escada ou rampa), os campos do projeto que não são elementos e,
 * quando há ambiente marcado, os demais elementos (o contorno da área lê paredes e vãos). Mover um componente ou um
 * elemento de outro tipo não muda essas referências: o relatório anterior é reaproveitado.
 */
function fontesDoRelatorioPiso(
  p: Project,
  levelId: Id | undefined,
  marcados: ReadonlyArray<Room | Stair | Ramp>,
): readonly unknown[] {
  const fontes: unknown[] = [levelId ?? '*'];
  for (const k of Object.keys(p).sort()) {
    if (k === 'elements' || k === 'name' || k === 'thumbnail' || k === 'nextOrder') continue;
    fontes.push((p as unknown as Record<string, unknown>)[k]);
  }
  fontes.push(...marcados);
  if (marcados.some(isRoom)) {
    for (const id of Object.keys(p.elements)) {
      const e = p.elements[id];
      if (e && e.kind !== 'component') fontes.push(e);
    }
  }
  return fontes;
}

/** Relatório do piso antiderrapante do projeto (ou de um nível), na ordem dos níveis e de criação. */
export function relatorioPisoAntiderrapante(p: Project, levelId?: Id): RelatorioPisoAntiderrapante {
  let porChave = cacheRelatorio.get(p);
  if (!porChave) {
    porChave = new Map();
    cacheRelatorio.set(p, porChave);
  }
  const chave = chaveProjetoRelatorio(levelId);
  const guardado = porChave.get(chave);
  if (guardado !== undefined) return guardado;

  const marcados = Object.values(p.elements)
    .filter((e): e is Room | Stair | Ramp => (isRoom(e) || isStair(e) || isRamp(e)) && (levelId === undefined || e.levelId === levelId) && classePisoAntiderrapanteDe(e) !== undefined)
    .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const fontes = fontesDoRelatorioPiso(p, levelId, marcados);
  const hitConteudo = cacheRelatorioConteudo.get(chave);
  if (hitConteudo && mesmasFontesRelatorio(hitConteudo.fontes, fontes)) {
    porChave.set(chave, hitConteudo.valor);
    return hitConteudo.valor;
  }

  estatisticas.relatorios += 1;
  const linhas: LinhaPisoAntiderrapante[] = [];
  if (marcados.length > 0) {
    const porNivel = new Map<Id, { rooms: Room[]; stairs: Stair[]; ramps: Ramp[] }>();
    for (const el of marcados) {
      let grupo = porNivel.get(el.levelId);
      if (!grupo) {
        grupo = { rooms: [], stairs: [], ramps: [] };
        porNivel.set(el.levelId, grupo);
      }
      if (isRoom(el)) grupo.rooms.push(el);
      else if (isStair(el)) grupo.stairs.push(el);
      else grupo.ramps.push(el);
    }
    const porNivelEstado = new Map<Id, { vistos: WeakMap<object, true> }>();
    for (const nivel of p.levels) {
      if (levelId !== undefined && nivel.id !== levelId) continue;
      const grupo = porNivel.get(nivel.id);
      if (!grupo) continue;
      let estado = porNivelEstado.get(nivel.id);
      if (!estado) {
        estado = { vistos: new WeakMap() };
        porNivelEstado.set(nivel.id, estado);
      }
      // Mantém a ordem de desenho do relatório: ambientes, escadas e rampas.
      for (const tipo of ['room', 'stair', 'ramp'] as const) {
        const elementos: ReadonlyArray<Room | Stair | Ramp> = tipo === 'room' ? grupo.rooms : tipo === 'stair' ? grupo.stairs : grupo.ramps;
        for (const el of elementos) {
          const classe = classePisoAntiderrapanteDe(el);
          if (classe === undefined) continue;
          if (isRoom(el)) {
            const dado = areaDoElemento(el, chaveRoom(p, el), () => {
              const point = pontoDoRoom(el);
              if (!point) return null;
              const r = roomRegionAt(p, nivel.id, point);
              if (r.problem !== null || r.polygon === null) return null;
              return { area: polygonArea(r.polygon), polygon: r.polygon };
            });
            if (!dado || !dado.polygon) continue;
            if (estado.vistos.has(dado.polygon)) continue;
            estado.vistos.set(dado.polygon, true);
            linhas.push({ elementId: el.id, tipo: 'room', nome: el.name || el.number || el.id, nivelId: nivel.id, nivelNome: nivel.name, classe, areaM2: dado.area });
          } else if (isStair(el)) {
            const dado = areaDoElemento(el, chaveStair(p, el), () => {
              const rs = resolveStairOne(p, el, 'pt');
              return rs ? { area: stairQuantities(rs).planArea } : null;
            });
            if (!dado) continue;
            linhas.push({ elementId: el.id, tipo: 'stair', nome: el.mark || p.stairTypes[el.typeId]?.name || el.id, nivelId: nivel.id, nivelNome: nivel.name, classe, areaM2: dado.area });
          } else {
            const dado = areaDoElemento(el, chaveRamp(p, el), () => {
              const rr = resolveRampOne(p, el, 'pt');
              return rr ? { area: rampQuantities(rr).surfaceArea } : null;
            });
            if (!dado) continue;
            linhas.push({ elementId: el.id, tipo: 'ramp', nome: el.mark || p.rampTypes[el.typeId]?.name || el.id, nivelId: nivel.id, nivelNome: nivel.name, classe, areaM2: dado.area });
          }
        }
      }
    }
  }
  const porClasse: TotalClassePisoAntiderrapante[] = [];
  for (const l of linhas) {
    const t = porClasse.find((x) => x.classe === l.classe);
    if (t) {
      t.quantidade += 1;
      t.areaM2 += l.areaM2;
    } else {
      porClasse.push({ classe: l.classe, quantidade: 1, areaM2: l.areaM2 });
    }
  }
  const relatorio = { linhas, porClasse, totalM2: linhas.reduce((s, l) => s + l.areaM2, 0) };
  porChave.set(chave, relatorio);
  cacheRelatorioConteudo.set(chave, { fontes, valor: relatorio });
  return relatorio;
}

/** Linhas do quantitativo de piso antiderrapante por classe (mesmo número da legenda única). */
export function linhasQuantitativoPisoAntiderrapante(
  p: Project,
  lang: Lang = 'pt',
  opcoes: OpcoesLegendaPreventivo = {},
): LinhaQuantitativoPreventivo[] {
  const rel = relatorioPisoAntiderrapante(p, opcoes.levelId);
  if (rel.linhas.length === 0) return [];
  const legenda = itensLegendaPreventivo(p, { ...opcoes, lang });
  const legendaPiso = legenda.filter((item) => item.familiaId === FAMILIA_PISO_ANTIDERRAPANTE);
  const numeroPorClasse = new Map(legendaPiso.filter((item) => item.tipoId !== undefined).map((item) => [item.tipoId!, item.numero] as const));
  const numero = legendaPiso[0]?.numero;
  const grupos = new Map<string, { areaM2: number; unidades: number }>();
  for (const l of rel.linhas) {
    const g = grupos.get(l.classe);
    if (g) {
      g.areaM2 += l.areaM2;
      g.unidades += 1;
    } else {
      grupos.set(l.classe, { areaM2: l.areaM2, unidades: 1 });
    }
  }
  return [...grupos.entries()]
    .sort(([a], [b]) => a.localeCompare(b, 'pt', { numeric: true }))
    .map(([classe, g]): LinhaQuantitativoPreventivo => {
      const numeroLinha = numeroPorClasse.get(classe) ?? numero;
      return {
        ...(numeroLinha === undefined ? {} : { numero: numeroLinha }),
        familiaId: FAMILIA_PISO_ANTIDERRAPANTE,
        tipoId: classe,
        rotulo: rotuloPisoAntiderrapante(lang),
        quantidade: Math.round(g.areaM2 * 100) / 100,
        unidade: 'm2',
        unidades: g.unidades,
      };
    });
}

/** Quantitativo do preventivo com o piso antiderrapante inserido antes do tubo (mesma numeração da legenda). */
export function linhasQuantitativoPreventivoCompleto(
  p: Project,
  lang: Lang = 'pt',
  opcoes: OpcoesLegendaPreventivo = {},
): LinhaQuantitativoPreventivo[] {
  const base = linhasQuantitativoPreventivo(p, lang, opcoes);
  const piso = linhasQuantitativoPisoAntiderrapante(p, lang, opcoes);
  if (piso.length === 0) return base;
  const semTubo = base.filter((l) => l.unidade !== 'm');
  const tubo = base.filter((l) => l.unidade === 'm');
  const numeradas = [...semTubo, ...piso].sort((a, b) => {
    const da = a.numero ?? Number.MAX_SAFE_INTEGER;
    const db = b.numero ?? Number.MAX_SAFE_INTEGER;
    return da !== db ? da - db : 0;
  });
  return [...numeradas, ...tubo];
}

interface TextosCsvPiso {
  nivel: string;
  elemento: string;
  tipo: string;
  classe: string;
  area: string;
  tipoRoom: string;
  tipoRamp: string;
  tipoStair: string;
  totalPorClasse: string;
  totalGeral: string;
}

const TEXTOS: Record<Lang, TextosCsvPiso> = {
  pt: { nivel: 'Nível', elemento: 'Elemento', tipo: 'Tipo', classe: 'Classe', area: 'Área (m²)', tipoRoom: 'Ambiente', tipoRamp: 'Rampa', tipoStair: 'Escada', totalPorClasse: 'Total da classe', totalGeral: 'Total geral' }, // units-ok: cabeçalho do CSV de piso, com valores em m² declarados na própria coluna
  en: { nivel: 'Level', elemento: 'Element', tipo: 'Type', classe: 'Class', area: 'Area (m²)', tipoRoom: 'Room', tipoRamp: 'Ramp', tipoStair: 'Stair', totalPorClasse: 'Class total', totalGeral: 'Overall total' }, // units-ok: cabeçalho do CSV de piso, com valores em m² declarados na própria coluna
  es: { nivel: 'Nivel', elemento: 'Elemento', tipo: 'Tipo', classe: 'Clase', area: 'Superficie (m²)', tipoRoom: 'Recinto', tipoRamp: 'Rampa', tipoStair: 'Escalera', totalPorClasse: 'Total de la clase', totalGeral: 'Total general' }, // units-ok: cabeçalho do CSV de piso, com valores em m² declarados na própria coluna
  de: { nivel: 'Ebene', elemento: 'Element', tipo: 'Typ', classe: 'Klasse', area: 'Fläche (m²)', tipoRoom: 'Raum', tipoRamp: 'Rampe', tipoStair: 'Treppe', totalPorClasse: 'Summe der Klasse', totalGeral: 'Gesamtsumme' }, // units-ok: cabeçalho do CSV de piso, com valores em m² declarados na própria coluna
  fr: { nivel: 'Niveau', elemento: 'Élément', tipo: 'Type', classe: 'Classe', area: 'Surface (m²)', tipoRoom: 'Pièce', tipoRamp: 'Rampe', tipoStair: 'Escalier', totalPorClasse: 'Total de la classe', totalGeral: 'Total général' }, // units-ok: cabeçalho do CSV de piso, com valores em m² declarados na própria coluna
  it: { nivel: 'Livello', elemento: 'Elemento', tipo: 'Tipo', classe: 'Classe', area: 'Area (m²)', tipoRoom: 'Locale', tipoRamp: 'Rampa', tipoStair: 'Scala', totalPorClasse: 'Totale della classe', totalGeral: 'Totale generale' }, // units-ok: cabeçalho do CSV de piso, com valores em m² declarados na própria coluna
  pl: { nivel: 'Poziom', elemento: 'Element', tipo: 'Typ', classe: 'Klasa', area: 'Powierzchnia (m²)', tipoRoom: 'Pomieszczenie', tipoRamp: 'Rampa', tipoStair: 'Schody', totalPorClasse: 'Suma klasy', totalGeral: 'Suma ogólna' }, // units-ok: cabeçalho do CSV de piso, com valores em m² declarados na própria coluna
};

function tipoTexto(tipo: TipoElementoPisoAntiderrapante, x: TextosCsvPiso): string {
  return tipo === 'room' ? x.tipoRoom : tipo === 'ramp' ? x.tipoRamp : x.tipoStair;
}

/** CSV do quantitativo de piso antiderrapante: linhas por elemento, total por classe e total geral. */
export function pisoAntiderrapanteCsv(p: Project, lang: Lang = 'pt'): string {
  const x = TEXTOS[lang] ?? TEXTOS.pt;
  const r = relatorioPisoAntiderrapante(p);
  const n = (v: number): string => formatDecimal(v, 2, lang);
  const linhas: string[][] = [[x.nivel, x.elemento, x.tipo, x.classe, x.area].map(csvText)];
  for (const l of r.linhas) linhas.push([csvText(l.nivelNome), csvText(l.nome), csvText(tipoTexto(l.tipo, x)), csvText(l.classe), n(l.areaM2)]);
  for (const c of r.porClasse) linhas.push([csvText(`${x.totalPorClasse}: ${c.classe}`), String(c.quantidade), '', '', n(c.areaM2)]);
  linhas.push([csvText(x.totalGeral), String(r.linhas.length), '', '', n(r.totalM2)]);
  return csvDocument(linhas);
}

/** Peças do corpo da rampa (para o filme 3D do piso antiderrapante). */
export function pecasCorpoRampa(rr: Parameters<typeof rampBody>[0]) {
  return rampBody(rr).pieces;
}
