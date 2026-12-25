import { createRequire } from 'node:module';
import type React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  familiaDaBiblioteca,
  isComponent,
  isGeneric,
  type Component,
  type Project,
} from '@hestia/model';
import { chaveReconhecimento, importIfc, type GrupoReconhecimento, type ImportReport } from '@hestia/io';
import { editor } from '../../editor/controller.ts';
import { I18N, useI18n, type Lang } from '../../editor/i18n.ts';
import {
  CATEGORIAS_CONFERENCIA,
  abrirConferenciaDoRelatorio,
  abrirConferenciaIfc,
  agruparConferencia,
  alvosIniciais,
  aplicarConferencia,
  caixaDosElementos,
  fecharConferenciaIfc,
  limparConferenciaIfc,
  reabrirConferenciaIfc,
  useConferenciaIfc,
  type AlvoConferencia,
} from '../../editor/ifcConferencia.ts';
import {
  CHAVE_PREFERENCIAS_IFC,
  escolhasParaImportacao,
  esquecerEscolha,
  esquecerTodasEscolhas,
  lembrarEscolhas,
  lerEscolhasLembradas,
} from '../../editor/ifcConferenciaPreferencias.ts';
import { ifcBoxes } from '../../../../../packages/io/src/ifcImport/ifcTestKit.ts';
import { FamiliasImportadasDialog } from './FamiliasImportadasDialog.tsx';

vi.mock('../../editor/controller.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../editor/controller.ts')>();
  return { ...actual, useProject: () => actual.editor.store.project, useProjectVersion: () => actual.editor.store.version };
});
vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>();
  const vivo = ((subscribe: never, getSnapshot: never) => real.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)) as typeof real.useSyncExternalStore;
  return { ...real, useSyncExternalStore: vivo, default: { ...real, useSyncExternalStore: vivo } };
});

const reactReal = createRequire(import.meta.url)('react') as typeof React;
const useSyncOriginal = reactReal.useSyncExternalStore;

const PISO_LONGE = { id: 900, type: 'IFCSLAB', name: 'Piso distante', x: -20, y: -20, z: 0, dx: 1, dy: 1, dz: 0.1 };

function descricao(id: number, base: number, texto: string): string[] {
  const produto = 1000 + id * 20 + 10;
  return [
    `#${base}=IFCPROPERTYSINGLEVALUE('Descrição',$,IFCLABEL('${texto}'),$);`,
    `#${base + 1}=IFCPROPERTYSET('PS${base}',$, 'Pset_Teste',$,(#${base}));`,
    `#${base + 2}=IFCRELDEFINESBYPROPERTIES('RD${base}',$, $, $, (#${produto}), #${base + 1});`,
  ];
}

interface Cenario {
  texto: string;
  report: ImportReport;
  project: Project;
}

/** IFC mínimo fictício: 2 tomadas reconhecidas (mesmo texto), 1 caixa em dúvida (genérica) e 1 item sem regra. */
function cenario(): Cenario {
  const extra = [
    ...descricao(1, 500, 'Tomada hexagonal - 2P+T 10 A a 0,30m do piso'),
    ...descricao(2, 530, 'Tomada hexagonal - 2P+T 10 A a 0,30m do piso'),
    ...descricao(3, 560, 'Caixa 2x4 + Placa com furo a 2,20m do piso'),
    ...descricao(4, 590, 'Ponto de câmera fictício no teto'),
  ];
  const texto = ifcBoxes(
    [
      PISO_LONGE,
      { id: 1, type: 'IFCJUNCTIONBOX', name: 'Tomada A', x: 1, y: 2, z: 0.26, dx: 0.08, dy: 0.05, dz: 0.08 },
      { id: 2, type: 'IFCJUNCTIONBOX', name: 'Tomada B', x: 1.5, y: 2, z: 0.26, dx: 0.08, dy: 0.05, dz: 0.08 },
      { id: 3, type: 'IFCJUNCTIONBOX', name: 'Caixa em dúvida', x: 3, y: 2, z: 0.3, dx: 0.08, dy: 0.05, dz: 0.08 },
      { id: 4, type: 'IFCJUNCTIONBOX', name: 'Sem regra', x: 4, y: 2, z: 0.3, dx: 0.08, dy: 0.05, dz: 0.08 },
    ],
    extra,
  );
  const { project, report } = importIfc(texto);
  return { texto, report, project };
}

