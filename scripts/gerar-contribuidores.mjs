// Atualiza a lista de contribuidores da janela "Sobre" com a contagem pública do GitHub.
// Uso: node scripts/gerar-contribuidores.mjs (GITHUB_TOKEN é opcional). Grava só nome, usuário e quantidade.
import { writeFileSync } from 'node:fs';

const REPO = 'engdennylsonsantos-cloud/Hestia';
const SAIDA = new URL('../apps/web/src/ui/dialogs/contribuidores.json', import.meta.url);
/** Contas da mesma pessoa: a contagem da primeira entra na segunda. */
const MESMA_PESSOA = { dennylson: 'engdennylsonsantos-cloud' };

const cabecalho = { accept: 'application/vnd.github+json', 'user-agent': 'hestia-contribuidores' };
if (process.env.GITHUB_TOKEN) cabecalho.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

async function ler(caminho) {
  const r = await fetch(`https://api.github.com/${caminho}`, { headers: cabecalho });
  if (!r.ok) throw new Error(`GitHub respondeu ${r.status} em ${caminho}`);
  return r.json();
}

const total = new Map();
for (let pagina = 1; ; pagina += 1) {
  const lista = await ler(`repos/${REPO}/contributors?per_page=100&page=${pagina}`);
  for (const { login, contributions, type } of lista) {
    if (type === 'Bot') continue;
    const usuario = MESMA_PESSOA[login.toLowerCase()] ?? login;
    total.set(usuario, (total.get(usuario) ?? 0) + contributions);
  }
  if (lista.length < 100) break;
}

const pessoas = [];
for (const [usuario, contribuicoes] of total) {
  const { name } = await ler(`users/${usuario}`);
  pessoas.push({ nome: name?.trim() || usuario, usuario, contribuicoes });
}
pessoas.sort((a, b) => b.contribuicoes - a.contribuicoes || a.nome.localeCompare(b.nome));
if (pessoas.length === 0) throw new Error('Nenhum contribuidor recebido: a lista atual foi mantida.');
writeFileSync(SAIDA, `${JSON.stringify({ data: new Date().toLocaleDateString('sv-SE'), pessoas }, null, 2)}\n`);
console.log(pessoas.map((p) => `${p.nome}: ${p.contribuicoes}`).join('\n'));
