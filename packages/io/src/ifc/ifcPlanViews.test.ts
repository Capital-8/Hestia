import { describe, expect, it } from 'vitest';
import { ProjectStore, buildTemplate, makeLevel } from '@hestia/model';
import { exportIfc } from './ifcExport.ts';
import { importIfc } from '../ifcImport/index.ts';
import type { IfcGeometry } from './ifcTypes.ts';
import { SISTEMA_DE_ORIGEM } from './ifcStep.ts';

/*
 * Plantas de disciplina no IFC (decisão 0060 §8.4, etapa 2.4): `PlanViewsJSON` no Hestia_Project. Ida e volta preserva
 * as plantas; sem a propriedade (IFC antigo ou de outro programa) o projeto abre só com as plantas padrão.
 */

const TS = '2026-01-01T00:00:00';
const VAZIA: IfcGeometry = { walls: [], openings: [], floors: [], slabs: [], roofs: [], stairs: [] };

const fnv = (s: string): string => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
};

/** Projeto com dois níveis e duas plantas de disciplina (uma com gráficos e ocultação, outra com anotação). */
function comPlantas(): ProjectStore {
  const s = new ProjectStore(buildTemplate('house2'));
  s.exec({ type: 'addPlanView', plan: { id: 'pv1', levelId: 'lv_0', name: 'Estrutura — fôrmas', discipline: 'estrutura', hidden: { categories: ['wall'] }, tones: { arquitetura: 'halftone' } } });
  s.exec({ type: 'setPlanGraphics', planId: 'pv1', patch: { scale: 50 } });
  s.exec({ type: 'addPlanView', plan: { id: 'pv2', levelId: 'lv_1', name: 'Elétrica', discipline: 'eletrico' } });
  s.exec({ type: 'addText', levelId: 'lv_1', planId: 'pv2', text: { id: 'tpv2', at: { x: 1, y: 2 }, text: 'Circuito 1', height: 3, rotation: 0 } });
  return s;
}

