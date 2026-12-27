import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { vaosDaTrepadeira } from '@hestia/engine';
import { ProjectStore, createEmptyProject, makeTrepadeira, makeWall, type Trepadeira } from '@hestia/model';
import { pickVegetacao3d } from '../model3d/pickVegetacao3d.ts';
import { Vegetacao3d } from '../model3d/vegetacao3d.ts';
import { obterEspecieVegetacao } from './catalogo.ts';
import { conteudoDeVegetacao } from './cenaVegetacao.ts';
import type { MalhaDeCena } from './malhaDeCena.ts';
import { trepadaComEspecie } from './trepadeiraFolha.ts';

/**
 * A cobertura é medida nos triângulos que vão para a tela e para o render, com o alfa da própria textura da espécie,
 * vista de frente: não usa a conta que gerou as folhas.
 */

const publico = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../apps/web/public');

interface Imagem {
  w: number;
  h: number;
  alfa: Uint8Array;
}
const IMAGENS = new Map<string, Imagem>();

/** PNG RGBA de 8 bits sem entrelaçamento (o formato das texturas de folha): devolve só o canal alfa. */
function alfaDe(uri: string): Imagem {
  let img = IMAGENS.get(uri);
  if (img) return img;
  const b = readFileSync(resolve(publico, uri));
  const w = b.readUInt32BE(16);
  const h = b.readUInt32BE(20);
  expect([b[24], b[25], b[28]]).toEqual([8, 6, 0]);
  const idat: Buffer[] = [];
  for (let i = 8; i < b.length; i += 12 + b.readUInt32BE(i)) if (b.toString('ascii', i + 4, i + 8) === 'IDAT') idat.push(b.subarray(i + 8, i + 8 + b.readUInt32BE(i)));
  const cru = inflateSync(Buffer.concat(idat));
  const linha = w * 4;
  const px = new Uint8Array(linha * h);
  for (let y = 0; y < h; y++) {
    const filtro = cru[y * (linha + 1)]!;
    for (let x = 0; x < linha; x++) {
      const a = x >= 4 ? px[y * linha + x - 4]! : 0;
      const c = y > 0 ? px[(y - 1) * linha + x]! : 0;
      const d = x >= 4 && y > 0 ? px[(y - 1) * linha + x - 4]! : 0;
      const pa = Math.abs(c - d);
      const pc = Math.abs(a - d);
      const pd = Math.abs(a + c - 2 * d);
      const previsto = [0, a, c, (a + c) >> 1, pa <= pc && pa <= pd ? a : pc <= pd ? c : d][filtro]!;
      px[y * linha + x] = (cru[y * (linha + 1) + 1 + x]! + previsto) & 255;
    }
  }
  const alfa = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) alfa[i] = px[i * 4 + 3]!;
  img = { w, h, alfa };
  IMAGENS.set(uri, img);
  return img;
}

const L = 6;
const H = 3;
const CELULA = 0.012;

function projeto(over: Partial<Trepadeira> = {}, comVaos = false): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Cobertura'));
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: L, y: 0 }, height: H }) });
  if (comVaos) {
    s.exec({ type: 'addOpening', opening: { id: 'j', kind: 'window', typeId: 'ot_j120', hostId: 'w1', offset: 1.6, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } });
    s.exec({ type: 'addOpening', opening: { id: 'p', kind: 'door', typeId: 'ot_p80', hostId: 'w1', offset: 4.2, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } });
  }
  s.exec({ type: 'addTrepadeira', trepadeira: makeTrepadeira({ id: 't1', levelId: 'lv_0', hostId: 'w1', especieId: 'clusia', altura: H, semente: 4, ...over }) });
  return s;
}

/** Triângulo projetado: (x, z, u, v) por vértice. */
type Tri = [number, number, number, number][];

