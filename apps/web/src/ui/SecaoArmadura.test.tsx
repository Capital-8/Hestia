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
  ARMADURA_PRESETS,
  ARMADURA_PRESETS_BLOCO_ESTACA,
  SecaoArmadura,
  adicionarPreset,
  adicionarRegraPadrao,
  alternarModoDistribuicao,
  atualizarRegra,
  comArmadura,
  comprimentoDobraMm,
  definirComprimentoDobra,
  definirGanchoExtremo,
  definirModoDistribuicao,
  definirModoDobra,
  materiaisDasRegras,
  modoDistribuicao,
  modoDobraUI,
  papeisDoTipo,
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
import { PAPEIS_POR_TIPO, especificacaoPapel, facesDaRegra, modoTerminoArranque, papeisPorTipo } from './ArmaduraPrevia.tsx';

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
    expect(contem(html, 'data-gancho="90"')).toBe(true);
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

  it('chaves de dobra e dos novos papéis/presets do bloco existem nos 7 idiomas', () => {
    const idiomas = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const;
    const chaves = [
      'arm_papel_estribo_vertical',
      'arm_papel_estribo_horizontal',
      'arm_papel_diagonal_x',
      'arm_dobra',
      'arm_dobra_auto',
      'arm_dobra_face_oposta',
      'arm_dobra_fixo',
      'arm_dobra_trecho_mm',
      'arm_dobra_inicio',
      'arm_dobra_fim',
      'arm_preset_footing_cage_x',
      'arm_preset_footing_cage_y',
      'arm_preset_footing_diagonal_x',
    ] as const;
    for (const lang of idiomas) {
      const dict = I18N[lang] as unknown as Record<string, string | undefined>;
      for (const k of chaves) expect(dict[k], `${lang}:${k}`).toBeTruthy();
    }
  });
});

