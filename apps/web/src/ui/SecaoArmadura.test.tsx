import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  ARMADURA_LIMITS,
  ARMADURA_PADROES,
  validarArmadura,
  type ArmaduraDef,
  type ColumnType,
} from '@hestia/model';
import { t } from '../editor/i18n.ts';
import {
  SecaoArmadura,
  adicionarPreset,
  adicionarRegraPadrao,
  alternarModoDistribuicao,
  atualizarRegra,
  comArmadura,
  definirModoDistribuicao,
  materiaisDasRegras,
  modoDistribuicao,
  presetsDoTipo,
  problemasDaRegra,
  regraPadraoDoTipo,
  removerRegra,
  resumoRegra,
  substituirRegra,
  type TipoArmaduraUI,
} from './SecaoArmadura.tsx';
import { facesDaRegra } from './ArmaduraPrevia.tsx';

const TIPOS: readonly TipoArmaduraUI[] = ['column', 'beam', 'footing', 'wall', 'floor', 'slab'];

describe('SecaoArmadura: modelos prontos', () => {
  it('todos os modelos de todos os tipos passam em validarArmadura e usam o padrão CA-50/25 mm', () => {
    for (const tipo of TIPOS) {
      const presets = presetsDoTipo(tipo);
      expect(presets.length, tipo).toBeGreaterThan(0);
      for (const p of presets) {
        expect(validarArmadura([p.regra], `preset ${p.id}`), p.id).toEqual([]);
        expect(p.regra.material).toBe(ARMADURA_PADROES.material);
        expect(p.regra.recobrimentoMm).toBe(ARMADURA_PADROES.recobrimentoMm);
      }
    }
  });

  it('pilar, viga, parede, piso/laje e sapata têm os modelos contextuais esperados', () => {
    const col = presetsDoTipo('column');
    expect(col).toHaveLength(2);
    expect(col[0]!.regra).toMatchObject({ papel: 'longitudinal', direcao: 'vertical', face: 'ambas', bitolaMm: 12.5, quantidade: 4 });
    expect(col[1]!.regra).toMatchObject({ papel: 'estribo', direcao: 'horizontal', bitolaMm: 5, espacamentoCm: 15 });

    const beam = presetsDoTipo('beam');
    expect(beam.map((p) => p.regra.face)).toEqual(['superior', 'inferior', undefined]);
    expect(beam[2]!.regra).toMatchObject({ papel: 'estribo', direcao: 'transversal', bitolaMm: 5, espacamentoCm: 15 });

    const wall = presetsDoTipo('wall');
    expect(wall).toHaveLength(6);
    expect(wall.find((p) => p.regra.papel === 'conector')!.regra).toMatchObject({ direcao: 'normal', face: 'faces', bitolaMm: 6, espacamentoCm: 30 });
    expect(wall.find((p) => p.regra.papel === 'borda')!.regra).toMatchObject({ direcao: 'vertical', bitolaMm: 10, quantidade: 2 });

    for (const tipo of ['floor', 'slab'] as const) {
      const surface = presetsDoTipo(tipo);
      expect(surface).toHaveLength(4);
      expect(surface.map((p) => [p.regra.direcao, p.regra.face])).toEqual([
        ['x', 'inferior'],
        ['y', 'inferior'],
        ['x', 'superior'],
        ['y', 'superior'],
      ]);
      expect(surface.every((p) => p.regra.bitolaMm === 8 && p.regra.espacamentoCm === 15)).toBe(true);
    }

    const footing = presetsDoTipo('footing');
    expect(footing).toHaveLength(3);
    expect(footing[0]!.regra).toMatchObject({ papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, espacamentoCm: 15 });
    expect(footing[2]!.regra).toMatchObject({ papel: 'arranque', direcao: 'vertical', bitolaMm: 12.5, quantidade: 4 });
  });

  it('aplicar preset gera regra válida e independente do modelo', () => {
    const preset = presetsDoTipo('column')[0]!;
    const lista = adicionarPreset([], preset);
    expect(lista).toHaveLength(1);
    expect(validarArmadura(lista)).toEqual([]);
    lista[0]!.bitolaMm = 20;
    expect(preset.regra.bitolaMm).toBe(12.5);
    expect(adicionarPreset(lista, presetsDoTipo('column')[1]!)).toHaveLength(2);
  });

  it('não passa do máximo de regras e "Adicionar" cria uma regra válida do tipo', () => {
    const cheio: ArmaduraDef[] = Array.from({ length: ARMADURA_LIMITS.maxRegras }, () => regraPadraoDoTipo('beam'));
    expect(adicionarPreset(cheio, presetsDoTipo('beam')[0]!)).toHaveLength(ARMADURA_LIMITS.maxRegras);
    expect(adicionarRegraPadrao(cheio, 'beam')).toHaveLength(ARMADURA_LIMITS.maxRegras);
    const nova = adicionarRegraPadrao([], 'wall');
    expect(nova).toHaveLength(1);
    expect(validarArmadura(nova)).toEqual([]);
    expect(nova[0]).toMatchObject({ papel: 'malha', direcao: 'vertical', face: 'A', bitolaMm: 8, espacamentoCm: 15 });
  });
});