/** Centros das células tampadas pelo recorte, numa grade um pouco maior que a parede. */
function opacos(tris: Tri[], s: ProjectStore): Array<[number, number]> {
  const t = s.project.elements.t1 as Trepadeira;
  const sp = obterEspecieVegetacao(t.especieId);
  const img = alfaDe(sp.texturaFolha);
  const m = Math.round(0.6 / CELULA);
  const nx = Math.round(L / CELULA);
  const nz = Math.round(H / CELULA);
  const g = new Uint8Array((nx + 2 * m) * nz);
  for (const [a, b, c] of tris as [Tri[number], Tri[number], Tri[number]][]) {
    const det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (Math.abs(det) < 1e-12) continue;
    for (let j = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]) / CELULA)); j <= Math.min(nz - 1, Math.floor(Math.max(a[1], b[1], c[1]) / CELULA)); j++) {
      for (let i = Math.max(-m, Math.floor(Math.min(a[0], b[0], c[0]) / CELULA)); i <= Math.min(nx + m - 1, Math.floor(Math.max(a[0], b[0], c[0]) / CELULA)); i++) {
        const px = (i + 0.5) * CELULA - a[0];
        const pz = (j + 0.5) * CELULA - a[1];
        const l1 = (px * (c[1] - a[1]) - (c[0] - a[0]) * pz) / det;
        const l2 = ((b[0] - a[0]) * pz - px * (b[1] - a[1])) / det;
        if (l1 < 0 || l2 < 0 || l1 + l2 > 1) continue;
        const u = a[2] + l1 * (b[2] - a[2]) + l2 * (c[2] - a[2]);
        const v = a[3] + l1 * (b[3] - a[3]) + l2 * (c[3] - a[3]);
        const tx = Math.min(img.w - 1, Math.max(0, Math.floor(u * img.w)));
        const ty = Math.min(img.h - 1, Math.max(0, Math.floor(v * img.h)));
        if (img.alfa[ty * img.w + tx]! >= sp.alphaCutoff * 255) g[j * (nx + 2 * m) + i + m] = 1;
      }
    }
  }
  const out: Array<[number, number]> = [];
  for (let k = 0; k < g.length; k++) if (g[k]) out.push([((k % (nx + 2 * m)) - m + 0.5) * CELULA, (Math.floor(k / (nx + 2 * m)) + 0.5) * CELULA]);
  return out;
}

function cobertura(tris: Tri[], s: ProjectStore): number {
  const t = s.project.elements.t1 as Trepadeira;
  const nx = Math.round(L / CELULA);
  const nz = Math.round(H / CELULA);
  const g = new Uint8Array(nx * nz);
  for (const [x, z] of opacos(tris, s)) if (x > 0 && x < L) g[Math.floor(z / CELULA) * nx + Math.floor(x / CELULA)] = 1;
  const vaos = vaosDaTrepadeira(s.project, 'w1');
  const f = t.folgaAberturas;
  let uteis = 0;
  let cobertas = 0;
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const x = (i + 0.5) * CELULA;
      const z = (j + 0.5) * CELULA;
      if (vaos.some((v) => x > v.u0 - f && x < v.u1 + f && z > v.z0 - f && z < v.z1 + f)) continue;
      uteis += 1;
      cobertas += g[j * nx + i]!;
    }
  }
  return cobertas / uteis;
}

/** Cartões de folha da vista 3D (sem os ramos). */
function trisDa3d(s: ProjectStore): Tri[] {
  const v3 = new Vegetacao3d();
  v3.atualizar(s.project, new Set(), true);
  const tris: Tri[] = [];
  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();
  for (const o of v3.grupo.children as THREE.InstancedMesh[]) {
    if (o.name.endsWith(':ramos')) continue;
    const pos = o.geometry.getAttribute('position');
    const uv = o.geometry.getAttribute('uv');
    const idx = o.geometry.index!;
    for (let n = 0; n < o.count; n++) {
      o.getMatrixAt(n, m);
      for (let i = 0; i < idx.count; i += 3) {
        tris.push([0, 1, 2].map((k) => {
          const j = idx.getX(i + k);
          p.fromBufferAttribute(pos as THREE.BufferAttribute, j).applyMatrix4(m);
          return [p.x, p.z, uv.getX(j), uv.getY(j)];
        }) as Tri);
      }
    }
  }
  return tris;
}

interface Entidade {
  id: string;
  kind: string;
  name?: string;
  transform: number[];
  mesh: MalhaDeCena;
}