function memoriaLocal() {
  const dados = new Map<string, string>();
  const storage = {
    getItem: (k: string) => dados.get(k) ?? null,
    setItem: (k: string, v: string) => { dados.set(k, String(v)); },
    removeItem: (k: string) => { dados.delete(k); },
    clear: () => dados.clear(),
    key: (i: number) => [...dados.keys()][i] ?? null,
    get length() { return dados.size; },
  };
  return { storage, dados };
}

beforeEach(() => {
  reactReal.useSyncExternalStore = ((subscribe: never, getSnapshot: never) => useSyncOriginal(subscribe, getSnapshot, getSnapshot)) as typeof React.useSyncExternalStore;
  useI18n.setState({ lang: 'pt' });
  limparConferenciaIfc();
});
afterEach(() => {
  reactReal.useSyncExternalStore = useSyncOriginal;
  vi.unstubAllGlobals();
  limparConferenciaIfc();
  useI18n.setState({ lang: 'pt' });
  editor.store.load(createEmptyProject('vazio'));
});

describe('conferência IFC: agrupamento por descrição', () => {
  it('junta os elementos iguais numa linha, separa em três abas e soma o resumo por item', () => {
    const { project, report } = cenario();
    const grupos = report.reconhecimento ?? [];
    expect(grupos).toHaveLength(3);
    const info = agruparConferencia(project, grupos);
    expect(info.linhas).toHaveLength(3);
    const tomada = info.linhas.find((l) => l.texto.includes('Tomada hexagonal'))!;
    expect(tomada.categoria).toBe('reconhecidos');
    expect(tomada.quantidade).toBe(2);
    expect(tomada.elementoIds).toHaveLength(2);
    expect(tomada.temComponentes).toBe(true);
    expect(tomada.temGenericos).toBe(false);
    const duvida = info.linhas.find((l) => l.texto.includes('Caixa 2x4'))!;
    expect(duvida.categoria).toBe('duvida');
    expect(duvida.familyId).toBe('fam_tomada_especifica');
    expect(duvida.temGenericos).toBe(true);
    const sem = info.linhas.find((l) => l.texto === 'Ponto de câmera fictício no teto')!;
    expect(sem.categoria).toBe('semFamilia');
    expect(sem.familyId).toBeNull();
    expect(sem.temGenericos).toBe(true);
    expect(info.resumo).toEqual({ reconhecidos: 2, duvida: 1, semFamilia: 1, total: 4 });
    expect(CATEGORIAS_CONFERENCIA).toEqual(['duvida', 'reconhecidos', 'semFamilia']);
    expect(info.porCategoria.duvida.map((l) => l.texto)).toEqual([duvida.texto]);
    expect(info.porCategoria.reconhecidos.map((l) => l.texto)).toEqual([tomada.texto]);
    expect(info.porCategoria.semFamilia.map((l) => l.texto)).toEqual([sem.texto]);
  });

  it('mesmo texto+classe em entradas repetidas vira uma linha só, somando quantidade e ids únicos', () => {
    const p = createEmptyProject('x');
    const chave = chaveReconhecimento('IFCJUNCTIONBOX', 'Ponto genérico de teste');
    const grup = (qtd: number, ids: string[]): GrupoReconhecimento => ({
      chave, texto: 'Ponto genérico de teste', exemplo: 'Ponto genérico de teste', classe: 'IFCJUNCTIONBOX', quantidade: qtd,
      elementoIds: ids, familyId: 'fam_tomada_2p_t', typeId: 'dn20', confianca: 'certa', motivo: 'teste',
    });
    const info = agruparConferencia(p, [grup(1, ['a']), grup(2, ['a', 'b'])]);
    expect(info.linhas).toHaveLength(1);
    expect(info.linhas[0]).toMatchObject({ quantidade: 3, elementoIds: ['a', 'b'], categoria: 'reconhecidos' });
    expect(info.resumo.reconhecidos).toBe(3);
  });

  it('a janela mostra resumo, abas na ordem "Em dúvida" primeiro e linha com miniatura, quantidade e ações', () => {
    const { project, report } = cenario();
    editor.store.load(project);
    expect(abrirConferenciaDoRelatorio(report)).toBe(true);
    const html = renderToStaticMarkup(createElement(FamiliasImportadasDialog));
    expect(html).toContain('Famílias do arquivo importado');
    expect(html).toContain('2 reconhecidos');
    expect(html).toContain('1 em dúvida');
    expect(html).toContain('1 sem família');
    expect(html.indexOf('>Em dúvida<')).toBeGreaterThan(-1);
    expect(html.indexOf('>Em dúvida<')).toBeLessThan(html.indexOf('>Reconhecidos<'));
    expect(html.indexOf('>Reconhecidos<')).toBeLessThan(html.indexOf('>Sem família<'));
    // A aba ativa é Em dúvida: a linha da caixa aparece com quantidade, sugestão, troca, manter objeto e localizar.
    expect(html).toContain('Caixa 2x4 + Placa com furo a 2,20m do piso');
    expect(html).toContain('1 un.');
    expect(html).toContain(familiaDaBiblioteca('fam_tomada_especifica')!.nome);
    expect(html).toContain('Trocar família');
    expect(html).toContain('Manter como objeto');
    expect(html).toContain('Localizar na planta');
    expect(html).toContain('Aplicar');
    expect(html).toContain('Agora não');
    expect(html).toContain('Lembrar estas escolhas');
  });
});

