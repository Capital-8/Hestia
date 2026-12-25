import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, type Component, type Project } from '@hestia/model';
import { chaveReconhecimento, type GrupoReconhecimento } from '@hestia/io';
import { editor } from '../../editor/controller.ts';
import { useI18n, type Lang } from '../../editor/i18n.ts';
import { abrirConferenciaIfc, limparConferenciaIfc } from '../../editor/ifcConferencia.ts';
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

const CLASSES: ReadonlyArray<{ classe: string; familyId: string; texto: string; nome: Record<Lang, string> }> = [
  {
    classe: 'IFCJUNCTIONBOX', familyId: 'fam_caixa_4x2', texto: 'Caixa 4x2 de teste',
    nome: { pt: 'Caixa', en: 'Box', es: 'Caja', de: 'Dose', fr: 'Boîte', it: 'Scatola', pl: 'Puszka' },
  },
  {
    classe: 'IFCLIGHTFIXTURE', familyId: 'fam_luminaria_plafon_redondo', texto: 'Luminária de teste',
    nome: { pt: 'Luminária', en: 'Luminaire', es: 'Luminaria', de: 'Leuchte', fr: 'Luminaire', it: 'Luminaria', pl: 'Oprawa oświetleniowa' },
  },
  {
    classe: 'IFCCABLECARRIERSEGMENT', familyId: 'fam_eletroduto_rigido', texto: 'Eletroduto de teste',
    nome: { pt: 'Eletroduto', en: 'Conduit', es: 'Conducto eléctrico', de: 'Leerrohr', fr: 'Conduit', it: 'Tubo protettivo', pl: 'Rura osłonowa' },
  },
  {
    classe: 'IFCCABLECARRIERFITTING', familyId: 'fam_eletroduto_rigido', texto: 'Conexão de teste',
    nome: { pt: 'Conexão', en: 'Connection', es: 'Conexión', de: 'Verbindung', fr: 'Connexion', it: 'Connessione', pl: 'Połączenie' },
  },
  {
    classe: 'IFCOUTLET', familyId: 'fam_tomada_especifica', texto: 'Tomada de teste',
    nome: { pt: 'Tomada', en: 'Outlet', es: 'Toma de corriente', de: 'Steckdose', fr: 'Prise', it: 'Presa', pl: 'Gniazdo' },
  },
  {
    classe: 'IFCSWITCHINGDEVICE', familyId: 'fam_interruptor_simples', texto: 'Interruptor de teste',
    nome: { pt: 'Interruptor', en: 'Switch', es: 'Interruptor eléctrico', de: 'Schalter', fr: 'Interrupteur', it: 'Interruttore', pl: 'Łącznik' },
  },
  {
    classe: 'IFCELECTRICDISTRIBUTIONBOARD', familyId: 'fam_quadro_distribuicao_eletrico', texto: 'Quadro de teste',
    nome: { pt: 'Quadro', en: 'Panel', es: 'Cuadro', de: 'Verteiler', fr: 'Tableau', it: 'Quadro elettrico', pl: 'Rozdzielnica' },
  },
];

function gruposDeTeste(): { project: Project; grupos: GrupoReconhecimento[] } {
  const base = createEmptyProject('Conferência de teste');
  const elements: Record<string, Component> = {};
  const grupos: GrupoReconhecimento[] = [];
  CLASSES.forEach((c, i) => {
    const familia = familiaDaBiblioteca(c.familyId)!;
    const typeId = familia.tipoPadrao ?? familia.tipos[0]?.id ?? null;
    const id = `el_${i}`;
    elements[id] = {
      id, kind: 'component', familyId: c.familyId, typeId, levelId: 'lv_0', order: i,
      x: i, y: 0, z: 0, rotation: 0, mirrored: false, mark: '',
    };
    grupos.push({
      chave: chaveReconhecimento(c.classe, c.texto),
      texto: c.texto,
      exemplo: c.texto,
      classe: c.classe,
      quantidade: 1,
      elementoIds: [id],
      familyId: c.familyId,
      typeId,
      confianca: 'certa',
      motivo: 'teste',
    });
  });
  return { project: { ...base, elements }, grupos };
}

/** Miniatura da linha que contém o texto pedido (recorte do primeiro `<span class="ifec-mini">`). */
function miniaturaDa(html: string, texto: string): string {
  const linha = html.split('<li class="ifec-linha"').find((parte) => parte.includes(texto));
  expect(linha, texto).toBeDefined();
  const i = linha!.indexOf('<span class="ifec-mini"');
  const j = linha!.indexOf('</span>', i);
  return linha!.slice(i, j + 7);
}

