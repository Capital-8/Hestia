import { FAMILIA_ARMARIO, familiaDaBiblioteca, validarFonteDeLuz } from '@hestia/model';
import { beforeEach, describe, expect, it } from 'vitest';
import { t } from '../../editor/i18n.ts';
import {
  aplicarFormulas,
  dadosAuxiliarLuz,
  definirCampo,
  definirCone,
  definirCones,
  definirDirecao,
  escreverLuz,
  familiaComLuzResolvida,
  ligarFormula,
  luzDaFamilia,
  luzPadrao,
  type FonteDeLuzComFormulas,
} from './familiaLuz.ts';
import { useFamilia } from './familiaStore.ts';

const estado = () => useFamilia.getState();

beforeEach(() => {
  estado().novaFamilia(structuredClone(FAMILIA_ARMARIO));
  estado().ocultar();
});

const criarSpotNaFamilia = (): FonteDeLuzComFormulas => {
  const inicial = luzPadrao('spot');
  const cones = definirCones(inicial, 15, 30);
  expect(cones.ok).toBe(true);
  if (!cones.ok) throw new Error('cones recusados');
  const motivo = estado().executar('Fonte de luz', (f) => escreverLuz(f, cones.luz));
  expect(motivo).toBeNull();
  return cones.luz;
};

