import { folhasDaTrepadeira, plantasAssentadas } from '@hestia/engine';
import { isTrepadeira, ventoDoProjeto, type Id, type Project } from '@hestia/model';
import { obterEspecieVegetacao, type EspecieVegetacao } from './catalogo.ts';
import { gerarMalhaVegetacao, type GeometriaMalhaVegetacao } from './gerador.ts';
import { registrarMateriaisEspecie, type CenaSnapshotVegetacao } from './exportaEstudio.ts';

/**
 * Vegetação do projeto no contrato de cena do render (0.3.0), por INSTÂNCIAS: um ativo por espécie e nível de detalhe
 * (`vegetation_asset`, invisível) e uma entidade `vegetation` por planta, só com o hash da malha compartilhada e a
 * matriz. O vento da cena vai em `overrides.__hestia_wind`. Nada aqui gera uma malha por planta.
 */

type Entidade = Record<string, unknown>;

export interface ConteudoVegetacao {
  entities: Entidade[];
  materials: Array<Record<string, unknown>>;
  textures: Array<Record<string, unknown>>;
  overrides: Record<string, { params: Record<string, unknown> }>;
  /** Contagens para diagnóstico e testes. */
  resumo: { plantas: number; especies: number; aglomeradosTrepadeira: number };
}

