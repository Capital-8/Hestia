import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { FAMILIA_ARMARIO, BIBLIOTECA_MEP, createEmptyProject, unitsOf } from '@hestia/model';
import { estatisticasCartao, limparCacheCartao } from './cartaoTipos.ts';
import { informacoesDaFamilia, informacoesDoTipo } from './informacoesTipo.ts';

/**
 * Informações da lista do seletor (decisão do dono, 11/12): cada categoria mostra o que o nome do tipo não cabe — medidas,
 * material, abertura e folhas da porta; peitoril e vidro da janela; espessura e camadas das construções; medidas da escada
 * e da rampa; DN e ligações das famílias MEP; L×P×A dos móveis. Nenhuma imagem é gerada por estas linhas.
 */
const p = createEmptyProject();
const units = unitsOf(p);
const porta = p.openingTypes.ot_p80!;
const janela = p.openingTypes.ot_j120!;
const familiaMep = BIBLIOTECA_MEP.find((f) => f.id === 'fam_tubo_esgoto')!;

beforeEach(() => limparCacheCartao());

describe('linhas por tipo de elemento', () => {
  it('porta: L×A, material, abertura e número de folhas', () => {
    expect(informacoesDoTipo({ kind: 'door', type: porta, materials: p.materials }, 'pt', units)).toEqual([
      { rotulo: 'L×A', valor: '80 × 210 cm' },
      { rotulo: 'Material', valor: 'Madeira' },
      { rotulo: 'Abertura', valor: 'Porta de giro' },
      { rotulo: 'Folhas', valor: '1' },
    ]);
  });

  it('janela: L×A, peitoril e vidro', () => {
    expect(informacoesDoTipo({ kind: 'window', type: janela, materials: p.materials }, 'pt', units)).toEqual([
      { rotulo: 'L×A', valor: '120 × 120 cm' },
      { rotulo: 'Peitoril', valor: '110 cm' },
      { rotulo: 'Vidro', valor: 'Vidro' },
    ]);
  });

  it('parede, piso, laje, forro e telhado: espessura total e número de camadas', () => {
    expect(informacoesDoTipo({ kind: 'wall', type: p.wallTypes.wt_alv14!, materials: p.materials }, 'pt', units)).toEqual([
      { rotulo: 'Espessura total', valor: '18,4 cm' },
      { rotulo: 'Camadas', valor: '5' },
    ]);
    expect(informacoesDoTipo({ kind: 'floor', type: p.floorTypes.ft_ceram!, materials: p.materials }, 'pt', units)).toEqual([
      { rotulo: 'Espessura total', valor: '19 cm' },
      { rotulo: 'Camadas', valor: '4' },
    ]);
    expect(informacoesDoTipo({ kind: 'slab', type: p.slabTypes.ls_mac12!, materials: p.materials }, 'pt', units)).toEqual([
      { rotulo: 'Espessura total', valor: '12 cm' },
      { rotulo: 'Camadas', valor: '1' },
    ]);
    expect(informacoesDoTipo({ kind: 'ceiling', type: p.ceilingTypes.ct_gesso!, materials: p.materials }, 'pt', units)).toEqual([
      { rotulo: 'Espessura total', valor: '4,3 cm' },
      { rotulo: 'Camadas', valor: '2' },
    ]);
    expect(informacoesDoTipo({ kind: 'roof', type: p.roofTypes.rt_ceramica!, materials: p.materials }, 'pt', units)).toEqual([
      { rotulo: 'Espessura total', valor: '9,5 cm' },
      { rotulo: 'Camadas', valor: '3' },
    ]);
  });

  it('escada e rampa: as principais medidas', () => {
    expect(informacoesDoTipo({ kind: 'stair', type: p.stairTypes.stt_monolitica! }, 'pt', units)).toEqual([
      { rotulo: 'Espelho máx.', valor: '18 cm' },
      { rotulo: 'Piso mín.', valor: '28 cm' },
      { rotulo: 'Largura mín.', valor: '80 cm' },
    ]);
    expect(informacoesDoTipo({ kind: 'ramp', type: p.rampTypes.rmt_concreto_padrao! }, 'pt', units)).toEqual([
      { rotulo: 'Largura', valor: '150 cm' },
      { rotulo: 'Largura mín.', valor: '120 cm' },
      { rotulo: 'Inclinação', valor: '8,3%' },
    ]);
  });

  it('família MEP mostra DN e número de ligações; móvel mostra L×P×A', () => {
    expect(informacoesDaFamilia(familiaMep, 'pt')).toEqual([
      { rotulo: 'DN', valor: '100 mm' },
      { rotulo: 'Ligações', valor: '2' },
    ]);
    expect(informacoesDaFamilia(FAMILIA_ARMARIO, 'pt')).toEqual([
      { rotulo: 'L×P×A', valor: '800 × 560 × 720 mm' },
    ]);
  });

  it('os rótulos saem nos sete idiomas do app (paridade de chaves, sem texto fixo no componente)', () => {
    const en = informacoesDoTipo({ kind: 'door', type: porta, materials: p.materials }, 'en', unitsOf(p, 'en'));
    expect(en.map((l) => l.rotulo)).toEqual(['W×H', 'Material', 'Operation', 'Leaves']);
    const es = informacoesDoTipo({ kind: 'stair', type: p.stairTypes.stt_monolitica! }, 'es', unitsOf(p, 'es'));
    expect(es.map((l) => l.rotulo)).toEqual(['Contrahuella máx.', 'Huella mín.', 'Ancho mín.']);
  });
});

describe('a lista não gera imagens', () => {
  it('o seletor usa as linhas na lista e na paleta de famílias', () => {
    const seletor = readFileSync(new URL('./TypeSelector.tsx', import.meta.url), 'utf8');
    expect(seletor).toContain('informacoesDoTipo(option.subject, lang, units)');
    expect(seletor).toContain('className="info"');
    const paleta = readFileSync(new URL('./PaletaMoveis.tsx', import.meta.url), 'utf8');
    expect(paleta).toContain('informacoesDaFamilia(familia, lang)');
    expect(paleta).toContain('className="pal-info"');
  });

  it('calcular as linhas de todos os tipos do projeto não abre nenhum cartão', () => {
    for (const tipo of Object.values(p.openingTypes)) {
      informacoesDoTipo({ kind: tipo.kind, type: tipo, materials: p.materials }, 'pt', units);
    }
    expect(estatisticasCartao()).toEqual({ geracoes: 0, entradas: 0 });
  });
});