describe('SecaoArmadura: edição das regras', () => {
  it('remover devolve uma lista sem o índice, sem mutar a original', () => {
    const lista = [regraPadraoDoTipo('column'), regraPadraoDoTipo('column'), regraPadraoDoTipo('column')];
    const sem = removerRegra(lista, 1);
    expect(sem).toHaveLength(2);
    expect(lista).toHaveLength(3);
    expect(removerRegra(lista, 99)).toEqual(lista);
  });

  it('alternar espaçamento/quantidade troca o campo e preserva o restante da regra (inclusive zonas)', () => {
    const base: ArmaduraDef = {
      papel: 'estribo',
      direcao: 'horizontal',
      face: 'ambas',
      bitolaMm: 5,
      espacamentoCm: 15,
      recobrimentoMm: 30,
      material: 'CA-60',
      zonas: [{ de: 0, ate: 1, espacamentoCm: 10 }],
    };
    expect(modoDistribuicao(base)).toBe('espacamento');
    const porQtd = alternarModoDistribuicao(base);
    expect(modoDistribuicao(porQtd)).toBe('quantidade');
    expect(porQtd.quantidade).toBe(4);
    expect(porQtd).not.toHaveProperty('espacamentoCm');
    expect(porQtd).toMatchObject({ bitolaMm: 5, recobrimentoMm: 30, material: 'CA-60', zonas: base.zonas });

    const porEsp = alternarModoDistribuicao(porQtd);
    expect(modoDistribuicao(porEsp)).toBe('espacamento');
    expect(porEsp.espacamentoCm).toBe(15);
    expect(porEsp).not.toHaveProperty('quantidade');
    expect(porEsp).toMatchObject({ bitolaMm: 5, recobrimentoMm: 30, material: 'CA-60', zonas: base.zonas });
  });

  it('definir modo explícito mantém o valor existente do modo escolhido', () => {
    const r: ArmaduraDef = { papel: 'malha', direcao: 'x', bitolaMm: 8, espacamentoCm: 20 };
    const q = definirModoDistribuicao(r, 'quantidade');
    expect(q.quantidade).toBe(4);
    expect(q).not.toHaveProperty('espacamentoCm');
    const r2: ArmaduraDef = { papel: 'malha', direcao: 'x', bitolaMm: 8, quantidade: 6 };
    const e = definirModoDistribuicao(r2, 'espacamento');
    expect(e.espacamentoCm).toBe(15);
    expect(e).not.toHaveProperty('quantidade');
  });

  it('substituir remove campos opcionais de verdade; atualizar faz merge do patch', () => {
    const r: ArmaduraDef = { papel: 'longitudinal', direcao: 'axial', face: 'superior', bitolaMm: 10, quantidade: 2 };
    const semFace: ArmaduraDef = { papel: 'longitudinal', direcao: 'axial', bitolaMm: 10, quantidade: 2 };
    const [sub] = substituirRegra([r], 0, semFace);
    expect(sub).not.toHaveProperty('face');
    const [merged] = atualizarRegra([r], 0, { bitolaMm: 12.5 });
    expect(merged).toEqual({ ...r, bitolaMm: 12.5 });
  });

  it('validação de bitola e limites aponta problemas legíveis e lista vazia é válida', () => {
    expect(validarArmadura([])).toEqual([]);
    expect(problemasDaRegra(regraPadraoDoTipo('column'))).toEqual([]);
    expect(problemasDaRegra({ ...regraPadraoDoTipo('column'), bitolaMm: 50 }).join(' ')).toMatch(/bitolaMm/);
    expect(problemasDaRegra({ ...regraPadraoDoTipo('column'), bitolaMm: 2 }).join(' ')).toMatch(/bitolaMm/);
    expect(problemasDaRegra({ ...regraPadraoDoTipo('wall'), espacamentoCm: 2 }).join(' ')).toMatch(/espacamentoCm/);
    expect(problemasDaRegra({ ...regraPadraoDoTipo('wall'), quantidade: 1.5 }).join(' ')).toMatch(/quantidade/);
    expect(problemasDaRegra({ ...regraPadraoDoTipo('beam'), recobrimentoMm: 5 }).join(' ')).toMatch(/recobrimentoMm/);
  });

  it('resumo legível e materiais das regras', () => {
    const r = regraPadraoDoTipo('column');
    const resumo = resumoRegra(r, (k, args) => t('pt', k, args), 'pt');
    expect(resumo).toContain('Longitudinal vertical');
    expect(resumo).toContain('Ø12,5');
    expect(resumo).toContain('4 barras');
    expect(resumo).toContain('ambas as faces');
    expect(materiaisDasRegras([r, { ...r, material: undefined }, { ...r, material: 'CA-60' }])).toEqual(['CA-50', 'CA-60']);
  });
});

