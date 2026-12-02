import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { carregarRegras } from '../src/regras.js';
import { gerarCandidatos } from '../src/layout/gerar.js';
import { gerarFachada } from '../src/fachada/fachada.js';
import { faceRealDaRua } from '../src/fachada/estilo.js';
import { colocarAberturas, colocarAberturasComRelatorio } from '../src/aberturas/aberturas.js';
import { validar } from '../src/validacao/validar.js';

const ler = (rel) => JSON.parse(readFileSync(new URL(rel, import.meta.url), 'utf8'));
const regras = carregarRegras(ler('../dados/regras.br-generico.json'));
const N = 6; // candidatos por brief
const TOL = 1e-6;

const dirBriefs = new URL('./briefs/', import.meta.url);
const arquivos = readdirSync(dirBriefs).filter((f) => /^(brief-\d\d|layout-).*\.json$/.test(f)).sort();
const BRIEFS = new Map(arquivos.map((f) => [f.replace(/\.json$/, ''), ler(`./briefs/${f}`)]));

// ---------------------------------------------------------------- escadas (só para a circulação fechar)

/** Usa o módulo de escadas se existir e funcionar; senão, uma escada sintética que preenche o vazio. */
let colocarEscadas = null;
try { ({ colocarEscadas } = await import('../src/escadas/escadas.js')); } catch { colocarEscadas = null; }

function comEscadas(layout, brief) {
  if (layout.pavimentos.length < 2) return layout;
  if (colocarEscadas) {
    try {
      const r = colocarEscadas(layout, brief, regras);
      if (r.escadas.length > 0) return r;
    } catch { /* cai no sintético */ }
  }
  const escadas = layout.comodos.filter((c) => c.tipo === 'escada' && c.pavimento === 0).map((c) => {
    const alongX = c.largura >= c.profundidade;
    return { id: `esc_${c.id}`, de: 0, para: 1, x: c.x, y: c.y, largura: alongX ? c.profundidade : c.largura, comprimento: alongX ? c.largura : c.profundidade, direcao: alongX ? 'L' : 'N', degraus: 16, espelho: 0.17, piso: 0.28 };
  });
  return { ...layout, escadas };
}

/** Pipeline: candidatos -> fachada -> aberturas -> escadas -> validação. */
function pipeline(brief, n = N) {
  return gerarCandidatos(brief, regras, n).map((cand) => {
    const comFachada = gerarFachada(cand, brief, regras);
    const { layout, avisos } = colocarAberturasComRelatorio(comFachada, brief, regras);
    const completo = comEscadas(layout, brief);
    return { cand, comFachada, layout, avisos, completo, v: validar(completo, brief, regras) };
  });
}

/** Violações DURAS das famílias de responsabilidade deste módulo. */
function violacoesDoModulo(v) {
  return v.violacoes.filter((x) => /^(porta|janela|abertura)\./.test(x.regra)
    || x.regra === 'comodo.janela_exigida'
    || /^circulacao\.(alcancavel|porta_liga_invalida|banheiro_cozinha)$/.test(x.regra)
    || /^fachada\./.test(x.regra));
}

const RESULTADOS = new Map();
function resultadosDe(nome) {
  if (!RESULTADOS.has(nome)) RESULTADOS.set(nome, pipeline(BRIEFS.get(nome)));
  return RESULTADOS.get(nome);
}

// ---------------------------------------------------------------- critério principal

