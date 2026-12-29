/** Gramado ligado ou desligado depois da primeira cena chega ao motor pela mesma publicação. */
import { describe, expect, it } from 'vitest';
import { createEmptyProject, materialDoCatalogoUnico } from '@hestia/model';
import { cameraInicial } from '../camera/orbit.ts';
import { montarCenaDoProjeto } from '../integracao/cenaHost.ts';
import { CanalCena } from './canalCena.ts';

describe('overrides entre cenas publicadas', () => {
  it('manda o override do gramado que aparece e limpa o que some', () => {
    const enviados: Record<string, unknown>[] = [];
    const canal = new CanalCena({ estado: () => 'preview', enviar: (m) => void enviados.push(m), notificar: () => undefined });
    const cena = montarCenaDoProjeto(createEmptyProject(), { camera: cameraInicial(null), revision: 1 });
    canal.definir(cena);
    const p = createEmptyProject();
    p.materials.mat_grama = materialDoCatalogoUnico('mat_grama')!;
    enviados.length = 0;
    canal.definir(montarCenaDoProjeto(p, { camera: cameraInicial(null), revision: 2 }));
    expect(enviados.filter((m) => m.t === 'overrides.set').map((m) => m.materialId).sort()).toEqual(['__hestia_wind', 'mat_grama']);
    enviados.length = 0;
    canal.definir({ ...cena, revision: 3 });
    expect(enviados.filter((m) => m.t === 'overrides.clear').map((m) => m.materialId).sort()).toEqual(['__hestia_wind', 'mat_grama']);
  });
});
