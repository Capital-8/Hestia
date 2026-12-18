import { describe, expect, it } from 'vitest';
import { createEmptyProject } from './defaults.ts';
import { applyCommand } from './commands.ts';
import {
  CONJUNTO_PADRAO_ID, catalogoDeConjuntos, comDesenho, comPrimitivo, comPrimitivoNovo, conjuntoPorId, conjuntoSimbolosAtivo,
  conjuntosDoProjeto, criarConjuntoSimbolos, desenhoDaFamilia, desenhoDoConjunto, desenhoPadrao, escalaDoConjunto, exportarConjuntoSimbolos,
  idLivreDeConjunto, importarConjuntoSimbolos, normalizarConjunto, normalizarDesenho, primitivoPadrao, secaoDoPlano, semPrimitivo,
  type ConjuntoSimbolos, type DesenhoSimbolo,
} from './conjuntosSimbolos.ts';
import type { PlanView } from './planView.ts';
import type { SectionView } from './types.ts';

/** Desenho com uma linha de 50 mm, fixo nos testes (nada calculado pelo código testado). */
function linha(): DesenhoSimbolo {
  return { id: 'desenho_fam_x', nome: 'X', vistas: ['planta'], plano: 'xy', primitivos: [{ tipo: 'linha', de: [-25, 0], ate: [25, 0] }] };
}

function conjunto(id: string, nome: string, extra: Partial<ConjuntoSimbolos> = {}): ConjuntoSimbolos {
  return { id, nome, origem: 'escritorio', escala: 'modelo', desenhos: {}, ...extra };
}

const plano = (id: string, extra: Partial<PlanView> = {}): PlanView => ({ id, levelId: 'lv_0', discipline: 'arquitetura', name: id, ...extra });
const corte = (id: string, extra: Partial<SectionView> = {}): SectionView => ({
  id, name: id, kind: 'section', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, depth: 3, ...extra,
});

describe('conjuntos de símbolos: conjunto padrão e fallback', () => {
  it('o padrão do programa é virtual, usa a escala de papel e guarda os desenhos elétricos padrão', () => {
    const p = createEmptyProject('pt');
    const padrao = conjuntoSimbolosAtivo(p);
    expect(padrao.id).toBe(CONJUNTO_PADRAO_ID);
    expect(padrao.origem).toBe('programa');
    expect(padrao.escala).toBe('papel');
    expect(Object.keys(padrao.desenhos).length).toBeGreaterThan(0);
    expect(padrao.desenhos['fam_luminaria_plafon_redondo']?.nome).toBe('Plafon redondo');
    expect(catalogoDeConjuntos(p).map((c) => c.id)).toEqual([CONJUNTO_PADRAO_ID]);
    expect(desenhoDaFamilia(p, CONJUNTO_PADRAO_ID, 'fam_x')).toBeUndefined();
  });

  it('o conjunto do escritório substitui só as famílias desenhadas e cai no fallback', () => {
    const a = conjunto('a', 'A', { desenhos: { fam_x: linha() } });
    const b = conjunto('b', 'B', { fallbackId: 'a', desenhos: { fam_y: linha() } });
    const p = { ...createEmptyProject('pt'), conjuntosSimbolos: [a, b] };
    expect(desenhoDaFamilia(p, 'b', 'fam_y')?.id).toBe('desenho_fam_x');
    expect(desenhoDaFamilia(p, 'b', 'fam_x')?.id).toBe('desenho_fam_x');
    expect(desenhoDaFamilia(p, 'b', 'fam_z')).toBeUndefined();
    expect(desenhoDaFamilia(p, 'a', 'fam_y')).toBeUndefined();
  });

  it('fallback em ciclo não trava: a busca para e devolve o padrão do programa', () => {
    const a = conjunto('a', 'A', { fallbackId: 'b' });
    const b = conjunto('b', 'B', { fallbackId: 'a' });
    const p = { ...createEmptyProject('pt'), conjuntosSimbolos: [a, b] };
    expect(desenhoDaFamilia(p, 'a', 'fam_x')).toBeUndefined();
    expect(conjuntoSimbolosAtivo(p, { conjuntoSimbolosId: 'a' }).id).toBe('a');
  });

  it('leitura ignora conjunto malformado, id reservado e id repetido', () => {
    const p = {
      ...createEmptyProject('pt'),
      conjuntosSimbolos: [conjunto('a', 'A'), { id: 'a', nome: 'outro' }, { id: CONJUNTO_PADRAO_ID, nome: 'x' }, { nome: 'sem id' }] as unknown as ConjuntoSimbolos[],
    };
    expect(conjuntosDoProjeto(p).map((c) => c.id)).toEqual(['a']);
  });
});