test('critério: o melhor candidato de pelo menos 8 briefs não tem violação dura de aberturas/circulação/fachada', () => {
  const linhas = [];
  let briefsLimpos = 0;
  for (const nome of BRIEFS.keys()) {
    const rs = resultadosDe(nome);
    const limpos = rs.filter((r) => violacoesDoModulo(r.v).length === 0).length;
    const melhor = [...rs].sort((a, b) => a.v.pontuacao - b.v.pontuacao)[0];
    const melhorLimpo = violacoesDoModulo(melhor.v).length === 0;
    if (melhorLimpo) briefsLimpos += 1;
    const outras = [...new Set(melhor.v.violacoes.filter((x) => !violacoesDoModulo({ violacoes: [x] }).length).map((x) => x.regra))];
    linhas.push(`${nome}: ${limpos}/${rs.length} limpos; melhor ${melhorLimpo ? 'limpo' : 'COM violação'}${outras.length ? `; outras famílias no melhor: ${outras.join(', ')}` : ''}`);
  }
  console.log(`\n${linhas.join('\n')}\nbriefs com melhor candidato limpo: ${briefsLimpos}/${BRIEFS.size}`);
  assert.ok(BRIEFS.size >= 12, 'esperava brief-01..12 e layout-*');
  assert.ok(briefsLimpos >= 8, `só ${briefsLimpos} briefs com melhor candidato limpo`);
});

// ---------------------------------------------------------------- invariantes em TODOS os candidatos

test('todas as aberturas: ids únicos, parede existente, tipos do esquema, portas dentro da parede com folga', () => {
  const folga = regras.valor('porta.folga_canto');
  const tipos = new Set(['porta', 'janela', 'porta_entrada', 'porta_balcao']);
  for (const nome of BRIEFS.keys()) {
    for (const { layout } of resultadosDe(nome)) {
      const ids = new Set();
      const paredes = new Map(layout.paredes.map((w) => [w.id, w]));
      assert.ok(layout.aberturas.length > 0, `${nome}: sem aberturas`);
      for (const a of layout.aberturas) {
        assert.ok(!ids.has(a.id), `${nome}: id repetido ${a.id}`);
        ids.add(a.id);
        assert.ok(tipos.has(a.tipo), `${nome}: tipo inválido ${a.tipo}`);
        const w = paredes.get(a.parede);
        assert.ok(w, `${nome}: ${a.id} aponta para parede inexistente`);
        const comp = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);
        const lo = a.ao_longo - a.largura / 2;
        const hi = a.ao_longo + a.largura / 2;
        if (a.tipo === 'janela') {
          assert.equal(w.papel, 'externa', `${nome}: janela ${a.id} em parede interna`);
          assert.ok(lo >= folga - TOL && hi <= comp - folga + TOL || a.eixo_vertical === undefined, `${nome}: janela ${a.id} a menos de ${folga} m do canto`);
        } else {
          assert.ok(lo >= folga - TOL && hi <= comp - folga + TOL, `${nome}: porta ${a.id} sem folga de canto (${lo.toFixed(3)}..${hi.toFixed(3)} em ${comp.toFixed(3)})`);
          assert.equal(a.peitoril, 0);
          assert.ok(['a', 'b'].includes(a.dobradica), `${nome}: ${a.id} sem dobradiça`);
          assert.ok(layout.comodos.some((c) => c.id === a.abre_para), `${nome}: ${a.id} abre para cômodo inexistente`);
          assert.equal(a.liga.length, 2);
        }
      }
    }
  }
});

test('nenhuma colisão de arcos, arco x parede, sobreposição ou cruzamento de junção em nenhum candidato', () => {
  const ids = ['porta.arco_porta', 'porta.arco_parede', 'porta.bloqueia_janela', 'abertura.sobreposicao', 'abertura.cruza_parede', 'porta.folga_canto', 'janela.fora_da_parede', 'janela.parede_externa', 'abertura.altura_pe_direito'];
  for (const nome of BRIEFS.keys()) {
    for (const { v } of resultadosDe(nome)) {
      const ruins = v.violacoes.filter((x) => ids.includes(x.regra));
      assert.deepEqual(ruins, [], `${nome}: ${ruins.map((x) => x.mensagem).join(' | ')}`);
    }
  }
});