describe('SecaoArmadura: bloco sob estaca (papéis, presets) e forma da sapata', () => {
  it('papeisDoTipo/papeisPorTipo só oferecem gaiola e diagonais no bloco sob estaca', () => {
    expect(PAPEIS_POR_TIPO.footing).toEqual(['malha', 'arranque', 'estribo']);
    for (const forma of [undefined, 'retangular', 'piramidal'] as const) {
      expect(papeisDoTipo('footing', forma)).toEqual(['malha', 'arranque', 'estribo']);
      expect(papeisPorTipo('footing', forma)).toEqual(['malha', 'arranque', 'estribo']);
    }
    expect(papeisDoTipo('footing', 'blocoEstaca')).toEqual(['malha', 'arranque', 'estribo', 'estriboVertical', 'diagonalX']);
    expect(papeisPorTipo('footing', 'blocoEstaca')).toEqual(papeisDoTipo('footing', 'blocoEstaca'));
    expect(papeisDoTipo('column', 'blocoEstaca')).toEqual(['longitudinal', 'estribo']);
  });

  it('presets do bloco acrescentam gaiolas X/Y e diagonal X válidos sem alterar os modelos retangulares', () => {
    expect(ARMADURA_PRESETS_BLOCO_ESTACA).toHaveLength(3);
    expect(presetsDoTipo('footing')).toEqual(ARMADURA_PRESETS.footing);
    expect(presetsDoTipo('footing', 'retangular')).toEqual(ARMADURA_PRESETS.footing);
    expect(presetsDoTipo('footing', 'piramidal')).toEqual(ARMADURA_PRESETS.footing);
    const bloco = presetsDoTipo('footing', 'blocoEstaca');
    expect(bloco).toHaveLength(9);
    expect(bloco.slice(0, 6).map((p) => p.id)).toEqual(ARMADURA_PRESETS.footing.map((p) => p.id));
    const extras = bloco.slice(6);
    expect(extras.map((p) => [p.id, p.labelKey])).toEqual([
      ['footing-cage-x', 'arm_preset_footing_cage_x'],
      ['footing-cage-y', 'arm_preset_footing_cage_y'],
      ['footing-diagonal-x', 'arm_preset_footing_diagonal_x'],
    ]);
    expect(extras[0]!.regra).toMatchObject({ papel: 'estriboVertical', direcao: 'x', bitolaMm: 8, quantidade: 2, gancho: 135 });
    expect(extras[1]!.regra).toMatchObject({ papel: 'estriboVertical', direcao: 'y', bitolaMm: 8, quantidade: 2, gancho: 135 });
    expect(extras[2]!.regra).toMatchObject({ papel: 'diagonalX', bitolaMm: 8, quantidade: 1, gancho: 135 });
    for (const p of extras) {
      expect(validarArmadura([p.regra], p.id), p.id).toEqual([]);
      expect(p.regra.material).toBe(ARMADURA_PADROES.material);
      expect(p.regra.recobrimentoMm).toBe(ARMADURA_PADROES.recobrimentoMm);
    }
  });

  it('especificações de estriboVertical e diagonalX não expõem campos inertes', () => {
    const vertical = especificacaoPapel('footing', 'estriboVertical');
    expect(vertical).toMatchObject({
      direcoes: ['x', 'y'],
      faces: [],
      ganchos: ['', '0', '90', '135', '180'],
      distribuicao: true,
      camada: false,
      folga: false,
      dobra: false,
    });
    const diag = especificacaoPapel('footing', 'diagonalX');
    expect(diag).toMatchObject({
      direcoes: ['diagonalAmbas', 'diagonalA', 'diagonalB'],
      faces: [],
      ganchos: ['', '0', '90', '135', '180'],
      distribuicao: true,
      camada: false,
      folga: false,
      dobra: false,
    });
    expect(especificacaoPapel('footing', 'malha').dobra).toBe(true);
    expect(especificacaoPapel('column', 'longitudinal').dobra).toBe(true);
    expect(especificacaoPapel('beam', 'longitudinal').dobra).toBe(true);
    expect(especificacaoPapel('floor', 'malha').dobra).toBe(true);
    expect(especificacaoPapel('slab', 'malha').dobra).toBe(true);
    expect(especificacaoPapel('column', 'estribo').dobra).toBe(false);
    expect(especificacaoPapel('beam', 'pele').dobra).toBe(false);
    expect(especificacaoPapel('footing', 'arranque').dobra).toBe(false);
  });

  it('bloco sob estaca oferece papéis, presets, rótulo horizontal e campos contextuais', () => {
    const html = renderArm(
      'footing',
      [
        regraBase({ papel: 'estriboVertical', direcao: 'y', bitolaMm: 8, quantidade: 2, gancho: 135 }),
        regraBase({ papel: 'estribo', bitolaMm: 10, quantidade: 2 }),
      ],
      { formaSapata: 'blocoEstaca' },
    );
    expect(html).toContain(t('pt', 'arm_preset_footing_cage_x'));
    expect(html).toContain(t('pt', 'arm_preset_footing_cage_y'));
    expect(html).toContain(t('pt', 'arm_preset_footing_diagonal_x'));
    expect(html).toContain('arm-mini arm-svg-c-estriboVertical');
    expect(html).toContain('arm-mini arm-svg-c-diagonalX');
    expect(opcoesDeSelect(html, 'ctx-0-papel')).toEqual(['malha', 'arranque', 'estribo', 'estriboVertical', 'diagonalX']);
    expect(opcoesDeSelect(html, 'ctx-0-direcao')).toEqual(['x', 'y']);
    expect(contem(html, 'id="ctx-0-face"')).toBe(false);
    expect(contem(html, 'id="ctx-0-camada"')).toBe(false);
    expect(contem(html, 'id="ctx-0-folga"')).toBe(false);
    expect(contem(html, 'id="ctx-0-dobra"')).toBe(false);
    expect(contem(html, 'id="ctx-0-gancho"')).toBe(true);
    expect(contem(html, 'id="ctx-0-modo"')).toBe(true);
    expect(html).toContain(t('pt', 'arm_papel_estribo_vertical'));
    expect(html).toContain(t('pt', 'arm_papel_estribo_horizontal'));

    const diag = renderArm(
      'footing',
      [regraBase({ papel: 'diagonalX', bitolaMm: 8, quantidade: 1, gancho: 135 })],
      { formaSapata: 'blocoEstaca' },
    );
    expect(contem(diag, 'id="ctx-0-direcao"')).toBe(true);
    expect(contem(diag, 'data-direcao-fixa')).toBe(false);
    expect(opcoesDeSelect(diag, 'ctx-0-direcao')).toEqual(['diagonalAmbas', 'diagonalA', 'diagonalB']);
    expect(textosDeSelect(diag, 'ctx-0-direcao')).toEqual([
      t('pt', 'arm_dir_diagonalAmbas'),
      t('pt', 'arm_dir_diagonalA'),
      t('pt', 'arm_dir_diagonalB'),
    ]);
    expect(contem(diag, 'id="ctx-0-face"')).toBe(false);
    expect(contem(diag, 'id="ctx-0-camada"')).toBe(false);
    expect(contem(diag, 'id="ctx-0-folga"')).toBe(false);
    expect(contem(diag, 'id="ctx-0-gancho"')).toBe(true);
    expect(opcoesDeSelect(diag, 'ctx-0-gancho')).toEqual(['', '0', '90', '135', '180']);
    expect(contem(diag, 'id="ctx-0-modo"')).toBe(true);
    expect(contem(diag, 'id="ctx-0-dobra"')).toBe(false);
    expect(diag).toContain(t('pt', 'arm_papel_diagonal_x'));
  });

  it('sapata retangular/piramidal continua sem gaiola/diagonal e com rótulo perimetral', () => {
    for (const forma of [undefined, 'retangular', 'piramidal'] as const) {
      const html = renderArm(
        'footing',
        [regraBase({ papel: 'estribo', face: 'ambas', bitolaMm: 10 })],
        forma ? { formaSapata: forma } : {},
      );
      expect(opcoesDeSelect(html, 'ctx-0-papel')).toEqual(['malha', 'arranque', 'estribo']);
      expect(html).not.toContain(t('pt', 'arm_preset_footing_cage_x'));
      expect(html).not.toContain(t('pt', 'arm_preset_footing_diagonal_x'));
      expect(html).toContain(t('pt', 'arm_papel_estribo_perimetral'));
      expect(html).not.toContain(t('pt', 'arm_papel_estribo_horizontal'));
    }
  });

  it('normalizarRegraParaPapel limpa campos de dobra ao trocar para papel sem dobra', () => {
    const comDobra = regraBase({
      papel: 'malha',
      direcao: 'x',
      face: 'inferior',
      espacamentoCm: 15,
      dobraInicioModo: 'fixo',
      dobraFimModo: 'ateFaceOposta',
      dobraInicioMm: 250,
      dobraFimDiametros: 8,
      gancho: 90,
    });
    const estribo = normalizarRegraParaPapel('footing', comDobra, 'estribo');
    expect(estribo.papel).toBe('estribo');
    for (const campo of ['dobraInicioModo', 'dobraFimModo', 'dobraInicioMm', 'dobraFimMm', 'dobraInicioDiametros', 'dobraFimDiametros'] as const) {
      expect(estribo).not.toHaveProperty(campo);
    }
    const colEstribo = normalizarRegraParaPapel('column', regraBase({
      papel: 'longitudinal',
      direcao: 'vertical',
      face: 'ambas',
      quantidade: 4,
      dobraInicioModo: 'ateFaceOposta',
      ganchoInicio: 90,
    }), 'estribo');
    expect(colEstribo).not.toHaveProperty('dobraInicioModo');
    const preservada = normalizarRegraParaPapel('footing', comDobra, 'malha');
    expect(preservada).toMatchObject({ dobraInicioModo: 'fixo', dobraFimModo: 'ateFaceOposta', dobraInicioMm: 250 });
  });
});

