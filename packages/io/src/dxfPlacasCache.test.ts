import { beforeEach, describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  facePlaca,
  facePlacaCacheStats,
  familiaDaBiblioteca,
  limparCacheFacePlaca,
  type Component,
  type Project,
} from '@hestia/model';
import { dxfPlacaEntities } from './dxfPlacas.ts';

function cena(): Project {
  const p = createEmptyProject('placas');
  const f = structuredClone(familiaDaBiblioteca('fam_inc_placa_saida')!);
  p.componentFamilies = { [f.id]: f };
  const c: Component = {
    id: 'p1', kind: 'component', familyId: f.id, typeId: 'p300', levelId: 'lv_0',
    order: 1, x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'P1', values: { conteudo: 'saida_direita' },
  };
  p.elements[c.id] = c;
  return p;
}

describe('DXF das placas reaproveita a face em cache', () => {
  beforeEach(() => limparCacheFacePlaca());

  it('gera as entidades uma vez por combinação e reusa a mesma face na exportação seguinte', () => {
    const p = cena();
    const a = dxfPlacaEntities(p, 'lv_0', { escala: 100 });
    expect(a.length).toBeGreaterThan(0);
    expect(facePlacaCacheStats().calculos).toBe(1);
    const b = dxfPlacaEntities(p, 'lv_0', { escala: 100 });
    expect(b.length).toBe(a.length);
    expect(facePlacaCacheStats().calculos).toBe(1);
    // A face da planta/PDF/DXF (mesmos parâmetros, com prioridade ao texto) é a mesma entrada: não calcula de novo.
    facePlaca({ conteudo: 'saida_direita', modo: 'figura', lang: 'pt', largura: 300, altura: 150, tecnologia: 'fotoluminescente', prioridadeTexto: true });
    expect(facePlacaCacheStats().calculos).toBe(1);
    expect(facePlacaCacheStats().hits).toBeGreaterThan(0);
    // A face de placa real (3D e corte) é outra entrada, calculada uma vez.
    facePlaca({ conteudo: 'saida_direita', modo: 'figura', lang: 'pt', largura: 300, altura: 150, tecnologia: 'fotoluminescente' });
    expect(facePlacaCacheStats().calculos).toBe(2);
  });
});