test('larguras de porta vêm das regras (banheiro, entrada, geral) e altura de porta_padrao', () => {
  const geral = regras.valor('porta.largura_min');
  const banho = regras.valor('porta.largura_min_banheiro');
  const entrada = regras.valor('porta.largura_min_entrada');
  for (const nome of BRIEFS.keys()) {
    for (const { layout } of resultadosDe(nome)) {
      const tipoDe = new Map(layout.comodos.map((c) => [c.id, c.tipo]));
      for (const a of layout.aberturas.filter((x) => x.tipo !== 'janela')) {
        const banheiro = a.liga.some((id) => ['banheiro', 'lavabo'].includes(tipoDe.get(id)));
        const esperado = a.tipo === 'porta_entrada' ? entrada : banheiro ? banho : geral;
        assert.ok(Math.abs(a.largura - esperado) < TOL, `${nome}: ${a.id} com largura ${a.largura}, esperado ${esperado}`);
        assert.equal(a.altura, regras.valor('porta.altura_padrao'));
      }
    }
  }
});

test('entrada: exatamente uma porta_entrada, no térreo, na parede externa da face da rua, abrindo para dentro', () => {
  for (const [nome, brief] of BRIEFS) {
    const faceRua = faceRealDaRua(brief);
    for (const { layout } of resultadosDe(nome)) {
      const entradas = layout.aberturas.filter((a) => a.tipo === 'porta_entrada');
      assert.equal(entradas.length, 1, `${nome}: ${entradas.length} portas de entrada`);
      const e = entradas[0];
      const w = layout.paredes.find((p) => p.id === e.parede);
      assert.equal(w.papel, 'externa');
      assert.equal(w.pavimento, 0);
      assert.equal(w.orientacao, faceRua, `${nome}: entrada fora da face da rua`);
      assert.equal(e.liga[0], 'externo');
      assert.equal(e.abre_para, e.liga[1]);
      const elemento = layout.fachadas.elementos.find((x) => x.tipo === 'entrada');
      if (elemento) assert.equal(e.liga[1], elemento.comodo, `${nome}: entrada não está no cômodo previsto pela fachada`);
    }
  }
});

test('sentido de abertura: banheiro/lavabo/closet/despensa sempre abrem para dentro deles; escada nunca recebe a folha', () => {
  const folhas = ['banheiro', 'lavabo', 'closet', 'despensa'];
  for (const nome of BRIEFS.keys()) {
    for (const { layout, avisos } of resultadosDe(nome)) {
      const tipoDe = new Map(layout.comodos.map((c) => [c.id, c.tipo]));
      for (const a of layout.aberturas.filter((x) => x.tipo === 'porta' || x.tipo === 'porta_balcao')) {
        const [x, y] = a.liga;
        const folha = [x, y].filter((id) => folhas.includes(tipoDe.get(id)));
        // exceção declarada: quando o arco não cabe no cômodo preferido, o relatório traz o aviso porta.sentido_abertura
        const avisado = avisos.some((q) => q.regra === 'porta.sentido_abertura' && q.mensagem.includes(a.id));
        if (folha.length === 1 && !avisado) assert.equal(a.abre_para, folha[0], `${nome}: ${a.id} não abre para dentro do ${tipoDe.get(folha[0])}`);
        const escada = [x, y].filter((id) => tipoDe.get(id) === 'escada');
        if (escada.length === 1 && folha.length === 0 && !avisado) assert.notEqual(a.abre_para, escada[0], `${nome}: ${a.id} abre para dentro da escada`);
      }
    }
  }
});

test('banheiro não abre direto para a cozinha, salvo aviso explícito no relatório', () => {
  for (const nome of BRIEFS.keys()) {
    for (const { layout, avisos } of resultadosDe(nome)) {
      const tipoDe = new Map(layout.comodos.map((c) => [c.id, c.tipo]));
      const ruins = layout.aberturas.filter((a) => a.liga && a.liga.some((id) => tipoDe.get(id) === 'cozinha') && a.liga.some((id) => ['banheiro', 'lavabo'].includes(tipoDe.get(id))));
      if (ruins.length) assert.ok(avisos.some((a) => a.regra === 'circulacao.banheiro_cozinha'), `${nome}: porta banheiro-cozinha sem aviso`);
    }
  }
});

