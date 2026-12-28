import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { conferirEnquadramento } from './capturaEnquadramento.ts';
import { capturarMovel } from './criador/capturaMovel.ts';
import { bancada } from './criador/apoioTeste.ts';

function camera(x: number, y: number): THREE.Camera {
  const c = new THREE.PerspectiveCamera(30, 4 / 3, 0.1, 500);
  c.up.set(0, 0, 1);
  c.position.set(x + 4, y - 4, 2);
  c.lookAt(x, y, 0.4);
  c.updateProjectionMatrix();
  return c;
}

describe('a foto do modelo não sai vazia sem aviso', () => {
  it('móvel sem corpo (criação recusada) e móvel fora do enquadramento dão erro claro', async () => {
    const b = bancada();
    const { familiaId } = await b.chamar<{ familiaId: string }>('criador.criar', { tipo: 'livre', nome: 'Poltrona', largura: 800, altura: 800, profundidade: 800 });
    const com = (): Parameters<typeof conferirEnquadramento>[0] => {
      const p = b.projeto;
      return { ...p, elements: { c1: { id: 'c1', kind: 'component', familyId: familiaId, typeId: null, levelId: 'lv_0', order: 0, x: 40, y: 40, z: 0, rotation: 0 } } } as never;
    };
    expect(() => conferirEnquadramento(com(), camera(40, 40))).toThrow(/não tem nenhum corpo/);
    await expect(capturarMovel(b.projeto, { kind: 'movel', familiaId, width: 64, height: 64 } as never)).rejects.toThrow(/não tem nenhum corpo/);
    await b.chamar('criador.corpo', { id: 'caixa', forma: { tipo: 'caixa', tamanho: [800, 800, 800] }, posicao: [0, 0, 0] });
    expect(() => conferirEnquadramento(com(), camera(40, 40))).not.toThrow();
    expect(() => conferirEnquadramento(com(), camera(0, 0))).toThrow(/não aparece neste enquadramento: ele ocupa x 38/);
  });
});
