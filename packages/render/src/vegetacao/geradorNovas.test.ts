import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makePlanta } from '@hestia/model';
import { LIGHT } from '../plan/types.ts';
import { planStyleOf } from '../plan/style.ts';
import { vegetacaoOps } from '../plan/vegetacao.ts';
import { ESPECIES_NOVAS, obterEspecieVegetacao } from './catalogo.ts';
import { conteudoDeVegetacao } from './cenaVegetacao.ts';
import { texturaDoSlot } from './coresTexturas.ts';
import { criarCenaEstudioEspecie } from './exportaEstudio.ts';
import { gerarMalhaVegetacao } from './gerador.ts';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../apps/web/public');

describe('terceiro grupo de espécies', () => {
  it('tem a araucária, o coqueiro e as árvores pedidas', () => {
    expect(ESPECIES_NOVAS).toHaveLength(18);
    for (const id of ['araucaria', 'flamboyant', 'sibipiruna', 'jacaranda_mimoso', 'carvalho', 'eucalipto', 'mangueira', 'salgueiro_chorao', 'oliveira', 'manaca_da_serra', 'reseda', 'jasmim_manga', 'pitangueira', 'pau_brasil', 'cipreste_colunar', 'pinheiro_conico', 'bordo_vermelho', 'coqueiro']) {
      expect(obterEspecieVegetacao(id).id).toBe(id);
    }
  });

  it('cada uma respeita altura e copa do catálogo e cabe no orçamento de triângulos', () => {
    for (const id of ESPECIES_NOVAS) {
      const sp = obterEspecieVegetacao(id);
      const m = gerarMalhaVegetacao({ especieId: id });
      const largura = Math.max(m.lod0.boundsMax[0] - m.lod0.boundsMin[0], m.lod0.boundsMax[1] - m.lod0.boundsMin[1]);
      expect(largura / sp.diametroCopaM, `${id} copa`).toBeCloseTo(1, 2);
      expect(m.lod0.boundsMax[2] / sp.alturaPadraoM, `${id} altura`).toBeCloseTo(1, 2);
      expect(m.lod0.indexCount / 3, `${id} perto`).toBeLessThan(30_000);
      expect(m.lod1.indexCount / 3, `${id} meia distância`).toBeLessThan(14_000);
      expect(m.lod2.indexCount / 3, `${id} longe`).toBeLessThan(8_000);
    }
  });

  it('a geração é determinística', () => {
    const a = criarCenaEstudioEspecie('araucaria');
    const b = criarCenaEstudioEspecie('araucaria');
    expect(JSON.stringify(a.entities[3])).toBe(JSON.stringify(b.entities[3]));
  });

  it('todas as texturas existem, inclusive normais e rugosidade', () => {
    for (const id of ESPECIES_NOVAS) {
      const sp = obterEspecieVegetacao(id);
      for (const slot of ['casca', 'folha', 'flor', 'capitel'] as const) {
        const uri = texturaDoSlot(sp, slot);
        if (uri) expect(existsSync(resolve(raiz, uri)), uri).toBe(true);
      }
      for (const t of criarCenaEstudioEspecie(id).textures) expect(existsSync(resolve(raiz, String(t.uri))), String(t.uri)).toBe(true);
    }
  });

  it('400 plantas: planta 2D e cena do render saem sem travar o desenho', () => {
    const s = new ProjectStore(createEmptyProject('400'));
    for (let i = 0; i < 400; i++) {
      const id = ESPECIES_NOVAS[i % ESPECIES_NOVAS.length]!;
      const sp = obterEspecieVegetacao(id);
      s.exec({ type: 'addPlanta', planta: makePlanta({ id: `p${i}`, levelId: 'lv_0', especieId: id, at: { x: (i % 20) * 12, y: Math.floor(i / 20) * 12 }, altura: sp.alturaPadraoM, copa: sp.diametroCopaM }) });
    }
    const paint = planStyleOf(s.project, 'lv_0', 100).paint.vegetacao;
    const desenhar = () => vegetacaoOps(s.project, 'lv_0', undefined, LIGHT, false, paint, 100);
    let t0 = performance.now();
    desenhar();
    const primeiro = performance.now() - t0;
    t0 = performance.now();
    desenhar();
    const segundo = performance.now() - t0;
    conteudoDeVegetacao(s.project, new Set());
    t0 = performance.now();
    const cena = conteudoDeVegetacao(s.project, new Set());
    const render = performance.now() - t0;
    console.log(`400 plantas: planta 2D ${primeiro.toFixed(0)} ms, de novo ${segundo.toFixed(1)} ms, cena do render ${render.toFixed(0)} ms`);
    expect(cena.resumo.plantas).toBe(400);
    expect(primeiro).toBeLessThan(400);
    expect(segundo).toBeLessThan(50);
    expect(render).toBeLessThan(1500);
  }, 60_000);
});
