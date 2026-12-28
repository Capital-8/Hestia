import { describe, expect, it } from 'vitest';
import { PEN_KEYS, defaultPenTable, graphicsOf, penTablePreset, ProjectStore, createEmptyProject, comTabelaDePenas, type PenKey } from '@hestia/model';
import { PEN_ALL_ROWS, PEN_LAYER_KEYS, PEN_ELEMENT_ROWS, PEN_NOTE_ROWS, conjuntoEmUso, escolherLinha, saiNaEscala, valoresAoDigitar, chavesDaLinha } from './penasModel.ts';
import { folhaDeTesteSvg, previaDeLinhas, tracoEmMm } from './penasPrevia.ts';
import { applyNewPenTable, applyPenPreset, restoreAllPens, restorePenRows, setPenMode, setPenStyle, setPenValues, savePenTableSet } from '../../../editor/penTableActions.ts';
import { PT_PENAS_CAMADAS, EN_PENAS_CAMADAS, ES_PENAS_CAMADAS, DE_PENAS_CAMADAS, FR_PENAS_CAMADAS, IT_PENAS_CAMADAS, PL_PENAS_CAMADAS } from '../../../editor/i18n/areas/penas-camadas.ts';
import { PT_PENAS_JANELA, EN_PENAS_JANELA, ES_PENAS_JANELA, DE_PENAS_JANELA, FR_PENAS_JANELA, IT_PENAS_JANELA, PL_PENAS_JANELA } from '../../../editor/i18n/areas/penas-janela.ts';

describe('linhas da janela de penas', () => {
  it('toda linha da tabela aparece em exatamente uma linha da janela', () => {
    const vistas = [...PEN_LAYER_KEYS, ...PEN_ALL_ROWS.flatMap(chavesDaLinha)];
    expect(new Set(vistas).size).toBe(vistas.length);
    expect([...vistas].sort()).toEqual([...PEN_KEYS].sort());
  });

  it('digitar numa célula vale para a mesma coluna de todas as linhas escolhidas', () => {
    const v = valoresAoDigitar('slab', 'cut', 0.35, new Set(['slab', 'roof', 'dim']));
    expect([...v.entries()].sort()).toEqual([['roof.cut', 0.35], ['slab.cut', 0.35]]);
    const so = valoresAoDigitar('slab', 'cut', 0.35, new Set(['roof']));
    expect([...so.keys()]).toEqual(['slab.cut']);
    const um = valoresAoDigitar('roof', 'view', 0.5, new Set(['roof']));
    expect([...um.keys()]).toEqual(['roof.view']);
  });

  it('seleção por clique, Ctrl e Shift', () => {
    let r = escolherLinha(new Set(), null, 'slab', { ctrl: false, shift: false });
    expect([...r.escolhidas]).toEqual(['slab']);
    r = escolherLinha(r.escolhidas, r.ancora, 'door', { ctrl: true, shift: false });
    expect([...r.escolhidas].sort()).toEqual(['door', 'slab']);
    r = escolherLinha(r.escolhidas, r.ancora, 'door', { ctrl: true, shift: false });
    expect([...r.escolhidas]).toEqual(['slab']);
    const faixa = escolherLinha(new Set(['slab']), 'slab', 'stair', { ctrl: false, shift: true });
    expect([...faixa.escolhidas]).toEqual(['slab', 'column', 'beam', 'footing', 'door', 'window', 'stair']);
  });

  it('a coluna "sai em 1:N" mostra o valor da escala da vista', () => {
    const t = defaultPenTable('byScale');
    const parede = PEN_ELEMENT_ROWS[0]!;
    expect(saiNaEscala(t, parede, 100)).toEqual([0.5, 0.25, 0.25]);
    expect(saiNaEscala(t, parede, 50)).toEqual([0.7, 0.35, 0.35]);
    const cota = PEN_NOTE_ROWS[0]!;
    expect(saiNaEscala(t, cota, 25)).toEqual([0.18]);
  });

  it('o conjunto em uso é reconhecido (padrão, leve, forte e do usuário)', () => {
    expect(conjuntoEmUso(penTablePreset('light'), [])).toBe('light');
    expect(conjuntoEmUso(penTablePreset('heavy', 'fixed'), [])).toBe('heavy');
    const meu = penTablePreset('standard');
    meu.rows.dim.mm = 0.25;
    expect(conjuntoEmUso(meu, [])).toBeNull();
    expect(conjuntoEmUso(meu, [{ id: 'ps_1', name: 'x', lineWeights: [] as never, categories: {} as never, estiloPrancha: false, penTable: meu }])).toBe('ps_1');
  });
});

describe('prévia e folha de teste', () => {
  const t = defaultPenTable('byScale');
  const mm = (l: ReturnType<typeof previaDeLinhas>, k: PenKey): number[] => l.linhas.filter((x) => x.key === k).map((x) => x.mm);

  it('a prévia usa a espessura da tabela na escala escolhida', () => {
    expect(mm(previaDeLinhas(t, 100), 'wall.cut')).toEqual([0.5]);
    expect(mm(previaDeLinhas(t, 50), 'wall.cut')).toEqual([0.7]);
    expect(mm(previaDeLinhas(t, 25), 'dim')).toEqual([0.18]);
  });

  it('a divisa do revestimento (2 cm) não aparece em 1:100 e aparece em 1:25', () => {
    const p100 = previaDeLinhas(t, 100);
    expect(p100.linhas.some((l) => l.key === 'wall.layer.finish1')).toBe(false);
    expect(p100.divisasOmitidas).toBeGreaterThan(0);
    expect(previaDeLinhas(t, 25).linhas.some((l) => l.key === 'wall.layer.finish1')).toBe(true);
    expect(p100.linhas.some((l) => l.key === 'wall.layer.structure')).toBe(true);
  });

  it('o traço da linha vira padrão de pontos e traços', () => {
    expect(tracoEmMm('solid', 0.25)).toEqual([]);
    expect(tracoEmMm('dashed', 0.25).length).toBe(2);
    expect(tracoEmMm('dash-dot', 0.25).length).toBe(4);
    expect(tracoEmMm('dash-dot-dot', 0.25).length).toBe(6);
  });

  it('a folha de teste traz uma amostra por linha, em mm reais', () => {
    const nomes = Object.fromEntries(PEN_KEYS.map((k) => [k, k])) as Record<PenKey, string>;
    const svg = folhaDeTesteSvg(t, 50, nomes, 'Folha <de> teste', (n) => n.toFixed(2));
    expect(svg).toContain('width="190mm"');
    expect((svg.match(/<line /g) ?? []).length).toBe(PEN_KEYS.filter((k) => !k.startsWith('all.')).length);
    expect(svg).toContain('stroke-width="0.7"');
    expect(svg).toContain('Folha &lt;de&gt; teste');
  });
});