describe('conferência IFC: troca, aplicar e desfazer num passo', () => {
  it('troca as famílias escolhidas, inclusive genéricos, e desfaz tudo com um único desfazer', () => {
    const { project, report } = cenario();
    const info = agruparConferencia(project, report.reconhecimento);
    const store = new ProjectStore(project);
    const tomada = info.linhas.find((l) => l.texto.includes('Tomada hexagonal'))!;
    const duvida = info.linhas.find((l) => l.texto.includes('Caixa 2x4'))!;
    const sem = info.linhas.find((l) => l.texto === 'Ponto de câmera fictício no teto')!;

    const iniciais = alvosIniciais(store.project, info.linhas);
    expect(iniciais[tomada.chave]).toEqual({ familyId: 'fam_tomada_2p_t', typeId: 'dn20' });
    expect(iniciais[duvida.chave]).toEqual({ familyId: 'fam_tomada_especifica', typeId: 'ar_condicionado' });
    expect(iniciais[sem.chave]).toBe('generico');

    const escolhas: Record<string, AlvoConferencia> = {
      ...iniciais,
      [tomada.chave]: { familyId: 'fam_interruptor_simples', typeId: 'simples' },
      [duvida.chave]: { familyId: 'fam_caixa_4x2', typeId: 'dn20' },
      [sem.chave]: { familyId: 'fam_caixa_4x4', typeId: 'dn20' },
    };
    const r = aplicarConferencia(store, info.linhas, escolhas, 'Aplicar famílias do IFC');
    expect(r).toEqual({ ok: true, elementos: 4 });
    expect(store.canUndo).toBe(true);
    expect(store.undoLabel).toBe('Aplicar famílias do IFC');

    const antesPorId = new Map(Object.entries(project.elements).map(([id, el]) => [id, { kind: el.kind, familyId: 'familyId' in el ? el.familyId : null }]));
    const comps = Object.values(store.project.elements).filter(isComponent);
    expect(comps).toHaveLength(4);
    expect(comps.find((c) => c.id === tomada.elementoIds[0])?.familyId).toBe('fam_interruptor_simples');
    for (const id of duvida.elementoIds) expect((store.project.elements[id] as Component).familyId).toBe('fam_caixa_4x2');
    for (const id of sem.elementoIds) expect((store.project.elements[id] as Component).familyId).toBe('fam_caixa_4x4');
    expect(comps[0]!.ifcProperties?.some((p) => p.name === 'Descrição')).toBe(true);

    store.undo();
    expect(store.canUndo).toBe(false);
    for (const [id, esperado] of antesPorId) {
      const atual = store.project.elements[id]!;
      expect(atual.kind, id).toBe(esperado.kind);
      expect('familyId' in atual ? atual.familyId : null, id).toBe(esperado.familyId);
    }
    expect(Object.values(store.project.elements).filter(isGeneric)).toHaveLength(2);
    store.redo();
    expect(store.canRedo).toBe(false);
    expect((store.project.elements[duvida.elementoIds[0]!] as Component).familyId).toBe('fam_caixa_4x2');
  });

  it('manter como objeto deixa o genérico intacto e não cria passo de desfazer', () => {
    const { project, report } = cenario();
    const info = agruparConferencia(project, report.reconhecimento);
    const store = new ProjectStore(project);
    const escolhas: Record<string, AlvoConferencia> = alvosIniciais(store.project, info.linhas);
    for (const linha of info.linhas) escolhas[linha.chave] = 'generico';
    const r = aplicarConferencia(store, info.linhas, escolhas);
    expect(r).toEqual({ ok: true, elementos: 0 });
    expect(store.canUndo).toBe(false);
    expect(Object.values(store.project.elements).filter(isGeneric)).toHaveLength(2);
  });

  it('localiza os itens pela caixa em planta sem alterar o projeto', () => {
    const { project, report } = cenario();
    const info = agruparConferencia(project, report.reconhecimento);
    const tomada = info.linhas.find((l) => l.texto.includes('Tomada hexagonal'))!;
    const caixa = caixaDosElementos(project, tomada.elementoIds);
    expect(caixa).not.toBeNull();
    expect(caixa!.minX).toBeLessThan(1.04);
    expect(caixa!.maxX).toBeGreaterThan(1.54);
    expect(caixa!.minY).toBeLessThan(2.025);
    expect(caixa!.maxY).toBeGreaterThan(2.025);
    expect(caixa!.maxX - caixa!.minX).toBeGreaterThanOrEqual(1);
    expect(caixa!.maxY - caixa!.minY).toBeGreaterThanOrEqual(1);
  });
});