describe('SecaoArmadura: dobras/ganchos (auto, face oposta, trecho fixo)', () => {
  it('helpers de dobra garantem gancho 90 ao sair de auto e mantêm a regra válida', () => {
    const base = regraBase({ papel: 'longitudinal', direcao: 'vertical', face: 'ambas', quantidade: 4, bitolaMm: 12.5 });
    expect(modoDobraUI(base)).toBe('');
    expect(modoDobraUI(base, 'ambas')).toBe('');

    const faceOposta = definirModoDobra(base, 'ateFaceOposta', 'inicio');
    expect(faceOposta.dobraInicioModo).toBe('ateFaceOposta');
    expect(faceOposta.ganchoInicio).toBe(90);
    expect(faceOposta).not.toHaveProperty('dobraFimModo');
    expect(faceOposta).not.toHaveProperty('ganchoFim');
    expect(validarArmadura([faceOposta])).toEqual([]);

    const fixo = definirModoDobra(faceOposta, 'fixo', 'inicio');
    expect(fixo.dobraInicioModo).toBe('fixo');
    expect(fixo.dobraInicioMm).toBe(125);
    expect(fixo.ganchoInicio).toBe(90);
    expect(validarArmadura([fixo])).toEqual([]);
    expect(modoDobraUI(fixo, 'inicio')).toBe('fixo');
    expect(comprimentoDobraMm(fixo, 'inicio')).toBe(125);

    const auto = definirModoDobra(fixo, '', 'inicio');
    expect(auto).not.toHaveProperty('dobraInicioModo');
    expect(auto).not.toHaveProperty('dobraInicioMm');
    expect(auto).not.toHaveProperty('dobraInicioDiametros');
    expect(auto.ganchoInicio).toBe(90);
    expect(validarArmadura([auto])).toEqual([]);

    // Trocar de fixo para até a face oposta limpa o trecho fixo (mm/Ø só valem com fixo).
    const opostaDeFixo = definirModoDobra(fixo, 'ateFaceOposta', 'inicio');
    expect(opostaDeFixo).not.toHaveProperty('dobraInicioMm');
    expect(validarArmadura([opostaDeFixo])).toEqual([]);

    // Gancho legado 0 também vira 0 específico? Não: vira 90 específico na ponta para viabilizar a dobra.
    const comGancho0 = definirModoDobra({ ...base, ganchoInicio: 0 }, 'ateFaceOposta', 'inicio');
    expect(comGancho0.ganchoInicio).toBe(90);
    // Gancho existente > 0 é preservado.
    const comGancho135 = definirModoDobra({ ...base, ganchoFim: 135 }, 'ateFaceOposta', 'fim');
    expect(comGancho135.ganchoFim).toBe(135);
    expect(comGancho135.dobraFimModo).toBe('ateFaceOposta');
    expect(validarArmadura([comGancho135])).toEqual([]);
  });

  it('dobra em malha (ambas as pontas) e conversão de diametros para mm', () => {
    const malha = regraBase({ papel: 'malha', direcao: 'x', face: 'inferior', espacamentoCm: 15, bitolaMm: 10 });
    const fixa = definirModoDobra(malha, 'fixo', 'ambas');
    expect(fixa).toMatchObject({
      dobraInicioModo: 'fixo',
      dobraFimModo: 'fixo',
      dobraInicioMm: 100,
      dobraFimMm: 100,
      gancho: 90,
    });
    expect(validarArmadura([fixa])).toEqual([]);
    expect(modoDobraUI(fixa, 'ambas')).toBe('fixo');
    expect(comprimentoDobraMm(fixa, 'ambas')).toBe(100);

    const editada = definirComprimentoDobra(fixa, 250, 'ambas');
    expect(editada).toMatchObject({ dobraInicioMm: 250, dobraFimMm: 250 });
    expect(validarArmadura([editada])).toEqual([]);

    const legadoDiam = regraBase({
      papel: 'malha',
      direcao: 'x',
      bitolaMm: 10,
      espacamentoCm: 15,
      gancho: 90,
      dobraInicioModo: 'fixo',
      dobraFimModo: 'fixo',
      dobraInicioDiametros: 12,
      dobraFimDiametros: 12,
    });
    expect(validarArmadura([legadoDiam])).toEqual([]);
    expect(comprimentoDobraMm(legadoDiam, 'inicio')).toBe(120);
    const convertida = definirComprimentoDobra(legadoDiam, 300, 'inicio');
    expect(convertida.dobraInicioMm).toBe(300);
    expect(convertida).not.toHaveProperty('dobraInicioDiametros');
    expect(convertida.dobraFimDiametros).toBe(12);
    expect(validarArmadura([convertida])).toEqual([]);

    const auto = definirModoDobra(fixa, '', 'ambas');
    expect(auto).not.toHaveProperty('dobraInicioModo');
    expect(auto).not.toHaveProperty('dobraFimModo');
    expect(auto).not.toHaveProperty('dobraInicioMm');
    expect(auto).not.toHaveProperty('dobraFimMm');
    expect(validarArmadura([auto])).toEqual([]);
  });

  it('pilar/viga longitudinal mostram controles por ponta e malha de sapata um controle único', () => {
    for (const tipo of ['column', 'beam'] as const) {
      const papelRegra = tipo === 'column'
        ? regraBase({ papel: 'longitudinal', direcao: 'vertical', face: 'ambas', quantidade: 4 })
        : regraBase({ papel: 'longitudinal', direcao: 'axial', face: 'superior', quantidade: 2 });
      const auto = renderArm(tipo, [papelRegra]);
      expect(contem(auto, 'id="ctx-0-dobra-inicio"')).toBe(true);
      expect(contem(auto, 'id="ctx-0-dobra-fim"')).toBe(true);
      expect(contem(auto, 'id="ctx-0-dobra"')).toBe(false);
      expect(contem(auto, 'data-dobra-campo="inicio"')).toBe(true);
      expect(contem(auto, 'data-dobra-campo="fim"')).toBe(true);
      expect(opcoesDeSelect(auto, 'ctx-0-dobra-inicio')).toEqual(['', 'ateFaceOposta', 'fixo']);
      expect(opcoesDeSelect(auto, 'ctx-0-dobra-fim')).toEqual(['', 'ateFaceOposta', 'fixo']);
      expect(contem(auto, 'id="ctx-0-dobra-inicio-valor"')).toBe(false);
      expect(contem(auto, 'id="ctx-0-dobra-fim-valor"')).toBe(false);

      const fixo = renderArm(tipo, [{
        ...papelRegra,
        dobraInicioModo: 'fixo',
        dobraInicioMm: 320,
        ganchoInicio: 90,
        dobraFimModo: 'ateFaceOposta',
        ganchoFim: 90,
      }]);
      expect(contem(fixo, 'id="ctx-0-dobra-inicio-valor"')).toBe(true);
      expect(/id="ctx-0-dobra-inicio-valor"[^>]*value="320"|value="320"[^>]*id="ctx-0-dobra-inicio-valor"/.test(fixo)).toBe(true);
      expect(contem(fixo, 'id="ctx-0-dobra-fim-valor"')).toBe(false);
      expect(/id="ctx-0-dobra-inicio"[\s\S]*?<option value="fixo"[^>]*selected/.test(fixo)).toBe(true);
      expect(/id="ctx-0-dobra-fim"[\s\S]*?<option value="ateFaceOposta"[^>]*selected/.test(fixo)).toBe(true);
    }

    for (const tipo of ['footing', 'floor', 'slab'] as const) {
      const malha = renderArm(tipo, [regraBase({ papel: 'malha', direcao: 'x', face: 'inferior', espacamentoCm: 15, bitolaMm: 8 })]);
      expect(contem(malha, 'id="ctx-0-dobra"')).toBe(true);
      expect(contem(malha, 'data-dobra-campo="ambas"')).toBe(true);
      expect(contem(malha, 'id="ctx-0-dobra-inicio"')).toBe(false);
      expect(contem(malha, 'id="ctx-0-dobra-fim"')).toBe(false);
      expect(opcoesDeSelect(malha, 'ctx-0-dobra')).toEqual(['', 'ateFaceOposta', 'fixo']);
      expect(contem(malha, 'id="ctx-0-dobra-valor"')).toBe(false);

      const fixa = renderArm(tipo, [{
        papel: 'malha',
        direcao: 'x',
        face: 'inferior',
        espacamentoCm: 15,
        bitolaMm: 8,
        gancho: 90,
        dobraInicioModo: 'fixo',
        dobraFimModo: 'fixo',
        dobraInicioMm: 180,
        dobraFimMm: 180,
      }]);
      expect(contem(fixa, 'id="ctx-0-dobra-valor"')).toBe(true);
      expect(/id="ctx-0-dobra-valor"[^>]*value="180"|value="180"[^>]*id="ctx-0-dobra-valor"/.test(fixa)).toBe(true);
    }

    // Papéis sem dobra não exibem os controles.
    const estribo = renderArm('footing', [regraBase({ papel: 'estribo', bitolaMm: 10, quantidade: 2 })]);
    expect(contem(estribo, 'id="ctx-0-dobra')).toBe(false);
    const arranque = renderArm('footing', [regraBase({ papel: 'arranque', direcao: 'vertical', bitolaMm: 12.5, quantidade: 4 })]);
    expect(contem(arranque, 'id="ctx-0-dobra')).toBe(false);
    const pele = renderArm('beam', [regraBase({ papel: 'pele', direcao: 'vertical', face: 'laterais', bitolaMm: 6, espacamentoCm: 15 })]);
    expect(contem(pele, 'id="ctx-0-dobra')).toBe(false);
    const colEstribo = renderArm('column', [regraBase({ papel: 'estribo', direcao: 'horizontal', bitolaMm: 5, espacamentoCm: 15 })]);
    expect(contem(colEstribo, 'id="ctx-0-dobra')).toBe(false);
  });

  it('prévia propaga o modo de dobra nos grupos de longitudinal e malha', () => {
    const viga = renderArm('beam', [{
      ...regraBase({ papel: 'longitudinal', direcao: 'axial', face: 'superior', quantidade: 2 }),
      dobraInicioModo: 'fixo',
      dobraInicioMm: 200,
      ganchoInicio: 90,
      dobraFimModo: 'ateFaceOposta',
      ganchoFim: 90,
    }], { geometria: { widthM: 0.2, depthM: 0.4 } });
    expect(/data-papel="longitudinal"[^>]*data-dobra-inicio="fixo"[^>]*data-dobra-fim="ateFaceOposta"/.test(viga)).toBe(true);
    const pilar = renderArm('column', [{
      ...regraBase({ papel: 'longitudinal', direcao: 'vertical', face: 'ambas', quantidade: 4 }),
      dobraInicioModo: 'ateFaceOposta',
      ganchoInicio: 90,
    }], { geometria: { shape: 'rect', widthM: 0.3, depthM: 0.4 } });
    expect(/data-papel="longitudinal"[^>]*data-dobra-inicio="ateFaceOposta"[^>]*data-dobra-fim="auto"/.test(pilar)).toBe(true);
    const sapata = renderArm('footing', [{
      ...regraBase({ papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, espacamentoCm: 15, gancho: 90 }),
      dobraInicioModo: 'fixo',
      dobraFimModo: 'fixo',
      dobraInicioMm: 150,
      dobraFimMm: 150,
    }], { geometria: { widthM: 2, lengthM: 2, thicknessM: 0.5 } });
    expect(/data-papel="malha"[^>]*data-dobra-inicio="fixo"[^>]*data-dobra-fim="fixo"/.test(sapata)).toBe(true);
  });
});

