import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createZip } from '@hestia/io';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildIssueFormUrl, openExternalForm, prepareSubmission, zipCopyName, type PreparedSubmission, splitBilingual } from './catalogSubmit.ts';
import { CATALOG_SUBMIT_FORM_URL } from './catalog.ts';
import { CatalogSubmitPanel } from '../ui/dialogs/CatalogSubmit.tsx';

function packageWith(manifest: Record<string, unknown>, extra: Array<{ path: string; data: string }> = []): Uint8Array {
  return createZip([
    { path: 'manifest.json', data: JSON.stringify(manifest) },
    ...(manifest.entry ? [{ path: String(manifest.entry), data: 'export async function oi() { return 1; }' }] : []),
    ...extra,
  ]);
}

const MANIFEST = {
  manifestVersion: 2,
  id: 'dev.exemplo.formulario',
  name: 'Meu suplemento & Cia',
  version: '2.3.4',
  hestiaApi: '1.0',
  runtime: 'script',
  entry: 'main.js',
  capabilities: ['model.read'],
  description: 'Confere paredes e abre janelas',
  author: 'Fulana de Tal',
  license: 'MIT',
  i18n: { pt: { description: 'Confere paredes e abre janelas' }, en: { description: 'Checks walls and opens windows' } },
};

describe('formulário de envio', () => {
  it('troca a extensão do pacote por .zip', () => {
    expect(zipCopyName('dev.exemplo.formulario.hestiapkg')).toBe('dev.exemplo.formulario.zip');
    expect(zipCopyName('C:\\tmp\\meu.zip')).toBe('meu.zip');
    expect(zipCopyName('sem-extensao')).toBe('sem-extensao.zip');
  });

  it('valida com o mesmo validador do instalador e preenche todos os campos', async () => {
    const r = await prepareSubmission(packageWith(MANIFEST), 'dev.exemplo.formulario.hestiapkg');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.submission.zipName).toBe('dev.exemplo.formulario.zip');
    expect(r.submission.info).toEqual({
      id: 'dev.exemplo.formulario',
      name: 'Meu suplemento & Cia',
      version: '2.3.4',
      author: 'Fulana de Tal',
      license: 'MIT',
      descriptionPt: 'Confere paredes e abre janelas',
      descriptionEn: 'Checks walls and opens windows',
    });
    const url = new URL(r.submission.formUrl);
    expect(`${url.origin}${url.pathname}`).toBe('https://github.com/engdennylsonsantos-cloud/Hestia-suplementos/issues/new');
    expect(url.searchParams.get('template')).toBe('enviar.yml');
    expect(url.searchParams.get('nome')).toBe('Meu suplemento & Cia');
    expect(url.searchParams.get('id')).toBe('dev.exemplo.formulario');
    expect(url.searchParams.get('versao')).toBe('2.3.4');
    expect(url.searchParams.get('descricao_pt')).toBe('Confere paredes e abre janelas');
    expect(url.searchParams.get('descricao_en')).toBe('Checks walls and opens windows');
    expect(url.searchParams.get('autor')).toBe('Fulana de Tal');
    expect(url.searchParams.get('licenca')).toBe('MIT');
    expect(r.submission.formUrl).not.toContain(' ');
    expect(buildIssueFormUrl(r.submission.info)).toBe(r.submission.formUrl);
  });

  it('recusa pacote inválido ou de outro tipo sem montar o formulário', async () => {
    const bad = await prepareSubmission(packageWith({ ...MANIFEST, capabilities: ['model.desconhecida'] }), 'x.hestiapkg');
    expect(bad).toMatchObject({ ok: false, code: 'manifest_invalid' });
    const notZip = await prepareSubmission(new TextEncoder().encode('não é zip'), 'x.hestiapkg');
    expect(notZip.ok).toBe(false);
    const wasm = await prepareSubmission(packageWith(MANIFEST, [{ path: 'a.wasm', data: 'x' }]), 'x.hestiapkg');
    expect(wasm).toMatchObject({ ok: false, code: 'wasm' });
  });

  it('mostra o arquivo .zip para arrastar, o botão de salvar cópia e o link preenchido', async () => {
    const r = await prepareSubmission(packageWith(MANIFEST), 'dev.exemplo.formulario.hestiapkg');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const submission: PreparedSubmission = r.submission;
    const html = renderToStaticMarkup(createElement(CatalogSubmitPanel, { submission, saveMsg: null, onSave: () => undefined }));
    expect(html).toContain('Arraste o arquivo dev.exemplo.formulario.zip');
    expect(html).toContain('Salvar cópia .zip');
    expect(html).toContain('Abrir formulário no GitHub');
    expect(html).toMatch(/href="https:\/\/github\.com\/engdennylsonsantos-cloud\/Hestia-suplementos\/issues\/new\?/);
    expect(html).toContain('template=enviar.yml');
    expect(html).toContain('dev.exemplo.formulario');
    expect(html).toContain('2.3.4');
    expect(html).toContain('Fulana de Tal');
  });
});


