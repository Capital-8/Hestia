import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  familiaDaBiblioteca,
  ID_QUADRO_ELETRICO,
  migrateProject,
  type BarramentoQuadro,
  type Component,
  type Project,
  type TrilhoQuadro,
} from '@hestia/model';
import { exportIfc } from './ifcExport.ts';
import type { IfcGeometry } from './ifcTypes.ts';
import { importIfc } from '../ifcImport/index.ts';

/*
 * Persistência IFC dos trilhos distribuídos e da lista de barramentos (ficha elet-quadro-trilhos2): JSON no conjunto
 * do componente só quando existem dados do quadro, com tipo, lado, terminais, cor, trilhos e ligações bus_.
 */

const TS = '2026-01-01T00:00:00';
const EMPTY: IfcGeometry = { walls: [], openings: [], floors: [], slabs: [], roofs: [], stairs: [] };

const TRILHOS: TrilhoQuadro[] = [
  { id: 't1', z: 280, recuoEsquerdo: 57, recuoDireito: 57, comprimentoModulos: 12, tipo: 'din35', rotulo: '' },
  { id: 't2', z: 130, recuoEsquerdo: 57, recuoDireito: 57, comprimentoModulos: 12, tipo: 'din35', rotulo: '' },
];
const BARRAS: BarramentoQuadro[] = [
  { id: 'b1', funcao: 'neutro', terminais: 8, montagem: 'fundo', lado: 'base', xMm: 60, zMm: 27, distanciaMm: 20, rotacao: 0, rotulo: '' },
  { id: 'b2', funcao: 'terra', terminais: 8, montagem: 'fundo', lado: 'direita', zMm: 180, distanciaMm: 12, rotacao: 0, rotulo: '' },
  { id: 'b3', funcao: 'outro', terminais: 4, montagem: 'fundo', lado: 'livre', xMm: 200, zMm: 200, rotacao: 0, rotulo: 'Auxiliar', corMaterial: 'comp_terminal_fase_azul' },
  { id: 'b4', funcao: 'ponte', terminais: 4, montagem: 'fundo', lado: 'topo', xMm: 165, zMm: 341, distanciaMm: 12, rotacao: 0, rotulo: '' },
];
const LIGACOES = [{ id: 'l1', origem: 'bus_b1_t1', destino: 'borne_neutro_m1', tipo: 'neutro' as const, secaoMm2: 1.5 }];

/** `medidas`: L e A escolhidos à mão; sem eles valem os da tabela do tamanho. */
function projeto(comBarras = true, medidas: { L?: number; A?: number } = { L: 330, A: 360 }): Project {
  const p = createEmptyProject('quadro-trilhos-2');
  const familia = structuredClone(familiaDaBiblioteca(ID_QUADRO_ELETRICO)!);
  p.componentFamilies = { [familia.id]: familia };
  const c: Component = {
    id: 'qd', kind: 'component', familyId: ID_QUADRO_ELETRICO, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'QD1',
    values: { modulosDIN: 24, mostrarInterior: true, anguloPorta: 45, anguloEspelho: 40, ...medidas },
    ...(comBarras ? { trilhosQuadro: TRILHOS, barramentosQuadro: BARRAS, ligacoesQuadro: LIGACOES } : {}),
  };
  p.elements.qd = c;
  p.quadrosEletricos = { qd: { id: 'qd', nome: 'QD 1' } };
  return p;
}

describe('IFC do quadro: trilhos distribuídos e barramentos da lista', () => {
  it('exporta a lista de barramentos e trilhos só quando o quadro tem esses dados', () => {
    const com = exportIfc(projeto(true), EMPTY, { timestamp: TS });
    expect(com).toContain("IFCPROPERTYSINGLEVALUE('TrilhosQuadroJSON',");
    expect(com).toContain("IFCPROPERTYSINGLEVALUE('BarramentosQuadroJSON',");
    expect(com).toContain('"funcao":"ponte"');
    expect(com).toContain('"corMaterial":"comp_terminal_fase_azul"');
    expect(com).toContain('"z":280');
    const sem = exportIfc(projeto(false), EMPTY, { timestamp: TS });
    expect(sem).not.toContain('BarramentosQuadroJSON');
    expect(sem).not.toContain('TrilhosQuadroJSON');
  });

  it('ida e volta preserva trilhos, barramentos da lista e ligações bus_', () => {
    const text = exportIfc(projeto(true), EMPTY, { timestamp: TS });
    const { project } = importIfc(text);
    const c = project.elements.qd as Component;
    expect(c.trilhosQuadro).toEqual(TRILHOS);
    expect(c.barramentosQuadro).toEqual(BARRAS);
    expect(c.ligacoesQuadro).toEqual(LIGACOES);
    expect(c.values).toMatchObject({ L: 330, A: 360 });
  });

  /*
   * Sem L nem A o quadro segue a tabela do tamanho; trilhos e barramentos acompanham a caixa nova. Vale igual ao abrir o arquivo próprio: o IFC não muda nada por conta dele.
   */
  it('quadro antigo sem medidas: o IFC lê os mesmos trilhos que a abertura do projeto', () => {
    const antigo = projeto(true, {});
    const aberto = migrateProject(JSON.parse(JSON.stringify(antigo))).elements.qd as Component;
    const lido = importIfc(exportIfc(antigo, EMPTY, { timestamp: TS })).project.elements.qd as Component;
    expect(aberto.trilhosQuadro!.map((t) => [t.z, t.recuoEsquerdo])).toEqual([[293, 65], [143, 65]]);
    expect(lido.trilhosQuadro).toEqual(aberto.trilhosQuadro);
    expect(lido.barramentosQuadro).toEqual(aberto.barramentosQuadro);
  });

  it('quadro sem medidas com trilhos movidos à mão: são recentralizados uma vez só', () => {
    const movido = projeto(true, {});
    const c = movido.elements.qd as Component;
    c.trilhosQuadro = TRILHOS.map((t, i) => ({ ...t, z: 300 - i * 180 }));
    const lido = importIfc(exportIfc(movido, EMPTY, { timestamp: TS })).project.elements.qd as Component;
    expect(lido.trilhosQuadro).toEqual(c.trilhosQuadro.map((t) => ({ ...t, z: t.z + 38, recuoEsquerdo: 65, recuoDireito: 65 })));
  });
});
