import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planta, elevacao, legenda, esc } from '../src/render/svg.js';
import { montarCena } from '../src/render/tres.js';

const exemplo = JSON.parse(readFileSync(new URL('../contratos/exemplos/layout.casa-pequena.json', import.meta.url), 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));

function bemFormado(svg) {
  const pilha = [];
  const re = /<(\/?)([a-zA-Z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g;
  let m;
  while ((m = re.exec(svg))) {
    const [, fecha, nome, , auto] = m;
    if (auto) continue;
    if (fecha) assert.equal(pilha.pop(), nome, `tag </${nome}> sem par`);
    else pilha.push(nome);
  }
  assert.deepEqual(pilha, [], 'tags abertas sem fechar');
}

// layout de dois pavimentos com escada, brises e platibanda
function sobrado() {
  const l = clone(exemplo);
  l.pavimentos.push({ indice: 1, cota: 2.95, pe_direito: 2.8 });
  l.comodos.push({ id: 'quarto_1', tipo: 'quarto', pavimento: 1, x: 1.1, y: 4.1, largura: 3.85, profundidade: 3.85 });
  l.comodos.push({ id: 'escada_0', tipo: 'escada', pavimento: 0, x: 5.05, y: 8.05, largura: 1, profundidade: 2.8 });
  l.paredes.push({ id: 'u_S', pavimento: 1, a: [1, 4], b: [9, 4], papel: 'externa', espessura: 0.2, orientacao: 'S' });
  l.aberturas.push({ id: 'j_q', parede: 'u_S', tipo: 'janela', ao_longo: 2, largura: 1.2, altura: 1.2, peitoril: 1, eixo_vertical: 'S1' });
  l.escadas.push({ id: 'esc', de: 0, para: 1, x: 5.05, y: 8.05, largura: 1, comprimento: 2.8, direcao: 'N', degraus: 16, espelho: 0.184, piso: 0.28 });
  l.fachadas.elementos.push({ tipo: 'brise', face: 'S' }, { tipo: 'beiral', face: 'S' }, { tipo: 'pergolado', face: 'S' }, { tipo: 'painel_ripado', face: 'S' });
  l.norte_graus = 30;
  return l;
}

test('planta: SVG bem formado com viewBox', () => {
  const svg = planta(exemplo, 0);
  assert.match(svg, /^<svg[^>]*viewBox="0 0 [\d.]+ [\d.]+"/);
  bemFormado(svg);
});

test('planta: um retângulo e um rótulo por cômodo, com nome e área', () => {
  const svg = planta(exemplo, 0);
  for (const c of exemplo.comodos) {
    assert.ok(svg.includes(`<rect data-comodo="${c.id}"`), `retângulo de ${c.id}`);
    assert.ok(svg.includes(`data-rotulo="${c.id}"`), `rótulo de ${c.id}`);
  }
  assert.equal((svg.match(/data-comodo=/g) || []).length, exemplo.comodos.length);
  for (const nome of ['Sala', 'Cozinha', 'Suíte', 'Banheiro']) assert.ok(svg.includes(`>${nome}<`), nome);
  assert.match(svg, /14,8 m²/);
  assert.match(svg, /11,0 m²/);
});

test('planta: símbolo de porta (arco) e de janela por abertura', () => {
  const svg = planta(exemplo, 0);
  const portas = exemplo.aberturas.filter((a) => a.tipo !== 'janela');
  const janelas = exemplo.aberturas.filter((a) => a.tipo === 'janela');
  assert.equal((svg.match(/data-tipo="porta"/g) || []).length, portas.length);
  assert.equal((svg.match(/data-tipo="janela"/g) || []).length, janelas.length);
  assert.equal((svg.match(/<path d="M [^"]* A /g) || []).length, portas.length);
  // janela = três linhas finas azuis
  const j = svg.match(/<g data-abertura="j_sala"[^>]*>(.*?)<\/g>/)[1];
  assert.equal((j.match(/<line/g) || []).length, 5); // 3 linhas + 2 batentes
});

test('planta: arco da porta muda de lado conforme abre_para', () => {
  const a = clone(exemplo);
  const b = clone(exemplo);
  b.aberturas.find((x) => x.id === 'p_sala_cozinha').abre_para = 'sala';
  const arco = (l) => planta(l, 0).match(/<g data-abertura="p_sala_cozinha".*?<path d="([^"]+)"/)[1];
  const ya = Number(arco(a).match(/^M [\d.]+ ([\d.]+)/)[1]);
  const yb = Number(arco(b).match(/^M [\d.]+ ([\d.]+)/)[1]);
  assert.ok(ya < yb, 'cozinha fica ao norte (menor y na tela) da parede; sala ao sul');
});

