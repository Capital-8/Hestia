import { describe, expect, it } from 'vitest';
import { familiaDaBiblioteca } from './familia/biblioteca/index.ts';
import { dimmerDaLuzDaInstancia, luzDaInstanciaAcesa, normalizarLuzDaInstancia, normalizarLuzesDaInstancia } from './luzInstancia.ts';
import { migrateProject } from './migrate.ts';
import { serializeProject } from './meshArrays.ts';
import { createEmptyProject } from './defaults.ts';
import type { Component, Project } from './types.ts';

/*
 * Ficha W67 — liga/desliga e dimmer POR INSTÂNCIA. Os valores esperados são literais: padrão acesa/1, dimmer 0..1
 * grampeado e NaN/tipo errado voltando ao padrão; o arquivo antigo (sem os campos) abre e salva idêntico.
 */

const FAMILIA = 'fam_luz_spot_embutir';
const BASE = familiaDaBiblioteca(FAMILIA)!;

/** Instância de luminária em repouso na origem, com os campos de luz que o teste pedir. */
const componente = (mudancas: Partial<Component> = {}): Component => ({
  id: 'c1',
  kind: 'component',
  familyId: FAMILIA,
  typeId: null,
  levelId: 'lv_0',
  order: 1,
  x: 1,
  y: 2,
  z: 0,
  rotation: 0,
  mirrored: false,
  mark: 'L1',
  ...mudancas,
});

function projeto(c: Component): Project {
  const p = createEmptyProject('luz-instancia');
  p.componentFamilies = { [FAMILIA]: BASE };
  p.elements[c.id] = c;
  return p;
}

describe('normalização dos campos de luz da instância (padrões, limites e NaN)', () => {
  it('ausente ou válido: lightOn booleano e dimmer 0..1 passam intactos', () => {
    expect(normalizarLuzDaInstancia({})).toEqual({});
    expect(normalizarLuzDaInstancia({ lightOn: false })).toEqual({ lightOn: false });
    expect(normalizarLuzDaInstancia({ lightOn: true })).toEqual({ lightOn: true });
    expect(normalizarLuzDaInstancia({ lightDimmer: 0 })).toEqual({ lightDimmer: 0 });
    expect(normalizarLuzDaInstancia({ lightDimmer: 0.5 })).toEqual({ lightDimmer: 0.5 });
    expect(normalizarLuzDaInstancia({ lightDimmer: 1 })).toEqual({ lightDimmer: 1 });
  });

  it('fora da faixa grampeia em 0 e 1; NaN e tipo errado voltam ao padrão (campo ausente)', () => {
    expect(normalizarLuzDaInstancia({ lightDimmer: 1.5 })).toEqual({ lightDimmer: 1 });
    expect(normalizarLuzDaInstancia({ lightDimmer: -0.2 })).toEqual({ lightDimmer: 0 });
    expect(normalizarLuzDaInstancia({ lightDimmer: Number.NaN })).toEqual({});
    expect(normalizarLuzDaInstancia({ lightDimmer: Number.POSITIVE_INFINITY })).toEqual({});
    expect(normalizarLuzDaInstancia({ lightOn: 'sim' as unknown as boolean })).toEqual({});
  });

  it('leitura efetiva: ausente = acesa e dimmer 1; NaN/fora da faixa não escapam', () => {
    expect(luzDaInstanciaAcesa({})).toBe(true);
    expect(luzDaInstanciaAcesa({ lightOn: true })).toBe(true);
    expect(luzDaInstanciaAcesa({ lightOn: false })).toBe(false);
    expect(dimmerDaLuzDaInstancia({})).toBe(1);
    expect(dimmerDaLuzDaInstancia({ lightDimmer: 0.35 })).toBe(0.35);
    expect(dimmerDaLuzDaInstancia({ lightDimmer: 2 })).toBe(1);
    expect(dimmerDaLuzDaInstancia({ lightDimmer: -1 })).toBe(0);
    expect(dimmerDaLuzDaInstancia({ lightDimmer: Number.NaN })).toBe(1);
  });

  it('projeto sem os campos devolve a MESMA referência (nada é reescrito)', () => {
    const p = projeto(componente());
    expect(normalizarLuzesDaInstancia(p)).toBe(p);
  });

  it('projeto com valor malformado é limpo e o válido fica', () => {
    const p = projeto(componente({ lightOn: true, lightDimmer: 1.5 }));
    const limite = normalizarLuzesDaInstancia(p);
    expect(limite.elements['c1']).toMatchObject({ lightOn: true, lightDimmer: 1 });
    const invalido = projeto(componente({ lightOn: 'sim' as unknown as boolean, lightDimmer: Number.NaN }));
    expect(normalizarLuzesDaInstancia(invalido).elements['c1']).not.toHaveProperty('lightOn');
    expect(normalizarLuzesDaInstancia(invalido).elements['c1']).not.toHaveProperty('lightDimmer');
  });
});

describe('serialização e reabertura (round-trip)', () => {
  it('salvar e abrir preserva lightOn:false e lightDimmer:0,4 na instância', () => {
    const p = projeto(componente({ lightOn: false, lightDimmer: 0.4 }));
    const texto = serializeProject(p);
    expect(texto).toContain('"lightOn":false');
    expect(texto).toContain('"lightDimmer":0.4');
    const aberto = migrateProject(JSON.parse(texto));
    expect(aberto.elements['c1']).toMatchObject({ lightOn: false, lightDimmer: 0.4 });
    expect(serializeProject(aberto)).toBe(texto);
  });

  it('projeto antigo (sem os campos) abre e salva idêntico, sem semear lightOn/lightDimmer', () => {
    const p = projeto(componente());
    const texto = serializeProject(p);
    expect(texto).not.toContain('lightOn');
    expect(texto).not.toContain('lightDimmer');
    const aberto = migrateProject(JSON.parse(texto));
    expect(aberto.elements['c1']).not.toHaveProperty('lightOn');
    expect(aberto.elements['c1']).not.toHaveProperty('lightDimmer');
    expect(serializeProject(aberto)).toBe(texto);
  });

  it('arquivo com valor malformado abre no padrão (campos descartados)', () => {
    const bruto = JSON.parse(serializeProject(projeto(componente()))) as Record<string, unknown>;
    const elements = bruto['elements'] as Record<string, Record<string, unknown>>;
    elements['c1']!['lightOn'] = 'sim';
    elements['c1']!['lightDimmer'] = Number.NaN;
    const aberto = migrateProject(bruto);
    expect(aberto.elements['c1']).not.toHaveProperty('lightOn');
    expect(aberto.elements['c1']).not.toHaveProperty('lightDimmer');
  });
});