describe('SecaoArmadura: preservação do tipo', () => {
  const coluna: ColumnType = {
    id: 'ct_1',
    name: 'P1 30×40',
    code: 'P1',
    description: 'Pilar de concreto',
    shape: 'rect',
    width: 0.3,
    depth: 0.4,
    materialId: 'mat_concreto',
    cost: 1200,
  };

  it('tipo sem armadura permanece idêntico (sem chave armadura) ao remover/limpar regras', () => {
    const intacto = comArmadura(coluna, []);
    expect(intacto).toEqual(coluna);
    expect('armadura' in intacto).toBe(false);
  });

  it('tipo com armadura preserva os demais campos e estrutural; remover tudo volta ao estado sem a chave', () => {
    const regras = adicionarPreset([], presetsDoTipo('column')[0]!);
    const comRegras = comArmadura(coluna, regras);
    expect(comRegras).toMatchObject({
      id: 'ct_1',
      name: 'P1 30×40',
      shape: 'rect',
      width: 0.3,
      depth: 0.4,
      materialId: 'mat_concreto',
      cost: 1200,
    });
    expect(comRegras.armadura).toHaveLength(1);
    expect(comRegras.armadura).not.toBe(regras);

    const estrutural = { id: 'wt_1', name: 'Parede de concreto', estrutural: true, armadura: regras };
    const semArmadura = comArmadura(estrutural, []);
    expect(semArmadura).toEqual({ id: 'wt_1', name: 'Parede de concreto', estrutural: true });
    expect(comArmadura(estrutural, regras)).toMatchObject({ estrutural: true, armadura: expect.any(Array) });
  });
});

