import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createZip } from '@hestia/io';
import { describe, expect, it } from 'vitest';
import { buildIssueFormUrl, prepareSubmission, zipCopyName, type PreparedSubmission } from './catalogSubmit.ts';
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
