import { isComponent, isWall, levelElevation, matrizDoComponente, type Component, type Id, type Project, type ValidationIssue, type Wall } from '@hestia/model';
import { toLocal, type WallFrame } from './frame.ts';
import { resolverComponente } from './componentes/instancia.ts';
import { malhaDosCorpos } from './componentes/corposMalha.ts';
import { volumeDaMalha } from './componentes/corposCsg.ts';
import type { CorpoResolvido } from './componentes/corposTipos.ts';
import type { Malha } from './componentes/malha.ts';
import type { ResolucaoFamilia } from './componentes/pecas.ts';
import type { VaoHospedeiroParede } from './types.ts';
import { frameOfWall } from './resolveFrames.ts';

export { faixaSDaParede, pegadaDoVaoNoCorte, projecaoDoVaoNaVista, recortarPorVaos, secaoDoVaoNaVista, vaoAfetaCamada, vaosRemovidoNaCamada } from './vaosComponenteParedeSeccoes.ts';

/*
 * Vãos de corpos `vazioHospedeiro` de componentes hospedados em paredes (ficha parede-vao-componente).
 *
 * O componente (quadro embutido, caixa 4x2/4x4, ...) declara um corpo `vazio: true, vazioHospedeiro: true` no sistema local da
 * família (face em y = 0, corpo entrando na parede em +Y). Aqui o corpo vira uma malha no mundo (matriz da instância), com as tam-
 * pas dianteira (e traseira, quando atravessa) estendidas alguns milímetros para o CSG não ter faces coplanares com a parede. Só
 * vale quando o componente está hospedado na parede (`hospedeiro.tipo === 'parede'`). O descritor é independente do plano de
 * corte e fica guardado por componente/conteúdo; planta, corte, 3D, quantitativos e IFC consomem o mesmo.
 */

const EPS = 1e-6;
const MARGEM_CSG = 0.002;
const GRADE = 1e-7;
interface VaoLocal {
  corpoId: string;
  malha: Malha;
  volume: number;
}

const LOCAIS = new WeakMap<ResolucaoFamilia, VaoLocal[]>();
const IDS_RES = new WeakMap<object, number>();
let seqRes = 0;
const idDaResolucao = (res: ResolucaoFamilia): number => {
  let id = IDS_RES.get(res);
  if (id === undefined) { id = ++seqRes; IDS_RES.set(res, id); }
  return id;
};

function locaisDaResolucao(res: ResolucaoFamilia): VaoLocal[] {
  const guardado = LOCAIS.get(res);
  if (guardado) return guardado;
  const corpos = (res.corpos ?? []).filter((c) => c.vazio && c.vazioHospedeiro === true);
  const out: VaoLocal[] = [];
  for (const corpo of corpos) {
    const solido: CorpoResolvido = { ...corpo, vazio: false, vazioHospedeiro: false };
    const m = malhaDosCorpos([solido], { semCortes: true }).solidas;
    if (m.indices.length === 0) continue;
    out.push({ corpoId: corpo.id, malha: m, volume: Math.abs(volumeDaMalha(m)) });
  }
  LOCAIS.set(res, out);
  return out;
}

const INDICE = new WeakMap<Project['elements'], Map<Id, Component[]>>();
function indiceHospedeiros(p: Project): Map<Id, Component[]> {
  let m = INDICE.get(p.elements);
  if (m) return m;
  m = new Map();
  for (const e of Object.values(p.elements)) {
    if (!isComponent(e) || e.hospedeiro?.tipo !== 'parede') continue;
    const id = e.hospedeiro.id;
    const lista = m.get(id);
    if (lista) lista.push(e); else m.set(id, [e]);
  }
  INDICE.set(p.elements, m);
  return m;
}

const TEM_VAO = new WeakMap<Component, { res: ResolucaoFamilia; tem: boolean }>();
function componenteTemVaoHospedeiro(p: Project, c: Component): boolean {
  const res = resolverComponente(p, c);
  const guardado = TEM_VAO.get(c);
  if (guardado && guardado.res === res) return guardado.tem;
  const tem = locaisDaResolucao(res).length > 0;
  TEM_VAO.set(c, { res, tem });
  return tem;
}