test('cada par ligado por `acesso` no brief e com parede comum ganha porta direta (ou aviso)', () => {
  for (const [nome, brief] of BRIEFS) {
    for (const { layout, avisos } of resultadosDe(nome)) {
      for (const adj of (brief.adjacencias ?? []).filter((x) => x.tipo === 'acesso')) {
        const a = layout.comodos.find((c) => c.id === adj.a);
        const b = layout.comodos.find((c) => c.id === adj.b);
        if (!a || !b || a.pavimento !== b.pavimento) continue;
        const porta = layout.aberturas.find((p) => p.liga && p.liga.includes(adj.a) && p.liga.includes(adj.b));
        if (!porta) {
          const citado = avisos.some((x) => /adjacencia|circulacao\.banheiro_cozinha/.test(x.regra) && x.mensagem.includes(adj.a) && x.mensagem.includes(adj.b));
          assert.ok(citado, `${nome}: acesso ${adj.a}-${adj.b} sem porta e sem aviso`);
        }
      }
    }
  }
});

test('janelas: ao menos uma em cada cômodo de permanência que tem parede externa; razão mínima de iluminação cumprida (ou avisada)', () => {
  for (const [nome, brief] of BRIEFS) {
    for (const { layout, avisos, v } of resultadosDe(nome)) {
      const janelaOk = !v.violacoes.some((x) => x.regra === 'janela.area_min_razao' || x.regra === 'comodo.janela_exigida');
      if (!janelaOk) {
        assert.ok(avisos.some((x) => x.regra === 'janela.area_min_razao' || x.regra === 'comodo.janela_exigida'), `${nome}: violação de janela sem aviso no relatório`);
      }
      for (const c of layout.comodos.filter((q) => ['sala', 'quarto', 'suite'].includes(q.tipo))) {
        const tem = layout.aberturas.some((a) => a.tipo === 'janela' && a.id.startsWith(`j_${c.id}`));
        const exigida = brief.comodos.find((q) => q.id === c.id)?.exige_janela ?? true;
        if (!tem && exigida) assert.ok(avisos.some((x) => x.mensagem.includes(c.id)), `${nome}: ${c.id} sem janela e sem aviso`);
      }
    }
  }
});

test('janelas: peitoril padrão (banheiro: peitoril de banheiro), altura dentro do pé-direito, eixo existente na mesma face', () => {
  const padrao = regras.valor('janela.peitoril_padrao');
  const banho = regras.valor('janela.peitoril_banheiro');
  for (const nome of BRIEFS.keys()) {
    for (const { layout } of resultadosDe(nome)) {
      const eixos = new Map(layout.fachadas.eixos.map((e) => [e.id, e]));
      const tipoDe = new Map(layout.comodos.map((c) => [c.id, c.tipo]));
      for (const j of layout.aberturas.filter((a) => a.tipo === 'janela')) {
        const comodo = j.id.replace(/^j_/, '').replace(/(_livre|_\d+)$/, '');
        const esperado = ['banheiro', 'lavabo'].includes(tipoDe.get(comodo)) ? banho : padrao;
        assert.equal(j.peitoril, esperado, `${nome}: peitoril de ${j.id}`);
        const w = layout.paredes.find((p) => p.id === j.parede);
        const pe = layout.pavimentos.find((p) => p.indice === w.pavimento).pe_direito;
        assert.ok(j.peitoril + j.altura <= pe + TOL);
        if (j.eixo_vertical) assert.equal(eixos.get(j.eixo_vertical)?.face, w.orientacao, `${nome}: ${j.id} no eixo de outra face`);
      }
    }
  }
});