describe('abrir formulário do catálogo no navegador padrão', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const info = {
    id: 'dev.exemplo.formulario', name: 'Meu suplemento', version: '2.3.4', author: 'Fulana',
    license: 'MIT', descriptionPt: 'Descrição', descriptionEn: 'Description',
  };
  const url = buildIssueFormUrl(info);

  it('no desktop usa o comando nativo que abre a URL no navegador padrão', async () => {
    const invoke = vi.fn(async () => null);
    vi.stubGlobal('__TAURI_INTERNALS__', { invoke });
    const open = vi.fn();
    vi.stubGlobal('window', { open });
    expect(await openExternalForm(url)).toBe(true);
    expect(invoke).toHaveBeenCalledWith('abrir_url_externa', { url });
    expect(open).not.toHaveBeenCalled();
    // falha do comando nativo é informada, sem cair em window.open
    invoke.mockRejectedValueOnce(new Error('falhou'));
    expect(await openExternalForm(url)).toBe(false);
    expect(open).not.toHaveBeenCalled();
  });

  it('na web abre em nova aba com noopener e cai na âncora com rel noopener noreferrer', async () => {
    vi.stubGlobal('__TAURI_INTERNALS__', undefined);
    vi.stubGlobal('__TAURI__', undefined);
    const open = vi.fn<() => unknown>(() => ({}));
    vi.stubGlobal('window', { open });
    expect(await openExternalForm(url)).toBe(true);
    expect(open).toHaveBeenCalledWith(url, '_blank', 'noopener,noreferrer');

    open.mockReturnValueOnce(null);
    const ligado: Array<{ href: string; target: string; rel: string }> = [];
    const a = { href: '', target: '', rel: '', click: vi.fn(), remove: vi.fn() };
    vi.stubGlobal('document', {
      createElement: () => { ligado.push(a); return a; },
      body: { appendChild: vi.fn() },
    });
    expect(await openExternalForm(url)).toBe(true);
    expect(ligado).toHaveLength(1);
    expect(a.href).toBe(url);
    expect(a.target).toBe('_blank');
    expect(a.rel).toBe('noopener noreferrer');
    expect(a.click).toHaveBeenCalledTimes(1);
  });

  it('recusa endereço que não seja o formulário do catálogo (constante única)', async () => {
    const open = vi.fn<() => unknown>(() => ({}));
    vi.stubGlobal('window', { open });
    vi.stubGlobal('__TAURI_INTERNALS__', undefined);
    vi.stubGlobal('__TAURI__', undefined);
    expect(CATALOG_SUBMIT_FORM_URL).toBe('https://github.com/engdennylsonsantos-cloud/Hestia-suplementos/issues/new');
    expect(await openExternalForm('https://exemplo.invalid/form')).toBe(false);
    expect(await openExternalForm(`${CATALOG_SUBMIT_FORM_URL}/extra`)).toBe(false);
    expect(open).not.toHaveBeenCalled();
  });
});

describe('descrição em dois idiomas num texto só', () => {
  it('separa português e inglês', () => {
    expect(splitBilingual('Exporta o modelo 3D em camadas. / Exports the 3D model in layers.')).toEqual(['Exporta o modelo 3D em camadas.', 'Exports the 3D model in layers.']);
  });
  it('não corta texto comum que tem barra', () => {
    for (const s of ['Calcula água / esgoto de casas térreas e sobrados', 'Lê a / b / c do projeto e devolve o total', 'Só um idioma aqui']) expect(splitBilingual(s)).toEqual([s, s]);
  });
});
