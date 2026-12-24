import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Materiais3D } from './materiais3d.ts';

describe('Materiais3D texturas progressivas', () => {
  it('mantém criação síncrona por padrão e carrega texturas em etapas no modo progressivo', () => {
    const syncMats = new Materiais3D();
    expect(syncMats.texturasProgressivas).toBe(false);
    const mSync = syncMats.face({ id: 'comp_carvalho', name: 'Carvalho', color: '#a57c52', hatch: 'none', cost: 0, unit: 'm2', category: 'wood', gloss: 0.2, opacity: 1 }, 'component') as THREE.MeshStandardMaterial;
    expect(mSync.map).not.toBeNull();
    expect(syncMats.temTexturasPendentes).toBe(false);
    syncMats.dispose();

    const progMats = new Materiais3D();
    progMats.texturasProgressivas = true;
    const mProg = progMats.face({ id: 'comp_carvalho', name: 'Carvalho', color: '#a57c52', hatch: 'none', cost: 0, unit: 'm2', category: 'wood', gloss: 0.2, opacity: 1 }, 'component') as THREE.MeshStandardMaterial;
    // No primeiro quadro: cor base preservada (nunca tela preta) e textura na fila.
    expect(mProg.map).toBeNull();
    expect(mProg.color.getHexString()).toBe('a57c52');
    expect(progMats.temTexturasPendentes).toBe(true);

    const restam = progMats.avancarTexturas(1);
    expect(restam).toBe(false);
    expect(mProg.map).not.toBeNull();
    expect(mProg.color.getHexString()).toBe('ffffff');
    progMats.dispose();
  });

  it('estaciona imagens ainda carregando em aguardandoDownload (sem busy loop) e acorda ao concluir', () => {
    let pronta = false;
    const texFake = new THREE.Texture();
    const progMats = new Materiais3D();
    progMats.texturasProgressivas = true;
    progMats.texturas = {
      versao: 1,
      obter: () => (pronta ? { cor: texFake } : undefined),
    };
    const mat = progMats.face(
      { id: 'mat_tijolo', name: 'Tijolo', color: '#b45a3c', hatch: 'none', cost: 0, unit: 'm2', category: 'masonry', gloss: 0.1, opacity: 1, aparencia: { textura: { imagemId: 'basica:tijolo', escalaMetros: 1, rotacao: 0, deslocamento: [0, 0], repetir: true } } },
      'wall',
    ) as THREE.MeshStandardMaterial;
    expect(mat.color.getHexString()).toBe('b45a3c');
    expect(progMats.avancarTexturas(2)).toBe(false);
    expect(progMats.temTexturasPendentes).toBe(false);

    pronta = true;
    expect(progMats.acordarTexturas()).toBe(true);
    expect(progMats.avancarTexturas(2)).toBe(false);
    expect(mat.onBeforeCompile).toBeTypeOf('function');
    texFake.dispose();
    progMats.dispose();
  });
});
