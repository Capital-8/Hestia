import { createEmptyProject, familiaDaBiblioteca, migrateProject, retirarEspelhoDosQuadros, valoresDaPortaDoQuadro, type Component, type Corpo, type Familia, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { resolverComponente } from './instancia.ts';
import { resolverFamilia } from './resolver.ts';

/*
 * O quadro não tem mais espelho (tampa interna): nada cobre os módulos com a porta aberta, e um projeto salvo com a
 * cópia antiga da família (parâmetros e corpos do espelho) abre igual, com eles ignorados.
 */

const QUADRO = 'fam_quadro_distribuicao_eletrico';
const f = (): Familia => familiaDaBiblioteca(QUADRO)!;
const PECAS = /^(espelho|fiacao\d)/;

function projetoAntigo(): { p: Project; c: Component } {
  const p = createEmptyProject('quadro');
  const fam = structuredClone(f());
  const corpo: Corpo = { ...fam.corpos!.find((x) => x.id === 'fundoCaixa')!, id: 'espelhoRecortes', nome: 'Espelho interno', quando: 'anguloEspelho == 0 && espelhoInterno' };
  fam.parametros.push(
    { id: 'anguloEspelho', nome: 'Ângulo do espelho', tipo: 'numero', escopo: 'instancia', padrao: 0, grupo: 'Espelho' },
    { id: 'espelhoInterno', nome: 'Espelho interno', tipo: 'booleano', escopo: 'instancia', padrao: true, grupo: 'Espelho' },
  );
  fam.corpos = [...fam.corpos!, corpo, { ...corpo, id: 'fiacao1' }, { ...corpo, id: 'espelhoJanelaTopo' }];
  p.componentFamilies = { [fam.id]: fam };
  const c: Component = {
    id: 'qd', kind: 'component', familyId: QUADRO, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1',
    values: { mostrarInterior: true, anguloEspelho: 40, ladoEspelho: 'superior', espelhoInterno: true },
    modulos: [{ id: 'g', tipo: 'GERAL', polos: 3, corrente: 63 }, { id: 'm1', tipo: '1P', polos: 1, corrente: 16 }],
  };
  p.elements.qd = c;
  return { p, c };
}

describe('quadro sem espelho', () => {
  it('a família não tem parâmetro nem corpo de espelho, e com a porta aberta os módulos aparecem', () => {
    expect(f().parametros.filter((x) => /espelho/i.test(x.id))).toEqual([]);
    const abertos: Array<NonNullable<Component['values']>> = [{ mostrarInterior: true }, { anguloPorta: 60 }];
    for (const valores of abertos) {
      const r = resolverFamilia(f(), { tipoId: 'dn20', valores, modulosQuadro: [{ id: 'm1', tipo: '1P', polos: 1, corrente: 16 }] });
      expect(r.erros).toEqual([]);
      const ids = (r.corpos ?? []).map((c) => c.id);
      expect(ids.filter((id) => PECAS.test(id))).toEqual([]);
      expect(ids).toContain('modulo_m1');
    }
  });

  it('projeto antigo abre com os parâmetros e corpos do espelho retirados e os valores ignorados', () => {
    const { p } = projetoAntigo();
    const aberto = migrateProject(JSON.parse(JSON.stringify(p)));
    const fam = aberto.componentFamilies![QUADRO]!;
    expect(fam.parametros.filter((x) => /espelho/i.test(x.id))).toEqual([]);
    expect(fam.corpos!.filter((x) => PECAS.test(x.id))).toEqual([]);
    const c = aberto.elements.qd as Component;
    expect(c.values).toMatchObject({ anguloEspelho: 40, espelhoInterno: true });
    const r = resolverComponente(aberto, c);
    expect(r.erros).toEqual([]);
    expect((r.corpos ?? []).filter((x) => x.id.startsWith('modulo_'))).toHaveLength(2);
    expect(valoresDaPortaDoQuadro(aberto, c).anguloEfetivo).toBe(90);
    expect(retirarEspelhoDosQuadros(aberto)).toBe(aberto);
  });

  it('desempenho: 20 quadros de 54 módulos resolvem em menos de 3 s somados', () => {
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) {
      const r = resolverFamilia(f(), { tipoId: 'dn20', valores: { mostrarInterior: true, modulosDIN: 54, L: 380, A: 460 } });
      expect(r.erros).toEqual([]);
    }
    expect(performance.now() - t0).toBeLessThan(3000);
  });
});
