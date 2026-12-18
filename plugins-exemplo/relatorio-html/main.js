// Suplemento de exemplo "Relatório HTML" (runtime script; permissões model.read, io.file, ui.commands, ui.ribbon).
// Demonstra ctx.model.read() + ctx.fs.save(): monta um relatório HTML a partir da cópia do modelo e grava o arquivo
// pelo seletor do usuário (File System Access/download no navegador; diálogo + escrita atômica no desktop).
// Toda leitura/gravação de arquivo é mediada pelo usuário: o script nunca escolhe um caminho do disco.

/** Escapa texto para interpolar com segurança no HTML (dados do projeto são não confiáveis). */
function escHtml(valor) {
  return String(valor ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function nomeSeguro(texto) {
  const base = String(texto ?? 'projeto')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return base || 'projeto';
}

/**
 * Handler do comando "Gerar relatório HTML".
 * @param {import('./hestia-plugin').HestiaContext} ctx
 */
export async function gerarRelatorio(ctx) {
  if (!ctx.model?.read) {
    return {
      title: { pt: 'Relatório HTML', en: 'HTML report' },
      message: { pt: 'Falta a permissão "Ler o modelo" (model.read).', en: 'The "Read the model" (model.read) permission is missing.' },
    };
  }
  if (!ctx.fs?.save) {
    return {
      title: { pt: 'Relatório HTML', en: 'HTML report' },
      message: {
        pt: 'Falta a permissão "Ler e gravar arquivos" (io.file).',
        en: 'The "Read and write files" (io.file) permission is missing.',
      },
    };
  }

  const projeto = await ctx.model.read();
  const elementos = Object.values(projeto.elements ?? {});
  const porTipo = new Map();
  for (const e of elementos) {
    const kind = typeof e.kind === 'string' && e.kind ? e.kind : 'desconhecido';
    porTipo.set(kind, (porTipo.get(kind) ?? 0) + 1);
  }
  const linhasTipo = [...porTipo.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .map(([kind, n]) => `<tr><td>${escHtml(kind)}</td><td>${n}</td></tr>`)
    .join('\n');

  const niveis = Array.isArray(projeto.levels) ? projeto.levels : [];
  const linhasNiveis = niveis
    .map((l) => `<tr><td>${escHtml(l.name ?? l.id)}</td><td>${escHtml(l.id)}</td><td>${Number.isFinite(l.elevation) ? l.elevation : ''}</td></tr>`)
    .join('\n');

  const nomeProjeto = typeof projeto.name === 'string' && projeto.name.trim() ? projeto.name.trim() : 'Projeto';
  const html = `<!doctype html>
<html lang="pt">
<head>
<meta charset="utf-8">
<title>${escHtml(nomeProjeto)} — relatório</title>
<style>
  body { font-family: system-ui, sans-serif; margin: 2rem; color: #222; }
  table { border-collapse: collapse; margin: 1rem 0 2rem; min-width: 18rem; }
  th, td { border: 1px solid #ccc; padding: .35rem .7rem; text-align: left; }
  th { background: #f4f4f4; }
</style>
</head>
<body>
<h1>${escHtml(nomeProjeto)}</h1>
<p>Relatório gerado pelo suplemento Relatório HTML. Total de elementos: <strong>${elementos.length}</strong>.</p>
<h2>Níveis</h2>
<table><thead><tr><th>Nome</th><th>Id</th><th>Elevação (m)</th></tr></thead><tbody>
${linhasNiveis || '<tr><td colspan="3">Nenhum nível.</td></tr>'}
</tbody></table>
<h2>Elementos por tipo</h2>
<table><thead><tr><th>Tipo</th><th>Quantidade</th></tr></thead><tbody>
${linhasTipo || '<tr><td colspan="2">Nenhum elemento.</td></tr>'}
</tbody></table>
</body>
</html>
`;

  const nomeArquivo = `relatorio-${nomeSeguro(nomeProjeto)}.html`;
  let salvo;
  try {
    salvo = await ctx.fs.save(nomeArquivo, html, 'text/html');
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/cancelled/i.test(msg)) {
      return { title: { pt: 'Relatório HTML', en: 'HTML report' }, message: { pt: 'Gravação cancelada pelo usuário.', en: 'Save cancelled by the user.' } };
    }
    throw e;
  }

  ctx.log.info(`relatório HTML gerado (${elementos.length} elemento(s))`);
  return {
    title: { pt: 'Relatório HTML', en: 'HTML report' },
    message: {
      pt: `Relatório salvo como "${salvo.name}" (${elementos.length} elemento(s)).`,
      en: `Report saved as "${salvo.name}" (${elementos.length} element(s)).`,
    },
  };
}