describe('conferência IFC: lembrar e esquecer nas preferências do programa', () => {
  it('guarda por chave texto+classe, sem arquivo nem projeto, usa na próxima importação e esquece', () => {
    const { storage, dados } = memoriaLocal();
    vi.stubGlobal('localStorage', storage);
    const c = cenario();
    const info = agruparConferencia(c.project, c.report.reconhecimento);
    const reconhecida = info.linhas.find((l) => l.categoria === 'reconhecidos')!;
    const duvida = info.linhas.find((l) => l.categoria === 'duvida')!;
    const alvos: Record<string, AlvoConferencia> = {
      [reconhecida.chave]: { familyId: 'fam_interruptor_simples', typeId: 'simples' },
      [duvida.chave]: { familyId: 'fam_caixa_4x2', typeId: 'dn20' },
    };
    const salvas = lembrarEscolhas(info.linhas, alvos);
    expect(salvas[reconhecida.chave]).toEqual({ familyId: 'fam_interruptor_simples', typeId: 'simples' });
    expect(salvas[duvida.chave]).toEqual({ familyId: 'fam_caixa_4x2', typeId: 'dn20' });
    const bruto = JSON.parse(dados.get(CHAVE_PREFERENCIAS_IFC)!) as Record<string, unknown>;
    expect(Object.keys(bruto).sort()).toEqual([reconhecida.chave, duvida.chave].sort());
    for (const v of Object.values(bruto)) {
      expect(typeof v === 'string' ? v : Object.keys(v as object).sort()).toEqual(v === 'generico' ? 'generico' : ['familyId', 'typeId']);
    }
    expect(Object.keys(lerEscolhasLembradas()).sort()).toEqual([reconhecida.chave, duvida.chave].sort());
    expect(reconhecida.chave).toBe(chaveReconhecimento('IFCJUNCTIONBOX', reconhecida.texto));

    // Próxima importação do mesmo arquivo usa as preferências lembradas.
    const proxima = importIfc(c.texto, undefined, undefined, undefined, { escolhas: escolhasParaImportacao() });
    const compReconhecido = Object.values(proxima.project.elements).find((e): e is Component => isComponent(e) && e.familyId === 'fam_interruptor_simples');
    expect(compReconhecido).toBeDefined();
    const compDuvida = Object.values(proxima.project.elements).find((e): e is Component => isComponent(e) && e.familyId === 'fam_caixa_4x2');
    expect(compDuvida).toBeDefined();

    // Esquecer uma chave não apaga as outras; esquecer tudo remove a preferência.
    const restantes = esquecerEscolha(reconhecida.chave);
    expect(restantes[reconhecida.chave]).toBeUndefined();
    expect(restantes[duvida.chave]).toBeDefined();
    expect(esquecerTodasEscolhas()).toEqual({});
    expect(lerEscolhasLembradas()).toEqual({});
    expect(dados.has(CHAVE_PREFERENCIAS_IFC)).toBe(false);
  });

  it('lê preferência corrompida como vazia sem lançar', () => {
    const { storage } = memoriaLocal();
    vi.stubGlobal('localStorage', storage);
    storage.setItem(CHAVE_PREFERENCIAS_IFC, '{quebrado');
    expect(lerEscolhasLembradas()).toEqual({});
    storage.setItem(CHAVE_PREFERENCIAS_IFC, JSON.stringify({ a: 'generico', b: { familyId: '' }, c: { familyId: 'fam_x', typeId: 3 } }));
    expect(lerEscolhasLembradas()).toEqual({ a: 'generico' });
  });
});