describe('IFC: PlanViewsJSON (plantas de disciplina)', () => {
  it('ida e volta: id, nível, nome, disciplina, gráficos, ocultação, tons e anotações voltam iguais', () => {
    const s = comPlantas();
    const texto = exportIfc(s.project, VAZIA, { timestamp: TS });
    expect(texto).toContain("'PlanViewsJSON'");
    const { project } = importIfc(texto);
    expect(project.planViews).toEqual(s.project.planViews);
    expect(project.planViews!.map((v) => [v.id, v.levelId, v.name, v.discipline])).toEqual([
      ['pv1', 'lv_0', 'Estrutura — fôrmas', 'estrutura'],
      ['pv2', 'lv_1', 'Elétrica', 'eletrico'],
    ]);
    expect(project.planViews![0]!.hidden).toEqual({ categories: ['wall'] });
    expect(project.planViews![0]!.graphics!.scale).toBe(50);
    expect(project.planViews![1]!.annotations!.texts.map((t) => t.text)).toEqual(['Circuito 1']);
  });

  it('o arquivo importado é reexportado com as mesmas plantas (idempotente)', () => {
    const s = comPlantas();
    const primeiro = exportIfc(s.project, VAZIA, { timestamp: TS });
    const { project } = importIfc(primeiro);
    expect(exportIfc(project, VAZIA, { timestamp: TS })).toBe(primeiro);
  });

  it('projeto sem plantas de disciplina não ganha a propriedade e o IFC sai como antes', () => {
    const p = new ProjectStore(buildTemplate('house2')).project;
    const texto = exportIfc(p, VAZIA, { timestamp: TS });
    expect(texto).not.toContain('PlanViewsJSON');
    // O arquivo é o de antes (SchemaVersion 33) mais o que os projetos NOVOS passaram a trazer por padrão: 10 materiais
    // (+ a hachura nova de lã mineral, gesso e aço; sem eles era [95531, 'f059b474']) e os tipos de vão com forma do
    // catálogo (`catalogoFormas`: arco, abatido, ogival, círculo).
    // Re-medido na integração 0.2.7 (render + esquadrias com forma): o render trouxe materiais e blocos novos no projeto
    // padrão (catálogo de materiais extras, blocos de luz) e as esquadrias trouxeram os tipos com forma.
    // Re-medido na mescla do estilo de prancha (13 tipos de parede novos no projeto padrão, hachuras de material novas).
    // Re-medido ao renomear os psets privados (`Pset_Hestia_*` → `Hestia_*`, regra PSE001).
    // Re-medido no catálogo de esquadrias da 0.2.8 (207 tipos de vão no projeto padrão, 116 portas e 91 janelas; antes ~100 tipos): só tipos novos, sem duplicata nem referência solta.
    // Re-medido na integração MEP (SchemaVersion 33 → 35: o único byte a mais que muda é esse; o tamanho não muda).
    // Re-medido em 0.2.9 (pacote de materiais PBR + peitoril/soleira padrão de esquadria + SchemaVersion 36).
    // Re-medido no esquema 37 (ficha M00): só o dígito da versão muda; o tamanho não muda.
    // Re-medido na junção das melhorias de IFC com o MEP 0.2.9.
    // Re-medido na plataforma de plugins: só o MaterialsJSON ganha `fisico` (propriedades físicas) em cada material; nada mais muda.
    // Re-medido com a extensão nativa pela tabela única (`Hestia_Project` com todos os campos do projeto).
    // Re-medido: o tipo de laje de cobertura do projeto padrão passa a declarar a função (`"funcao":"cobertura"`, +21 bytes).
    // O `OriginatingSystem` leva a versão do app: fora da impressão, para ela não mudar a cada versão.
    const semVersao = texto.replace(`'${SISTEMA_DE_ORIGEM}'`, "'Hestia'");
    // Re-medido ao encurtar a nota de 16 tipos com forma do catálogo: 307 caracteres a menos, só nesses textos.
    // Re-medido na junção das classes: o tipo de laje de cobertura declara a função (+21 bytes; sem o trecho dá o valor anterior).
    // Re-medido com os materiais Asfalto e Piso de Passeio em Concreto no catálogo (+1022 bytes no MaterialsJSON; sem os
    // dois o arquivo é exatamente o anterior, [217178, '4700d337']).
    expect([semVersao.length, fnv(semVersao)]).toEqual([218200, '7552833f']);
  });

  it('importar IFC sem PlanViewsJSON continua igual: abre só com as plantas padrão', () => {
    const p = new ProjectStore(buildTemplate('house2')).project;
    const { project } = importIfc(exportIfc(p, VAZIA, { timestamp: TS }));
    expect(project.planViews).toBeUndefined();
    expect(project.levels.map((l) => l.id)).toEqual(p.levels.map((l) => l.id));
  });

  it('planta de nível que não está no arquivo não entra (sem nível, sem planta)', () => {
    const s = new ProjectStore(buildTemplate('house2'));
    s.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_9', name: 'Cobertura', elevation: 9 }) });
    s.exec({ type: 'addPlanView', plan: { id: 'pvX', levelId: 'lv_9', name: 'Solta', discipline: 'hvac' } });
    const texto = exportIfc({ ...s.project, levels: s.project.levels.filter((l) => l.id !== 'lv_9') }, VAZIA, { timestamp: TS });
    expect(texto).toContain("'PlanViewsJSON'");
    expect(importIfc(texto).project.planViews).toBeUndefined();
  });
});

describe('IFC e a versão do esquema (37)', () => {
  it('o IFC exportado carrega SchemaVersion 37 no Pset_Hestia_Project', () => {
    const p = new ProjectStore(buildTemplate('house2')).project;
    expect(p.schemaVersion).toBe(37);
    expect(exportIfc(p, VAZIA, { timestamp: TS })).toContain("'SchemaVersion',$,IFCINTEGER(37)");
  });

  it('IFC legado gravado com SchemaVersion 34 continua abrindo, com os elementos e níveis', () => {
    const p = new ProjectStore(buildTemplate('house2')).project;
    const texto = exportIfc(p, VAZIA, { timestamp: TS });
    const legado = texto.replace("IFCINTEGER(37)", 'IFCINTEGER(34)');
    expect(legado).not.toBe(texto);
    const { project } = importIfc(legado);
    expect(project.levels.map((l) => l.id)).toEqual(p.levels.map((l) => l.id));
    expect(project.settings).toEqual(p.settings);
  });
});
