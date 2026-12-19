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
import { I18N, t } from '../editor/i18n.ts';
import {
  SecaoArmadura,
  adicionarPreset,
  adicionarRegraPadrao,
  alternarModoDistribuicao,
  atualizarRegra,
  comArmadura,
  definirGanchoExtremo,
  definirModoDistribuicao,
  materiaisDasRegras,
  modoDistribuicao,
  presetsDoTipo,
  problemasDaRegra,
  regraPadraoDoTipo,
  removerRegra,
  resumoRegra,
  substituirRegra,
  definirModoTerminoArranque,
  normalizarRegraParaPapel,
  valorGanchoExtremoUI,
  type TipoArmaduraUI,
} from './SecaoArmadura.tsx';
import { PAPEIS_POR_TIPO, especificacaoPapel, facesDaRegra, modoTerminoArranque } from './ArmaduraPrevia.tsx';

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
    expect(beam.map((p) => p.regra.face)).toEqual(['superior', 'inferior', undefined, 'laterais']);
    expect(beam[2]!.regra).toMatchObject({ papel: 'estribo', direcao: 'transversal', bitolaMm: 5, espacamentoCm: 15 });
    expect(beam[3]!.regra).toMatchObject({ papel: 'pele', direcao: 'vertical', face: 'laterais', bitolaMm: 6.3, espacamentoCm: 20 });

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
    expect(footing).toHaveLength(6);
    expect(footing.map((p) => p.id)).toEqual([
      'footing-bottom-x',
      'footing-bottom-y',
      'footing-top-x',
      'footing-top-y',
      'footing-starter',
      'footing-edge',
    ]);
    expect(footing[0]!.regra).toMatchObject({ papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, espacamentoCm: 15 });
    expect(footing[2]!.regra).toMatchObject({ papel: 'malha', direcao: 'x', face: 'superior', bitolaMm: 10, espacamentoCm: 15 });
    expect(footing[3]!.regra).toMatchObject({ papel: 'malha', direcao: 'y', face: 'superior', bitolaMm: 10, espacamentoCm: 15 });
    expect(footing[4]!.regra).toMatchObject({ papel: 'arranque', direcao: 'vertical', bitolaMm: 12.5, quantidade: 4 });
    expect(footing[5]!.regra).toMatchObject({ papel: 'estribo', bitolaMm: 10, quantidade: 2 });
    expect(footing[5]!.regra).not.toHaveProperty('direcao');
    expect(footing[5]!.regra).not.toHaveProperty('face');
    expect(footing[5]!.regra).not.toHaveProperty('espacamentoCm');
    expect(t('pt', 'arm_preset_footing_edge')).toBe('Estribo perimetral');
    expect(PAPEIS_POR_TIPO.footing).toEqual(['malha', 'arranque', 'estribo']);
  });

  it('especificações da sapata: estribo perimetral e borda legado equivalentes, malha com ganchos', () => {
    const estribo = especificacaoPapel('footing', 'estribo');
    expect(estribo).toMatchObject({
      faces: [],
      ganchos: ['', '0', '90', '135', '180'],
      distribuicao: true,
      camada: false,
      folga: false,
      direcoes: [],
    });
    expect(especificacaoPapel('footing', 'borda')).toEqual(estribo);
    expect(especificacaoPapel('footing', 'malha').ganchos).toEqual(['', '0', '90', '135', '180']);
    expect(especificacaoPapel('footing', 'arranque').ganchos).toEqual(['', '0']);
    expect(especificacaoPapel('floor', 'malha').ganchos).toEqual(['', '0', '90', '135', '180']);
    expect(especificacaoPapel('slab', 'malha').ganchos).toEqual(['', '0', '90', '135', '180']);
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
    expect(facesDaRegra('column', 'estribo')).toEqual([]);
    expect(facesDaRegra('beam', 'longitudinal')).toEqual(['superior', 'inferior', 'ambas']);
    expect(facesDaRegra('beam', 'pele')).toEqual(['laterais', 'lateralA', 'lateralB']);
    expect(facesDaRegra('beam', 'estribo')).toEqual([]);
    expect(facesDaRegra('wall', 'malha')).toContain('A');
    expect(facesDaRegra('wall', 'conector')).toEqual([]);
    expect(facesDaRegra('footing', 'arranque')).toEqual([]);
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


const renderArm = (
  tipo: TipoArmaduraUI,
  regras: readonly ArmaduraDef[],
  extra: Record<string, unknown> = {},
): string =>
  renderToStaticMarkup(
    createElement(SecaoArmadura, { tipo, regras, onChange: () => {}, idPrefix: 'ctx', ...extra }),
  );

const regraBase = (r: Partial<ArmaduraDef> & Pick<ArmaduraDef, 'papel'>): ArmaduraDef => ({
  bitolaMm: 10,
  recobrimentoMm: 25,
  material: 'CA-50',
  ...r,
});

const contem = (html: string, trecho: string): boolean => html.includes(trecho);
const svgPrevia = (html: string): string => /<svg[^>]*class="arm-previa-svg"[\s\S]*?<\/svg>/.exec(html)?.[0] ?? '';
const opcoesDeSelect = (html: string, id: string): string[] => {
  const bloco = new RegExp(`<select id="${id}"[^>]*>([\\s\\S]*?)<\\/select>`).exec(html)?.[1] ?? '';
  return [...bloco.matchAll(/<option value="([^"]*)"/g)].map((m) => m[1]!);
};
const textosDeSelect = (html: string, id: string): string[] => {
  const bloco = new RegExp(`<select id="${id}"[^>]*>([\\s\\S]*?)<\\/select>`).exec(html)?.[1] ?? '';
  return [...bloco.matchAll(/<option value="[^"]*"[^>]*>([^<]*)<\/option>/g)].map((m) => m[1]!);
};

describe('SecaoArmadura: agrupamento por papel', () => {
  it('agrupa cartões por papel na ordem de PAPEIS_POR_TIPO, com cabeçalho e contagem, preservando o índice original', () => {
    const regras: ArmaduraDef[] = [
      regraBase({ papel: 'longitudinal', direcao: 'vertical', face: 'A', quantidade: 2 }),
      regraBase({ papel: 'estribo', direcao: 'horizontal', espacamentoCm: 15, bitolaMm: 5 }),
      regraBase({ papel: 'longitudinal', direcao: 'vertical', face: 'C', quantidade: 2 }),
    ];
    const html = renderArm('column', regras);
    const posLong = html.indexOf('data-grupo="longitudinal"');
    const posEst = html.indexOf('data-grupo="estribo"');
    expect(posLong).toBeGreaterThanOrEqual(0);
    expect(posEst).toBeGreaterThan(posLong);
    expect(html).toContain(t('pt', 'arm_papel_longitudinal'));
    expect(html).toContain(t('pt', 'arm_papel_estribo'));
    expect(html).toMatch(/data-grupo="longitudinal"[\s\S]*?arm-grupo-contagem">2</);
    expect(html).toMatch(/data-grupo="estribo"[\s\S]*?arm-grupo-contagem">1</);
    // Índices originais preservados nos ids/aria (regra 1 ativa = índice 0; regra 2 = índice 1; regra 3 = índice 2).
    expect(contem(html, 'id="ctx-0-bitola"')).toBe(true);
    expect(contem(html, 'aria-label="Remover regra 1"')).toBe(true);
    expect(contem(html, 'aria-label="Remover regra 2"')).toBe(true);
    expect(contem(html, 'aria-label="Remover regra 3"')).toBe(true);
    expect(contem(html, 'arm-card')).toBe(true);
  });

  it('viga inclui o grupo Pele e oferece pele no seletor de papel', () => {
    const html = renderArm('beam', [
      regraBase({ papel: 'pele', direcao: 'vertical', face: 'laterais', bitolaMm: 6, espacamentoCm: 15 }),
      regraBase({ papel: 'longitudinal', direcao: 'axial', face: 'superior', quantidade: 2 }),
    ]);
    expect(contem(html, 'data-grupo="pele"')).toBe(true);
    expect(contem(html, t('pt', 'arm_papel_pele'))).toBe(true);
    expect(html.indexOf('data-grupo="longitudinal"')).toBeLessThan(html.indexOf('data-grupo="pele"'));
  });
});

describe('SecaoArmadura: opções contextuais por tipo+papel', () => {
  it('pilar longitudinal: direção fixa vertical, faces A/B/C/D/cantos/perímetro, camada/folga e ganchos topo/pé', () => {
    const html = renderArm('column', [regraBase({ papel: 'longitudinal', direcao: 'vertical', face: 'ambas', quantidade: 4, bitolaMm: 12.5 })]);
    expect(contem(html, 'data-direcao-fixa="vertical"')).toBe(true);
    expect(contem(html, 'id="ctx-0-direcao"')).toBe(false);
    expect(contem(html, 'id="ctx-0-face"')).toBe(true);
    expect(opcoesDeSelect(html, 'ctx-0-face')).toEqual(['A', 'B', 'C', 'D', 'cantos', 'ambas']);
    expect(textosDeSelect(html, 'ctx-0-face')).toContain(t('pt', 'arm_face_ambas_perimetro'));
    expect(contem(html, 'id="ctx-0-gancho"')).toBe(false);
    expect(contem(html, 'id="ctx-0-gancho-fim"')).toBe(true);
    expect(contem(html, 'id="ctx-0-gancho-inicio"')).toBe(true);
    expect(opcoesDeSelect(html, 'ctx-0-gancho-fim')).toEqual(['', '0', '90', '135', '180']);
    expect(opcoesDeSelect(html, 'ctx-0-gancho-inicio')).toEqual(['', '0', '90', '135', '180']);
    expect(contem(html, t('pt', 'arm_gancho_topo'))).toBe(true);
    expect(contem(html, t('pt', 'arm_gancho_pe'))).toBe(true);
    expect(contem(html, 'id="ctx-0-camada"')).toBe(true);
    expect(contem(html, 'id="ctx-0-folga"')).toBe(true);
    expect(contem(html, 'id="ctx-0-modo"')).toBe(true);
  });

  it('pilar longitudinal: fallback visual ao gancho legado e gravação por extremidade', () => {
    const legado = regraBase({ papel: 'longitudinal', direcao: 'vertical', face: 'ambas', quantidade: 4, gancho: 90 });
    const html = renderArm('column', [legado]);
    expect(textosDeSelect(html, 'ctx-0-gancho-fim')[Number(opcoesDeSelect(html, 'ctx-0-gancho-fim').indexOf('90'))]).toBe('90°');
    expect((html.match(/<option[^>]*value="90"[^>]*selected/g) ?? []).length).toBe(2);
    expect(html.match(/data-gancho-herdado="90"/g) ?? []).toHaveLength(2);
    expect(valorGanchoExtremoUI(legado, 'ganchoFim')).toEqual({ valor: '90', herdado: '90' });
    expect(valorGanchoExtremoUI(legado, 'ganchoInicio')).toEqual({ valor: '90', herdado: '90' });

    const comFim = definirGanchoExtremo(legado, 'ganchoFim', '135');
    expect(comFim.ganchoFim).toBe(135);
    expect(comFim.gancho).toBe(90);
    expect(comFim).not.toHaveProperty('ganchoInicio');
    expect(valorGanchoExtremoUI(comFim, 'ganchoFim')).toEqual({ valor: '135', herdado: null });
    expect(valorGanchoExtremoUI(comFim, 'ganchoInicio')).toEqual({ valor: '90', herdado: '90' });

    const comPe = definirGanchoExtremo(comFim, 'ganchoInicio', '0');
    expect(comPe.ganchoInicio).toBe(0);
    expect(valorGanchoExtremoUI(comPe, 'ganchoInicio')).toEqual({ valor: '0', herdado: null });

    const semFim = definirGanchoExtremo(comFim, 'ganchoFim', '');
    expect(semFim).not.toHaveProperty('ganchoFim');
    expect(semFim.gancho).toBe(90);
    const comSoPe = definirGanchoExtremo(legado, 'ganchoInicio', '0');
    const htmlCfg = renderArm('column', [comSoPe]);
    expect(contem(htmlCfg, 'id="ctx-0-gancho-inicio"')).toBe(true);
    expect((htmlCfg.match(/<option[^>]*value="90"[^>]*selected/g) ?? []).length).toBe(1);
  });

  it('pilar estribo: direção horizontal fixa, sem face/camada/folga e gancho completo', () => {
    const html = renderArm('column', [regraBase({ papel: 'estribo', direcao: 'horizontal', espacamentoCm: 15, bitolaMm: 5 })]);
    expect(contem(html, 'data-direcao-fixa="horizontal"')).toBe(true);
    expect(contem(html, 'id="ctx-0-face"')).toBe(false);
    expect(contem(html, 'id="ctx-0-camada"')).toBe(false);
    expect(contem(html, 'id="ctx-0-folga"')).toBe(false);
    expect(contem(html, 'id="ctx-0-gancho"')).toBe(true);
    expect(opcoesDeSelect(html, 'ctx-0-gancho')).toEqual(['', '0', '90', '135', '180']);
    expect(textosDeSelect(html, 'ctx-0-gancho')).toContain('135°');
    expect(contem(html, 'id="ctx-0-modo"')).toBe(true);
  });

  it('viga longitudinal/estribo/pele: direções fixas, faces certas, pele sem gancho e com camada/folga', () => {
    const longHtml = renderArm('beam', [regraBase({ papel: 'longitudinal', direcao: 'axial', face: 'superior', quantidade: 2 })]);
    expect(contem(longHtml, 'data-direcao-fixa="axial"')).toBe(true);
    expect(contem(longHtml, 'id="ctx-0-direcao"')).toBe(false);
    expect(opcoesDeSelect(longHtml, 'ctx-0-face')).toEqual(['superior', 'inferior', 'ambas']);
    expect(contem(longHtml, 'id="ctx-0-camada"')).toBe(true);
    expect(contem(longHtml, 'id="ctx-0-folga"')).toBe(true);
    expect(contem(longHtml, 'id="ctx-0-gancho"')).toBe(false);
    expect(contem(longHtml, 'id="ctx-0-gancho-inicio"')).toBe(true);
    expect(contem(longHtml, 'id="ctx-0-gancho-fim"')).toBe(true);
    expect(contem(longHtml, t('pt', 'arm_gancho_ext_a'))).toBe(true);
    expect(contem(longHtml, t('pt', 'arm_gancho_ext_b'))).toBe(true);
    expect(opcoesDeSelect(longHtml, 'ctx-0-gancho-inicio')).toEqual(['', '0', '90', '135', '180']);
    expect(opcoesDeSelect(longHtml, 'ctx-0-gancho-fim')).toEqual(['', '0', '90', '135', '180']);

    const estHtml = renderArm('beam', [regraBase({ papel: 'estribo', direcao: 'transversal', espacamentoCm: 15, bitolaMm: 5 })]);
    expect(contem(estHtml, 'data-direcao-fixa="transversal"')).toBe(true);
    expect(contem(estHtml, 'id="ctx-0-face"')).toBe(false);
    expect(contem(estHtml, 'id="ctx-0-camada"')).toBe(false);
    expect(contem(estHtml, 'id="ctx-0-folga"')).toBe(false);
    expect(contem(estHtml, 'id="ctx-0-gancho"')).toBe(true);

    const peleHtml = renderArm('beam', [regraBase({ papel: 'pele', direcao: 'vertical', face: 'laterais', bitolaMm: 6, espacamentoCm: 15 })]);
    expect(contem(peleHtml, 'data-direcao-fixa="vertical"')).toBe(true);
    expect(opcoesDeSelect(peleHtml, 'ctx-0-face')).toEqual(['laterais', 'lateralA', 'lateralB']);
    expect(contem(peleHtml, 'id="ctx-0-gancho"')).toBe(false);
    expect(contem(peleHtml, 'id="ctx-0-camada"')).toBe(true);
    expect(contem(peleHtml, 'id="ctx-0-folga"')).toBe(true);
    expect(contem(peleHtml, 'id="ctx-0-modo"')).toBe(true);
  });

  it('sapata malha/arranque/estribo perimetral/borda legado: opções contextuais e sem campos inertes', () => {
    const malhaHtml = renderArm('footing', [regraBase({ papel: 'malha', direcao: 'x', face: 'inferior', espacamentoCm: 15 })]);
    expect(opcoesDeSelect(malhaHtml, 'ctx-0-direcao')).toEqual(['x', 'y']);
    expect(opcoesDeSelect(malhaHtml, 'ctx-0-face')).toEqual(['inferior', 'superior', 'ambas']);
    expect(contem(malhaHtml, 'id="ctx-0-face"')).toBe(true);
    expect(contem(malhaHtml, 'id="ctx-0-camada"')).toBe(true);
    expect(contem(malhaHtml, 'id="ctx-0-folga"')).toBe(false);
    expect(contem(malhaHtml, 'id="ctx-0-gancho"')).toBe(true);
    expect(opcoesDeSelect(malhaHtml, 'ctx-0-gancho')).toEqual(['', '0', '90', '135', '180']);
    expect(contem(malhaHtml, 'id="ctx-0-modo"')).toBe(true);

    const arrHtml = renderArm('footing', [regraBase({ papel: 'arranque', direcao: 'vertical', quantidade: 4, bitolaMm: 12.5 })]);
    expect(contem(arrHtml, 'data-direcao-fixa="vertical"')).toBe(true);
    expect(contem(arrHtml, 'id="ctx-0-face"')).toBe(false);
    expect(contem(arrHtml, 'id="ctx-0-camada"')).toBe(false);
    expect(contem(arrHtml, 'id="ctx-0-folga"')).toBe(false);
    expect(contem(arrHtml, 'id="ctx-0-gancho"')).toBe(true);
    expect(opcoesDeSelect(arrHtml, 'ctx-0-gancho')).toEqual(['', '0']);
    expect(textosDeSelect(arrHtml, 'ctx-0-gancho')).toEqual([t('pt', 'arm_gancho_auto_90'), t('pt', 'arm_gancho_reta')]);
    expect(contem(arrHtml, 'data-termino="arranque"')).toBe(true);
    expect(contem(arrHtml, t('pt', 'arm_termo_titulo'))).toBe(true);
    expect(contem(arrHtml, 'id="ctx-0-modo"')).toBe(true);

    for (const papel of ['estribo', 'borda'] as const) {
      const perimHtml = renderArm('footing', [regraBase({ papel, face: 'ambas', bitolaMm: 10 })]);
      expect(contem(perimHtml, 'id="ctx-0-direcao"')).toBe(false);
      expect(contem(perimHtml, 'data-direcao-fixa')).toBe(false);
      expect(contem(perimHtml, 'id="ctx-0-face"')).toBe(false);
      expect(opcoesDeSelect(perimHtml, 'ctx-0-gancho')).toEqual(['', '0', '90', '135', '180']);
      expect(textosDeSelect(perimHtml, 'ctx-0-gancho')[0]).toBe(t('pt', 'arm_gancho_auto'));
      expect(contem(perimHtml, 'id="ctx-0-camada"')).toBe(false);
      expect(contem(perimHtml, 'id="ctx-0-folga"')).toBe(false);
      expect(contem(perimHtml, 'id="ctx-0-modo"')).toBe(true);
      expect(contem(perimHtml, 'id="ctx-0-valor"')).toBe(true);
      expect(contem(perimHtml, t('pt', 'arm_papel_estribo_perimetral'))).toBe(true);
    }
    const estriboHtml = renderArm('footing', [regraBase({ papel: 'estribo', face: 'ambas', bitolaMm: 10 })]);
    expect(opcoesDeSelect(estriboHtml, 'ctx-0-papel')).toEqual(['malha', 'arranque', 'estribo']);
    const bordaHtml = renderArm('footing', [regraBase({ papel: 'borda', face: 'ambas', bitolaMm: 10 })]);
    expect(opcoesDeSelect(bordaHtml, 'ctx-0-papel')).toEqual(['malha', 'arranque', 'estribo', 'borda']);
  });

  it('parede malha/conector/borda/abertura: opções contextuais e sem folga/face inertes', () => {
    const malhaHtml = renderArm('wall', [regraBase({ papel: 'malha', direcao: 'vertical', face: 'A', espacamentoCm: 15, bitolaMm: 8 })]);
    expect(opcoesDeSelect(malhaHtml, 'ctx-0-direcao')).toEqual(['vertical', 'horizontal']);
    expect(contem(malhaHtml, 'id="ctx-0-face"')).toBe(true);
    expect(contem(malhaHtml, 'id="ctx-0-camada"')).toBe(true);
    expect(contem(malhaHtml, 'id="ctx-0-folga"')).toBe(false);
    expect(contem(malhaHtml, 'id="ctx-0-gancho"')).toBe(true);

    const conHtml = renderArm('wall', [regraBase({ papel: 'conector', direcao: 'normal', face: 'faces', espacamentoCm: 30, bitolaMm: 6 })]);
    expect(contem(conHtml, 'data-direcao-fixa="normal"')).toBe(true);
    expect(contem(conHtml, 'id="ctx-0-face"')).toBe(false);
    expect(contem(conHtml, 'id="ctx-0-camada"')).toBe(false);
    expect(contem(conHtml, 'id="ctx-0-folga"')).toBe(false);
    expect(opcoesDeSelect(conHtml, 'ctx-0-gancho')).toEqual(['', '0', '90']);

    for (const papel of ['borda', 'abertura'] as const) {
      const h = renderArm('wall', [regraBase({ papel, direcao: 'vertical', face: 'ambas', bitolaMm: 10, quantidade: 2 })]);
      expect(contem(h, 'data-direcao-fixa="vertical"')).toBe(true);
      expect(contem(h, 'id="ctx-0-face"')).toBe(true);
      expect(contem(h, 'id="ctx-0-camada"')).toBe(false);
      expect(contem(h, 'id="ctx-0-folga"')).toBe(false);
      expect(contem(h, 'id="ctx-0-gancho"')).toBe(true);
      expect(contem(h, 'id="ctx-0-modo"')).toBe(false);
    }
  });

  it('piso/laje malha e borda: X/Y, camada sem folga, malha com gancho e borda sem direção/distribuição', () => {
    for (const tipo of ['floor', 'slab'] as const) {
      const malhaHtml = renderArm(tipo, [regraBase({ papel: 'malha', direcao: 'x', face: 'inferior', espacamentoCm: 15, bitolaMm: 8 })]);
      expect(opcoesDeSelect(malhaHtml, 'ctx-0-direcao')).toEqual(['x', 'y']);
      expect(contem(malhaHtml, 'id="ctx-0-face"')).toBe(true);
      expect(contem(malhaHtml, 'id="ctx-0-camada"')).toBe(true);
      expect(contem(malhaHtml, 'id="ctx-0-folga"')).toBe(false);
      expect(contem(malhaHtml, 'id="ctx-0-gancho"')).toBe(true);
      expect(opcoesDeSelect(malhaHtml, 'ctx-0-gancho')).toEqual(['', '0', '90', '135', '180']);
      expect(contem(malhaHtml, 'id="ctx-0-modo"')).toBe(true);

      const bordaHtml = renderArm(tipo, [regraBase({ papel: 'borda', face: 'ambas', bitolaMm: 10 })]);
      expect(contem(bordaHtml, 'id="ctx-0-direcao"')).toBe(false);
      expect(contem(bordaHtml, 'data-direcao-fixa')).toBe(false);
      expect(contem(bordaHtml, 'id="ctx-0-face"')).toBe(true);
      expect(contem(bordaHtml, 'id="ctx-0-camada"')).toBe(false);
      expect(contem(bordaHtml, 'id="ctx-0-folga"')).toBe(false);
      expect(contem(bordaHtml, 'id="ctx-0-gancho"')).toBe(false);
      expect(contem(bordaHtml, 'id="ctx-0-modo"')).toBe(false);
    }
  });

  it('regras antigas com campos inertes abrem normalmente sem mutar a regra', () => {
    const legado = regraBase({
      papel: 'estribo',
      direcao: 'vertical',
      face: 'A',
      camada: 2,
      folgaCamadaMm: 20,
      espacamentoCm: 15,
      bitolaMm: 5,
    });
    const antes = JSON.stringify(legado);
    const html = renderArm('column', [legado]);
    expect(JSON.stringify(legado)).toBe(antes);
    expect(contem(html, 'data-direcao-fixa="horizontal"')).toBe(true);
    expect(contem(html, 'id="ctx-0-face"')).toBe(false);
    expect(contem(html, 'id="ctx-0-camada"')).toBe(false);
    expect(contem(html, 'id="ctx-0-folga"')).toBe(false);
  });
});

describe('SecaoArmadura: término do arranque de sapata', () => {
  const niveis = [
    { id: 'lv1', name: 'Térreo', elevation: 0 },
    { id: 'lv2', name: 'Pavimento 1', elevation: 3 },
  ];

  it('oferece modo legado, nível + deslocamento e altura fixa com campos coerentes', () => {
    const legadoHtml = renderArm('footing', [regraBase({ papel: 'arranque', bitolaMm: 12.5, quantidade: 4 })], { niveis });
    expect(contem(legadoHtml, t('pt', 'arm_termo_legado'))).toBe(true);
    expect(contem(legadoHtml, t('pt', 'arm_termo_nivel'))).toBe(true);
    expect(contem(legadoHtml, t('pt', 'arm_termo_altura'))).toBe(true);
    expect(contem(legadoHtml, 'id="ctx-0-arranque-nivel"')).toBe(false);
    expect(contem(legadoHtml, 'id="ctx-0-arranque-deslocamento"')).toBe(false);
    expect(contem(legadoHtml, 'id="ctx-0-arranque-altura"')).toBe(false);

    const nivelHtml = renderArm('footing', [regraBase({
      papel: 'arranque',
      bitolaMm: 12.5,
      quantidade: 4,
      arranqueNivelId: 'lv2',
      arranqueDeslocamentoM: 0.5,
    })], { niveis });
    expect(opcoesDeSelect(nivelHtml, 'ctx-0-arranque-nivel')).toEqual(['lv1', 'lv2']);
    expect(textosDeSelect(nivelHtml, 'ctx-0-arranque-nivel')).toEqual(['Térreo', 'Pavimento 1']);
    expect(contem(nivelHtml, 'id="ctx-0-arranque-deslocamento"')).toBe(true);
    expect(contem(nivelHtml, 'id="ctx-0-arranque-altura"')).toBe(false);
    expect(contem(nivelHtml, t('pt', 'arm_termo_nivel_campo'))).toBe(true);
    expect(contem(nivelHtml, t('pt', 'arm_termo_deslocamento'))).toBe(true);

    const alturaHtml = renderArm('footing', [regraBase({
      papel: 'arranque',
      bitolaMm: 12.5,
      quantidade: 4,
      arranqueAlturaM: 1.25,
    })], { niveis });
    expect(contem(alturaHtml, 'id="ctx-0-arranque-altura"')).toBe(true);
    expect(contem(alturaHtml, 'id="ctx-0-arranque-nivel"')).toBe(false);
    expect(contem(alturaHtml, 'id="ctx-0-arranque-deslocamento"')).toBe(false);
    expect(contem(alturaHtml, t('pt', 'arm_termo_altura_campo'))).toBe(true);
  });

  it('ajuda pura de término e normalização de papel não gravam campos inertes', () => {
    const base = regraBase({ papel: 'arranque', bitolaMm: 12.5, quantidade: 4 });
    expect(modoTerminoArranque(base)).toBe('legado');
    const nivel = definirModoTerminoArranque(base, 'nivel', niveis);
    expect(nivel).toMatchObject({ arranqueNivelId: 'lv1' });
    expect(nivel).not.toHaveProperty('arranqueAlturaM');
    expect(modoTerminoArranque(nivel)).toBe('nivel');
    const nivelComDesloc = definirModoTerminoArranque({ ...nivel, arranqueNivelId: 'lv2', arranqueDeslocamentoM: 0.2 }, 'nivel', niveis);
    expect(nivelComDesloc).toMatchObject({ arranqueNivelId: 'lv2', arranqueDeslocamentoM: 0.2 });
    const altura = definirModoTerminoArranque(nivel, 'altura', niveis);
    expect(altura).toMatchObject({ arranqueAlturaM: 1 });
    expect(altura).not.toHaveProperty('arranqueNivelId');
    expect(altura).not.toHaveProperty('arranqueDeslocamentoM');
    expect(modoTerminoArranque(altura)).toBe('altura');
    const legado = definirModoTerminoArranque(altura, 'legado', niveis);
    expect(legado).not.toHaveProperty('arranqueAlturaM');
    expect(modoTerminoArranque(legado)).toBe('legado');
  });

  it('normalizarRegraParaPapel limpa/normaliza direção, face, gancho, camada, folga e término', () => {
    const vigaLong = regraBase({
      papel: 'longitudinal',
      direcao: 'axial',
      face: 'superior',
      quantidade: 2,
      camada: 1,
      folgaCamadaMm: 20,
      gancho: 90,
    });
    const vigaEstribo = normalizarRegraParaPapel('beam', vigaLong, 'estribo');
    expect(vigaEstribo).toMatchObject({ papel: 'estribo', direcao: 'transversal' });
    expect(vigaEstribo).not.toHaveProperty('face');
    expect(vigaEstribo).not.toHaveProperty('camada');
    expect(vigaEstribo).not.toHaveProperty('folgaCamadaMm');
    expect(vigaEstribo.gancho).toBe(90);
    const vigaPele = normalizarRegraParaPapel('beam', vigaLong, 'pele');
    expect(vigaPele).toMatchObject({ papel: 'pele', direcao: 'vertical', face: 'laterais', camada: 1, folgaCamadaMm: 20 });
    expect(vigaPele).not.toHaveProperty('gancho');
    const vigaFaceInvalida = normalizarRegraParaPapel('beam', { ...vigaLong, face: 'A' }, 'longitudinal');
    expect(vigaFaceInvalida.face).toBe('superior');

    const colEstribo = normalizarRegraParaPapel('column', regraBase({
      papel: 'longitudinal',
      direcao: 'vertical',
      face: 'A',
      camada: 2,
      folgaCamadaMm: 15,
      quantidade: 4,
    }), 'estribo');
    expect(colEstribo).toMatchObject({ papel: 'estribo', direcao: 'horizontal' });
    expect(colEstribo).not.toHaveProperty('face');
    expect(colEstribo).not.toHaveProperty('camada');
    expect(colEstribo).not.toHaveProperty('folgaCamadaMm');

    const sapataMalha = normalizarRegraParaPapel('footing', {
      ...regraBase({ papel: 'arranque', bitolaMm: 12.5, quantidade: 4 }),
      arranqueNivelId: 'lv1',
      arranqueDeslocamentoM: 0.1,
      gancho: 90,
    }, 'malha');
    expect(sapataMalha).toMatchObject({ papel: 'malha', direcao: 'x', face: 'inferior', gancho: 90 });
    expect(sapataMalha).not.toHaveProperty('arranqueNivelId');
    expect(sapataMalha).not.toHaveProperty('arranqueDeslocamentoM');

    const sapataBorda = normalizarRegraParaPapel('footing', regraBase({
      papel: 'malha',
      direcao: 'y',
      face: 'superior',
      camada: 1,
    }), 'borda');
    expect(sapataBorda).toMatchObject({ papel: 'borda' });
    expect(sapataBorda).not.toHaveProperty('face');
    expect(sapataBorda).not.toHaveProperty('direcao');
    expect(sapataBorda).not.toHaveProperty('camada');

    const sapataEstribo = normalizarRegraParaPapel('footing', regraBase({
      papel: 'malha',
      direcao: 'y',
      face: 'inferior',
      camada: 2,
      folgaCamadaMm: 15,
      gancho: 135,
      ganchoInicio: 0,
      ganchoFim: 90,
    }), 'estribo');
    expect(sapataEstribo).toMatchObject({ papel: 'estribo', gancho: 135 });
    expect(sapataEstribo).not.toHaveProperty('face');
    expect(sapataEstribo).not.toHaveProperty('direcao');
    expect(sapataEstribo).not.toHaveProperty('camada');
    expect(sapataEstribo).not.toHaveProperty('folgaCamadaMm');
    expect(sapataEstribo).not.toHaveProperty('ganchoInicio');
    expect(sapataEstribo).not.toHaveProperty('ganchoFim');

    const vigaComExtremos = normalizarRegraParaPapel('beam', regraBase({
      papel: 'estribo',
      direcao: 'transversal',
      espacamentoCm: 15,
      bitolaMm: 5,
      ganchoInicio: 0,
      ganchoFim: 135,
    }), 'longitudinal');
    expect(vigaComExtremos).toMatchObject({ papel: 'longitudinal', ganchoInicio: 0, ganchoFim: 135 });
    const vigaPeleLimpa = normalizarRegraParaPapel('beam', vigaComExtremos, 'pele');
    expect(vigaPeleLimpa).not.toHaveProperty('gancho');
    expect(vigaPeleLimpa).not.toHaveProperty('ganchoInicio');
    expect(vigaPeleLimpa).not.toHaveProperty('ganchoFim');
    const colEstriboLimpa = normalizarRegraParaPapel('column', regraBase({
      papel: 'longitudinal',
      direcao: 'vertical',
      face: 'ambas',
      quantidade: 4,
      gancho: 90,
      ganchoInicio: 0,
      ganchoFim: 135,
    }), 'estribo');
    expect(colEstriboLimpa).toMatchObject({ papel: 'estribo', direcao: 'horizontal', gancho: 90 });
    expect(colEstriboLimpa).not.toHaveProperty('ganchoInicio');
    expect(colEstriboLimpa).not.toHaveProperty('ganchoFim');
  });
});

describe('ArmaduraPrevia: mapeamento fiel (geometria real, camadas, circular e sapata)', () => {
  it('pilar circular desenha concreto circular, estribo circular com gancho e barras no círculo interno', () => {
    const regras: ArmaduraDef[] = [
      regraBase({ papel: 'longitudinal', direcao: 'vertical', face: 'ambas', bitolaMm: 16, quantidade: 8 }),
      regraBase({ papel: 'estribo', direcao: 'horizontal', bitolaMm: 5, quantidade: 5 }),
    ];
    const html = renderArm('column', regras, {
      geometria: { shape: 'round', widthM: 0.4, depthM: 0.4 },
    });
    expect(contem(html, 'data-geometria="round"')).toBe(true);
    expect(contem(html, 'data-forma="round"')).toBe(true);
    expect(contem(html, 'data-estribo="circular"')).toBe(true);
    expect(contem(html, 'data-gancho="135"')).toBe(true);
    expect(html).toMatch(/<circle[^>]*class="arm-svg-concreto"[^>]*data-forma="round"|data-forma="round"[^>]*class="arm-svg-concreto"/);
    const dots = svgPrevia(html).match(/class="arm-svg-dot arm-svg-c-longitudinal/g) ?? [];
    expect(dots.length).toBe(8);
    expect(contem(html, 'data-papel="longitudinal"')).toBe(true);
    expect(contem(html, 'data-camada="0"')).toBe(true);
  });

  it('pilar retangular posiciona camadas pelo Δ real (bitola anterior + folga) e não por inset exagerado', () => {
    const regras: ArmaduraDef[] = [
      regraBase({ papel: 'longitudinal', direcao: 'vertical', face: 'A', bitolaMm: 12.5, quantidade: 1, camada: 0 }),
      regraBase({ papel: 'longitudinal', direcao: 'vertical', face: 'A', bitolaMm: 16, quantidade: 1, camada: 1 }),
    ];
    const html = renderArm('column', regras, {
      geometria: { shape: 'rect', widthM: 0.3, depthM: 0.4 },
    });
    expect(contem(html, 'data-geometria="real"')).toBe(true);
    const bloco0 = /data-papel="longitudinal"[^>]*data-face="A"[^>]*data-camada="0"[^>]*>([\s\S]*?)<\/g>/.exec(html)?.[1] ?? '';
    const bloco1 = /data-papel="longitudinal"[^>]*data-face="A"[^>]*data-camada="1"[^>]*>([\s\S]*?)<\/g>/.exec(html)?.[1] ?? '';
    const cx0 = Number(/<circle[^>]*cx="([\d.]+)"/.exec(bloco0)?.[1]);
    const cx1 = Number(/<circle[^>]*cx="([\d.]+)"/.exec(bloco1)?.[1]);
    expect(Number.isFinite(cx0)).toBe(true);
    expect(Number.isFinite(cx1)).toBe(true);
    // Escala real: min(86/0.3, 104/0.4) = 260 px/m. Δ = 12,5 mm + 10 mm = 22,5 mm → 5,85 px (mais o raio 16 vs 12,5).
    const escala = 260;
    const deltaEsperado = (0.0125 + 0.01 + (0.016 - 0.0125) / 2) * escala;
    expect(cx1 - cx0).toBeCloseTo(deltaEsperado, 1);
    expect(cx1 - cx0).toBeLessThan(12);
  });

  it('viga ambas replica a quantidade em superior/inferior, camada usa Δ real e pele fica nas laterais', () => {
    const regras: ArmaduraDef[] = [
      regraBase({ papel: 'longitudinal', direcao: 'axial', face: 'ambas', bitolaMm: 10, quantidade: 2, camada: 0 }),
      regraBase({ papel: 'longitudinal', direcao: 'axial', face: 'superior', bitolaMm: 12.5, quantidade: 2, camada: 1 }),
      regraBase({ papel: 'estribo', direcao: 'transversal', bitolaMm: 5, quantidade: 5 }),
      regraBase({ papel: 'pele', direcao: 'vertical', face: 'laterais', bitolaMm: 6, espacamentoCm: 20 }),
    ];
    const html = renderArm('beam', regras, {
      geometria: { shape: 'rect', widthM: 0.15, depthM: 0.4 },
    });
    const preview = svgPrevia(html);
    const dotsLong = preview.match(/class="arm-svg-dot arm-svg-c-longitudinal/g) ?? [];
    expect(dotsLong.length).toBe(6);
    const blocoSup0 = /data-papel="longitudinal"[^>]*data-face="superior"[^>]*data-camada="0"[^>]*>([\s\S]*?)<\/g>/.exec(preview)?.[1] ?? '';
    const blocoInf0 = /data-papel="longitudinal"[^>]*data-face="inferior"[^>]*data-camada="0"[^>]*>([\s\S]*?)<\/g>/.exec(preview)?.[1] ?? '';
    expect((blocoSup0.match(/<circle/g) ?? []).length).toBe(2);
    expect((blocoInf0.match(/<circle/g) ?? []).length).toBe(2);
    const blocoSup1 = /data-papel="longitudinal"[^>]*data-face="superior"[^>]*data-camada="1"[^>]*>([\s\S]*?)<\/g>/.exec(preview)?.[1] ?? '';
    const cySup0 = Number(/<circle[^>]*cy="([\d.]+)"/.exec(blocoSup0)?.[1]);
    const cySup1 = Number(/<circle[^>]*cy="([\d.]+)"/.exec(blocoSup1)?.[1]);
    expect(cySup0).toBeLessThan(72);
    expect(cySup1).toBeGreaterThan(cySup0); // camada 1 mais interna (mais perto do centro)
    expect(cySup1).toBeLessThan(72);
    expect(/data-papel="pele"[^>]*data-face="lateralA"/.test(html)).toBe(true);
    expect(/data-papel="pele"[^>]*data-face="lateralB"/.test(html)).toBe(true);
    expect(contem(html, 'data-papel="estribo"')).toBe(true);
  });

  it('sapata desenha malha inferior e superior, borda e arranque com término configurado', () => {
    const niveis = [
      { id: 'lv1', name: 'Térreo', elevation: 0 },
      { id: 'lv2', name: 'Cobertura', elevation: 3 },
    ];
    const base: ArmaduraDef[] = [
      regraBase({ papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, espacamentoCm: 15 }),
      regraBase({ papel: 'malha', direcao: 'y', face: 'superior', bitolaMm: 8, espacamentoCm: 20 }),
      regraBase({ papel: 'borda', face: 'ambas', bitolaMm: 10 }),
    ];
    const html = renderArm('footing', [
      ...base,
      regraBase({ papel: 'arranque', bitolaMm: 12.5, quantidade: 4, arranqueNivelId: 'lv2', arranqueDeslocamentoM: 0.25 }),
    ], {
      geometria: { widthM: 2, lengthM: 2, thicknessM: 0.5 },
      niveis,
    });
    expect(/data-papel="malha"[^>]*data-face="inferior"[^>]*data-direcao="x"/.test(html)).toBe(true);
    expect(/data-papel="malha"[^>]*data-face="superior"[^>]*data-direcao="y"/.test(html)).toBe(true);
    expect((html.match(/data-papel="borda"[^>]*data-estribo="perimetral"/g) ?? []).length).toBe(2);
    expect(html).toMatch(/data-papel="arranque"[^>]*data-termino="nivel"[^>]*data-nivel-id="lv2"[^>]*data-deslocamento-m="0.25"/);
    expect(contem(html, 'arm-svg-nivel')).toBe(true);

    const semSuperior = renderArm('footing', [
      regraBase({ papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, espacamentoCm: 15 }),
    ], { geometria: { widthM: 2, lengthM: 2, thicknessM: 0.5 } });
    expect(/data-papel="malha"[^>]*data-face="superior"/.test(semSuperior)).toBe(false);
    expect(/data-papel="malha"[^>]*data-face="inferior"/.test(semSuperior)).toBe(true);

    const alturaHtml = renderArm('footing', [
      regraBase({ papel: 'arranque', bitolaMm: 12.5, quantidade: 4, arranqueAlturaM: 1.25 }),
    ], { geometria: { widthM: 2, lengthM: 2, thicknessM: 0.5 }, niveis });
    expect(html).toContain('data-termino="nivel"');
    expect(alturaHtml).toContain('data-termino="altura"');
    expect(alturaHtml).toContain('data-altura-m="1.25"');

    const legadoHtml = renderArm('footing', [
      regraBase({ papel: 'arranque', bitolaMm: 12.5, quantidade: 4 }),
    ], { geometria: { widthM: 2, lengthM: 2, thicknessM: 0.5 }, niveis });
    expect(legadoHtml).toContain('data-termino="legado"');
  });

  it('sem geometria usa fallback proporcional e mantém data-geometria="fallback"', () => {
    const html = renderArm('column', [regraBase({ papel: 'longitudinal', face: 'A', quantidade: 2 })]);
    expect(contem(html, 'data-geometria="fallback"')).toBe(true);
    expect(contem(html, 'data-forma="rect"')).toBe(true);
  });

  it('sapata: estribo perimetral são laços horizontais distribuídos na altura, com ganchos no canto e 0 fecha sem ganchos', () => {
    const geometria = { widthM: 2, lengthM: 2, thicknessM: 0.5 };
    const html = renderArm('footing', [regraBase({ papel: 'estribo', bitolaMm: 10, quantidade: 3 })], { geometria });
    const preview = svgPrevia(html);
    expect(preview).toContain('data-estribo="perimetral"');
    expect(preview.match(/data-estribo="perimetral"/g) ?? []).toHaveLength(3);
    expect(preview.match(/data-laco="fechado"/g) ?? []).toHaveLength(3);
    const blocos = [...preview.matchAll(/data-papel="estribo"[^>]*data-face="ambas"[^>]*data-estribo="perimetral"[^>]*data-laco="fechado"[^>]*data-estacao="(\d)"[^>]*>([\s\S]*?)<\/g>/g)];
    expect(blocos).toHaveLength(3);
    const ys: number[] = [];
    for (const [, , bloco] of blocos) {
      expect(bloco!).toContain('<line');
      const m = /<line[^>]*y1="([\d.]+)"[^>]*y2="([\d.]+)"/.exec(bloco!);
      expect(m).not.toBeNull();
      expect(Number(m![1])).toBeCloseTo(Number(m![2]), 6); // laço horizontal visto na elevação
      ys.push(Number(m![1]));
      expect((bloco!.match(/data-gancho="135"/g) ?? []).length).toBe(2);
      expect((bloco!.match(/data-gancho-fechamento="/g) ?? []).length).toBe(2);
    }
    // Estações geradas de baixo para cima (y cresce para baixo no SVG) — distribuídas na altura.
    expect(ys[0]).toBeGreaterThan(ys[1]!);
    expect(ys[1]!).toBeGreaterThan(ys[2]!);

    // Espaçamento explicitamente muda o número de laços (espessura útil 0,44 m, 20 cm → 4 estações).
    const espacado = renderArm('footing', [regraBase({ papel: 'estribo', bitolaMm: 10, espacamentoCm: 20 })], { geometria });
    expect(svgPrevia(espacado).match(/data-estribo="perimetral"/g) ?? []).toHaveLength(4);

    const reto = renderArm('footing', [regraBase({ papel: 'estribo', bitolaMm: 10, quantidade: 1, gancho: 0 })], { geometria });
    const previewReto = svgPrevia(reto);
    expect(previewReto.match(/data-estribo="perimetral"/g) ?? []).toHaveLength(1);
    expect(previewReto).not.toContain('data-gancho-fechamento=');
    expect(/data-estribo="perimetral"[^>]*data-ganchos="0"/.test(previewReto)).toBe(true);

    // Fallback legado sem distribuição por face: inferior/base, superior/topo e ambas = dois laços.
    const legado = renderArm('footing', [regraBase({ papel: 'borda', face: 'ambas', bitolaMm: 10 })], { geometria });
    expect(svgPrevia(legado).match(/data-papel="borda"[^>]*data-estribo="perimetral"/g) ?? []).toHaveLength(2);
    const soInferior = renderArm('footing', [regraBase({ papel: 'estribo', face: 'inferior', bitolaMm: 10 })], { geometria });
    expect(svgPrevia(soInferior).match(/data-estribo="perimetral"/g) ?? []).toHaveLength(1);
    expect(svgPrevia(soInferior)).toContain('data-face="inferior"');
    const soSuperior = renderArm('footing', [regraBase({ papel: 'estribo', face: 'superior', bitolaMm: 10, gancho: 90 })], { geometria });
    const prevSup = svgPrevia(soSuperior);
    expect(prevSup.match(/data-estribo="perimetral"/g) ?? []).toHaveLength(1);
    expect(prevSup).toContain('data-face="superior"');
    expect((prevSup.match(/data-gancho="90" data-gancho-fechamento=/g) ?? []).length).toBe(2);
  });

  it('malhas de piso/laje/sapata desenham marcas de gancho nas duas pontas quando configuradas', () => {
    for (const tipo of ['floor', 'slab'] as const) {
      const html = renderArm(tipo, [regraBase({ papel: 'malha', direcao: 'x', face: 'inferior', espacamentoCm: 15, bitolaMm: 8, gancho: 90 })], {
        geometria: { thicknessM: 0.2 },
      });
      const preview = svgPrevia(html);
      expect(preview, tipo).toContain('data-gancho-malha="90"');
      expect((preview.match(/data-gancho="90"/g) ?? []).length, tipo).toBe(2);
      expect(preview, tipo).toContain('data-gancho-ponta="inicio"');
      expect(preview, tipo).toContain('data-gancho-ponta="fim"');
      // Face inferior dobra para cima (para dentro da espessura): arco inicial sobe no SVG.
      const inicio = /<path d="M[^"]* q1 -0\.60 1 -1\.60 v-2\.4"[^>]*data-gancho="90" data-gancho-ponta="inicio"/.exec(preview);
      expect(inicio, `${tipo} gancho inferior para cima`).not.toBeNull();

      const semGancho = renderArm(tipo, [regraBase({ papel: 'malha', direcao: 'x', face: 'inferior', espacamentoCm: 15, bitolaMm: 8 })], {
        geometria: { thicknessM: 0.2 },
      });
      expect(svgPrevia(semGancho)).not.toContain('data-gancho-malha=');
    }

    const sapata = renderArm('footing', [regraBase({ papel: 'malha', direcao: 'x', face: 'superior', bitolaMm: 10, gancho: 135 })], {
      geometria: { widthM: 2, lengthM: 2, thicknessM: 0.5 },
    });
    const previewSapata = svgPrevia(sapata);
    expect(previewSapata).toContain('data-gancho-malha="135"');
    expect((previewSapata.match(/data-gancho="135"/g) ?? []).length).toBe(2);
    // Face superior dobra para baixo (para dentro da espessura): arco inicial desce no SVG.
    expect(/<path d="M[^"]* q1 0\.60 1 1\.60 v2\.4"[^>]*data-gancho="135" data-gancho-ponta="inicio"/.test(previewSapata)).toBe(true);
  });

  it('pilar usa classe/token azul na prévia e nas miniaturas, mantendo a viga vermelha', () => {
    const col = renderArm('column', [
      regraBase({ papel: 'longitudinal', direcao: 'vertical', face: 'ambas', quantidade: 4, bitolaMm: 12.5 }),
    ]);
    expect(col).toContain('class="arm-previa arm-previa--column"');
    expect(col).toContain('class="arm-mini arm-svg-c-longitudinal arm-previa--column"');
    const viga = renderArm('beam', [
      regraBase({ papel: 'longitudinal', direcao: 'axial', face: 'superior', quantidade: 2, bitolaMm: 10 }),
    ]);
    expect(viga).toContain('class="arm-previa"');
    expect(viga).not.toContain('arm-previa--column');
    expect(viga).toContain('class="arm-mini arm-svg-c-longitudinal"');
  });
});

describe('SecaoArmadura: chaves i18n de ganchos/estribo perimetral nos 7 idiomas', () => {
  it('todas as chaves novas têm texto em pt, en, es, de, fr, it e pl', () => {
    const idiomas = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const;
    const chaves = [
      'arm_gancho_topo',
      'arm_gancho_pe',
      'arm_gancho_ext_a',
      'arm_gancho_ext_b',
      'arm_gancho_herdado',
      'arm_papel_estribo_perimetral',
      'arm_preset_footing_edge',
    ] as const;
    for (const lang of idiomas) {
      const dict = I18N[lang] as unknown as Record<string, string | undefined>;
      for (const k of chaves) expect(dict[k], `${lang}:${k}`).toBeTruthy();
      expect(dict.arm_preset_footing_edge, lang).toBe(dict.arm_papel_estribo_perimetral);
    }
    expect(I18N.pt.arm_gancho_topo).toBe('Gancho no topo');
    expect(I18N.pt.arm_gancho_pe).toBe('Gancho no pé');
    expect(I18N.pt.arm_preset_footing_edge).toBe('Estribo perimetral');
  });
});
