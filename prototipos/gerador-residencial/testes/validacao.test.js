import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { carregarRegras } from '../src/regras.js';
import { validar } from '../src/validacao/validar.js';
import { construirGrafo, caminhoMaisCurto } from '../src/validacao/grafo.js';
import { criarContexto } from '../src/validacao/contexto.js';

const ler = (rel) => JSON.parse(readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8'));
const regras = carregarRegras(ler('dados/regras.br-generico.json'));
const briefPequeno = ler('contratos/exemplos/brief.casa-pequena.json');
const briefDuplex = ler('testes/fixtures/brief.duplex.json');
const exemplo = ler('contratos/exemplos/layout.casa-pequena.json');
const duplex = ler('testes/fixtures/layout.duplex-base.json');
const clone = (o) => JSON.parse(JSON.stringify(o));
const ids = (achados) => [...new Set(achados.map((a) => a.regra))].sort();
const achar = (v, regra) => [...v.violacoes, ...v.avisos].filter((a) => a.regra === regra);

test('exemplo casa-pequena valida com zero violações e pontuação só de avisos', () => {
  const v = validar(exemplo, briefPequeno, regras);
  assert.deepEqual(v.violacoes, []);
  const soma = v.avisos.reduce((s, a) => s + a.penalidade, 0);
  assert.equal(v.pontuacao, soma);
  for (const a of v.avisos) {
    assert.ok(a.regra && a.mensagem && a.penalidade > 0 && a.penalidade <= regras.peso(a.regra));
  }
});

test('duplex-base valida com zero violações', () => {
  const v = validar(duplex, briefDuplex, regras);
  assert.deepEqual(v.violacoes, []);
});

test('validar é determinístico e não altera a entrada', () => {
  const antes = JSON.stringify(duplex);
  assert.deepEqual(validar(duplex, briefDuplex, regras), validar(duplex, briefDuplex, regras));
  assert.equal(JSON.stringify(duplex), antes);
});

test('cômodo menor que o mínimo', () => {
  const v = validar(ler('testes/fixtures/layout.comodo-pequeno.json'), briefPequeno, regras);
  assert.deepEqual(ids(v.violacoes), ['comodo.sala.area_min']);
  assert.match(v.violacoes[0].mensagem, /sala/);
  assert.equal(v.pontuacao >= 1000, true);
});

test('porta batendo em porta', () => {
  const v = validar(ler('testes/fixtures/layout.porta-bate-porta.json'), briefPequeno, regras);
  assert.deepEqual(ids(v.violacoes), ['porta.arco_porta']);
  assert.deepEqual(v.violacoes[0].elementos.sort(), ['p_banheiro_leste', 'p_suite_banheiro']);
});

test('janela fora da parede', () => {
  const v = validar(ler('testes/fixtures/layout.janela-fora-parede.json'), briefPequeno, regras);
  assert.deepEqual(ids(v.violacoes), ['janela.fora_da_parede']);
  assert.match(v.violacoes[0].mensagem, /j_suite/);
});

test('cômodo inacessível', () => {
  const brief = clone(briefPequeno);
  brief.adjacencias = brief.adjacencias.filter((a) => a.b !== 'banheiro');
  const v = validar(ler('testes/fixtures/layout.comodo-inacessivel.json'), brief, regras);
  assert.deepEqual(ids(v.violacoes), ['circulacao.alcancavel']);
  assert.deepEqual(v.violacoes[0].elementos, ['banheiro']);
  // com a adjacência obrigatória do brief, ela também é citada
  const v2 = validar(ler('testes/fixtures/layout.comodo-inacessivel.json'), briefPequeno, regras);
  assert.deepEqual(ids(v2.violacoes), ['adjacencia.obrigatoria', 'circulacao.alcancavel']);
});

test('janelas desalinhadas entre pavimentos viram aviso com penalidade', () => {
  const v = validar(ler('testes/fixtures/layout.duplex-janela-desalinhada.json'), briefDuplex, regras);
  assert.deepEqual(v.violacoes, []);
  const [a] = achar(v, 'fachada.janela_alinhamento_tol');
  assert.ok(a);
  assert.equal(a.penalidade, regras.peso('fachada.janela_alinhamento_tol'));
  assert.deepEqual(a.elementos.sort(), ['j_sala', 'j_suite']);
  // dentro da tolerância não há aviso
  const l = clone(duplex);
  l.aberturas.find((x) => x.id === 'j_suite').ao_longo = 1.4 + regras.valor('fachada.janela_alinhamento_tol') / 2;
  assert.equal(achar(validar(l, briefDuplex, regras), 'fachada.janela_alinhamento_tol').length, 0);
});

test('escada fora da fórmula de Blondel', () => {
  const v = validar(ler('testes/fixtures/layout.duplex-escada-blondel.json'), briefDuplex, regras);
  assert.deepEqual(ids(v.violacoes), ['escada.blondel_max']);
  assert.match(v.violacoes[0].mensagem, /esc1/);
});

test('escada: espelho, piso, largura, desnível, encontro e altura livre', () => {
  const espelho = clone(duplex);
  Object.assign(espelho.escadas[0], { degraus: 14, espelho: 0.2057, piso: 0.2286, comprimento: 2.97 });
  assert.ok(achar(validar(espelho, briefDuplex, regras), 'escada.espelho_max').length === 1);

  const fina = clone(duplex);
  fina.escadas[0].largura = 0.7;
  assert.ok(achar(validar(fina, briefDuplex, regras), 'escada.largura_min').length === 1);

  const desnivel = clone(duplex);
  desnivel.escadas[0].degraus = 15;
  assert.ok(achar(validar(desnivel, briefDuplex, regras), 'escada.desnivel').length === 1);

  const fora = clone(duplex);
  fora.comodos.find((c) => c.id === 'escada_1').x = 5.15; // vazio de cima deslocado: não coincide nem contém a escada
  assert.ok(achar(validar(fora, briefDuplex, regras), 'escada.encontro_pavimentos').length >= 1);

  const baixa = clone(duplex);
  const vz = baixa.comodos.find((c) => c.id === 'escada_1');
  vz.profundidade = 2.0; // vazio curto: degraus altos ficam sob a laje com menos de 2 m livres
  vz.y = 4.1;
  const vb = validar(baixa, briefDuplex, regras);
  assert.ok(achar(vb, 'escada.altura_livre_min').length === 1);

  const ausente = clone(duplex);
  ausente.escadas = [];
  assert.ok(achar(validar(ausente, briefDuplex, regras), 'escada.ausente').length === 1);
});

test('aberturas: largura, folga de canto, sobreposição, janela em parede interna', () => {
  const estreita = clone(exemplo);
  estreita.aberturas.find((a) => a.id === 'p_sala_cozinha').largura = 0.7;
  assert.deepEqual(ids(validar(estreita, briefPequeno, regras).violacoes), ['porta.largura_min']);

  const banheiro = clone(exemplo);
  banheiro.aberturas.find((a) => a.id === 'p_suite_banheiro').largura = 0.6;
  assert.deepEqual(ids(validar(banheiro, briefPequeno, regras).violacoes), ['porta.largura_min_banheiro']);

  const canto = clone(exemplo);
  canto.aberturas.find((a) => a.id === 'p_sala_cozinha').ao_longo = 3.7; // ocupa 3,3..4,1 numa parede de 4 m
  assert.ok(achar(validar(canto, briefPequeno, regras), 'porta.folga_canto').length === 1);

  const sobre = clone(exemplo);
  sobre.aberturas.find((a) => a.id === 'j_sala').ao_longo = 2.4; // encosta na p_entrada (2,55..3,45)
  assert.ok(achar(validar(sobre, briefPequeno, regras), 'abertura.sobreposicao').length === 1);

  const interna = clone(exemplo);
  const j = interna.aberturas.find((a) => a.id === 'j_sala');
  j.parede = 'i_h1';
  j.ao_longo = 0.7;
  assert.ok(achar(validar(interna, briefPequeno, regras), 'janela.parede_externa').length === 1);

  const cruza = clone(exemplo);
  cruza.aberturas.find((a) => a.id === 'j_suite').ao_longo = 4.4; // atravessa o encontro de i_v com e_S
  assert.ok(achar(validar(cruza, briefPequeno, regras), 'abertura.cruza_parede').length === 1);
});

test('porta bloqueando janela e arco batendo em parede', () => {
  const bloqueia = clone(exemplo);
  bloqueia.aberturas.push({ id: 'p_oeste', parede: 'e_O', tipo: 'porta', ao_longo: 6.5, largura: 0.8, altura: 2.1, peitoril: 0, abre_para: 'sala', dobradica: 'b', liga: ['externo', 'sala'] });
  assert.deepEqual(ids(validar(bloqueia, briefPequeno, regras).violacoes), ['porta.bloqueia_janela']);

  const parede = clone(exemplo);
  const p = parede.aberturas.find((a) => a.id === 'p_suite_banheiro');
  Object.assign(p, { largura: 2.9, ao_longo: 2.0, dobradica: 'a' });
  assert.ok(achar(validar(parede, briefPequeno, regras), 'porta.arco_parede').length === 1);
});

test('geometria: sobreposição, recuo, lado mínimo e proporção', () => {
  const sobre = clone(exemplo);
  sobre.comodos.find((c) => c.id === 'cozinha').y = 7.0;
  assert.ok(achar(validar(sobre, briefPequeno, regras), 'geometria.sobreposicao').length >= 1);

  const recuo = clone(exemplo);
  recuo.comodos.find((c) => c.id === 'sala').y = 3.5;
  assert.ok(achar(validar(recuo, briefPequeno, regras), 'lote.recuo_frente').length === 1);

  const lote = clone(exemplo);
  lote.comodos.find((c) => c.id === 'banheiro').largura = 5; // passa de x=10
  assert.ok(achar(validar(lote, briefPequeno, regras), 'geometria.dentro_lote').length === 1);

  const fino = clone(exemplo);
  fino.comodos.find((c) => c.id === 'banheiro').profundidade = 1.1;
  assert.ok(achar(validar(fino, briefPequeno, regras), 'comodo.lado_min').length === 1);

  const comprido = clone(exemplo);
  comprido.comodos.find((c) => c.id === 'cozinha').largura = 3.85;
  comprido.comodos.find((c) => c.id === 'cozinha').profundidade = 1.8; // 2,14:1 e 6,9 m²
  const [a] = achar(validar(comprido, briefPequeno, regras), 'comodo.proporcao_max');
  assert.ok(a && a.penalidade > 0 && a.penalidade <= regras.peso('comodo.proporcao_max'));
});

test('cômodos: janela exigida e razão de iluminação', () => {
  const sem = clone(exemplo);
  sem.aberturas = sem.aberturas.filter((a) => a.id !== 'j_cozinha');
  assert.deepEqual(ids(validar(sem, briefPequeno, regras).violacoes), ['comodo.janela_exigida']);

  const pouca = clone(exemplo);
  pouca.aberturas.find((a) => a.id === 'j_cozinha').largura = 0.6;
  assert.deepEqual(ids(validar(pouca, briefPequeno, regras).violacoes), ['janela.area_min_razao']);

  const ausente = clone(briefPequeno);
  ausente.comodos.push({ id: 'varanda', tipo: 'varanda' });
  assert.deepEqual(ids(validar(exemplo, ausente, regras).violacoes), ['comodo.presente']);
});

test('circulação: banheiro não abre para a cozinha e adjacências do brief', () => {
  const l = clone(exemplo);
  l.aberturas.push({ id: 'p_cozinha_banheiro', parede: 'i_v', tipo: 'porta', ao_longo: 5.0, largura: 0.8, altura: 2.1, peitoril: 0, abre_para: 'banheiro', dobradica: 'a', liga: ['cozinha', 'banheiro'] });
  assert.ok(achar(validar(l, briefPequeno, regras), 'circulacao.banheiro_cozinha').length === 1);

  const b = clone(briefPequeno);
  b.adjacencias.push({ a: 'sala', b: 'banheiro', tipo: 'contato', forca: 'obrigatoria' });
  b.adjacencias.push({ a: 'cozinha', b: 'suite', tipo: 'separado', forca: 'desejavel' });
  const v = validar(exemplo, b, regras);
  assert.equal(achar(v, 'adjacencia.obrigatoria').length, 1);
  assert.equal(achar(v, 'adjacencia.desejavel').length, 0); // cozinha e suite não se tocam: separado cumprido
});

test('grafo: caminho mais curto entre cômodos', () => {
  const ctx = criarContexto(exemplo, briefPequeno, regras);
  const g = construirGrafo(ctx);
  const r = caminhoMaisCurto(g, 'cozinha', 'banheiro');
  assert.deepEqual(r.caminho, ['cozinha', 'sala', 'suite', 'banheiro']);
  assert.ok(r.distancia > 0);
  assert.equal(caminhoMaisCurto(g, 'sala', 'nao_existe'), null);
});

test('fachada: vidro a oeste respeita norte_graus e peitoril fora da faixa', () => {
  const vidro = clone(exemplo);
  vidro.aberturas.find((a) => a.id === 'j_cozinha').largura = 4.0; // 4 x 1,2 sobre 19,6 m² de fachada oeste
  vidro.aberturas.find((a) => a.id === 'j_cozinha').ao_longo = 2.5;
  assert.equal(achar(validar(vidro, briefPequeno, regras), 'fachada.vidro_max_oeste').length, 1);
  // girando o norte 90° (norte aponta para o leste geométrico), a parede x=1 passa a ser o sul real
  const girado = clone(briefPequeno);
  girado.lote.norte_graus = 90;
  assert.equal(achar(validar(vidro, girado, regras), 'fachada.vidro_max_oeste').length, 0);

  const peitoril = clone(exemplo);
  peitoril.aberturas.find((a) => a.id === 'j_sala').peitoril = 1.4;
  const [p] = achar(validar(peitoril, briefPequeno, regras), 'janela.peitoril_padrao');
  assert.ok(p && p.penalidade > 0);
});

test('conforto: áreas úmidas separadas e ventilação cruzada', () => {
  const v = validar(duplex, briefDuplex, regras);
  assert.equal(achar(v, 'conforto.areas_umidas_agrupadas').length, 1);
  assert.equal(achar(validar(exemplo, briefPequeno, regras), 'conforto.areas_umidas_agrupadas').length, 0);
  const l = clone(exemplo);
  l.aberturas.push({ id: 'j_sala_o', parede: 'e_O', tipo: 'janela', ao_longo: 5.0, largura: 1.2, altura: 1.2, peitoril: 0.9, eixo_vertical: 'O1' });
  l.fachadas.eixos.find((e) => e.id === 'O1').posicao = 9.5;
  const sala = achar(validar(l, briefPequeno, regras), 'conforto.ventilacao_cruzada')[0];
  assert.ok(!sala.elementos.includes('sala'));
  const b = clone(briefPequeno);
  b.preferencias = { ventilacao_cruzada: false };
  assert.equal(achar(validar(exemplo, b, regras), 'conforto.ventilacao_cruzada').length, 0);
});

test('entrada não ortogonal falha com mensagem clara', () => {
  const l = clone(exemplo);
  l.paredes[0].b = [9, 5];
  assert.throws(() => validar(l, briefPequeno, regras), /ortogonal/);
});
