import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { computeSection } from '@hestia/engine';
import { ProjectStore, createEmptyProject, makeLevel, makePlanta, makeTrepadeira, makeWall } from '@hestia/model';
import { Vegetacao3d } from '../model3d/vegetacao3d.ts';
import { silhuetasPlantaNoCorte } from '../section/vegetacao.ts';
import { CATALOGO_VEGETACAO, obterEspecieVegetacao } from './catalogo.ts';
import { CORES_DAS_TEXTURAS_VEGETACAO, corDaTextura, corDoSlot, texturaDoSlot } from './coresTexturas.ts';
import { conteudoDeVegetacao } from './cenaVegetacao.ts';
import { criarCenaEstudioEspecie } from './exportaEstudio.ts';
import type { TexturasProvedor3D } from '../model3d/texturas3d.ts';

const raizPublica = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../apps/web/public');
const semOcultos = new Set<string>();

function projetoPiloto(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Vegetação visual'));
  s.exec({ type: 'addPlanta', planta: makePlanta({ id: 'p_ipe', levelId: 'lv_0', especieId: 'ipe_amarelo', at: { x: 1, y: 1 }, altura: 8, copa: 6 }) });
  s.exec({ type: 'addPlanta', planta: makePlanta({ id: 'p_pal', levelId: 'lv_0', especieId: 'palmeira_imperial', at: { x: 5, y: 1 }, altura: 18, copa: 9 }) });
  s.exec({ type: 'addPlanta', planta: makePlanta({ id: 'p_clu', levelId: 'lv_0', especieId: 'clusia', at: { x: 9, y: 1 }, altura: 2, copa: 1.6 }) });
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 5 }, b: { x: 6, y: 5 } }) });
  s.exec({ type: 'addTrepadeira', trepadeira: makeTrepadeira({ id: 't1', levelId: 'lv_0', hostId: 'w1', especieId: 'clusia' }) });
  return s;
}

function malhaDaEspecie(v3: Vegetacao3d, id: string): THREE.InstancedMesh {
  const m = v3.grupo.children.find((c) => c.name === `vegetacao:${id}`);
  expect(m).toBeInstanceOf(THREE.InstancedMesh);
  return m as THREE.InstancedMesh;
}

function materiais(m: THREE.InstancedMesh): THREE.MeshLambertMaterial[] {
  expect(Array.isArray(m.material)).toBe(true);
  return m.material as THREE.MeshLambertMaterial[];
}

