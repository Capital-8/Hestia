import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { migrateProject, projectSheets, type Project } from '@hestia/model';

const ler = (nome: string): Project =>
  migrateProject(JSON.parse(readFileSync(new URL(`../../../../modelos/${nome}`, import.meta.url), 'utf8'))) as Project;

const FOLHAS_A = ['A-00', 'A-01', 'A-02', 'A-03', 'A-04', 'A-05', 'A-06', 'A-07', 'A-08'];
const PRANCHAS_ESTRUTURAIS = [
  ...FOLHAS_A,
  'E-101', 'E-102', 'E-103',
  // Pilares (até E-206), vigas (E-207 a E-218; a V-R15, alongada para fechar o canto do P21, passou a ocupar a E-217),
  // lajes (E-219 a E-226) e a das escadas (E-227).
  ...Array.from({ length: 27 }, (_, i) => `E-${201 + i}`),
  // Tabela de ferros e, por fim, o resumo de aço com os pesos (E-304).
  'E-301', 'E-302', 'E-303', 'E-304',
];

function listaDaCapa(p: Project): string {
  const capa = projectSheets(p).find((s) => s.number === 'A-00')!;
  const vp = capa.viewports.find((v) => v.view.kind === 'freeText' && v.view.text.startsWith('LISTA DE DESENHOS'))!;
  expect(vp).toBeDefined();
  return vp!.view.kind === 'freeText' ? vp!.view.text : '';
}

describe('pranchas dos modelos da casa vitrine', () => {
  it('o modelo estrutural tem as 43 pranchas da série, nenhuma vazia', () => {
    const p = ler('casa-vitrine-estrutural.hestia.json');
    const folhas = projectSheets(p);
    expect(folhas.map((s) => s.number)).toEqual(PRANCHAS_ESTRUTURAIS);
    expect(folhas).toHaveLength(43);
    for (const s of folhas) expect(s.viewports.length, s.number).toBeGreaterThan(0);
  });

  it('as folhas A dos dois modelos têm a mesma escala, posição e tamanho, fora a altura da implantação com a rua', () => {
    const arq = ler('casa-vitrine.hestia.json');
    const est = ler('casa-vitrine-estrutural.hestia.json');
    for (const numero of FOLHAS_A) {
      const a = projectSheets(arq).find((s) => s.number === numero)!;
      const b = projectSheets(est).find((s) => s.number === numero)!;
      expect(a, numero).toBeDefined();
      expect(b, numero).toBeDefined();
      expect(a.viewports.length, numero).toBe(b.viewports.length);
      for (let i = 0; i < a.viewports.length; i++) {
        const va = a.viewports[i]!;
        const vb = b.viewports[i]!;
        expect(va.scale, `${numero} vista ${i} escala`).toBe(vb.scale);
        expect(va.at.x, `${numero} vista ${i} x`).toBeCloseTo(vb.at.x, 6);
        expect(va.size.w, `${numero} vista ${i} largura`).toBeCloseTo(vb.size.w, 6);
        // Só o modelo de arquitetura tem a rua: a janela da implantação é mais alta e contém a do estrutural.
        if (va.view.kind === 'plan' && va.view.planId === 'pv_implantacao') {
          expect(numero).toBe('A-01');
          expect(vb.view).toMatchObject({ kind: 'plan', planId: 'pv_implantacao' });
          expect(va.at.y, 'implantação: base').toBeLessThan(vb.at.y);
          expect(va.at.y + va.size.h, 'implantação: topo').toBeGreaterThan(vb.at.y + vb.size.h);
          continue;
        }
        expect(va.at.y, `${numero} vista ${i} y`).toBeCloseTo(vb.at.y, 6);
        expect(va.size.h, `${numero} vista ${i} altura`).toBeCloseTo(vb.size.h, 6);
      }
    }
  });

  it('a lista de desenhos da capa cita todas as pranchas dos dois modelos, lida delas', () => {
    for (const nome of ['casa-vitrine.hestia.json', 'casa-vitrine-estrutural.hestia.json']) {
      const p = ler(nome);
      const folhas = projectSheets(p);
      const texto = listaDaCapa(p);
      const linhas = texto.split('\n');
      expect(linhas[0], nome).toBe('LISTA DE DESENHOS');
      expect(linhas[1], nome).toBe('');
      expect(linhas.slice(2), nome).toEqual(folhas.map((s) => `${s.number}   ${s.name}`));
      for (const s of folhas) {
        expect(texto, `${nome} ${s.number}`).toContain(`${s.number}   ${s.name}`);
      }
    }
  });
});