test('janelas alinhadas entre pavimentos: mesmo eixo => mesmo centro (tolerância) e mesmo peitoril; largura igual quando possível', () => {
  const tol = regras.valor('fachada.janela_alinhamento_tol');
  let grupos = 0;
  let larguraIgual = 0;
  for (const [nome, brief] of BRIEFS) {
    if (brief.pavimentos.quantidade < 2) continue;
    for (const { layout } of resultadosDe(nome)) {
      const porEixo = new Map();
      const paredes = new Map(layout.paredes.map((p) => [p.id, p]));
      for (const j of layout.aberturas.filter((a) => a.tipo === 'janela' && a.eixo_vertical)) {
        const w = paredes.get(j.parede);
        const horiz = Math.abs(w.a[1] - w.b[1]) < TOL;
        const sinal = (horiz ? w.b[0] - w.a[0] : w.b[1] - w.a[1]) >= 0 ? 1 : -1;
        const centro = (horiz ? w.a[0] : w.a[1]) + sinal * j.ao_longo;
        if (!porEixo.has(j.eixo_vertical)) porEixo.set(j.eixo_vertical, []);
        porEixo.get(j.eixo_vertical).push({ j, centro, pav: w.pavimento });
      }
      for (const [eid, lista] of porEixo) {
        const eixo = layout.fachadas.eixos.find((e) => e.id === eid);
        for (const x of lista) assert.ok(Math.abs(x.centro - eixo.posicao) <= tol + TOL, `${nome}: ${x.j.id} fora do eixo ${eid}`);
        const normais = lista.filter((x) => x.j.peitoril === regras.valor('janela.peitoril_padrao'));
        if (new Set(normais.map((x) => x.pav)).size > 1) {
          grupos += 1;
          const larg = new Set(normais.map((x) => x.j.largura));
          if (larg.size === 1) larguraIgual += 1;
          assert.equal(new Set(normais.map((x) => x.j.peitoril)).size, 1);
        }
      }
    }
  }
  console.log(`eixos com janelas em dois pavimentos: ${grupos}; com a mesma largura: ${larguraIgual}`);
  assert.ok(grupos > 0, 'esperava eixos compartilhados entre pavimentos nos sobrados');
  assert.ok(larguraIgual / grupos >= 0.5, `largura igual em só ${larguraIgual}/${grupos} eixos compartilhados`);
});

test('janela não colide com porta na mesma parede nem fica a menos da distância mínima', () => {
  const dist = regras.valor('porta.janela_distancia_min');
  let folgado = 0;
  let total = 0;
  for (const nome of BRIEFS.keys()) {
    for (const { layout } of resultadosDe(nome)) {
      for (const j of layout.aberturas.filter((a) => a.tipo === 'janela')) {
        for (const p of layout.aberturas.filter((a) => a.tipo !== 'janela' && a.parede === j.parede)) {
          const gap = Math.max((p.ao_longo - p.largura / 2) - (j.ao_longo + j.largura / 2), (j.ao_longo - j.largura / 2) - (p.ao_longo + p.largura / 2));
          assert.ok(gap > 0, `${nome}: ${j.id} sobrepõe ${p.id}`);
          total += 1;
          if (gap >= dist - TOL) folgado += 1;
        }
      }
    }
  }
  console.log(`pares janela-porta na mesma parede: ${total}; com distância mínima respeitada: ${folgado}`);
  assert.ok(total === 0 || folgado / total >= 0.9);
});

test('vidro a oeste: acima do limite só com aviso (conflito com a razão mínima de iluminação)', () => {
  for (const nome of BRIEFS.keys()) {
    for (const { avisos, v } of resultadosDe(nome)) {
      if (v.avisos.some((x) => x.regra === 'fachada.vidro_max_oeste')) {
        assert.ok(avisos.some((x) => x.regra === 'fachada.vidro_max_oeste'), `${nome}: vidro a oeste acima do limite sem aviso`);
      }
    }
  }
});

// ---------------------------------------------------------------- contrato

