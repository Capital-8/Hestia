/**
 * Plugin de arquivo único: valida e empacota um `.js`/`.mjs` com o manifesto JSON num comentário `@hestia-plugin` no
 * topo num `.hestiapkg` instalável. Reutiliza `sdk/arquivoUnico.ts` (validador do app + zip determinístico).
 *
 * Uso: npx vite-node scripts/suplementos-unico.mts -- <arquivo.js> [--saida <caminho.hestiapkg>] [--validar]
 * Saída padrão: `<pasta do arquivo>/dist/<id>.hestiapkg`. `--saida` escolhe outro caminho; `--validar` só confere e não
 * grava. Erros saem legíveis e o comando termina com código 1.
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ArquivoUnicoError, arquivosDoPluginUnico, empacotarPluginUnico, lerPluginArquivoUnico } from '../sdk/arquivoUnico.ts';
import { formatarProblemas, validarArquivos } from '../sdk/validar.ts';

const USO = 'Uso: npx vite-node scripts/suplementos-unico.mts -- <arquivo.js> [--saida <caminho.hestiapkg>] [--validar]';

function falhar(mensagem: string): never {
  console.error(mensagem);
  process.exitCode = 1;
  throw new Error('__SAIR__');
}

function principal(): void {
  const args = process.argv.slice(2);
  let soValidar = false;
  let saida: string | undefined;
  const posicionais: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i]!;
    if (a === '--') continue;
    if (a === '--validar') soValidar = true;
    else if (a === '--ajuda' || a === '--help' || a === '-h') {
      console.log(USO);
      return;
    } else if (a === '--saida') {
      const valor = args[i + 1];
      if (!valor || valor.startsWith('--')) falhar(`--saida exige um caminho.\n${USO}`);
      saida = valor;
      i += 1;
    } else if (a.startsWith('--saida=')) {
      saida = a.slice('--saida='.length);
      if (!saida) falhar(`--saida exige um caminho.\n${USO}`);
    } else if (a.startsWith('-')) {
      falhar(`Opção desconhecida: ${a}\n${USO}`);
    } else {
      posicionais.push(a);
    }
  }
  if (posicionais.length !== 1) falhar(USO);
  const arquivo = path.resolve(posicionais[0]!);
  if (!existsSync(arquivo) || !statSync(arquivo).isFile()) falhar(`Arquivo não encontrado: ${arquivo}`);

  let fonte: string;
  try {
    fonte = readFileSync(arquivo, 'utf8');
  } catch (e) {
    falhar(`Não foi possível ler ${arquivo}: ${e instanceof Error ? e.message : String(e)}`);
  }
  const nome = path.basename(arquivo);
  try {
    const { manifest } = lerPluginArquivoUnico(fonte);
    const arquivos = arquivosDoPluginUnico(fonte);
    const res = validarArquivos(arquivos);
    if (!res.ok) falhar(formatarProblemas(nome, res));
    // O arquivo único não gera README.md por design; esse aviso não ajuda no comando.
    for (const p of res.problemas) {
      if (p.nivel === 'aviso' && !p.mensagem.startsWith('Sem README.md')) console.log(`${nome}: aviso: ${p.mensagem}`);
    }
    const bytes = empacotarPluginUnico(fonte);
    const destinoPadrao = path.join(path.dirname(arquivo), 'dist', `${manifest.id}.hestiapkg`);
    const destino = saida ? path.resolve(saida) : destinoPadrao;

    console.log(`id: ${manifest.id}`);
    console.log(`versão: ${manifest.version}`);
    console.log(`capabilities: ${manifest.capabilities.length > 0 ? manifest.capabilities.join(', ') : '(nenhuma)'}`);
    console.log(`arquivos: ${arquivos.map((a) => a.path).join(', ')}`);
    console.log(`tamanho: ${bytes.length} bytes`);
    if (!soValidar) {
      mkdirSync(path.dirname(destino), { recursive: true });
      writeFileSync(destino, bytes);
      console.log(`pacote: ${path.relative(process.cwd(), destino) || destino}`);
    } else {
      console.log('validação ok (--validar: pacote não gravado)');
    }
  } catch (e) {
    if (e instanceof Error && e.message === '__SAIR__') return;
    if (e instanceof ArquivoUnicoError) {
      console.error(`${nome}: ERRO\n${e.message}`);
      process.exitCode = 1;
      return;
    }
    throw e;
  }
}

try {
  principal();
} catch (e) {
  if (!(e instanceof Error && e.message === '__SAIR__')) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exitCode = 1;
  }
}