describe('conjunto ativo por projeto e por vista', () => {
  it('a vista vence o projeto; a escolha explícita vence a vista', () => {
    const p = {
      ...createEmptyProject('pt'),
      conjuntosSimbolos: [conjunto('proj', 'Projeto'), conjunto('planta', 'Planta'), conjunto('secao', 'Seção'), conjunto('explicito', 'Explícito')],
      settings: { ...createEmptyProject('pt').settings, conjuntoSimbolosId: 'proj' },
      planViews: [plano('pv_1', { conjuntoSimbolosId: 'planta' })],
      views: [corte('sv_1', { conjuntoSimbolosId: 'secao' })],
    };
    expect(conjuntoSimbolosAtivo(p).id).toBe('proj');
    expect(conjuntoSimbolosAtivo(p, { planId: 'pv_1' }).id).toBe('planta');
    expect(conjuntoSimbolosAtivo(p, { sectionViewId: 'sv_1' }).id).toBe('secao');
    expect(conjuntoSimbolosAtivo(p, { planId: 'pv_1', conjuntoSimbolosId: 'explicito' }).id).toBe('explicito');
  });

  it('o corte é reconhecido pela linha, inclusive com as pontas invertidas', () => {
    const p = { ...createEmptyProject('pt'), views: [corte('sv_1', { a: { x: 1, y: 2 }, b: { x: 5, y: 2 }, conjuntoSimbolosId: 'secao' })], conjuntosSimbolos: [conjunto('secao', 'Seção')] };
    expect(secaoDoPlano(p, { a: { x: 1, y: 2 }, b: { x: 5, y: 2 } })?.id).toBe('sv_1');
    expect(secaoDoPlano(p, { a: { x: 5, y: 2 }, b: { x: 1, y: 2 } })?.id).toBe('sv_1');
    expect(conjuntoSimbolosAtivo(p, { sectionPlano: { a: { x: 1, y: 2 }, b: { x: 5, y: 2 } } }).id).toBe('secao');
  });

  it('id que não existe cai no próximo nível e nunca quebra', () => {
    const p = { ...createEmptyProject('pt'), conjuntosSimbolos: [conjunto('a', 'A')], settings: { ...createEmptyProject('pt').settings, conjuntoSimbolosId: 'sumiu' } };
    expect(conjuntoSimbolosAtivo(p).id).toBe(CONJUNTO_PADRAO_ID);
    expect(conjuntoPorId(p, 'sumiu')).toBeUndefined();
  });

  it('a escala é do conjunto: papel fixa a prancha, modelo acompanha a vista', () => {
    expect(escalaDoConjunto(conjunto('a', 'A'))).toBe('modelo');
    expect(escalaDoConjunto(conjunto('a', 'A', { escala: 'papel' }))).toBe('papel');
  });

  it('o comando grava a lista sanitizada e a vista guarda a escolha', () => {
    const p = createEmptyProject('pt');
    applyCommand(p, { type: 'setConjuntosSimbolos', conjuntos: [conjunto('a', 'A', { desenhos: { fam_x: linha() } }), conjunto('b', 'B')] });
    expect(conjuntosDoProjeto(p).map((c) => c.id)).toEqual(['a', 'b']);
    applyCommand(p, { type: 'addPlanView', plan: plano('pv_1') });
    applyCommand(p, { type: 'updatePlanView', id: 'pv_1', patch: { conjuntoSimbolosId: 'b' } });
    expect(p.planViews?.[0]?.conjuntoSimbolosId).toBe('b');
    applyCommand(p, { type: 'updatePlanView', id: 'pv_1', patch: { conjuntoSimbolosId: undefined } });
    expect(p.planViews?.[0]?.conjuntoSimbolosId).toBeUndefined();
    applyCommand(p, { type: 'addView', view: corte('sv_1') });
    applyCommand(p, { type: 'updateView', id: 'sv_1', patch: { conjuntoSimbolosId: 'a' } });
    expect(p.views[0]?.conjuntoSimbolosId).toBe('a');
  });

  it('o comando apaga a lista quando fica vazia e limpa a escolha do projeto que sumiu', () => {
    const p = createEmptyProject('pt');
    p.settings.conjuntoSimbolosId = 'a';
    applyCommand(p, { type: 'setConjuntosSimbolos', conjuntos: [conjunto('a', 'A')] });
    expect(p.settings.conjuntoSimbolosId).toBe('a');
    applyCommand(p, { type: 'setConjuntosSimbolos', conjuntos: [] });
    expect(p.conjuntosSimbolos).toBeUndefined();
    expect(p.settings.conjuntoSimbolosId).toBeUndefined();
  });
});