/** Cartões de folha do render, no nível de detalhe pedido: os ativos `lodN` de cada trecho, na posição da entidade. */
function trisDoRender(s: ProjectStore, lod: 0 | 1 | 2 = 0): Tri[] {
  const todas = conteudoDeVegetacao(s.project).entities as unknown as Entidade[];
  const tris: Tri[] = [];
  for (const e of todas.filter((x) => x.kind === 'vine')) {
    const chave = `vine_t1_${e.id.split(':')[2]}`;
    const m = todas.find((x) => x.id === `asset_lod${lod}_${chave}`)!.mesh;
    for (const g of m.groups) {
      if (!g.materialId!.endsWith('_folha')) continue;
      for (let i = g.start; i < g.start + g.count; i += 3) {
        tris.push([0, 1, 2].map((k) => {
          const j = m.indices[i + k]!;
          return [m.positions[j * 3]! + e.transform[12]!, m.positions[j * 3 + 2]! + e.transform[14]!, m.uvs[j * 2]!, m.uvs[j * 2 + 1]!];
        }) as Tri);
      }
    }
  }
  return tris;
}

const PEDIDAS = [0.3, 0.5, 0.8, 1];

describe('trepadeira: cobertura medida pelo recorte, vista de frente', () => {
  it.each([false, true])('clúsia na 3D e no render fica a até 10 pontos do pedido (vãos: %s)', (comVaos) => {
    const linhas: string[] = [];
    for (const c of PEDIDAS) {
      const s = projeto({ cobertura: c }, comVaos);
      const a = cobertura(trisDa3d(s), s);
      const b = cobertura(trisDoRender(s), s);
      linhas.push(`pedida ${c * 100}%: 3D ${(a * 100).toFixed(1)}% render ${(b * 100).toFixed(1)}%`);
      expect(Math.abs(a - c)).toBeLessThanOrEqual(0.1);
      expect(Math.abs(b - c)).toBeLessThanOrEqual(0.1);
    }
    console.log(`${comVaos ? 'com porta e janela' : 'parede lisa'}: ${linhas.join(' | ')}`);
  });

  it.each(['lambari', 'oiti', 'buxinho', 'samambaia', 'espada_de_sao_jorge', 'ipe_amarelo', 'jabuticabeira'])('a espécie %s também cumpre 50%% e 80%%', (especieId) => {
    for (const c of [0.5, 0.8]) {
      const s = projeto({ cobertura: c, especieId });
      const a = cobertura(trisDa3d(s), s);
      console.log(`${especieId} pedida ${c * 100}%: ${(a * 100).toFixed(1)}%`);
      expect(Math.abs(a - c)).toBeLessThanOrEqual(0.1);
    }
  });

  it('as laterais são irregulares, não passam da parede nem entram no vão', () => {
    const s = projeto({ cobertura: 0.8 }, true);
    const vaos = vaosDaTrepadeira(s.project, 'w1');
    const opaco = opacos(trisDa3d(s), s);
    for (const [x, z] of opaco) {
      expect(x).toBeGreaterThan(-0.015);
      expect(x).toBeLessThan(L + 0.015);
      expect(vaos.some((v) => x > v.u0 + 0.015 && x < v.u1 - 0.015 && z > v.z0 + 0.015 && z < v.z1 - 0.015)).toBe(false);
    }
    // Onde a folhagem começa e termina, faixa a faixa de 12 cm de altura: não é uma reta.
    for (const lado of [0, 1]) {
      const bordas: number[] = [];
      for (let z0 = 0.2; z0 < 2.4; z0 += 0.12) {
        const xs = opaco.filter(([, z]) => z >= z0 && z < z0 + 0.12).map(([x]) => (lado === 0 ? x : L - x));
        bordas.push(Math.min(...xs));
      }
      const media = bordas.reduce((a, b) => a + b, 0) / bordas.length;
      const desvio = Math.sqrt(bordas.reduce((a, b) => a + (b - media) ** 2, 0) / bordas.length);
      console.log(`borda ${lado}: recuo médio ${(media * 100).toFixed(1)} cm, desvio ${(desvio * 100).toFixed(1)} cm`);
      expect(desvio).toBeGreaterThan(0.025);
    }
  });

  it('os níveis distantes mantêm a área coberta', () => {
    const s = projeto({ cobertura: 0.8 }, true);
    const perto = cobertura(trisDoRender(s, 0), s);
    for (const lod of [1, 2] as const) expect(Math.abs(cobertura(trisDoRender(s, lod), s) - perto)).toBeLessThanOrEqual(0.1);
  });
});