function hex64(seed: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x12345678;
  for (let i = 0; i < seed.length; i++) {
    const c = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`.repeat(4);
}
const hashTag = (s: string): string => `blake3:${hex64(s)}`;

/** Matriz 4x4 (colunas) de uma instância: giro em Z, escala horizontal e vertical, posição. */
export function matrizDaInstancia(x: number, y: number, z: number, giro: number, sxy: number, sz: number): number[] {
  const c = Math.cos(giro) * sxy;
  const s = Math.sin(giro) * sxy;
  return [c, s, 0, 0, -s, c, 0, 0, 0, 0, sz, 0, x, y, z, 1];
}

function malhaEmpacotada(geo: GeometriaMalhaVegetacao, hash: string, mats: Record<string, string>, compartilhada: boolean): Entidade {
  if (compartilhada) return { hash, shared: true };
  return {
    hash,
    shared: true,
    vertexCount: geo.vertexCount,
    indexCount: geo.indexCount,
    topology: 'triangles',
    positions: Array.from(geo.positions),
    normals: Array.from(geo.normals),
    uvs: Array.from(geo.uvs),
    windWeights: Array.from(geo.windWeights),
    indices: Array.from(geo.indices),
    aabb: [...geo.boundsMin, ...geo.boundsMax],
    groups: geo.groups.map((g) => ({ start: g.start, count: g.count, materialId: mats[g.slot] })),
  };
}

/** Aglomerado de folhas da trepadeira: cartões cruzados, com peso de vento nas pontas. Nasce em +X (a normal da face). */
export function malhaAglomeradoTrepadeira(lod: 0 | 1 | 2): GeometriaMalhaVegetacao {
  const cartoes = lod === 0 ? 7 : lod === 1 ? 4 : 2;
  const L = 0.22;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const ww: number[] = [];
  const indices: number[] = [];
  for (let k = 0; k < cartoes; k++) {
    const ang = (k / cartoes) * Math.PI;
    const inc = 0.35 + 0.5 * ((k * 0.618) % 1);
    // Cartão: base na origem do aglomerado, ponta para fora (+X) e para cima/baixo conforme o ângulo.
    const ux = Math.cos(inc);
    const uz = Math.sin(inc) * (k % 2 === 0 ? 1 : -1) * 0.6;
    const vy = Math.cos(ang) * L * 0.5;
    const vz = Math.sin(ang) * L * 0.5;
    const base = positions.length / 3;
    const pts: Array<[number, number, number, number, number, number]> = [
      [0 - 0, -vy, -vz, 0, 0, 0],
      [0, vy, vz, 1, 0, 0],
      [ux * L, vy, vz + uz * L, 1, 1, 1],
      [ux * L, -vy, -vz + uz * L, 0, 1, 1],
    ];
    for (const [x, y, z, u, v, w] of pts) {
      positions.push(x, y, z);
      normals.push(0, 0, 1);
      uvs.push(u, v);
      ww.push(w, w, 0, 0);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const n = positions.length / 3;
  const min: [number, number, number] = [Math.min(...positions.filter((_, i) => i % 3 === 0)), Math.min(...positions.filter((_, i) => i % 3 === 1)), Math.min(...positions.filter((_, i) => i % 3 === 2))];
  const max: [number, number, number] = [Math.max(...positions.filter((_, i) => i % 3 === 0)), Math.max(...positions.filter((_, i) => i % 3 === 1)), Math.max(...positions.filter((_, i) => i % 3 === 2))];
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    uvs: new Float32Array(uvs),
    windWeights: new Float32Array(ww),
    indices: new Uint32Array(indices),
    groups: [{ start: 0, count: indices.length, slot: 'folha' }],
    vertexCount: n,
    indexCount: indices.length,
    boundsMin: min,
    boundsMax: max,
  };
}

function classeVentoDaEspecie(sp: EspecieVegetacao): 'palm' | 'tree' | 'shrub' | 'hedge' {
  if (sp.grupo === 'palmeiras') return 'palm';
  if (sp.grupo === 'arvores') return 'tree';
  return 'shrub';
}

/** Valor estável em [0, 1) a partir do id: a mesma planta balança sempre igual, plantas diferentes fora de sincronia. */
function sorteioDoId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function nomeInstancia(sp: EspecieVegetacao, id: string): string {
  const k = classeVentoDaEspecie(sp);
  const fase = sorteioDoId(id);
  // Cada planta também cede um pouco mais ou menos que a vizinha (±15%).
  const amplitude = sp.pesoVento * (0.85 + 0.3 * sorteioDoId(`${id}#a`));
  return `veg|t=ffffff|w=${fase.toFixed(3)}|a=${amplitude.toFixed(2)}${sp.grupo === 'palmeiras' ? '|p=1' : ''}|k=${k}`; // units-ok: nome interno do material de vento na cena, não é texto de tela
}

/**
 * Parâmetros de vento do projeto para o motor (`__hestia_wind`). As chaves novas só saem quando o campo existe no
 * projeto: um arquivo antigo (ou um projeto sem `vento`) mantém exatamente as quatro chaves de sempre. O tempo do vídeo
 * continua sendo fornecido pelo motor; nada de `windTimeSec` aqui.
 */
export function paramsDeVento(p: Project): Record<string, unknown> {
  const v = ventoDoProjeto(p);
  const out: Record<string, unknown> = {
    windEnabled: v.ativo,
    windSpeedKmh: v.velocidadeKmh,
    windDirDeg: v.direcaoGraus,
    windFollowSun: v.seguirSol,
  };
  const raw = p.vento;
  if (raw?.rajadas !== undefined) out.windGust = v.rajadas;
  if (raw?.periodoLacoSegundos !== undefined) out.windLoopSec = v.periodoLacoSegundos;
  if (raw?.previaAoVivo !== undefined) out.windPreviewLive = v.previaAoVivo;
  if (raw?.desfoqueDeMovimento !== undefined) out.windMotionBlur = v.desfoqueDeMovimento;
  if (raw?.animarNaCaptura !== undefined) out.windAnimateCapture = v.animarNaCaptura;
  return out;
}

export function conteudoDeVegetacao(p: Project, ocultos?: ReadonlySet<Id>): ConteudoVegetacao {
  const plantas = plantasAssentadas(p, ocultos);
  const trepadeiras = Object.values(p.elements).filter(isTrepadeira).filter((t) => !ocultos?.has(t.id));
  const out: ConteudoVegetacao = { entities: [], materials: [], textures: [], overrides: {}, resumo: { plantas: plantas.length, especies: 0, aglomeradosTrepadeira: 0 } };
  if (plantas.length === 0 && trepadeiras.length === 0) return out;
  const texVistas = new Set<string>();
  const matVistas = new Set<string>();
  const materiaisDa = new Map<string, Record<string, string>>();
  const ativosFeitos = new Set<string>();

  const matsEspecie = (sp: EspecieVegetacao): Record<string, string> => {
    let m = materiaisDa.get(sp.id);
    if (!m) {
      m = registrarMateriaisEspecie(sp, out.materials, out.textures, texVistas, matVistas) as unknown as Record<string, string>;
      materiaisDa.set(sp.id, m);
    }
    return m;
  };

  const porEspecie = new Map<string, typeof plantas>();
  for (const q of plantas) {
    const l = porEspecie.get(q.especieId);
    if (l) l.push(q);
    else porEspecie.set(q.especieId, [q]);
  }
  for (const [id, lista] of porEspecie) {
    const sp = obterEspecieVegetacao(id);
    const mats = matsEspecie(sp);
    const malha = gerarMalhaVegetacao({ especieId: sp.id, variacao: 0, idade: 'adulta' });
    const h0 = hashTag(`${sp.id}_p_lod0`);
    const h1 = hashTag(`${sp.id}_p_lod1`);
    const h2 = hashTag(`${sp.id}_p_lod2`);
    if (!ativosFeitos.has(sp.id)) {
      ativosFeitos.add(sp.id);
      const ids = Object.values(mats);
      out.entities.push(
        { id: `asset_lod1_${sp.id}`, kind: 'vegetation_asset', visible: false, transform: matrizDaInstancia(0, 0, 0, 0, 1, 1), materialIds: ids, mesh: malhaEmpacotada(malha.lod1, h1, mats, false) },
        { id: `asset_lod2_${sp.id}`, kind: 'vegetation_asset', visible: false, transform: matrizDaInstancia(0, 0, 0, 0, 1, 1), materialIds: ids, mesh: malhaEmpacotada(malha.lod2, h2, mats, false) },
        { id: `asset_lod0_${sp.id}`, kind: 'vegetation_asset', name: `l1=${h1}|l2=${h2}`, visible: false, transform: matrizDaInstancia(0, 0, 0, 0, 1, 1), materialIds: ids, mesh: malhaEmpacotada(malha.lod0, h0, mats, false) },
      );
    }
    const ids = Object.values(mats);
    for (const q of lista) {
      const sxy = q.copa / malha.diametroCopaM;
      const sz = q.altura / malha.alturaM;
      out.entities.push({
        id: `veg:${q.id}`,
        kind: 'vegetation',
        name: nomeInstancia(sp, q.id),
        visible: true,
        transform: matrizDaInstancia(q.at.x, q.at.y, q.z, q.giro, sxy, sz),
        materialIds: ids,
        mesh: { hash: h0, shared: true },
      });
    }
  }
  out.resumo.especies = porEspecie.size;

  for (const t of trepadeiras) {
    const sp = obterEspecieVegetacao(t.especieId);
    const mats = matsEspecie(sp);
    const ids = Object.values(mats);
    const base = `vine_${sp.id}`;
    const a0 = malhaAglomeradoTrepadeira(0);
    const a1 = malhaAglomeradoTrepadeira(1);
    const a2 = malhaAglomeradoTrepadeira(2);
    const hh0 = hashTag(`${base}_lod0`);
    const hh1 = hashTag(`${base}_lod1`);
    const hh2 = hashTag(`${base}_lod2`);
    if (!ativosFeitos.has(base)) {
      ativosFeitos.add(base);
      out.entities.push(
        { id: `asset_lod1_${base}`, kind: 'vegetation_asset', visible: false, transform: matrizDaInstancia(0, 0, 0, 0, 1, 1), materialIds: ids, mesh: malhaEmpacotada(a1, hh1, mats, false) },
        { id: `asset_lod2_${base}`, kind: 'vegetation_asset', visible: false, transform: matrizDaInstancia(0, 0, 0, 0, 1, 1), materialIds: ids, mesh: malhaEmpacotada(a2, hh2, mats, false) },
        { id: `asset_lod0_${base}`, kind: 'vegetation_asset', name: `l1=${hh1}|l2=${hh2}`, visible: false, transform: matrizDaInstancia(0, 0, 0, 0, 1, 1), materialIds: ids, mesh: malhaEmpacotada(a0, hh0, mats, false) },
      );
    }
    // Um aglomerado a cada três folhas da 3D de trabalho: a cobertura visual é a mesma, com menos instâncias.
    folhasDaTrepadeira(p, t).forEach((f, i) => {
      if (i % 3 !== 0) return;
      const yaw = Math.atan2(f.normal.y, f.normal.x);
      out.entities.push({
        id: `vine:${t.id}:${i}`,
        kind: 'vine',
        name: nomeInstancia(sp, `${t.id}:${i}`),
        visible: true,
        transform: matrizDaInstancia(f.pos[0], f.pos[1], f.pos[2], yaw, f.escala, f.escala),
        materialIds: ids,
        mesh: { hash: hh0, shared: true },
      });
      out.resumo.aglomeradosTrepadeira += 1;
    });
  }
  out.overrides['__hestia_wind'] = { params: paramsDeVento(p) };
  return out;
}

export type { CenaSnapshotVegetacao };