describe('conferência IFC: arquivo sem itens não abre a janela', () => {
  it('relatório sem reconhecimento ou lista vazia mantém a janela fechada e não renderiza nada', () => {
    expect(abrirConferenciaIfc([])).toBe(false);
    expect(useConferenciaIfc.getState().aberta).toBe(false);
    expect(reabrirConferenciaIfc()).toBe(false);
    const semEletrica = ifcBoxes([{ id: 1, type: 'IFCFURNITURE', name: 'Móvel', x: 0, y: 0, z: 0, dx: 0.5, dy: 0.5, dz: 0.8 }]);
    const { project, report } = importIfc(semEletrica);
    expect(report.reconhecimento).toBeUndefined();
    editor.store.load(project);
    expect(abrirConferenciaDoRelatorio(report)).toBe(false);
    expect(useConferenciaIfc.getState().aberta).toBe(false);
    expect(renderToStaticMarkup(createElement(FamiliasImportadasDialog))).toBe('');
  });

  it('fechar por "Agora não" mantém os grupos para reabrir pelo menu e outro projeto limpa', () => {
    const { project, report } = cenario();
    editor.store.load(project);
    expect(abrirConferenciaDoRelatorio(report)).toBe(true);
    fecharConferenciaIfc();
    expect(useConferenciaIfc.getState().aberta).toBe(false);
    expect(useConferenciaIfc.getState().grupos.length).toBeGreaterThan(0);
    expect(reabrirConferenciaIfc()).toBe(true);
    expect(useConferenciaIfc.getState().aberta).toBe(true);
    expect(renderToStaticMarkup(createElement(FamiliasImportadasDialog))).toContain('Famílias do arquivo importado');
    limparConferenciaIfc();
    expect(renderToStaticMarkup(createElement(FamiliasImportadasDialog))).toBe('');
  });
});

