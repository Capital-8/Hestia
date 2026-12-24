import { describe, expect, it } from 'vitest';
import { createEmptyProject, type Project } from '@hestia/model';
import {
  esvaziarCacheDeJuncao,
  junctionLevel,
  estatisticasCacheJuncaoNivel,
  zerarEstatisticasCacheJuncaoNivel,
} from './junctionLevel.ts';
import { calcularCorteDaVista, limparSecoesIncrementais, tamanhoCacheSecoesIncrementais } from './sectionIncremental.ts';

function projetoComNivel(levelId: string, viewId: string): Project {
  const p = createEmptyProject('pt');
  const vr = p.levels[0]!.viewRange;
  p.levels = [{ id: levelId, name: levelId, elevation: 0, viewRange: vr }];
  p.views = [
    {
      id: viewId,
      kind: 'section',
      name: viewId,
      a: { x: 0, y: 0 },
      b: { x: 4, y: 0 },
      depth: 4,
    },
  ];
  return p;
}

describe('memoria e liberacao de projeto no motor', () => {
  it('limita o crescimento de cacheConteudoJuncao e levelCache em muitos niveis abertos/fechados', () => {
    esvaziarCacheDeJuncao();
    zerarEstatisticasCacheJuncaoNivel();
    const total = 80;
    const projetos: Project[] = [];
    for (let i = 0; i < total; i++) {
      const id = `lv_mem_${i}`;
      const p = projetoComNivel(id, `sec_mem_${i}`);
      junctionLevel(p, id);
      projetos.push(p);
    }
    // Passa uma copia rasa (identidade nova, mesmo conteudo) para ignorar o WeakMap por projeto
    // e testar diretamente se o cacheConteudoJuncao (Map forte) expulsou a entrada antiga via LRU.
    const antes = estatisticasCacheJuncaoNivel();
    junctionLevel({ ...projetos[0]! }, 'lv_mem_0');
    const depois = estatisticasCacheJuncaoNivel();
    expect(depois.acertos - antes.acertos).toBe(0);
    expect(depois.calculos - antes.calculos).toBe(1);
    esvaziarCacheDeJuncao();
  });

  it('limita o cache de secoes incrementais por vista e permite esvaziar ao fechar projeto', () => {
    expect(typeof limparSecoesIncrementais).toBe('function');
    expect(typeof tamanhoCacheSecoesIncrementais).toBe('function');
    limparSecoesIncrementais();
    for (let i = 0; i < 40; i++) {
      const p = projetoComNivel(`lv_s_${i}`, `sec_s_${i}`);
      calcularCorteDaVista(p, `sec_s_${i}`);
    }
    expect(tamanhoCacheSecoesIncrementais()).toBeLessThanOrEqual(24);
    limparSecoesIncrementais();
    expect(tamanhoCacheSecoesIncrementais()).toBe(0);
  });
});