describe('SecaoArmadura: renderização', () => {
  it('estado vazio mostra modelos e mensagem amigável', () => {
    const html = renderToStaticMarkup(
      createElement(SecaoArmadura, { tipo: 'column', regras: [], onChange: () => {}, idPrefix: 'teste-arm' }),
    );
    expect(html).toContain('arm-presets');
    expect(html).toContain('arm-vazio');
    expect(html).not.toContain('arm-card');
    expect(html).not.toContain('arm-resumo-rodape');
  });

  it('faces oferecidas por tipo e papel incluem as 4 faces/cantos do pilar e laterais da pele na viga', () => {
    expect(facesDaRegra('column', 'longitudinal')).toEqual(['A', 'B', 'C', 'D', 'cantos', 'ambas']);
    expect(facesDaRegra('beam', 'longitudinal')).toEqual(['superior', 'inferior', 'ambas']);
    expect(facesDaRegra('beam', 'pele')).toEqual(['laterais', 'lateralA', 'lateralB']);
    expect(facesDaRegra('wall', 'malha')).toContain('A');
    expect(facesDaRegra('slab', 'malha')).toEqual(['inferior', 'superior', 'ambas']);
  });

  it('editor interativo: prévia clicável, faces/camadas e bitola em chips, presets com miniatura e avançado', () => {
    const regras: ArmaduraDef[] = [
      { papel: 'longitudinal', direcao: 'vertical', face: 'A', bitolaMm: 12.5, quantidade: 3 },
      { papel: 'longitudinal', direcao: 'vertical', face: 'C', bitolaMm: 16, quantidade: 2, camada: 1 },
      { papel: 'estribo', direcao: 'horizontal', bitolaMm: 5, espacamentoCm: 15 },
    ];
    const html = renderToStaticMarkup(
      createElement(SecaoArmadura, { tipo: 'column', regras, onChange: () => {}, idPrefix: 'ui' }),
    );
    expect(html).toContain('arm-layout');
    expect(html).toContain('arm-previa');
    expect(html).toContain('arm-previa-svg');
    expect(html).toContain('arm-preset-card');
    expect(html).toContain('arm-mini');
    expect(html).toContain('arm-bitola-opcoes');
    expect(html).toContain('arm-stepper');
    expect(html).toContain('arm-avancado');
    expect(html).toContain('arm-previa-faces');
    expect(html).toContain('arm-previa-camadas');
    expect(html).toContain(t('pt', 'arm_face_C'));
    expect(html).toContain(t('pt', 'arm_face_D'));
    expect(html).toContain(t('pt', 'arm_face_cantos'));
    // Apenas a regra selecionada (a primeira) abre os campos; as demais ficam compactas.
    expect(html).toContain('id="ui-0-bitola"');
    expect(html).not.toContain('id="ui-1-bitola"');
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('aria-expanded="false"');
    // O desenho e as faces são alvos interativos (role=button).
    expect(html).toContain('role="button"');
    // Viga com pele mostra as faces laterais.
    const viga = renderToStaticMarkup(
      createElement(SecaoArmadura, {
        tipo: 'beam',
        regras: [{ papel: 'pele', direcao: 'vertical', face: 'laterais', bitolaMm: 6, espacamentoCm: 15 }] as ArmaduraDef[],
        onChange: () => {},
        idPrefix: 'vb',
      }),
    );
    expect(viga).toContain(t('pt', 'arm_face_laterais'));
    expect(viga).toContain(t('pt', 'arm_face_lateralA'));
    expect(viga).toContain(t('pt', 'arm_face_lateralB'));
  });

  it('com regras mostra cartão, resumo no rodapé, campos com labels e erros inline quando inválida', () => {
    const regras = adicionarPreset([], presetsDoTipo('wall')[0]!);
    const okHtml = renderToStaticMarkup(
      createElement(SecaoArmadura, { tipo: 'wall', regras, onChange: () => {}, idPrefix: 'teste-arm' }),
    );
    expect(okHtml).toContain('arm-card');
    expect(okHtml).toContain('arm-resumo-rodape');
    expect(okHtml).toContain('id="teste-arm-0-bitola"');
    expect(okHtml).toContain('id="teste-arm-0-papel"');
    expect(okHtml).not.toContain('arm-erros');

    const invalida: ArmaduraDef[] = [{ ...regras[0]!, bitolaMm: 99 }];
    const badHtml = renderToStaticMarkup(
      createElement(SecaoArmadura, { tipo: 'wall', regras: invalida, onChange: () => {}, idPrefix: 'teste-arm' }),
    );
    expect(badHtml).toContain('arm-erros');
    expect(badHtml).toContain('bitolaMm');
  });
});