describe('vegetação: cores das texturas no editor, prévia, captura, corte e elevação', () => {
  it('todas as texturas de cor do catálogo existem em public/texturas-vegetacao e têm cor de reserva', () => {
    for (const especie of CATALOGO_VEGETACAO) {
      for (const slot of ['casca', 'folha', 'flor', 'capitel'] as const) {
        const uri = texturaDoSlot(especie, slot);
        if (!uri) continue;
        expect(existsSync(resolve(raizPublica, uri)), `${especie.id}/${slot}: ${uri}`).toBe(true);
        expect(CORES_DAS_TEXTURAS_VEGETACAO[uri], `${especie.id}/${slot}: ${uri}`).toMatch(/^#[0-9a-f]{6}$/);
      }
    }
    expect(Object.keys(CORES_DAS_TEXTURAS_VEGETACAO).every((uri) => existsSync(resolve(raizPublica, uri)))).toBe(true);
  });

  it('as três espécies piloto usam a cor média de casca, folha e flor das texturas (nunca branco/cinza padrão)', () => {
    expect(corDoSlot(obterEspecieVegetacao('ipe_amarelo'), 'casca')).toBe('#716555');
    expect(corDoSlot(obterEspecieVegetacao('ipe_amarelo'), 'folha')).toBe('#445d21');
    expect(corDoSlot(obterEspecieVegetacao('ipe_amarelo'), 'flor')).toBe('#d5ab18');
    expect(corDoSlot(obterEspecieVegetacao('palmeira_imperial'), 'casca')).toBe('#b8b5ae');
    expect(corDoSlot(obterEspecieVegetacao('palmeira_imperial'), 'folha')).toBe('#417024');
    expect(corDoSlot(obterEspecieVegetacao('palmeira_imperial'), 'capitel')).toBe('#65ae39');
    expect(corDoSlot(obterEspecieVegetacao('clusia'), 'casca')).toBe('#856f54');
    expect(corDoSlot(obterEspecieVegetacao('clusia'), 'folha')).toBe('#3e6125');
    expect(corDaTextura('texturas-vegetacao/nao_existe.png', '#123456')).toBe('#123456');
  });

  it('a vista 3D de trabalho (editor e captura) tem material colorido, geometria com UV e aplica o mapa quando chega', () => {
    const s = projetoPiloto();
    const v3 = new Vegetacao3d();
    expect(v3.atualizar(s.project, semOcultos, true)).toBe(true);

    const ipe = malhaDaEspecie(v3, 'ipe_amarelo');
    expect(ipe.geometry.getAttribute('uv')).toBeDefined();
    expect(ipe.geometry.getAttribute('uv').count).toBe(ipe.geometry.getAttribute('position').count);
    const matsIpe = materiais(ipe);
    expect(matsIpe[0]!.color.getHexString()).toBe('716555');
    expect(matsIpe[1]!.color.getHexString()).toBe('445d21');
    expect(matsIpe[2]!.color.getHexString()).toBe('d5ab18');

    const pal = materiais(malhaDaEspecie(v3, 'palmeira_imperial'));
    expect(pal[0]!.color.getHexString()).toBe('b8b5ae');
    expect(pal[1]!.color.getHexString()).toBe('417024');
    expect(pal[3]!.color.getHexString()).toBe('65ae39');

    const clu = materiais(malhaDaEspecie(v3, 'clusia'));
    expect(clu[0]!.color.getHexString()).toBe('856f54');
    expect(clu[1]!.color.getHexString()).toBe('3e6125');

    const texturaFolha = new THREE.Texture();
    const provedor: TexturasProvedor3D = {
      versao: 1,
      obter: (id) => (id === 'texturas-vegetacao/folha_ipe.png' ? { cor: texturaFolha } : undefined),
    };
    v3.texturas = provedor;
    expect(v3.atualizar(s.project, semOcultos, true, 1)).toBe(true);
    const folhaIpe = materiais(malhaDaEspecie(v3, 'ipe_amarelo'))[1]!;
    expect(folhaIpe.map).toBe(texturaFolha);
    expect(folhaIpe.color.getHexString()).toBe('ffffff');
    expect(folhaIpe.userData.textura).toBe('texturas-vegetacao/folha_ipe.png');
    expect(folhaIpe.alphaTest).toBeCloseTo(0.42, 6);
    expect(v3.atualizar(s.project, semOcultos, true, 1)).toBe(false);
    // Trepadeira também usa o mapa da folha e a cor da espécie.
    const trep = v3.grupo.children.find((c) => c.name === 'trepadeira:t1') as THREE.InstancedMesh;
    expect(trep).toBeInstanceOf(THREE.InstancedMesh);
    expect((trep.material as THREE.MeshLambertMaterial).color.getHexString()).toBe('3e6125');
  });

  it('a cena do render (prévia e captura) leva texturas locais e cor de reserva não branca nas três espécies', () => {
    const s = projetoPiloto();
    const conteudo = conteudoDeVegetacao(s.project, semOcultos);
    const materiaisCena = conteudo.materials as Array<Record<string, unknown> & { id: string; color: string; textures?: Array<{ slot: string; textureId: string }> }>;
    const materialDe = (id: string) => materiaisCena.find((m) => m.id === id)!;
    expect(materialDe('veg_ipe_amarelo_casca').color).toBe('#716555');
    expect(materialDe('veg_ipe_amarelo_folha').color).toBe('#445d21');
    expect(materialDe('veg_ipe_amarelo_flor').color).toBe('#d5ab18');
    expect(materialDe('veg_palmeira_imperial_casca').color).toBe('#b8b5ae');
    expect(materialDe('veg_palmeira_imperial_folha').color).toBe('#417024');
    expect(materialDe('veg_palmeira_imperial_capitel').color).toBe('#65ae39');
    expect(materialDe('veg_clusia_casca').color).toBe('#856f54');
    expect(materialDe('veg_clusia_folha').color).toBe('#3e6125');

    const texturas = conteudo.textures as Array<{ id: string; uri: string; colorSpace: string }>;
    for (const uri of [
      'texturas-vegetacao/casca_fissurada.jpg',
      'texturas-vegetacao/folha_ipe.png',
      'texturas-vegetacao/flor_ipe_amarelo.png',
      'texturas-vegetacao/casca_palmeira_imperial.jpg',
      'texturas-vegetacao/foliolo_palmeira_imperial.png',
      'texturas-vegetacao/capitel_palmeira.jpg',
      'texturas-vegetacao/casca_jabuticabeira.jpg',
      'texturas-vegetacao/folha_clusia.png',
    ]) {
      const t = texturas.find((x) => x.uri === uri);
      expect(t, uri).toBeDefined();
      expect(t!.colorSpace).toBe('srgb');
    }
    expect(materialDe('veg_ipe_amarelo_folha').textures?.map((t) => t.slot)).toEqual(['color', 'normal', 'roughness']);

    const estudio = criarCenaEstudioEspecie('ipe_amarelo');
    const mIpeFolha = estudio.materials.find((m) => m.id === 'veg_ipe_amarelo_folha')!;
    expect(mIpeFolha.color).toBe('#445d21');
    expect(estudio.textures.some((t) => t.uri === 'texturas-vegetacao/folha_ipe.png')).toBe(true);
  });

  it('a cota do nível e o deslocamento da planta chegam ao 3D e ao corte/elevação, com cor da espécie', () => {
    const s = new ProjectStore(createEmptyProject('Corte'));
    s.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pav. 1', elevation: 3 }) });
    s.exec({ type: 'addPlanta', planta: makePlanta({ id: 'p_ipe', levelId: 'lv_1', especieId: 'ipe_amarelo', at: { x: 2, y: 1 }, altura: 8, copa: 6, cotaBase: 0.5 }) });
    s.exec({ type: 'addPlanta', planta: makePlanta({ id: 'p_pal', levelId: 'lv_1', especieId: 'palmeira_imperial', at: { x: 8, y: 1 }, altura: 18, copa: 9, cotaBase: 0.5 }) });
    s.exec({ type: 'addPlanta', planta: makePlanta({ id: 'p_clu', levelId: 'lv_1', especieId: 'clusia', at: { x: 14, y: 1 }, altura: 2, copa: 1.6, cotaBase: 0.5 }) });
    const v3 = new Vegetacao3d();
    v3.atualizar(s.project, semOcultos, true);
    const m4 = new THREE.Matrix4();
    malhaDaEspecie(v3, 'ipe_amarelo').getMatrixAt(0, m4);
    expect(m4.elements[14]).toBeCloseTo(3.5, 6);

    const secao = computeSection(s.project, { a: { x: 0, y: 1 }, b: { x: 20, y: 1 }, depth: 10 });
    const silhuetas = silhuetasPlantaNoCorte(s.project, secao);
    expect(silhuetas.map((x) => x.especieId).sort()).toEqual(['clusia', 'ipe_amarelo', 'palmeira_imperial']);
    const porEspecie = new Map(silhuetas.map((x) => [x.especieId, x]));
    expect(porEspecie.get('ipe_amarelo')!.cor).toBe('#d9a426');
    expect(porEspecie.get('palmeira_imperial')!.cor).toBe('#4f8536');
    expect(porEspecie.get('clusia')!.cor).toBe('#49823a');
    for (const sil of silhuetas) {
      expect(sil.cor.toLowerCase()).not.toBe('#ffffff');
      expect(sil.base).toBeCloseTo(3.5, 6);
      // o desenho tirado do modelo 3D vem em linhas (contornos e marcas internas), sem anéis preenchidos
      const ys = [...sil.aneis, ...sil.tracos, ...(sil.internas ?? [])].flat().map((q) => q.y);
      expect(Math.min(...ys)).toBeCloseTo(3.5, 6);
      expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(sil.altura, 6);
    }
  });
});
