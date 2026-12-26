import { describe, expect, it } from 'vitest';
import type { ImportReport } from '@hestia/io';
import { resumoImportacao } from './ifcImport.ts';
import type { Lang } from './i18n.ts';

const relatorio = (geometry: Record<string, number>): ImportReport => ({
  schema: 'IFC4',
  broken: 0,
  levels: 1,
  imported: { objetos: 1 },
  skipped: {},
  approximate: {},
  geometry,
  generic: { IFCBUILDINGELEMENTPROXY: 1 },
  warnings: [],
});

describe('resumo da importação mostra o motivo da geometria não suportada', () => {
  it('inclui o motivo e a contagem nos avisos, em pt e en', () => {
    const r = resumoImportacao(relatorio({ IFCREVOLVEDAREASOLID: 2 }));
    expect(r.avisos).toEqual(['Geometria não suportada: IFCREVOLVEDAREASOLID: 2']);
    const en = resumoImportacao(relatorio({ IFCREVOLVEDAREASOLID: 2 }), 'en');
    expect(en.avisos).toEqual(['Unsupported geometry: IFCREVOLVEDAREASOLID: 2']);
  });

  it('os sete idiomas têm o rótulo de geometria não suportada', () => {
    const langs: Lang[] = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'];
    for (const lang of langs) {
      const r = resumoImportacao(relatorio({ IFCSWEPTDISKSOLID: 1 }), lang);
      expect(r.avisos[0]).toContain('IFCSWEPTDISKSOLID: 1');
      expect(r.avisos[0]).not.toContain('edc_ifc_geometry');
      expect(r.avisos[0]!.length).toBeGreaterThan('IFCSWEPTDISKSOLID: 1'.length + 2);
    }
  });
});