/** O nível tem algum componente hospedado em parede com corpo `vazioHospedeiro`? Força o motor TS (fora do kernel de paredes). */
export function nivelComVaoHospedeiro(p: Project, levelId: Id): boolean {
  for (const [wallId, comps] of indiceHospedeiros(p)) {
    const w = p.elements[wallId];
    if (!isWall(w) || w.levelId !== levelId) continue;
    for (const c of comps) {
      if (c.levelId !== levelId) continue;
      if (componenteTemVaoHospedeiro(p, c)) return true;
    }
  }
  return false;
}

function transformarMalhaLocal(m: Malha, mat: readonly number[], espelha: boolean): Malha {
  const g = (i: number): number => mat[i] ?? 0;
  const p = m.positions, np = new Array<number>(p.length);
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i]!, y = p[i + 1]!, z = p[i + 2]!;
    np[i] = g(0) * x + g(4) * y + g(8) * z + g(12);
    np[i + 1] = g(1) * x + g(5) * y + g(9) * z + g(13);
    np[i + 2] = g(2) * x + g(6) * y + g(10) * z + g(14);
  }
  const n = m.normals, nn = new Array<number>(n.length);
  for (let i = 0; i < n.length; i += 3) {
    const x = n[i]!, y = n[i + 1]!, z = n[i + 2]!;
    nn[i] = g(0) * x + g(4) * y + g(8) * z;
    nn[i + 1] = g(1) * x + g(5) * y + g(9) * z;
    nn[i + 2] = g(2) * x + g(6) * y + g(10) * z;
  }
  const ind = m.indices.slice();
  if (espelha) for (let i = 0; i < ind.length; i += 3) { const t = ind[i]!; ind[i] = ind[i + 1]!; ind[i + 1] = t; }
  return { positions: np, normals: nn, indices: ind, pecaDoTriangulo: m.pecaDoTriangulo.slice() };
}

function estenderLocalEmY(m: Malha, yMin: number, yMax: number, estendeAtras: boolean): Malha {
  const positions = m.positions.slice();
  for (let i = 1; i < positions.length; i += 3) {
    let y = positions[i]!;
    if (y <= yMin + GRADE) y -= MARGEM_CSG;
    if (estendeAtras && y >= yMax - GRADE) y += MARGEM_CSG;
    positions[i] = y;
  }
  return { ...m, positions };
}

interface CacheComponente {
  chave: string;
  vaos: VaoHospedeiroParede[];
}
const CACHE_COMP = new WeakMap<Component, CacheComponente>();

