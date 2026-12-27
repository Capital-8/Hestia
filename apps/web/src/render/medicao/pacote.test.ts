// @vitest-environment node
/**
 * Pacote publicado: monta de verdade os pontos do programa que chamam a medição e confere que,
 * sem a chave de compilação, painel, opção e coleta não sobram no resultado.
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, type Rollup } from 'vite';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('../../', import.meta.url));
const CHAMADORES = [
  'ui/render/RenderStage.tsx',
  'ui/render/panel/RenderPanelTabBody.tsx',
  'render/camera/montagemEntrada.ts',
  'render/present/controlador.ts',
  'render/preview/channel.ts',
  'render/session/servicosSessao.ts',
];
const MARCAS = [
  'data-medicao', // painel
  'rp-medicao', // opção
  'hestia.medicaoAtraso', // preferência guardada
  'MedidorAtraso', // coleta
  'anexarMedida', // leitura do sufixo do motor
  'Medir e mostrar o atraso', // textos
];

const ENTRADA = 'virtual:chamadores';

async function montar(chave: string): Promise<string> {
  const saida = (await build({
    configFile: false,
    logLevel: 'silent',
    define: { 'import.meta.env.VITE_HESTIA_MEDICAO': JSON.stringify(chave) },
    plugins: [
      {
        name: 'entrada-dos-chamadores',
        enforce: 'pre',
        // Entram só os chamadores e a própria medição; o resto do app fica de fora, senão o teste
        // montaria o programa inteiro.
        resolveId(id, de) {
          if (id === ENTRADA) return id;
          const alvo = id.startsWith('.') && de ? resolve(dirname(de), id) : id;
          const dentro = CHAMADORES.some((c) => alvo === `${SRC}${c}`) || /\/(render|ui\/render)\/medicao\/[^/]+$/.test(alvo);
          return dentro ? alvo : { id: alvo, external: true };
        },
        load: (id) => (id === ENTRADA ? CHAMADORES.map((c) => `export * from '${SRC}${c}';`).join('\n') : null),
      },
    ],
    build: {
      write: false,
      minify: false,
      rollupOptions: { input: ENTRADA, preserveEntrySignatures: 'strict' },
    },
  })) as Rollup.RollupOutput | Rollup.RollupOutput[];
  return [saida]
    .flat()
    .flatMap((s) => s.output)
    .map((o) => (o.type === 'chunk' ? o.code : ''))
    .join('\n');
}

describe('pacote publicado', { timeout: 300_000 }, () => {
  it('sem a chave nada da medição entra', async () => {
    const codigo = await montar('');
    expect(codigo).toContain('rp-sections');
    expect(MARCAS.filter((m) => codigo.includes(m))).toEqual([]);
  });

  it('com a chave entra tudo (o teste acima não é vazio)', async () => {
    const codigo = await montar('1');
    expect(MARCAS.filter((m) => !codigo.includes(m))).toEqual([]);
  });
});