test('contrato: não muta a entrada e só escreve em aberturas (comodos, paredes, escadas, pavimentos, fachadas intactos)', () => {
  const brief = BRIEFS.get('brief-04-sobrado-3q-lote-8x20');
  const base = gerarFachada(gerarCandidatos(brief, regras, 1)[0], brief, regras);
  const copia = structuredClone(base);
  const saida = colocarAberturas(base, brief, regras);
  assert.deepEqual(base, copia, 'entrada mutada');
  for (const campo of ['comodos', 'paredes', 'escadas', 'pavimentos', 'fachadas', 'meta', 'schema']) {
    assert.deepEqual(saida[campo], copia[campo], `campo ${campo} alterado`);
  }
  assert.ok(saida.aberturas.length > 0);
  assert.notEqual(saida, base);
});

test('determinismo: mesma entrada, mesma saída (layout e avisos)', () => {
  for (const nome of ['brief-04-sobrado-3q-lote-8x20', 'brief-07-lote-rua-leste-norte30', 'brief-10-travas-comodo']) {
    const brief = BRIEFS.get(nome);
    const base = gerarFachada(gerarCandidatos(brief, regras, 1)[0], brief, regras);
    const a = colocarAberturasComRelatorio(base, brief, regras);
    const b = colocarAberturasComRelatorio(structuredClone(base), structuredClone(brief), regras);
    assert.equal(JSON.stringify(a), JSON.stringify(b));
    assert.deepEqual(colocarAberturas(base, brief, regras), a.layout);
  }
});

test('relatório: avisos têm { regra, mensagem } em português e citam regra existente ou id conhecido', () => {
  for (const nome of BRIEFS.keys()) {
    for (const { avisos } of resultadosDe(nome)) {
      for (const a of avisos) {
        assert.equal(typeof a.regra, 'string');
        assert.ok(a.mensagem && a.mensagem.length > 10);
        assert.deepEqual(Object.keys(a).sort(), ['mensagem', 'regra']);
      }
    }
  }
});

test('entradas inválidas falham com mensagem clara', () => {
  const brief = BRIEFS.get('brief-01-casa-terrea-2q-lote-8x20');
  const base = gerarFachada(gerarCandidatos(brief, regras, 1)[0], brief, regras);
  assert.throws(() => colocarAberturas(base, { ...brief, lote: null }, regras), /brief/);
  assert.throws(() => colocarAberturas({ ...base, paredes: undefined }, brief, regras), /layout inválido/);
  const torta = structuredClone(base);
  torta.paredes[0].b = [torta.paredes[0].b[0] + 1, torta.paredes[0].b[1] + 1];
  assert.throws(() => colocarAberturas(torta, brief, regras), /ortogonal/);
});

// ---------------------------------------------------------------- exemplo do contrato

test('exemplo casa-pequena (sem aberturas) recebe aberturas válidas, todos os cômodos alcançáveis', () => {
  const exemplo = ler('../contratos/exemplos/layout.casa-pequena.json');
  const brief = ler('../contratos/exemplos/brief.casa-pequena.json');
  const sem = { ...structuredClone(exemplo), aberturas: [] };
  const { layout, avisos } = colocarAberturasComRelatorio(sem, brief, regras);
  assert.deepEqual(layout.comodos, exemplo.comodos);
  assert.deepEqual(layout.paredes, exemplo.paredes);
  const v = validar(layout, brief, regras);
  assert.deepEqual(violacoesDoModulo(v), [], JSON.stringify(violacoesDoModulo(v)));
  assert.equal(layout.aberturas.filter((a) => a.tipo === 'porta_entrada').length, 1);
  // sala, cozinha, suíte e banheiro: ao menos 3 portas internas (grafo conexo) e janelas nos eixos do exemplo
  assert.ok(layout.aberturas.filter((a) => a.tipo === 'porta').length >= 3);
  assert.ok(layout.aberturas.filter((a) => a.tipo === 'janela' && a.eixo_vertical).length >= 3);
  console.log(`casa-pequena: ${layout.aberturas.length} aberturas, ${avisos.length} avisos`);
});