/** Vãos `vazioHospedeiro` dos componentes hospedados nesta parede, no mundo, prontos para 3D/2D/quantitativos. */
export function vaosHospedeirosDaParede(p: Project, wall: Wall, frame: WallFrame): VaoHospedeiroParede[] {
  const comps = indiceHospedeiros(p).get(wall.id);
  if (!comps || comps.length === 0) return [];
  const frameKey = `${frame.a.x},${frame.a.y},${frame.b.x},${frame.b.y},${frame.sLo},${frame.sHi},${frame.thickness},${wall.sag},${wall.tilt ?? 0},${wall.flipped ? 1 : 0}`;
  const out: VaoHospedeiroParede[] = [];
  for (const c of comps) {
    if (c.levelId !== wall.levelId) continue;
    const res = resolverComponente(p, c);
    const locais = locaisDaResolucao(res);
    if (locais.length === 0) continue;
    const base = levelElevation(p, c.levelId) + c.z;
    const chave = `${wall.id}|${frameKey}|${c.id}|${idDaResolucao(res)}|${c.x},${c.y},${c.z},${c.rotation},${c.mirrored ? 1 : 0},${c.inclinacao?.join(',') ?? ''}|${base}`;
    const guardado = CACHE_COMP.get(c);
    if (guardado && guardado.chave === chave) {
      out.push(...guardado.vaos);
      continue;
    }
    const mat = matrizDoComponente({ ...c, z: base });
    const naoRecortado = wall.sag !== 0 && (wall.tilt ?? 0) !== 0;
    const espessuraParede = frame.sHi - frame.sLo;
    const vaos: VaoHospedeiroParede[] = [];
    for (const local of locais) {
      const malhaLocal = local.malha;
      let yMin = Infinity, yMax = -Infinity;
      for (let i = 1; i < malhaLocal.positions.length; i += 3) {
        const y = malhaLocal.positions[i]!;
        if (y < yMin) yMin = y;
        if (y > yMax) yMax = y;
      }
      const profundidadeLocal = yMax - yMin;
      const malhaOrig = transformarMalhaLocal(malhaLocal, mat, c.mirrored);
      let sMin = Infinity, sMax = -Infinity, tMin = Infinity, tMax = -Infinity, zMin = Infinity, zMax = -Infinity;
      for (let i = 0; i < malhaOrig.positions.length; i += 3) {
        const x = malhaOrig.positions[i]!, y = malhaOrig.positions[i + 1]!, z = malhaOrig.positions[i + 2]!;
        const loc = toLocal(frame, { x, y });
        if (loc.s < sMin) sMin = loc.s;
        if (loc.s > sMax) sMax = loc.s;
        if (loc.t < tMin) tMin = loc.t;
        if (loc.t > tMax) tMax = loc.t;
        if (z < zMin) zMin = z;
        if (z > zMax) zMax = z;
      }
      const sExt = sMax - sMin;
      const profundidade = sExt > EPS ? sExt : Math.max(0, profundidadeLocal);
      const overlap = Math.max(0, Math.min(sMax, frame.sHi) - Math.max(sMin, frame.sLo));
      const volumeOriginal = Math.abs(local.volume);
      const areaPorComprimento = sExt > EPS ? volumeOriginal / sExt : 0;
      const atravessaParede = profundidade > espessuraParede + EPS || (sExt > EPS && overlap < sExt - 1e-4);
      const estendeAtras = atravessaParede || profundidade >= espessuraParede - EPS;
      const malha = transformarMalhaLocal(estenderLocalEmY(malhaLocal, yMin, yMax, estendeAtras), mat, c.mirrored);
      let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
      for (let i = 0; i < malha.positions.length; i += 3) {
        const x = malha.positions[i]!, y = malha.positions[i + 1]!, z = malha.positions[i + 2]!;
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      }
      const volumeNaParede = !naoRecortado && sExt > EPS ? (volumeOriginal * overlap) / sExt : 0;
      vaos.push({
        componenteId: c.id,
        corpoId: local.corpoId,
        wallId: wall.id,
        malha,
        assinatura: `${idDaResolucao(res)}:${local.corpoId}:${c.id}:${c.x},${c.y},${c.z},${c.rotation},${c.mirrored ? 1 : 0},${c.inclinacao?.join(',') ?? ''}`,
        volumeOriginal,
        volumeNaParede,
        areaPorComprimento,
        sMin, sMax, t0: tMin, t1: tMax, zMin, zMax,
        profundidade,
        espessuraParede,
        atravessaParede,
        ...(naoRecortado ? { naoRecortado: 'parede-curva-inclinada' as const } : {}),
        caixa: { minX, minY, minZ, maxX, maxY, maxZ },
      });
    }
    CACHE_COMP.set(c, { chave, vaos });
    out.push(...vaos);
  }
  return out;
}


/* ---------------------------------------------------------------------------------------------------------------
 * Avisos do projeto (sete idiomas).
 * --------------------------------------------------------------------------------------------------------------- */

type Idioma = 'pt' | 'en' | 'es' | 'de' | 'fr' | 'it' | 'pl';
type CodigoVao = 'vao-atravessa-parede' | 'vao-parede-curva-inclinada';