describe('conferência IFC: 500 grupos rola sem travar', () => {
  it('virtualiza a lista longa e monta só a faixa visível abaixo do teto de tempo', () => {
    const p = createEmptyProject('Grande');
    const elements: Record<string, Component> = {};
    const grupos: GrupoReconhecimento[] = [];
    const familyId = 'fam_tomada_2p_t';
    for (let i = 0; i < 500; i++) {
      const id = `c_${i}`;
      elements[id] = {
        id, kind: 'component', familyId, typeId: 'dn20', levelId: 'lv_0', order: i,
        x: i * 0.2, y: 0, z: 0, rotation: 0, mirrored: false, mark: '',
      };
      const texto = `Ponto elétrico fictício ${i}`;
      const classe = 'IFCJUNCTIONBOX';
      grupos.push({
        chave: chaveReconhecimento(classe, texto), texto, exemplo: texto, classe, quantidade: 1,
        elementoIds: [id], familyId, typeId: 'dn20', confianca: 'certa', motivo: 'teste',
      });
    }
    const project: Project = { ...p, elements };
    editor.store.load(project);
    expect(abrirConferenciaIfc(grupos)).toBe(true);

    const t0 = performance.now();
    const html = renderToStaticMarkup(createElement(FamiliasImportadasDialog));
    const ms = performance.now() - t0;
    const linhas = (html.match(/class="ifec-linha"/g) ?? []).length;
    expect(html).toContain('data-total="500"');
    expect(linhas).toBeGreaterThan(0);
    expect(linhas).toBeLessThan(60);
    expect(html).toContain('Ponto elétrico fictício 0');
    expect(html).toContain('500 reconhecidos');
    // units-ok: teto folgado de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] janela Famílias 500 grupos: render ${ms.toFixed(1)} ms (linhas no DOM ${linhas})`);
    expect(ms).toBeLessThan(2500);
  });
});

describe('conferência IFC: textos nos 7 idiomas', () => {
  const IDIOMAS = ['en', 'es', 'de', 'fr', 'it', 'pl'] as const;
  const dic = (l: string): Record<string, string | undefined> => I18N[l as 'pt'] as unknown as Record<string, string | undefined>;
  const chaves = Object.keys(I18N.pt).filter((k) => k.startsWith('ifec_'));

  it('há chaves novas e todas existem, não vazias e com os mesmos marcadores', () => {
    expect(chaves.length).toBeGreaterThanOrEqual(20);
    const ph = (s: string): string => (s.match(/\{[a-zA-Z0-9_]+\}/g) ?? []).sort().join(',');
    for (const l of IDIOMAS) {
      for (const k of chaves) {
        expect(dic(l)[k], `${l}.${k}`).toBeTruthy();
        expect(ph(dic(l)[k]!), `${l}.${k}`).toBe(ph(I18N.pt[k as keyof typeof I18N.pt]));
      }
    }
  });

  it('não deixa português nos outros idiomas e traduz a janela em inglês', () => {
    const marca = /ção|ções|ões\b|\bnão\b|\bpeças?\b/i;
    const IGUAL_LEGITIMO: Record<string, readonly string[]> = { es: ['ifec_objeto_generico'] };
    for (const l of IDIOMAS) {
      for (const k of chaves) {
        expect(marca.test(dic(l)[k] ?? ''), `${l}.${k}`).toBe(false);
        if (!(IGUAL_LEGITIMO[l] ?? []).includes(k)) {
          expect(dic(l)[k], `${l}.${k} igual ao PT`).not.toBe(I18N.pt[k as keyof typeof I18N.pt]);
        }
      }
    }
    const { project, report } = cenario();
    editor.store.load(project);
    abrirConferenciaDoRelatorio(report);
    for (const l of ['pt', ...IDIOMAS] as readonly Lang[]) {
      useI18n.setState({ lang: l });
      const html = renderToStaticMarkup(createElement(FamiliasImportadasDialog));
      expect(html).toContain(I18N[l].ifec_titulo);
    }
    useI18n.setState({ lang: 'en' });
    const en = renderToStaticMarkup(createElement(FamiliasImportadasDialog));
    expect(en).toContain('Remember these choices');
    expect(en).toContain('Keep as object');
    expect(en).not.toContain('Lembrar estas escolhas');
    expect(en).not.toContain('Manter como objeto');
  });
});
