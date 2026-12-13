import { describe, expect, it } from 'vitest';
import {
  CATALOGO_PADRAO,
  exportarCatalogo,
  fitaPorId,
  importarCatalogo,
  validarCatalogo,
  type Catalogo,
} from './catalogo.ts';

describe('fita do catálogo: material e cor opcionais (0.2.9)', () => {
  it('o catálogo padrão traz material e cor e continua válido', () => {
    expect(fitaPorId(CATALOGO_PADRAO, 'fita_pvc_1')).toMatchObject({
      material: 'PVC',
      espessura: 1,
      cor: '#e2d7c2',
    });
    expect(validarCatalogo(CATALOGO_PADRAO)).toEqual([]);
  });

  it('exportar e importar preservam material e cor da fita', () => {
    const arquivo = JSON.parse(JSON.stringify(exportarCatalogo(CATALOGO_PADRAO))) as {
      catalogo: { fitas: Array<Record<string, unknown>> };
    };
    arquivo.catalogo.fitas[0]!.material = 'ABS';
    arquivo.catalogo.fitas[0]!.cor = '#123456';
    const r = importarCatalogo(arquivo);
    expect(r.ignorados).toEqual([]);
    expect(r.catalogo.fitas[0]).toMatchObject({ material: 'ABS', cor: '#123456' });
  });

  it('material que não é texto é recusado na validação e ignorado na importação', () => {
    const comMaterialRuim = {
      ...CATALOGO_PADRAO,
      fitas: [{ ...CATALOGO_PADRAO.fitas[0]!, material: 42 }],
    } as unknown as Catalogo;
    expect(validarCatalogo(comMaterialRuim).map((p) => p.codigo)).toContain('valor');

    const arquivo = JSON.parse(JSON.stringify(exportarCatalogo(CATALOGO_PADRAO))) as {
      catalogo: { fitas: Array<Record<string, unknown>> };
    };
    arquivo.catalogo.fitas[0]!.material = 42;
    const r = importarCatalogo(arquivo);
    expect(r.ignorados.map((i) => i.tipo)).toEqual(['fita']);
  });
});