describe('ArmaduraPrevia: piramidal, bloco sob estaca, armadura quadrada e gancho circular', () => {
  it('sapata piramidal desenha prisma/tronco, malha superior menor e estribo variando com a seção', () => {
    const regras: ArmaduraDef[] = [
      regraBase({ papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, espacamentoCm: 15 }),
      regraBase({ papel: 'malha', direcao: 'x', face: 'superior', bitolaMm: 10, espacamentoCm: 15 }),
      regraBase({ papel: 'estribo', bitolaMm: 10, quantidade: 3 }),
    ];
    const html = renderArm('footing', regras, {
      formaSapata: 'piramidal',
      geometria: { shapeSapata: 'piramidal', widthM: 2, lengthM: 2, thicknessM: 0.5, topWidthM: 0.8, topLengthM: 0.8, baseHeightM: 0.1 },
    });
    const preview = svgPrevia(html);
    expect(preview).toContain('data-forma-sapata="piramidal"');
    expect(preview).toContain('<polygon');
    const blocoInferior = /<g[^>]*data-papel="malha"[^>]*data-face="inferior"[^>]*>([\s\S]*?)<\/g>/.exec(preview)?.[1] ?? '';
    const blocoSuperior = /<g[^>]*data-papel="malha"[^>]*data-face="superior"[^>]*>([\s\S]*?)<\/g>/.exec(preview)?.[1] ?? '';
    const linhaInferior = /<line[^>]*x1="([\d.]+)"[^>]*y1="[\d.]+"[^>]*x2="([\d.]+)"/.exec(blocoInferior);
    const linhaSuperior = /<line[^>]*x1="([\d.]+)"[^>]*y1="[\d.]+"[^>]*x2="([\d.]+)"/.exec(blocoSuperior);
    expect(linhaInferior).not.toBeNull();
    expect(linhaSuperior).not.toBeNull();
    const spanInferior = Number(linhaInferior![2]) - Number(linhaInferior![1]);
    const spanSuperior = Number(linhaSuperior![2]) - Number(linhaSuperior![1]);
    expect(spanSuperior).toBeLessThan(spanInferior * 0.75);

    const estBlocos = [...preview.matchAll(/data-papel="estribo"[^>]*data-estacao="\d"[^>]*>([\s\S]*?)<\/g>/g)];
    expect(estBlocos).toHaveLength(3);
    const spans = estBlocos.map((m) => {
      const bl = /<line[^>]*x1="([\d.]+)"[^>]*y1="([\d.]+)"[^>]*x2="([\d.]+)"/.exec(m[1]!);
      return { z: Number(bl![2]), span: Number(bl![3]) - Number(bl![1]) };
    });
    // Estação de baixo (maior y) é mais larga que a do topo (menor y) no tronco piramidal.
    const maisBaixa = spans.reduce((a, b) => (a.z > b.z ? a : b));
    const maisAlta = spans.reduce((a, b) => (a.z < b.z ? a : b));
    expect(maisBaixa.span).toBeGreaterThan(maisAlta.span);
  });

  it('bloco sob estaca desenha estacas e os novos papéis (estriboVertical X/Y e diagonalX)', () => {
    const regras: ArmaduraDef[] = [
      regraBase({ papel: 'estribo', bitolaMm: 10, quantidade: 2 }),
      regraBase({ papel: 'estriboVertical', direcao: 'x', bitolaMm: 8, quantidade: 2, gancho: 135 }),
      regraBase({ papel: 'estriboVertical', direcao: 'y', bitolaMm: 8, quantidade: 3, gancho: 135 }),
      regraBase({ papel: 'diagonalX', bitolaMm: 8, quantidade: 1, gancho: 135 }),
    ];
    const html = renderArm('footing', regras, {
      formaSapata: 'blocoEstaca',
      geometria: {
        shapeSapata: 'blocoEstaca',
        widthM: 1,
        lengthM: 1,
        thicknessM: 0.6,
        piles: [
          { radiusM: 0.15, x: -0.3, y: 0, penetracaoM: 0.1, trechoAbaixoM: 1, secaoArmadura: 'circular' },
          { radiusM: 0.15, x: 0.3, y: 0, penetracaoM: 0.1, trechoAbaixoM: 1, secaoArmadura: 'quadrada', pileTypeId: 'pt_x' },
        ],
      },
    });
    const preview = svgPrevia(html);
    expect(preview).toContain('data-forma-sapata="blocoEstaca"');
    expect(preview.match(/data-pile="1"/g) ?? []).toHaveLength(2);
    expect(preview).toContain('data-estaca="1"');
    expect(preview).toContain('data-estaca="2"');
    expect(preview).toContain('data-pile-index="1"');
    expect(preview).toContain('data-pile-type="pt_x"');
    expect(preview).toContain('data-forma="estaca"');
    expect(preview).toContain('data-secao-armadura="quadrada"');
    expect(preview).toMatch(/data-papel="estriboVertical"[^>]*data-direcao="x"[^>]*data-estacoes="2"[^>]*data-quantidade="2"[^>]*data-gancho="135"/);
    expect(preview).toMatch(/data-papel="estriboVertical"[^>]*data-direcao="y"[^>]*data-estacoes="3"[^>]*data-quantidade="3"[^>]*data-gancho="135"/);
    expect(preview).toMatch(/data-papel="diagonalX"[^>]*data-plano="diagonal"[^>]*data-direcao="diagonalAmbas"[^>]*data-loops="2"[^>]*data-gancho="135"/);
    expect((preview.match(/data-laco-direcao="A"/g) ?? []).length).toBe(1);
    expect((preview.match(/data-laco-direcao="B"/g) ?? []).length).toBe(1);
    expect(preview).toContain('arm-svg-c-diagonalX');
    expect(preview).toMatch(/data-laco-direcao="A"[^>]*><rect[^>]*class="[^"]*arm-svg-c-diagonalX/);
    expect((preview.match(/data-estribo="perimetral"/g) ?? []).length).toBe(2);
    // Grupos dos novos papéis são selecionáveis (role=button no grupo externo).
    const blocoVertical = /<g role="button"[^>]*>[\s\S]*?data-papel="estriboVertical"/.exec(preview);
    expect(blocoVertical).not.toBeNull();
    const blocoDiag = /<g role="button"[^>]*>[\s\S]*?data-papel="diagonalX"/.exec(preview);
    expect(blocoDiag).not.toBeNull();
  });

  it('pilar/estaca redonda com armadura quadrada desenha estribo retangular e 4 barras nos cantos', () => {
    const regras: ArmaduraDef[] = [
      regraBase({ papel: 'longitudinal', direcao: 'vertical', face: 'ambas', bitolaMm: 16, quantidade: 8 }),
      regraBase({ papel: 'estribo', direcao: 'horizontal', bitolaMm: 5, quantidade: 5 }),
    ];
    const html = renderArm('column', regras, {
      geometria: { shape: 'round', widthM: 0.4, depthM: 0.4, secaoArmadura: 'quadrada' },
    });
    const preview = svgPrevia(html);
    expect(preview).toContain('data-forma="round"');
    expect(preview).toContain('data-estribo="retangular"');
    expect(preview).toContain('data-secao-armadura="quadrada"');
    expect(preview).not.toContain('data-estribo="circular"');
    expect(preview).toContain('data-forma="quadrada"');
    const dots = preview.match(/class="arm-svg-dot arm-svg-c-longitudinal/g) ?? [];
    expect(dots.length).toBe(4);
    const dotsBloco = /data-papel="longitudinal"[^>]*data-forma="quadrada"[^>]*>([\s\S]*?)<\/g>/.exec(preview)?.[1] ?? '';
    expect((dotsBloco.match(/<circle/g) ?? []).length).toBe(4);

    const circular = renderArm('column', regras, {
      geometria: { shape: 'round', widthM: 0.4, depthM: 0.4, secaoArmadura: 'circular' },
    });
    expect(svgPrevia(circular)).toContain('data-estribo="circular"');
    expect(svgPrevia(circular)).not.toContain('data-estribo="retangular"');
  });

  it('estribo circular usa anel circular completo e gancho em U igual ao retangular, sem curva para dentro antes do gancho', () => {
    const regras: ArmaduraDef[] = [
      regraBase({ papel: 'longitudinal', direcao: 'vertical', face: 'ambas', bitolaMm: 16, quantidade: 8 }),
      regraBase({ papel: 'estribo', direcao: 'horizontal', bitolaMm: 5, quantidade: 5 }),
    ];
    const html = renderArm('column', regras, {
      geometria: { shape: 'round', widthM: 0.4, depthM: 0.4 },
    });
    const preview = svgPrevia(html);
    expect(preview).toContain('data-estribo="circular"');
    const inicioGrupo = preview.search(/data-papel="estribo"[^>]*data-estribo="circular"/);
    expect(inicioGrupo).toBeGreaterThanOrEqual(0);
    const grupoEstribo = preview.slice(inicioGrupo);
    expect(grupoEstribo).toContain('data-gancho="90"');
    expect(grupoEstribo).toContain('data-gancho-fechamento="circular"');
    const caminhos = [...grupoEstribo.matchAll(/<path[^>]*class="arm-svg-gancho"[^>]*data-gancho="90"[^>]*>/g)].map((m) => m[0]);
    expect(caminhos).toHaveLength(2);
    expect(caminhos.filter((tag) => tag.includes('data-gancho-ponta="inicio"'))).toHaveLength(1);
    expect(caminhos.filter((tag) => tag.includes('data-gancho-ponta="fim"'))).toHaveLength(1);
    const pontosDePath = (tag: string): Array<[number, number]> => {
      const d = /d="([^"]+)"/.exec(tag)?.[1] ?? '';
      const nums = (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
      const pts: Array<[number, number]> = [];
      for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i]!, nums[i + 1]!]);
      return pts;
    };
    const cx = 80;
    const cy = 72;
    const rPx = (0.2 - 0.025 - 0.0025) * 215;
    const Rpx = Math.max(2.2, rPx * 0.16);
    const tailPx = Math.max(3, rPx * 0.28);
    const hooks = caminhos.map(pontosDePath);
    for (const pts of hooks) expect(pts.length).toBeGreaterThanOrEqual(6);
    // Cada gancho tem uma ponta reta (primeiro segmento do gancho 1 / último segmento do gancho 2) de tamanho
    // no mesmo sentido geométrico (paralelas), formando as duas pernas do U (dobra de 90° para dentro).
    const h0 = hooks[0]!;
    const h1 = hooks[1]!;
    const tail0 = { a: h0[0]!, b: h0[1]! };
    const tail1 = { a: h1[h1.length - 2]!, b: h1[h1.length - 1]! };
    expect(Math.hypot(tail0.b[0] - tail0.a[0], tail0.b[1] - tail0.a[1])).toBeCloseTo(tailPx, 1);
    expect(Math.hypot(tail1.b[0] - tail1.a[0], tail1.b[1] - tail1.a[1])).toBeCloseTo(tailPx, 1);
    expect(Math.abs(tail0.a[1] - tail0.b[1])).toBeLessThan(1e-6);
    expect(Math.abs(tail1.a[1] - tail1.b[1])).toBeLessThan(1e-6);
    // Separação entre as duas pernas = 2·R; as pontas ficam afastadas (não se tocam).
    const separacao = Math.abs(tail0.b[1] - tail1.a[1]);
    expect(separacao).toBeCloseTo(2 * Rpx, 1);
    expect(separacao).toBeGreaterThan(tailPx * 0.7);
    const pontaIni = tail0.a;
    const pontaFim = tail1.b;
    expect(Math.hypot(pontaIni[0] - pontaFim[0], pontaIni[1] - pontaFim[1])).toBeCloseTo(2 * Rpx, 1);
    const cruzam = (a: [number, number], b: [number, number], c: [number, number], d: [number, number]): boolean => {
      const o = (p: [number, number], q: [number, number], r: [number, number]): number =>
        (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
      return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
    };
    expect(cruzam(tail0.a, tail0.b, tail1.a, tail1.b)).toBe(false);
    // O corpo do estribo é um anel circular completo (raio rPx constante em todos os pontos, sem curva para dentro
    // antes do gancho) e os dois ganchos encontram o anel tangencialmente no mesmo ponto T.
    const anel = [...grupoEstribo.matchAll(/<path[^>]*class="[^"]*arm-svg-estribo[^"]*"[^>]*>/g)]
      .map((m) => m[0])
      .find((tag) => tag.includes('d="M'));
    expect(anel).toBeTruthy();
    const ptsAnel = pontosDePath(anel!);
    expect(ptsAnel.length).toBeGreaterThan(50);
    const raiosAnel = ptsAnel.map(([x, y]) => Math.hypot(x - cx, y - cy));
    expect(Math.max(...raiosAnel)).toBeLessThan(rPx + 0.1);
    expect(Math.min(...raiosAnel)).toBeGreaterThan(rPx - 0.1);
    expect(Math.hypot(ptsAnel[0]![0] - ptsAnel[ptsAnel.length - 1]![0], ptsAnel[0]![1] - ptsAnel[ptsAnel.length - 1]![1])).toBeLessThan(0.2);
    const tangencia = ptsAnel[0]!;
    expect(Math.hypot(tangencia[0] - h0[h0.length - 1]![0], tangencia[1] - h0[h0.length - 1]![1])).toBeLessThan(0.2);
    expect(Math.hypot(tangencia[0] - h1[0]![0], tangencia[1] - h1[0]![1])).toBeLessThan(0.2);
  });
});

