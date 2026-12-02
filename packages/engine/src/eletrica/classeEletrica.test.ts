import { createEmptyProject, familiaDaBiblioteca, ID_QUADRO_ELETRICO, ProjectStore, type Component } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { classeDoPonto } from './classeEletrica.ts';
import { montarQuadroDeCargas } from './quadroDeCargas.ts';
import { quantitativosEletricosDoProjeto } from './quantitativosEletricos.ts';

/* Regressão (ficha F10): a luminária de teto `fam_luminaria_teto` (categoria 'equipamento') conta como luminária no quantitativo e no quadro de cargas. */

function cena() {
  const s = new ProjectStore(createEmptyProject('t'));
  for (const id of ['fam_luminaria_teto', 'fam_tomada', ID_QUADRO_ELETRICO]) s.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca(id)!) });
  const c = (id: string, fam: string): Omit<Component, 'order'> => ({ id, kind: 'component', familyId: fam, typeId: familiaDaBiblioteca(fam)!.tipos[0]?.id ?? null, levelId: 'lv_0', x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: '' });
  s.exec({ type: 'addComponent', component: c('qd', ID_QUADRO_ELETRICO) });
  s.exec({ type: 'addComponent', component: c('lum', 'fam_luminaria_teto') });
  s.exec({ type: 'addComponent', component: c('tom', 'fam_tomada') });
  s.exec({ type: 'addCircuitoEletrico', circuito: { id: 'c1', nome: 'C1', tipo: 'iluminacao', quadroId: 'qd', tensao: 127, cor: '#d9480f', pontos: [{ componenteId: 'lum', potenciaVA: 100 }, { componenteId: 'tom', potenciaVA: 600 }] } });
  return s.project;
}

describe('luminária de teto no quantitativo elétrico', () => {
  it('a família é de categoria "equipamento" (o motivo do ponto cego)', () => {
    expect(familiaDaBiblioteca('fam_luminaria_teto')?.categoria).toBe('equipamento');
  });

  it('classeDoPonto reconhece a luminária e a tomada pelo nome da família', () => {
    const p = cena();
    expect(classeDoPonto(p, p.elements.lum as Component)).toBe('luminaria');
    expect(classeDoPonto(p, p.elements.tom as Component)).toBe('tomada');
  });

  it('o quantitativo conta 1 luminária e 1 tomada (antes contava a luminária como outro ponto)', () => {
    expect(quantitativosEletricosDoProjeto(cena()).pontos).toMatchObject({ luminarias: 1, tomadas: 1, outros: 0 });
  });

  it('o quadro de cargas e o quantitativo concordam na contagem', () => {
    const p = cena();
    const linha = montarQuadroDeCargas(p, 'qd').linhas[0]!;
    expect(linha.pontos).toMatchObject({ luminarias: 1, tomadas: 1 });
    expect(quantitativosEletricosDoProjeto(p).pontos.luminarias).toBe(linha.pontos.luminarias);
  });
});