describe('ferramenta Fonte de luz no editor de famílias', () => {
  it('cria o spot com cones de 15° e 30° gravados exatamente na família', () => {
    criarSpotNaFamilia();
    const luz = estado().familia().luz;
    expect(luz?.tipo).toBe('spot');
    expect(luz?.conesGraus).toEqual({ interno: 15, externo: 30 });
    expect(luz?.fluxoLm).toBe(800);
    expect(luz?.cor).toEqual({ modo: 'kelvin', kelvin: 3000 });
    expect(validarFonteDeLuz(luz)).toEqual([]);
  });

  it('recusa valores fora dos limites com mensagem e não toca na família', () => {
    criarSpotNaFamilia();
    const luz = luzPadrao('spot');
    const fluxo = definirCampo(luz, 'fluxoLm', 1_000_001);
    expect(fluxo.ok).toBe(false);
    expect(fluxo.ok ? null : fluxo.motivo).toBe('fluxo_fora');
    const kelvin = definirCampo(luz, 'kelvin', 999);
    expect(kelvin.ok ? null : kelvin.motivo).toBe('kelvin_fora');
    const cone = definirCones(luz, 60, 45);
    expect(cone.ok ? null : cone.motivo).toBe('cone_fora');

    const antes = estado().familia();
    const mensagem = estado().executar('Editar fonte de luz', (f) => {
      const atual = luzDaFamilia(f);
      if (atual === undefined) return 'sem luz';
      const recusa = definirCampo(atual, 'fluxoLm', 0);
      return recusa.ok ? null : 'Fluxo precisa ser maior que 0 lm.';
    });
    expect(mensagem).toBe('Fluxo precisa ser maior que 0 lm.');
    expect(estado().familia()).toEqual(antes);
    expect(t('pt', 'fam_luz_erro_fluxo', { max: '1.000.000' })).toBe('Fluxo fora da faixa: use de 1 a 1.000.000 lm.');
    expect(t('en', 'fam_luz_erro_fluxo', { max: '1,000,000' })).toBe('Flux out of range: use 1 to 1,000,000 lm.');
  });

  it('desfazer volta ao fluxo anterior e depois à família sem luz', () => {
    criarSpotNaFamilia();
    const base = estado().familia().luz!;
    expect(estado().executar('Editar fonte de luz', (f) => {
      const atual = luzDaFamilia(f);
      if (atual === undefined) return 'sem luz';
      const r = definirCampo(atual, 'fluxoLm', 1200);
      if (!r.ok) return 'recusado';
      return escreverLuz(f, r.luz);
    })).toBeNull();
    expect(estado().familia().luz?.fluxoLm).toBe(1200);

    expect(estado().desfazer()).toBe(true);
    expect(estado().familia().luz?.fluxoLm).toBe(800);
    expect(estado().familia().luz?.conesGraus).toEqual({ interno: 15, externo: 30 });
    expect(estado().familia().luz).toEqual(base);

    expect(estado().desfazer()).toBe(true);
    expect(estado().familia().luz).toBeUndefined();
    expect(estado().refazer()).toBe(true);
    expect(estado().familia().luz?.fluxoLm).toBe(800);
  });

  it('fórmula ligada a um parâmetro atualiza o fluxo (600 × 2 = 1200; 450 × 2 = 900)', () => {
    const luz = luzPadrao('pontual');
    const ligada = ligarFormula(luz, 'fluxoLm', 'F * 2', { F: 600 });
    expect(ligada.ok).toBe(true);
    if (!ligada.ok) throw new Error('fórmula recusada');
    expect(ligada.luz.fluxoLm).toBe(1200);
    expect(ligada.luz.formulas).toEqual({ fluxoLm: 'F * 2' });

    const mudou = aplicarFormulas(ligada.luz, { F: 450 });
    expect(mudou.fluxoLm).toBe(900);
    expect(mudou.formulas?.fluxoLm).toBe('F * 2');

    const familia = familiaComLuzResolvida({ ...structuredClone(FAMILIA_ARMARIO), luz: ligada.luz }, { F: 450 });
    expect(familia.luz?.fluxoLm).toBe(900);
    expect(ligada.luz.fluxoLm).toBe(1200);
  });

  it('fórmula que não resulta em número aceito é recusada', () => {
    const luz = luzPadrao('spot');
    const fora = ligarFormula(luz, 'fluxoLm', 'F * 2', { F: 600_000 });
    expect(fora.ok ? null : fora.motivo).toBe('formula_fora');
    const erro = ligarFormula(luz, 'fluxoLm', 'F *', { F: 600 });
    expect(erro.ok ? null : erro.motivo).toBe('formula_invalida');
    expect(luz.formulas).toBeUndefined();
  });

  it('editar um cone à mão limpa só a fórmula daquele ângulo', () => {
    const base = luzPadrao('spot');
    const ligado = ligarFormula(base, 'coneInterno', 'A / 2', { A: 30 });
    expect(ligado.ok).toBe(true);
    if (!ligado.ok) throw new Error('fórmula do cone recusada');
    expect(ligado.luz.conesGraus).toEqual({ interno: 15, externo: 45 });

    const externo = definirCone(ligado.luz, 'coneExterno', 60);
    expect(externo.ok).toBe(true);
    if (!externo.ok) throw new Error('cone externo recusado');
    expect(externo.luz.conesGraus).toEqual({ interno: 15, externo: 60 });
    expect(externo.luz.formulas?.coneInterno).toBe('A / 2');

    const interno = definirCone(externo.luz, 'coneInterno', 20);
    expect(interno.ok).toBe(true);
    if (!interno.ok) throw new Error('cone interno recusado');
    expect(interno.luz.conesGraus).toEqual({ interno: 20, externo: 60 });
    expect(interno.luz.formulas).toBeUndefined();
  });

  it('direção nula é recusada (o contrato cairia no padrão em silêncio)', () => {
    const r = definirDirecao(luzPadrao('spot'), { x: 0, y: 0, z: 0 });
    expect(r.ok ? null : r.motivo).toBe('direcao_nula');
  });

  it('família sem luz não mostra auxiliares', () => {
    expect(luzDaFamilia(estado().familia())).toBeUndefined();
    expect(dadosAuxiliarLuz(undefined, {}, 2)).toBeNull();
  });

  it('família com spot de embutir gera auxiliar na posição e direção locais', () => {
    const spot = familiaDaBiblioteca('fam_luz_spot_embutir');
    expect(spot).toBeDefined();
    const dados = dadosAuxiliarLuz(luzDaFamilia(spot!), {}, 2);
    expect(dados).not.toBeNull();
    // z = -10 mm do catálogo (W57: a lâmpada fica 10 mm abaixo do aro, fora do volume da peça).
    expect(dados?.posicao).toEqual([0.045, 0.045, -0.01]);
    expect(dados?.direcao).toEqual({ x: 0, y: 0, z: -1 });
    expect(dados?.conesGraus).toEqual({ interno: 25, externo: 45 });
  });
});
