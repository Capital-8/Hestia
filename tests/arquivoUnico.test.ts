/**
 * Plugin de arquivo único: parse do bloco `@hestia-plugin` (bloco e comentário de linha), erros legíveis, pacote
 * `manifest.json` + `main.js` aceito por `openPackage`/`validateManifestAny`/`validarArquivos`, execução real no
 * testkit e smoke test do CLI `scripts/suplementos-unico.mts`.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openPackage } from '@hestia/io';
import { validateManifestAny } from '@hestia/plugin-api';
import { afterAll, describe, expect, it } from 'vitest';
import {
  ArquivoUnicoError,
  arquivosDoPluginUnico,
  empacotarPluginUnico,
  lerPluginArquivoUnico,
} from '../sdk/arquivoUnico.ts';
import { carregarArquivos, criarTeste } from '../sdk/testkit.ts';
import { validarArquivos } from '../sdk/validar.ts';

const RAIZ = path.resolve(import.meta.dirname, '..');
const tmp = mkdtempSync(path.join(tmpdir(), 'hestia-arquivo-unico-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const fonteMinima = (manifesto: string, codigo = 'export async function ola() { return 1; }'): string =>
  `/* @hestia-plugin\n${manifesto}\n*/\n${codigo}`;

describe('lerPluginArquivoUnico', () => {
  it('lê bloco /* @hestia-plugin e aplica defaults (manifesto 2.0, script, main.js, hestiaApi, version, name)', () => {
    const fonte = fonteMinima(`{
      "id": "com.exemplo.meu-plugin",
      "capabilities": ["model.read"],
      "contributes": {}
    }`, '\n// comentário do código\nexport async function ola() { return 1; }\n');
    const r = lerPluginArquivoUnico(fonte);
    expect(r.manifest).toMatchObject({
      manifestVersion: 2,
      id: 'com.exemplo.meu-plugin',
      name: 'Meu Plugin',
      version: '1.0.0',
      hestiaApi: '1.0',
      runtime: 'script',
      entry: 'main.js',
      capabilities: ['model.read'],
    });
    expect(r.codigo).toBe('// comentário do código\nexport async function ola() { return 1; }');
  });

  it('aceita bloco com decoração de asteriscos e comentário de linha // @hestia-plugin', () => {
    const comAsteriscos = `/*
 * @hestia-plugin
 * {
 *   "id": "com.exemplo.asteriscos",
 *   "version": "2.3.4",
 *   "name": "Asteriscos",
 *   "capabilities": ["model.read"]
 * }
 */
export async function ola() { return 2; }
`;
    expect(lerPluginArquivoUnico(comAsteriscos).manifest).toMatchObject({
      id: 'com.exemplo.asteriscos', name: 'Asteriscos', version: '2.3.4', entry: 'main.js',
    });

    const emLinhas = `// @hestia-plugin
