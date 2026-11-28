/**
 * G-materiais — complemento local de mapas PBR (NormalGL / Roughness / AO) para os materiais CC0 `basica:`
 * e verificação do catálogo enxuto com 10 categorias.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_MATERIALS, TEXTURAS_BASICAS_MAPAS, createEmptyProject } from '@hestia/model';
import type { SceneContent } from '@hestia/plugin-api';
import { idTexturaProcedural, texturaProcedural } from '../../plugins/sceneTexturas.ts';
import { completarMapasDaBiblioteca } from './complementosTextura.ts';

describe('G-materiais — 10 materiais prontos CC0 e mapas locais no snapshot', () => {
  it('os 10 materiais CC0 existem no catálogo padrão com escala em metros e arquivos .webp no disco', () => {
    const ids = [
      'mat_carvalho_claro',
      'mat_nogueira',
      'mat_porcelanato',
      'mat_ceramica_revestimento',
      'mat_concreto_aparente',
      'mat_tecido_linho',
      'mat_pintura_texturizada',
      'mat_marmore_carrara',
      'mat_metal_escovado',
      'mat_piso_vinilico',
    ];
    const pastaWebp = path.resolve(__dirname, '../../../public/texturas-basicas');
    for (const id of ids) {
      const m = DEFAULT_MATERIALS.find((x) => x.id === id);
      expect(m, id).toBeDefined();
      const tex = m!.aparencia?.textura;
      expect(tex?.imagemId.startsWith('basica:'), id).toBe(true);
      expect(tex!.escalaMetros).toBeGreaterThan(0);
      const nome = tex!.imagemId.slice('basica:'.length);
      expect(TEXTURAS_BASICAS_MAPAS[nome], nome).toBeDefined();
      expect(existsSync(path.join(pastaWebp, `${nome}.webp`)), `${nome}.webp`).toBe(true);
      expect(existsSync(path.join(pastaWebp, `${nome}_NormalGL.webp`)), `${nome}_NormalGL.webp`).toBe(true);
      expect(existsSync(path.join(pastaWebp, `${nome}_Roughness.webp`)), `${nome}_Roughness.webp`).toBe(true);
      if (TEXTURAS_BASICAS_MAPAS[nome]?.ao) {
        expect(existsSync(path.join(pastaWebp, `${nome}_AO.webp`)), `${nome}_AO.webp`).toBe(true);
      }
    }
  });

  it('com `locais: true`, materiais basica: ganham normal/roughness(/ao) lineares offline sem alterar `locais: false`', () => {
    const p = createEmptyProject();
    const colorTex = texturaProcedural('basica:Tiles093');
    const base: SceneContent = {
      projectName: 't',
      entities: [],
      materials: [
        {
          id: 'mat_ceramica_revestimento',
          name: 'Cerâmica Acetinada',
          color: '#c7bfb5',
          gloss: 0.62,
          opacity: 1,
          textures: [{ slot: 'color', textureId: colorTex.id }],
          textureMapping: { scaleMeters: 0.9, rotationDeg: 0, offsetMeters: [0, 0], repeat: true },
        },
      ],
      textures: [colorTex],
    };
    expect(completarMapasDaBiblioteca(base, p, { catalogo: null, base: '' })).toBe(base);

    const out = completarMapasDaBiblioteca(base, p, { catalogo: null, base: '', locais: true });
    expect(out.materials[0]?.textures).toEqual([
      { slot: 'color', textureId: idTexturaProcedural('basica:Tiles093') },
      { slot: 'normal', textureId: idTexturaProcedural('basica:Tiles093_NormalGL') },
      { slot: 'roughness', textureId: idTexturaProcedural('basica:Tiles093_Roughness') },
      { slot: 'ao', textureId: idTexturaProcedural('basica:Tiles093_AO') },
    ]);
    const norm = out.textures.find((t) => t.id === idTexturaProcedural('basica:Tiles093_NormalGL'))!;
    expect(norm.colorSpace).toBe('linear');
    expect(norm.normalConvention).toBe('gl');
  });
});