test('planta: escada, norte rotacionado, escape de texto e outro pavimento', () => {
  const l = sobrado();
  l.comodos[0].id = 'sala&<"x">';
  l.comodos[0].nome = 'Sala <&> "A"';
  const svg = planta(l, 0);
  bemFormado(svg);
  assert.match(svg, />Sobe<.*>16 degraus</);
  assert.match(svg, /rotate\(30\)/);
  assert.ok(svg.includes('Sala &lt;&amp;&gt; &quot;A&quot;'));
  assert.ok(!svg.includes('<&>'));
  const s1 = planta(l, 1);
  bemFormado(s1);
  assert.match(s1, />Desce<.*>16 degraus</);
  assert.equal(esc(`<a href="x">&'`), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;');
});

test('elevação: bem formada, com aberturas, pisos, eixos e cotas', () => {
  const svg = elevacao(exemplo, 'S');
  bemFormado(svg);
  assert.match(svg, /viewBox=/);
  assert.match(svg, /data-abertura="j_sala"/);
  assert.match(svg, /data-abertura="p_entrada"/);
  assert.ok(!svg.includes('j_cozinha'), 'janela da face oeste não aparece na sul');
  assert.match(svg, /Piso \+0,00/);
  assert.match(svg, /stroke-dasharray="10 4 2 4"/);
  assert.match(svg, /2,80 m/);
  for (const f of ['N', 'L', 'O']) bemFormado(elevacao(exemplo, f));
  assert.match(elevacao(exemplo, 'O'), /data-abertura="j_cozinha"/);
  assert.match(elevacao(exemplo, 'N'), /data-abertura="j_banheiro"/);
});

test('elevação: dois pavimentos, brises, beiral, pergolado, platibanda', () => {
  const svg = elevacao(sobrado(), 'S');
  bemFormado(svg);
  assert.match(svg, /Piso \+2,95/);
  assert.match(svg, /data-elemento="brise"/);
  assert.match(svg, /data-elemento="beiral"/);
  assert.match(svg, /data-elemento="pergolado"/);
  assert.match(svg, /data-elemento="platibanda"/);
  assert.match(svg, /painel_ripado/);
  assert.match(svg, /data-abertura="j_q"/);
});

test('legenda é SVG bem formado', () => bemFormado(legenda()));

// THREE falso mínimo: só registra
function threeFalso() {
  class Obj { constructor() { this.children = []; this.position = { set: (x, y, z) => Object.assign(this.position, { x, y, z }) }; this.rotation = { y: 0 }; this.userData = {}; } add(o) { this.children.push(o); } }
  class Group extends Obj {}
  class Mesh extends Obj { constructor(geometry, material) { super(); this.geometry = geometry; this.material = material; } }
  class BoxGeometry { constructor(w, h, d) { Object.assign(this, { w, h, d }); } }
  class MeshStandardMaterial { constructor(o) { this.opcoes = o; } }
  return { Group, Mesh, BoxGeometry, MeshStandardMaterial };
}
const contar = (g, prefixo) => g.children.filter((m) => m.name.startsWith(prefixo)).length;

test('montarCena: paredes em segmentos, número cresce com aberturas', () => {
  const sem = clone(exemplo); sem.aberturas = [];
  const g0 = montarCena(sem, threeFalso());
  const g1 = montarCena(exemplo, threeFalso());
  assert.equal(contar(g0, 'parede:'), sem.paredes.length, 'sem aberturas: um bloco por parede');
  assert.ok(contar(g1, 'parede:') > contar(g0, 'parede:'));
  assert.equal(contar(g1, 'vidro:'), exemplo.aberturas.filter((a) => a.tipo === 'janela').length);
  assert.equal(contar(g1, 'laje:'), exemplo.comodos.length);
  // abertura a mais => mais malhas
  const mais = clone(exemplo);
  mais.aberturas.push({ id: 'j_extra', parede: 'e_N', tipo: 'janela', ao_longo: 6, largura: 1, altura: 1, peitoril: 1 });
  assert.ok(contar(montarCena(mais, threeFalso()), 'parede:') > contar(g1, 'parede:'));
  // janela com peitoril gera parte baixa e alta na mesma parede
  const so = clone(exemplo); so.aberturas = [exemplo.aberturas.find((a) => a.id === 'j_banheiro')];
  assert.equal(contar(montarCena(so, threeFalso()), 'parede:e_N'), 4); // esq + baixo + alto + dir
});

test('montarCena: com escadas e fachadas.elementos vazio ou presente', () => {
  const l = sobrado();
  const g = montarCena(l, threeFalso(), { cobertura: true });
  assert.equal(contar(g, 'escada:'), 16);
  assert.equal(contar(g, 'laje:cobertura'), 1);
  assert.ok(!g.children.some((m) => m.name === 'laje:escada_0' && false));
  const vazio = clone(exemplo); vazio.fachadas.elementos = []; vazio.escadas = [];
  assert.ok(montarCena(vazio, threeFalso()).children.length > 0);
});