const TEXTOS: Record<Idioma, Record<CodigoVao, string>> = {
  pt: {
    'vao-atravessa-parede': 'Vão de "{componente}" atravessa a parede "{parede}" ({profundidade} mm > espessura {espessura} mm): recortado só até o fundo.',
    'vao-parede-curva-inclinada': 'Vão de "{componente}" em parede curva e inclinada "{parede}" não foi recortado: parede curva e inclinada não é atendida.',
  },
  en: {
    'vao-atravessa-parede': 'Void of "{componente}" goes through wall "{parede}" ({profundidade} mm > thickness {espessura} mm): cut only up to the back.',
    'vao-parede-curva-inclinada': 'Void of "{componente}" in curved and sloped wall "{parede}" was not cut: curved and sloped wall is not supported.',
  },
  es: {
    'vao-atravessa-parede': 'El hueco de "{componente}" atraviesa la pared "{parede}" ({profundidade} mm > espesor {espessura} mm): recortado solo hasta el fondo.',
    'vao-parede-curva-inclinada': 'El hueco de "{componente}" en la pared curva e inclinada "{parede}" no se recortó: la pared curva e inclinada no está contemplada.',
  },
  de: {
    'vao-atravessa-parede': 'Die Öffnung von "{componente}" durchdringt die Wand "{parede}" ({profundidade} mm > Dicke {espessura} mm): nur bis zur Rückseite ausgespart.',
    'vao-parede-curva-inclinada': 'Die Öffnung von "{componente}" in der gekrümmten und geneigten Wand "{parede}" wurde nicht ausgespart: gekrümmte und geneigte Wände werden nicht unterstützt.',
  },
  fr: {
    'vao-atravessa-parede': 'L’ouverture de "{componente}" traverse le mur "{parede}" ({profundidade} mm > épaisseur {espessura} mm) : découpée seulement jusqu’au fond.',
    'vao-parede-curva-inclinada': 'L’ouverture de "{componente}" dans le mur courbe et incliné "{parede}" n’a pas été découpée : les murs courbes et inclinés ne sont pas pris en charge.',
  },
  it: {
    'vao-atravessa-parede': 'Il vano di "{componente}" attraversa la parete "{parede}" ({profundidade} mm > spessore {espessura} mm): tagliato solo fino al fondo.',
    'vao-parede-curva-inclinada': 'Il vano di "{componente}" nella parete curva e inclinata "{parede}" non è stato tagliato: la parete curva e inclinata non è supportata.',
  },
  pl: {
    'vao-atravessa-parede': 'Otwór "{componente}" przechodzi przez ścianę "{parede}" ({profundidade} mm > grubość {espessura} mm): wycięty tylko do dna.',
    'vao-parede-curva-inclinada': 'Otwór "{componente}" w zakrzywionej i pochyłej ścianie "{parede}" nie został wycięty: zakrzywiona i pochyła ściana nie jest obsługiwana.',
  },
};

function texto(lang: Idioma, codigo: CodigoVao, args: Record<string, string | number>): string {
  const base = (TEXTOS[lang] ?? TEXTOS.pt)[codigo];
  return base.replace(/\{(\w+)\}/g, (todo, nome: string) => (nome in args ? String(args[nome]) : todo));
}

/** Avisos de vãos de componentes hospedados: profundidade maior que a espessura e parede curva+inclinada. */
export function vaosHospedeirosIssues(p: Project, lang: Idioma = 'pt'): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  const vistos = new Set<string>();
  for (const [wallId, comps] of indiceHospedeiros(p)) {
    const wall = p.elements[wallId];
    if (!isWall(wall)) continue;
    if (!comps.some((c) => c.levelId === wall.levelId && componenteTemVaoHospedeiro(p, c))) continue;
    const frame = frameOfWall(p, wall.id);
    if (!frame) continue;
    const vaos = vaosHospedeirosDaParede(p, wall, frame);
    for (const v of vaos) {
      const c = p.elements[v.componenteId];
      if (!isComponent(c)) continue;
      const compLabel = c.mark || c.id;
      const wallLabel = wall.mark || wall.id;
      if (v.naoRecortado) {
        const chave = `curva|${v.componenteId}|${wall.id}`;
        if (vistos.has(chave)) continue;
        vistos.add(chave);
        out.push({
          severity: 'warning',
          code: 'vao-parede-curva-inclinada',
          message: texto(lang, 'vao-parede-curva-inclinada', { componente: compLabel, parede: wallLabel }),
          elementId: c.id,
          ids: [c.id, wall.id],
        });
      } else if (v.atravessaParede) {
        const chave = `atravessa|${v.componenteId}|${wall.id}`;
        if (vistos.has(chave)) continue;
        vistos.add(chave);
        out.push({
          severity: 'warning',
          code: 'vao-atravessa-parede',
          message: texto(lang, 'vao-atravessa-parede', {
            componente: compLabel,
            parede: wallLabel,
            profundidade: Math.round(v.profundidade * 1000),
            espessura: Math.round(v.espessuraParede * 1000),
          }),
          elementId: c.id,
          ids: [c.id, wall.id],
        });
      }
    }
  }
  return out;
}
