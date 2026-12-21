// Abre a aba Detalhamentos (categoria do navegador e abas de cada elemento), fotografa e mede tempos no app em localhost.
// Uso: PORTA=5484 node tools/vitrine/estrutura-vitrine-detalhes.mjs [pasta-saida]
import { mkdirSync, writeFileSync } from 'node:fs';
import { abrir, abrirModelo, ir, SAIDA } from './estrutura-lib.mjs';
const saida = process.argv[2] ?? SAIDA;
mkdirSync(saida, { recursive: true });
const { browser, page } = await abrir(1900, 1100);
const tempos = {};
try {
  tempos.abrirProjeto = await abrirModelo(page);
  // categoria Detalhamentos no navegador (por Disciplina > Estrutura): lista sem gerar desenho
  const lista = await page.evaluate(async () => {
    const m = await import('/src/editor/detalhamentoEstrutural.ts');
    const t0 = performance.now();
    const itens = m.listarDetalhamentos(window.__hestia.editor.store.project);
    return { n: itens.length, ms: performance.now() - t0, ids: itens.map((i) => [i.id, i.tipo, i.marca]) };
  });
  tempos.listaDetalhamentos = { itens: lista.n, ms: +lista.ms.toFixed(1) };
  // gerar todos: 1ª e 2ª passada (cache)
  for (const passada of ['1a', '2a']) {
    const r = await page.evaluate(async () => {
      const m = await import('/src/editor/detalhamentoEstrutural.ts');
      const store = window.__hestia.editor.store;
      const itens = m.listarDetalhamentos(store.project);
      const t0 = performance.now();
      let desenhos = 0, avisos = 0, falhas = [];
      for (const it of itens) {
        try { const d = m.gerarDetalhe(store, it.id, { lang: 'pt' }); desenhos += d?.desenhos?.length ?? 0; avisos += d?.avisos?.length ?? 0; } catch (e) { falhas.push(`${it.id}: ${e.message}`); }
      }
      return { itens: itens.length, ms: performance.now() - t0, desenhos, avisos, falhas, geracoes: m.estatisticasDetalhamento().geracoes };
    });
    tempos[`gerarTodos_${passada}`] = { ...r, ms: +r.ms.toFixed(0) };
  }
  // abas de elementos
  const alvos = [['P-C03', 'pilar-20x40'], ['P-C01', 'pilar-30x30'], ['P-C17', 'pilar-redondo-alto'], ['V-S06', 'viga-2-vaos'], ['V-S14', 'viga-balanco'], ['V-S01', 'viga-transicao'], ['F-C05', 'sapata'], ['F-C14', 'bloco-2-estacas'], ['F-C16', 'bloco-3-estacas'], ['E-C17', 'estaca']];
  const lajes = await page.evaluate(() => Object.values(window.__hestia.editor.store.project.elements).filter((e) => e.kind === 'slab' && e.estrutural).map((e) => [e.id, e.typeId]));
  for (const [id, tipo] of lajes) alvos.push([id, `laje-${tipo}`]);
  for (const [id, nome] of alvos) {
    const t0 = Date.now();
    await ir(page, { kind: 'detalhe', elementId: id });
    await page.waitForSelector('.detalhe-svg', { timeout: 30000 });
    tempos[`aba ${id}`] = Date.now() - t0;
    await page.waitForTimeout(800);
    await page.locator('.detalhe-view').first().screenshot({ path: `${saida}/detalhe-${nome}.png` });
  }
  // editar um pilar: o detalhe fica desatualizado e atualiza
  const ed = await page.evaluate(async () => {
    const m = await import('/src/editor/detalhamentoEstrutural.ts');
    const { editor } = window.__hestia;
    const antes = m.estadoDetalhe(editor.store.project, 'P-C03');
    editor.store.exec({ type: 'updateElements', ids: ['P-C03'], patch: { comments: 'editado no teste' } });
    const meio = m.estadoDetalhe(editor.store.project, 'P-C03');
    const t0 = performance.now();
    m.gerarDetalhe(editor.store, 'P-C03', { lang: 'pt' });
    const ms = performance.now() - t0;
    const depois = m.estadoDetalhe(editor.store.project, 'P-C03');
    editor.store.undo();
    return { antes, meio, depois, regerarMs: +ms.toFixed(1) };
  });
  tempos.edicaoPilar = ed;
  // aba Detalhamentos do navegador: abre o grupo e conta os nós
  tempos.erros = page.errs.filter((e) => !/8791/.test(e));
  writeFileSync(`${saida}/tempos-detalhes.json`, JSON.stringify(tempos, null, 1));
  console.log(JSON.stringify(tempos, null, 1));
} finally { await browser.close(); }