describe('SecaoArmadura: término do longitudinal da estaca, penetração da estaca e distribuição de malha', () => {
  it('controles de término do longitudinal da estaca só aparecem no contexto de estaca e gravam estacaAlturaM', () => {
    const long = regraBase({ papel: 'longitudinal', direcao: 'vertical', face: 'ambas', bitolaMm: 12.5, quantidade: 4 });
    const coluna = renderArm('column', [long]);
    expect(contem(coluna, 'data-termino="estaca"')).toBe(false);
    expect(contem(coluna, 'id="ctx-0-estaca-altura"')).toBe(false);

    const topo = renderArm('column', [long], { contextoEstaca: true, alturaBlocoM: 0.6 });
    expect(contem(topo, 'data-termino="estaca"')).toBe(true);
    expect(contem(topo, 'id="ctx-0-estaca-altura"')).toBe(false);
    expect(contem(topo, t('pt', 'arm_estaca_termino_titulo'))).toBe(true);
    expect(contem(topo, `data-termino="estaca"`)).toBe(true);

    const custom = renderArm('column', [{ ...long, estacaAlturaM: 0.25 }], { contextoEstaca: true, alturaBlocoM: 0.6 });
    expect(contem(custom, 'id="ctx-0-estaca-altura"')).toBe(true);
    expect(/id="ctx-0-estaca-altura"[^>]*value="0.25"|value="0.25"[^>]*id="ctx-0-estaca-altura"/.test(custom)).toBe(true);
    // Máximo exibido/limitado = altura do bloco − recobrimento − raio.
    expect(custom).toContain(t('pt', 'arm_estaca_altura_max', { v: '0,57' }));
    // Em papel que não é longitudinal o término da estaca não aparece.
    const estribo = renderArm('column', [regraBase({ papel: 'estribo', bitolaMm: 5, quantidade: 2 })], { contextoEstaca: true, alturaBlocoM: 0.6 });
    expect(contem(estribo, 'data-termino="estaca"')).toBe(false);
    // Troca para papel sem término de estaca limpa o campo.
    expect(normalizarRegraParaPapel('column', { ...long, estacaAlturaM: 0.2 }, 'estribo')).not.toHaveProperty('estacaAlturaM');
  });

  it('prévia do bloco sob estaca: fuste penetra no bloco e armadura longitudinal avança até o topo (ou altura personalizada)', () => {
    const regras: ArmaduraDef[] = [
      regraBase({ papel: 'estribo', bitolaMm: 8, quantidade: 2, gancho: 135 }),
      regraBase({ papel: 'diagonalX', bitolaMm: 8 }),
    ];
    const geom = (estacaAlturaM?: number) => ({
      formaSapata: 'blocoEstaca' as const,
      geometria: {
        shapeSapata: 'blocoEstaca' as const,
        widthM: 0.8,
        lengthM: 0.8,
        thicknessM: 0.6,
        piles: [{
          radiusM: 0.15, x: 0, y: 0, penetracaoM: 0.1, trechoAbaixoM: 4,
          pileTypeId: 'pt_x', secaoArmadura: 'circular' as const,
          armadura: [{ papel: 'longitudinal' as const, bitolaMm: 12.5, quantidade: 4, ...(estacaAlturaM !== undefined ? { estacaAlturaM } : {}) }],
        }],
      },
    });
    const preview = svgPrevia(renderArm('footing', regras, geom()));
    // Bloco tem y de topo < 100 e base em 100 (bloco elevado na prévia); estaca deve começar acima da base (penetrando).
    const grupoPile = /<g[^>]*data-pile="1"[\s\S]*?<\/g>/.exec(preview)?.[0] ?? '';
    expect(grupoPile).toContain('data-pile-penetracao="1"');
    expect(grupoPile).toContain('data-forma="estaca"');
    const rectPile = /<rect[^>]*data-forma="estaca"[^>]*>/.exec(grupoPile)?.[0] ?? '';
    const yPile = Number(/y="([\d.]+)"/.exec(rectPile)?.[1] ?? '999');
    expect(yPile).toBeLessThan(100); // topo da estaca dentro do bloco
    expect(grupoPile).toContain('data-pile-armadura="1"');
    const linhasArm = [...grupoPile.matchAll(/<line[^>]*data-pile-armadura="1"[^>]*>/g)].map((m) => m[0]);
    expect(linhasArm).toHaveLength(2);
    // Barras longitudinais sobem acima da base do bloco (y2 < 100) e param antes do topo (y2 > topo do bloco ~47.7).
    for (const l of linhasArm) {
      const y2 = Number(/y2="([\d.]+)"/.exec(l)?.[1] ?? '999');
      expect(y2).toBeLessThan(100);
      expect(y2).toBeGreaterThan(48);
    }
    const topoPadrao = Number(/data-pile-armadura-topo="([\d.]+)"/.exec(grupoPile)?.[1] ?? '0');
    expect(topoPadrao).toBeCloseTo(0.56875, 4);

    const custom = svgPrevia(renderArm('footing', regras, geom(0.2)));
    const grupoCustom = /<g[^>]*data-pile="1"[\s\S]*?<\/g>/.exec(custom)?.[0] ?? '';
    const topoCustom = Number(/data-pile-armadura-topo="([\d.]+)"/.exec(grupoCustom)?.[1] ?? '0');
    expect(topoCustom).toBeCloseTo(0.2, 4);
    expect(topoCustom).toBeLessThan(topoPadrao);
  });

  it('malha na prévia: quantidade 1 fica no centro; 2 ou mais incluem as duas extremidades, e espaçamento também cobre as pontas', () => {
    const cxDeCirculosMalha = (svg: string): number[] =>
      [...svg.matchAll(/<circle[^>]*>/g)]
        .map((m) => m[0])
        .filter((tag) => tag.includes('arm-svg-c-malha'))
        .map((tag) => Number(/cx="([\d.]+)"/.exec(tag)?.[1] ?? 'NaN'));
    // Sapata retangular: malha Y (direção Y) aparece como pontos distribuídos em X.
    const uma = renderArm('footing', [regraBase({ papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 10, quantidade: 1 })], {
      geometria: { widthM: 2, lengthM: 2, thicknessM: 0.4 },
    });
    const dots1 = cxDeCirculosMalha(svgPrevia(uma));
    expect(dots1).toHaveLength(1);
    expect(dots1[0]).toBeCloseTo(80, 4);

    const duas = renderArm('footing', [regraBase({ papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 10, quantidade: 2 })], {
      geometria: { widthM: 2, lengthM: 2, thicknessM: 0.4 },
    });
    const dots2 = cxDeCirculosMalha(svgPrevia(duas));
    expect(dots2).toHaveLength(2);
    expect(dots2[0]).toBeLessThan(80);
    expect(dots2[1]).toBeGreaterThan(80);

    const espacada = renderArm('footing', [regraBase({ papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 10, espacamentoCm: 30 })], {
      geometria: { widthM: 2, lengthM: 2, thicknessM: 0.4 },
    });
    const dotsEsp = cxDeCirculosMalha(svgPrevia(espacada));
    expect(dotsEsp.length).toBeGreaterThan(2);
    expect(dotsEsp[0]).toBeLessThan(80);
    expect(dotsEsp[dotsEsp.length - 1]).toBeGreaterThan(80);

    // Parede: malha horizontal com quantidade 1 deve ficar centrada (não colada no topo).
    const parede = renderArm('wall', [regraBase({ papel: 'malha', direcao: 'horizontal', face: 'A', bitolaMm: 8, quantidade: 1 })], {
      geometria: { thicknessM: 0.15 },
    });
    const prevParede = svgPrevia(parede);
    const linhas = [...prevParede.matchAll(/<line[^>]*>/g)]
      .map((m) => m[0])
      .filter((tag) => tag.includes('arm-svg-c-malha'))
      .map((tag) => Number(/y1="([\d.]+)"/.exec(tag)?.[1] ?? 'NaN'));
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).toBeGreaterThan(24);
  });
});