beforeEach(() => {
  reactReal.useSyncExternalStore = ((subscribe: never, getSnapshot: never) => useSyncOriginal(subscribe, getSnapshot, getSnapshot)) as typeof React.useSyncExternalStore;
  useI18n.setState({ lang: 'pt' });
  limparConferenciaIfc();
});

afterEach(() => {
  reactReal.useSyncExternalStore = useSyncOriginal;
  limparConferenciaIfc();
  useI18n.setState({ lang: 'pt' });
  editor.store.load(createEmptyProject('vazio'));
});

describe('janela Famílias do arquivo importado: acertos', () => {
  it('as cores das miniaturas são tokens do tema, resolvidos no claro e no escuro', () => {
    const css = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8');
    const claro = css.match(/:root\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(claro).toContain('--fam-corpo: #d8b98b;');
    expect(claro).toContain('--fam-porta: #e9d6b4;');
    expect(claro).toContain('--fam-tampo: #8c6a4a;');
    expect(claro).toContain('--fam-fundo: #b9b2a6;');
    const escuroTema = css.match(/:root\[data-theme='dark'\]\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(escuroTema).toContain('--fam-corpo: #a98a5e;');
    expect(escuroTema).toContain('--fam-fundo: #6d685f;');
    const escuroSistema = css.match(/@media \(prefers-color-scheme: dark\)\s*\{\s*:root:not\(\[data-theme='light'\]\)\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(escuroSistema).toContain('--fam-corpo: #a98a5e;');
    expect(escuroSistema).toContain('--fam-fundo: #6d685f;');

    const dialogo = readFileSync(new URL('./familiasImportadas.css', import.meta.url), 'utf8');
    expect(dialogo).toContain('var(--fam-fundo)');
    expect(dialogo).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });

  it('tomada, interruptor e luminária usam a silhueta da paleta e saem diferentes', () => {
    const { project, grupos } = gruposDeTeste();
    editor.store.load(project);
    abrirConferenciaIfc(grupos);
    const html = renderToStaticMarkup(createElement(FamiliasImportadasDialog));
    const tomada = miniaturaDa(html, 'Tomada de teste');
    const interruptor = miniaturaDa(html, 'Interruptor de teste');
    const luminaria = miniaturaDa(html, 'Luminária de teste');
    const caixa = miniaturaDa(html, 'Caixa 4x2 de teste');
    const eletroduto = miniaturaDa(html, 'Eletroduto de teste');
    for (const [nome, mini] of [['tomada', tomada], ['interruptor', interruptor], ['luminária', luminaria], ['caixa', caixa], ['eletroduto', eletroduto]] as const) {
      expect(mini, nome).toContain('<path');
    }
    expect(tomada).not.toBe(interruptor);
    expect(tomada).not.toBe(luminaria);
    expect(interruptor).not.toBe(luminaria);
  });

  it('mostra o nome comum nos 7 idiomas e guarda a classe original só na dica', () => {
    const { project, grupos } = gruposDeTeste();
    editor.store.load(project);
    abrirConferenciaIfc(grupos);
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      useI18n.setState({ lang });
      const html = renderToStaticMarkup(createElement(FamiliasImportadasDialog));
      for (const c of CLASSES) {
        expect(html, `${lang}.${c.classe} dica`).toContain(`title="${c.classe}"`);
        expect(html, `${lang}.${c.classe} nome`).toContain(c.nome[lang]);
      }
      const textoVisivel = html.replace(/<[^>]*>/g, ' ');
      for (const c of CLASSES) expect(textoVisivel, `${lang} texto técnico`).not.toContain(c.classe);
    }
  });

  it('o foco inicial vai para a primeira escolha, não para o X', () => {
    const { project, grupos } = gruposDeTeste();
    editor.store.load(project);
    abrirConferenciaIfc(grupos);
    const html = renderToStaticMarkup(createElement(FamiliasImportadasDialog));
    expect(html.match(/data-autofocus/g) ?? []).toHaveLength(1);
    const iLinha = html.indexOf('<li class="ifec-linha"');
    const iFoco = html.indexOf('data-autofocus');
    expect(iFoco).toBeGreaterThan(iLinha);
    expect(html.slice(Math.max(0, iFoco - 300), iFoco)).toContain('kit-lsusp');
    const cabecalho = html.slice(0, iLinha);
    expect(cabecalho).not.toContain('data-autofocus');
  });
});