describe('editor simples do desenho', () => {
  it('cria o desenho de exemplo com uma linha e normaliza as vistas repetidas', () => {
    const d = desenhoPadrao('fam_x', 'Tomada');
    expect(d.vistas).toEqual(['planta']);
    expect(d.plano).toBe('xy');
    expect(d.primitivos).toEqual([{ tipo: 'linha', de: [-40, 0], ate: [40, 0] }]);
    expect(normalizarDesenho({ ...d, vistas: ['planta', 'planta', 'corte'] }, 'fam_x')?.vistas).toEqual(['planta', 'corte']);
  });

  it('troca, acrescenta e remove primitivos sem mutar o original', () => {
    const d = desenhoPadrao('fam_x', 'X');
    const mais = comPrimitivoNovo(d, primitivoPadrao('texto'));
    expect(d.primitivos).toHaveLength(1);
    expect(mais.primitivos).toHaveLength(2);
    const trocado = comPrimitivo(mais, 0, primitivoPadrao('arco'));
    expect(trocado.primitivos[0]).toEqual({ tipo: 'arco', centro: [0, 0], raio: 40, deGraus: 0, ateGraus: 180 });
    expect(semPrimitivo(mais, 0).primitivos).toEqual([primitivoPadrao('texto')]);
    expect(semPrimitivo(d, 0).primitivos).toHaveLength(1);
  });

  it('o conjunto novo é do escritório e o desenho entra/sai por família', () => {
    const c = criarConjuntoSimbolos('c1', '  Escritório  ', 'papel');
    expect(c).toMatchObject({ id: 'c1', nome: 'Escritório', origem: 'escritorio', escala: 'papel' });
    const com = comDesenho(c, 'fam_x', linha());
    expect(com.desenhos.fam_x?.primitivos).toHaveLength(1);
    expect(desenhoDoConjunto(com, 'fam_x')?.id).toBe('desenho_fam_x');
    expect(comDesenho(com, 'fam_x', undefined).desenhos).toEqual({});
    expect(c.desenhos).toEqual({});
  });

  it('ids livres não repetem', () => {
    expect(idLivreDeConjunto('conjunto', [])).toBe('conjunto');
    expect(idLivreDeConjunto('conjunto', ['conjunto'])).toBe('conjunto_2');
    expect(idLivreDeConjunto('conjunto', ['conjunto', 'conjunto_2'])).toBe('conjunto_3');
  });
});

describe('arquivo do conjunto', () => {
  it('exporta e importa o mesmo conjunto', () => {
    const original = conjunto('c1', 'Escritório', { escala: 'papel', fallbackId: CONJUNTO_PADRAO_ID, desenhos: { fam_x: linha() } });
    const texto = exportarConjuntoSimbolos(original);
    expect(JSON.parse(texto)).toMatchObject({ formato: 'hestia.conjunto-simbolos', versao: 1 });
    const lido = importarConjuntoSimbolos(texto);
    expect(lido.ok).toBe(true);
    if (lido.ok) expect(lido.conjunto).toEqual(original);
  });

  it('recusa JSON quebrado, envelope de outro formato/versão, id do programa e conteúdo inválido', () => {
    expect(importarConjuntoSimbolos('{')).toEqual({ ok: false, erro: 'json' });
    expect(importarConjuntoSimbolos(JSON.stringify({ formato: 'outro', versao: 1, conjunto: {} }))).toEqual({ ok: false, erro: 'formato' });
    expect(importarConjuntoSimbolos(JSON.stringify({ formato: 'hestia.conjunto-simbolos', versao: 2, conjunto: {} }))).toEqual({ ok: false, erro: 'versao' });
    expect(importarConjuntoSimbolos(exportarConjuntoSimbolos(conjunto(CONJUNTO_PADRAO_ID, 'x')))).toEqual({ ok: false, erro: 'conteudo' });
    expect(importarConjuntoSimbolos(JSON.stringify({ id: 'a', nome: 'A', desenhos: { fam_x: { primitivos: [] } } }))).toEqual({ ok: false, erro: 'conteudo' });
  });

  it('aceita conjunto solto (sem envelope) para arquivo feito à mão', () => {
    const lido = importarConjuntoSimbolos(JSON.stringify(conjunto('c1', 'A', { desenhos: { fam_x: linha() } })));
    expect(lido.ok).toBe(true);
    if (lido.ok) expect(lido.conjunto.id).toBe('c1');
  });

  it('normaliza números inválidos e primitivos vazios para fora', () => {
    expect(normalizarConjunto({ id: 'a', nome: 'A', desenhos: { fam_x: { vistas: ['planta'], plano: 'xy', primitivos: [{ tipo: 'linha', de: [0, Number.NaN], ate: [1, 1] }] } } })).toBeNull();
    expect(normalizarConjunto({ id: 'a', nome: 'A', desenhos: { fam_x: { vistas: ['planta'], plano: 'xy', primitivos: [{ tipo: 'arco', centro: [0, 0], raio: 0, deGraus: 0, ateGraus: 90 }] } } })).toBeNull();
    expect(normalizarConjunto({ id: 'a', nome: 'A', desenhos: { fam_x: { vistas: [], plano: 'xy', primitivos: [{ tipo: 'texto', posicao: [0, 0], texto: 'A', altura: 5 }] } } })).toBeNull();
  });
});