describe('edições da tabela: um passo de desfazer por edição', () => {
  const novo = (): ProjectStore => new ProjectStore(comTabelaDePenas(createEmptyProject()));

  it('digitar valores em várias linhas é UM passo', () => {
    const s = novo();
    const antes = JSON.stringify(graphicsOf(s.project).penTable);
    setPenValues(s, new Map<PenKey, number>([['slab.cut', 0.35], ['roof.cut', 0.35]]));
    expect(graphicsOf(s.project).penTable!.rows['slab.cut'].mm).toBe(0.35);
    expect(graphicsOf(s.project).penTable!.rows['roof.cut'].mm).toBe(0.35);
    s.undo();
    expect(JSON.stringify(graphicsOf(s.project).penTable)).toBe(antes);
  });

  it('o mesmo valor de novo não cria passo', () => {
    const s = novo();
    const n = s.canUndo ? 1 : 0;
    setPenValues(s, new Map<PenKey, number>([['slab.cut', 0.5]]));
    expect(s.canUndo ? 1 : 0).toBe(n);
  });

  it('modo, cor e traço, restaurar linha e restaurar tudo', () => {
    const s = novo();
    setPenMode(s, 'fixed');
    expect(graphicsOf(s.project).penTable!.mode).toBe('fixed');
    setPenStyle(s, ['hatch'], { color: '#ff0000', dash: 'dashed' });
    expect(graphicsOf(s.project).penTable!.rows.hatch).toEqual({ mm: 0.13, color: '#ff0000', dash: 'dashed' });
    restorePenRows(s, ['hatch']);
    expect(graphicsOf(s.project).penTable!.rows.hatch).toEqual({ mm: 0.13 });
    setPenValues(s, new Map<PenKey, number>([['dim', 0.3], ['lot.view', 0.7]]));
    restoreAllPens(s);
    const t = graphicsOf(s.project).penTable!;
    expect([t.rows.dim.mm, t.rows['lot.view'].mm, t.mode]).toEqual([0.18, 0.5, 'fixed']);
  });

  it('projeto antigo: nada muda até aplicar a tabela nova; aplicar é um passo e desfaz', () => {
    const s = new ProjectStore(createEmptyProject());
    setPenValues(s, new Map<PenKey, number>([['dim', 0.3]]));
    setPenMode(s, 'fixed');
    expect(graphicsOf(s.project).penTable).toBeUndefined();
    expect(s.canUndo).toBe(false);
    applyNewPenTable(s);
    expect(graphicsOf(s.project).penTable).toBeDefined();
    s.undo();
    expect(graphicsOf(s.project).penTable).toBeUndefined();
  });

  it('conjunto leve e conjunto do usuário', () => {
    const s = novo();
    applyPenPreset(s, 'light');
    expect(graphicsOf(s.project).penTable!.rows['wall.cut'].mm).toBe(0.35);
    const r = savePenTableSet(s, 'Meu conjunto');
    expect(r.ok).toBe(true);
    expect(s.project.penSets?.[r.id!]?.penTable?.rows['wall.cut'].mm).toBe(0.35);
  });
});

describe('textos da janela de penas nos sete idiomas', () => {
const juntos = { PT: { ...PT_PENAS_JANELA, ...PT_PENAS_CAMADAS } };
  const langs = {
    EN: { ...EN_PENAS_JANELA, ...EN_PENAS_CAMADAS }, ES: { ...ES_PENAS_JANELA, ...ES_PENAS_CAMADAS }, DE: { ...DE_PENAS_JANELA, ...DE_PENAS_CAMADAS },
    FR: { ...FR_PENAS_JANELA, ...FR_PENAS_CAMADAS }, IT: { ...IT_PENAS_JANELA, ...IT_PENAS_CAMADAS }, PL: { ...PL_PENAS_JANELA, ...PL_PENAS_CAMADAS },
    ...juntos,
  };
  it('todas as chaves existem e têm texto em todos os idiomas', () => {
    const chaves = Object.keys(juntos.PT);
    expect(chaves.length).toBeGreaterThan(60);
    for (const [nome, d] of Object.entries(langs)) {
      expect(Object.keys(d).sort(), nome).toEqual([...chaves].sort());
      for (const k of chaves) expect((d as Record<string, string>)[k]!.trim().length, `${nome}.${k}`).toBeGreaterThan(0);
    }
  });
  it('os espaços reservados {n} coincidem entre os idiomas', () => {
    for (const k of Object.keys(juntos.PT)) {
      const ph = (s: string): string => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
      for (const d of Object.values(langs)) expect(ph((d as Record<string, string>)[k]!), k).toBe(ph((juntos.PT as Record<string, string>)[k]!));
    }
  });
});