// { "id": "com.exemplo.linhas", "capabilities": ["model.read"] }
export async function ola() { return 3; }
`;
    const r = lerPluginArquivoUnico(emLinhas);
    expect(r.manifest.id).toBe('com.exemplo.linhas');
    expect(r.manifest.entry).toBe('main.js');
    expect(r.codigo).toContain('export async function ola');
  });

  it('rejeita bloco ausente, JSON inválido, capability inválida e campos reservados errados com mensagens legíveis', () => {
    expect(() => lerPluginArquivoUnico('export async function ola() {}')).toThrow(ArquivoUnicoError);
    expect(() => lerPluginArquivoUnico('export async function ola() {}')).toThrow(/@hestia-plugin/);

    expect(() => lerPluginArquivoUnico(fonteMinima('{ quebrado'))).toThrow(/JSON inválido/);
    expect(() => lerPluginArquivoUnico(fonteMinima('[]'))).toThrow(/objeto JSON/);
    expect(() => lerPluginArquivoUnico('/* @hestia-plugin\n*/')).toThrow(/não contém o manifesto JSON/);
  });
});

describe('erros de manifesto e estrutura', () => {
  it('capability desconhecida cita o código e o nome', () => {
    const fonte = fonteMinima('{ "id": "com.exemplo.ruim", "capabilities": ["voar"] }');
    let erro: unknown;
    try { lerPluginArquivoUnico(fonte); } catch (e) { erro = e; }
    expect(erro).toBeInstanceOf(ArquivoUnicoError);
    expect((erro as Error).message).toContain('[unknown_capability]');
    expect((erro as Error).message).toContain('"voar"');
  });

  it('recusa runtime diferente de script, entry diferente de main.js e manifestVersion diferente de 2', () => {
    expect(() => lerPluginArquivoUnico(fonteMinima('{ "id": "com.exemplo.a", "capabilities": [], "runtime": "declarative" }')))
      .toThrow(/"runtime" não pode ser/);
    expect(() => lerPluginArquivoUnico(fonteMinima('{ "id": "com.exemplo.a", "capabilities": [], "entry": "outro.js" }')))
      .toThrow(/"entry" não pode ser/);
    expect(() => lerPluginArquivoUnico(fonteMinima('{ "id": "com.exemplo.a", "capabilities": [], "manifestVersion": 1 }')))
      .toThrow(/"manifestVersion" não pode ser/);
  });

  it('recusa código ausente, import relativo e handler citado que não existe', () => {
    expect(() => lerPluginArquivoUnico(fonteMinima('{ "id": "com.exemplo.a", "capabilities": [] }', '')))
      .toThrow(/não tem código/);
    expect(() => lerPluginArquivoUnico(fonteMinima(
      '{ "id": "com.exemplo.a", "capabilities": [] }',
      'import x from "./outro.js";\nexport async function ola() {}',
    ))).toThrow(/import\/export estático de caminho relativo/);
    const comHandler = fonteMinima(JSON.stringify({
      id: 'com.exemplo.handler',
      capabilities: ['ui.commands'],
      contributes: { commands: [{ id: 'a', title: { pt: 'A', en: 'A' }, run: { type: 'handler', ref: 'naoExiste' } }] },
    }));
    expect(() => lerPluginArquivoUnico(comHandler)).toThrow(/\[handler_missing\]/);
  });
});

describe('arquivos e pacote .hestiapkg', () => {
  const fonte = fonteMinima(JSON.stringify({
    id: 'com.exemplo.pacote',
    name: 'Pacote',
    version: '1.2.3',
    capabilities: ['model.read'],
  }), 'export async function ola() { return 42; }');

  it('gera manifest.json + main.js aceitos pelo validador e pelo openPackage', async () => {
    const arquivos = arquivosDoPluginUnico(fonte);
    expect(arquivos.map((a) => a.path)).toEqual(['manifest.json', 'main.js']);
    const res = validarArquivos(arquivos);
    expect(res.ok, JSON.stringify(res.problemas)).toBe(true);
    expect(res.id).toBe('com.exemplo.pacote');

    const bytes = empacotarPluginUnico(fonte);
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(empacotarPluginUnico(fonte)).toEqual(bytes); // determinístico
    const aberto = await openPackage(bytes);
    expect(aberto.manifest.id).toBe('com.exemplo.pacote');
    expect(aberto.manifest.entry).toBe('main.js');
    expect(aberto.manifest.runtime).toBe('script');
    expect(new TextDecoder().decode(aberto.files.get('main.js'))).toContain('return 42');

    const bruto = JSON.parse(new TextDecoder().decode(arquivos.find((a) => a.path === 'manifest.json')!.data)) as unknown;
    const v = validateManifestAny(bruto);
    expect(v.ok).toBe(true);
  });

  it('roda de verdade no testkit (carregarArquivos + criarTeste)', async () => {
    const fonteExecutavel = fonteMinima(JSON.stringify({
      id: 'com.exemplo.executa',
      name: 'Executa',
      version: '1.0.0',
      capabilities: ['model.read', 'ui.commands'],
      contributes: {
        commands: [{ id: 'ola', title: { pt: 'Olá', en: 'Hi' }, run: { type: 'handler', ref: 'ola' } }],
      },
    }), `export async function ola(ctx) {
      const projeto = await ctx.model.read();
      return { message: { pt: 'elementos=' + Object.keys(projeto.elements).length, en: 'elements=' + Object.keys(projeto.elements).length } };
    }`);
    const sup = carregarArquivos(arquivosDoPluginUnico(fonteExecutavel));
    expect(sup.manifest.id).toBe('com.exemplo.executa');
    const t = await criarTeste(sup);
    expect(await t.call('ola')).toEqual({ message: { pt: 'elementos=0', en: 'elements=0' } });
    expect(t.registry.commands().map((c) => c.qid)).toEqual(['com.exemplo.executa:ola']);
    t.fechar();
  });
});

describe('CLI scripts/suplementos-unico.mts', () => {
  // Cada chamada sobe um processo; devolver o controle entre elas deixa o vitest responder em máquina lenta.
  const rodar = async (args: string[]) => {
    await new Promise((r) => setTimeout(r, 0));
    return spawnSync(
      process.execPath,
      [path.join(RAIZ, 'node_modules', 'vite-node', 'vite-node.mjs'), path.join(RAIZ, 'scripts', 'suplementos-unico.mts'), '--', ...args],
      { cwd: RAIZ, encoding: 'utf8', timeout: 60000 },
    );
  };

  it('valida sem gravar, gera <dir>/dist/<id>.hestiapkg e respeita --saida; erro sai com código 1', async () => {
    const fonte = fonteMinima(JSON.stringify({
      id: 'com.exemplo.cli',
      name: 'CLI',
      version: '0.2.0',
      capabilities: ['model.read'],
    }), 'export async function ola() { return 7; }');
    const arquivo = path.join(tmp, 'plugin-unico.js');
    writeFileSync(arquivo, fonte);

    const validar = await rodar([arquivo, '--validar']);
    expect(validar.status, `${validar.stdout}\n${validar.stderr}`).toBe(0);
    expect(validar.stdout).toContain('id: com.exemplo.cli');
    expect(validar.stdout).toContain('capabilities: model.read');
    expect(validar.stdout).toContain('arquivos: manifest.json, main.js');
    expect(existsSync(path.join(tmp, 'dist', 'com.exemplo.cli.hestiapkg'))).toBe(false);

    const gerar = await rodar([arquivo]);
    expect(gerar.status, `${gerar.stdout}\n${gerar.stderr}`).toBe(0);
    const destinoPadrao = path.join(tmp, 'dist', 'com.exemplo.cli.hestiapkg');
    expect(existsSync(destinoPadrao)).toBe(true);
    const aberto = await openPackage(new Uint8Array(readFileSync(destinoPadrao)));
    expect(aberto.manifest.id).toBe('com.exemplo.cli');

    const saida = path.join(tmp, 'saida-personalizada', 'meu.hestiapkg');
    const comSaida = await rodar([arquivo, '--saida', saida]);
    expect(comSaida.status, `${comSaida.stdout}\n${comSaida.stderr}`).toBe(0);
    expect(existsSync(saida)).toBe(true);

    const ruins = path.join(tmp, 'ruim.js');
    writeFileSync(ruins, 'export async function ola() {}');
    const erro = await rodar([ruins]);
    expect(erro.status).toBe(1);
    expect(erro.stderr).toContain('@hestia-plugin');
  }, 120000);
});