describe('SecaoArmadura: arranque igual ao pilar', () => {
  it('oferece modo personalizado/igual ao pilar e oculta campos inertes quando igual ao pilar', () => {
    const base = regraBase({ papel: 'arranque', direcao: 'vertical', bitolaMm: 12.5, quantidade: 4 });
    const manual = renderArm('footing', [base]);
    expect(contem(manual, 'data-modo-arranque="1"')).toBe(true);
    const ariaMaterial = `aria-label="${t('pt', 'arm_material')} 1"`;
    expect(contem(manual, `id="ctx-0-bitola"`)).toBe(true);
    expect(contem(manual, 'id="ctx-0-modo"')).toBe(true);
    expect(contem(manual, 'id="ctx-0-recobrimento"')).toBe(true);
    expect(contem(manual, ariaMaterial)).toBe(true);
    expect(contem(manual, 'data-arranque-igual-pilar-dica="1"')).toBe(false);

    const igual = renderArm('footing', [{ ...base, arranqueIgualPilar: true }]);
    expect(contem(igual, 'data-modo-arranque="1"')).toBe(true);
    expect(contem(igual, 'data-arranque-igual-pilar-dica="1"')).toBe(true);
    expect(contem(igual, t('pt', 'arm_arranque_igual_pilar_dica'))).toBe(true);
    expect(contem(igual, 'id="ctx-0-bitola"')).toBe(false);
    expect(contem(igual, 'id="ctx-0-modo"')).toBe(false);
    expect(contem(igual, 'id="ctx-0-recobrimento"')).toBe(false);
    expect(contem(igual, ariaMaterial)).toBe(false);
    // Término e gancho continuam disponíveis.
    expect(contem(igual, 'data-termino="arranque"')).toBe(true);
    expect(contem(igual, 'id="ctx-0-gancho"')).toBe(true);
    expect(resumoRegra({ ...base, arranqueIgualPilar: true }, (k, args) => t('pt', k, args), 'pt', 'footing')).toContain(
      t('pt', 'arm_arranque_igual_pilar'),
    );
    expect(normalizarRegraParaPapel('footing', { ...base, arranqueIgualPilar: true }, 'malha')).not.toHaveProperty('arranqueIgualPilar');

    // Em outro tipo de elemento o controle de modo de arranque não aparece.
    const viga = renderArm('beam', [regraBase({ papel: 'estribo', direcao: 'transversal', bitolaMm: 5, quantidade: 2 })]);
    expect(contem(viga, 'data-modo-arranque="1"')).toBe(false);
  });

  it('todas as chaves de i18n do arranque igual ao pilar existem nos 7 idiomas', () => {
    const idiomas = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const;
    for (const lang of idiomas) {
      const dict = I18N[lang] as unknown as Record<string, string | undefined>;
      for (const k of ['arm_arranque_modo', 'arm_arranque_personalizado', 'arm_arranque_igual_pilar', 'arm_arranque_igual_pilar_dica'] as const) {
        expect(dict[k], `${lang}:${k}`).toBeTruthy();
      }
    }
  });
});