describe('trepadeira: cena, vento e seleção', () => {
  it('um ativo por trecho e nível, entidade só com a referência; vento nas folhas e não nos ramos', () => {
    const s = projeto({}, true);
    const c = conteudoDeVegetacao(s.project);
    const todas = c.entities as unknown as Array<Entidade & { materialIds: string[] }>;
    const trechos = todas.filter((e) => e.kind === 'vine');
    expect(trechos.length).toBeGreaterThanOrEqual(1);
    expect(trechos.length).toBeLessThanOrEqual(3);
    expect(todas.filter((e) => e.kind === 'vegetation_asset')).toHaveLength(trechos.length * 3);
    expect(c.resumo.folhasTrepadeira).toBe(trepadaComEspecie(s.project, s.project.elements.t1 as Trepadeira).trepada.folhas.length);
    for (const e of trechos) {
      expect(e.mesh).toMatchObject({ shared: true, positions: [], indices: [] });
      expect(e.materialIds).toEqual(expect.arrayContaining(['veg_clusia_folha', 'veg_clusia_casca']));
    }
    for (const a of todas.filter((e) => e.kind === 'vegetation_asset')) {
      for (const g of a.mesh.groups) {
        const pesos = a.mesh.indices.slice(g.start, g.start + g.count).map((j) => a.mesh.windWeights[j * 4 + 2]!);
        if (g.materialId === 'veg_clusia_folha') expect(Math.min(...pesos)).toBeGreaterThan(0);
        else expect(Math.max(...pesos)).toBe(0);
      }
    }
    // Editar outro elemento reaproveita a malha pronta (mesmo hash, sem refazer).
    s.exec({ type: 'addWall', wall: makeWall({ id: 'w2', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 9 }, b: { x: 3, y: 9 } }) });
    const depois = conteudoDeVegetacao(s.project).entities as unknown as Entidade[];
    const ativo = (l: Entidade[]) => l.find((e) => e.id === 'asset_lod0_vine_t1_0')!.mesh;
    expect(ativo(depois)).toBe(ativo(todas));
  });

  it('normais das folhas saem para fora da parede e para cima, com variação', () => {
    const s = projeto({});
    const t = s.project.elements.t1 as Trepadeira;
    const { folhas } = trepadaComEspecie(s.project, t).trepada;
    const normais = folhas.map((f) => new THREE.Vector3(...f.eixoX).cross(new THREE.Vector3(...f.eixoY)).normalize());
    for (const n of normais) {
      expect(n.y).toBeGreaterThan(0.4);
      expect(n.z).toBeGreaterThanOrEqual(-1e-9);
    }
    expect(Math.max(...normais.map((n) => n.z)) - Math.min(...normais.map((n) => n.z))).toBeGreaterThan(0.2);
  });

  it('o clique pega a trepadeira pelas folhas e pelos ramos', () => {
    const s = projeto({ cobertura: 0.8 });
    const v3 = new Vegetacao3d();
    v3.atualizar(s.project, new Set(), true);
    const ramos = v3.grupo.children.find((c) => c.name === 'trepadeira:t1:ramos') as THREE.InstancedMesh;
    expect(ramos.userData.instanciaIds).toEqual(['t1']);
    const folhas = v3.grupo.children.filter((c) => !c.name.endsWith(':ramos')) as THREE.InstancedMesh[];
    for (const m of folhas) expect(new Set(m.userData.instanciaIds as string[])).toEqual(new Set(['t1']));
    const { ramos: trechos, folhas: lista } = trepadaComEspecie(s.project, s.project.elements.t1 as Trepadeira).trepada;
    const raio = (x: number, z: number) => new THREE.Ray(new THREE.Vector3(x, 3, z), new THREE.Vector3(0, -1, 0));
    const tronco = trechos.reduce((a, b) => (b.ra > a.ra ? b : a));
    const sozinho = new THREE.Group();
    sozinho.add(ramos);
    sozinho.updateMatrixWorld(true);
    expect(pickVegetacao3d(sozinho, raio((tronco.a[0] + tronco.b[0]) / 2, (tronco.a[2] + tronco.b[2]) / 2))?.id).toBe('t1');
    const alvo = new THREE.Group();
    alvo.add(...folhas);
    alvo.updateMatrixWorld(true);
    expect(lista.slice(0, 40).filter((f) => pickVegetacao3d(alvo, raio(f.pos[0], f.pos[2]))?.id === 't1').length).toBeGreaterThan(30);
  });
});
