// Interface do protótipo (empacotada em um único HTML por tools/build.mjs).
import regrasJson from '../dados/regras.br-generico.json';
import briefSchema from '../contratos/brief.schema.json';
import ex1 from '../testes/briefs/brief-01-casa-terrea-2q-lote-8x20.json';
import ex2 from '../testes/briefs/brief-02-casa-3q-lote-10x25.json';
import ex4 from '../testes/briefs/brief-04-sobrado-3q-lote-8x20.json';
import ex8 from '../testes/briefs/brief-08-casa-garagem-varanda.json';
import ex11 from '../testes/briefs/brief-11-estilo-envidracada.json';
import { carregarRegras } from '../src/regras.js';
import { gerar } from '../src/pipeline.js';
import { planta, elevacao } from '../src/render/svg.js';
import { montarCena } from '../src/render/tres.js';
import { pedidoParaBrief, pedidoParaBriefAmostra, validarBrief } from '../src/ia/index.js';

const EXEMPLOS = [
  ['Térrea 2 quartos, 8×20', ex1],
  ['Térrea 3 quartos, 10×25', ex2],
  ['Sobrado 3 quartos, 8×20', ex4],
  ['Garagem e varanda', ex8],
  ['Fachada envidraçada', ex11],
];
const $ = (id) => document.getElementById(id);
const estado = { brief: null, layouts: [], v: 0, vista: 'planta', pav: 0, face: 'S', cena: null };
const regras = carregarRegras(regrasJson);

function msg(texto, tipo = 'info') {
  const el = $('aviso');
  el.textContent = texto || '';
  el.dataset.tipo = tipo;
  el.hidden = !texto;
}
function ocupado(sim) {
  $('gerar').disabled = sim;
  $('gerarjson').disabled = sim;
  $('gerar').textContent = sim ? 'Gerando…' : 'Gerar casa';
}

function lerLote() {
  return {
    largura: Number($('lote-l').value), profundidade: Number($('lote-p').value),
    rua: $('lote-rua').value, norte_graus: Number($('lote-norte').value) || 0,
  };
}

async function briefPorIA(pedido) {
  const modo = $('modo').value;
  const complemento = `\n\nLote informado pelo usuário: ${JSON.stringify(lerLote())}.`;
  const entrada = pedido + complemento;
  const atual = estado.brief && $('refinar').checked ? estado.brief : undefined;
  if (modo === 'sample') {
    const c = window.claude && (await window.claude.use('sample'));
    if (!c) throw new Error('O recurso de IA do artifact não está disponível neste ambiente. Use "Minha chave Anthropic" ou cole um brief.');
    return pedidoParaBriefAmostra({ pedido: entrada, sample: c, schema: briefSchema, briefAtual: atual });
  }
  const chave = $('chave').value.trim();
  return pedidoParaBrief({
    pedido: entrada, chave, modelo: $('modelo').value, schema: briefSchema,
    fetch: window.fetch.bind(window), historico: atual ? [{ brief: atual }] : undefined,
  });
}

function rodar(brief) {
  const v = validarBrief(brief);
  if (!v.ok) throw new Error('Brief inválido:\n' + v.erros.map((e) => '- ' + e).join('\n'));
  estado.brief = brief;
  estado.layouts = gerar(brief, regras, { n: 3 });
  estado.v = 0; estado.pav = 0;
  $('json').value = JSON.stringify(brief, null, 2);
  $('saida').hidden = false;
  desenhar();
}

async function aoGerar() {
  const pedido = $('pedido').value.trim();
  if (!pedido) return msg('Descreva a casa antes de gerar.', 'erro');
  msg('');
  ocupado(true);
  try {
    msg('Traduzindo o pedido em um brief…', 'info');
    const { brief, perguntas } = await briefPorIA(pedido);
    msg('Gerando plantas, aberturas, escadas e fachada…', 'info');
    await new Promise((r) => setTimeout(r, 20));
    rodar(brief);
    const extra = perguntas?.length ? ` A IA assumiu ${perguntas.length} item(ns): veja a aba Brief.` : '';
    msg('Pronto.' + extra, 'ok');
  } catch (e) {
    let t = e?.message || String(e);
    if (/rede/i.test(t) && $('modo').value === 'chave') t += ' Este ambiente pode bloquear chamadas diretas à API. Experimente o modo "Claude do artifact".';
    if (e && e.code === 'not_granted') t = 'Você não autorizou o uso do Claude nesta página.';
    msg(t, 'erro');
  } finally { ocupado(false); }
}

function aoGerarJson() {
  msg('');
  try {
    rodar(JSON.parse($('json').value));
    msg('Pronto.', 'ok');
  } catch (e) { msg(e.message, 'erro'); }
}

function pontos(l) {
  const nv = (l.meta.violacoes || []).length;
  return nv ? `${nv} violação(ões)` : 'sem violações';
}

function desenhar() {
  const L = estado.layouts[estado.v];
  if (!L) return;
  // variantes
  const vs = $('variantes'); vs.textContent = '';
  estado.layouts.forEach((l, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'aba' + (i === estado.v ? ' on' : '');
    b.textContent = `Variante ${i + 1}`;
    const s = document.createElement('span'); s.textContent = ` ${l.meta.pontuacao.toFixed(1)}`;
    b.append(s);
    b.onclick = () => { estado.v = i; estado.pav = 0; desenhar(); };
    vs.append(b);
  });
  $('resumo').textContent = `${pontos(L)} · ${(L.meta.avisos || []).length} aviso(s) · pontuação ${L.meta.pontuacao.toFixed(1)} (menor é melhor)`;
  // vistas
  for (const v of ['planta', 'fachada', 'tres', 'brief']) {
    $('tab-' + v).classList.toggle('on', estado.vista === v);
    $('vista-' + v).hidden = estado.vista !== v;
  }
  if (estado.vista === 'planta') {
    const np = L.pavimentos.length;
    const sel = $('pav-sel'); sel.textContent = '';
    for (let i = 0; i < np; i++) { const o = new Option(i === 0 ? 'Térreo' : `Pavimento ${i}`, i); sel.add(o); }
    sel.value = estado.pav; sel.hidden = np < 2;
    $('planta').innerHTML = planta(L, estado.pav, { lote: estado.brief.lote });
  }
  if (estado.vista === 'fachada') $('fachada').innerHTML = elevacao(L, estado.face);
  if (estado.vista === 'tres') montar3d(L);
  achados(L);
}

function achados(L) {
  const raiz = $('achados'); raiz.textContent = '';
  const grupo = (titulo, itens, cls) => {
    if (!itens.length) return;
    const h = document.createElement('h3'); h.textContent = `${titulo} (${itens.length})`; raiz.append(h);
    const ul = document.createElement('ul'); ul.className = cls;
    for (const a of itens) {
      const li = document.createElement('li');
      const c = document.createElement('code'); c.textContent = a.regra;
      li.append(c, ' ' + a.mensagem);
      ul.append(li);
    }
    raiz.append(ul);
  };
  grupo('Violações', L.meta.violacoes || [], 'viol');
  grupo('Avisos', L.meta.avisos || [], 'avis');
  if (!(L.meta.violacoes || []).length && !(L.meta.avisos || []).length) {
    const p = document.createElement('p'); p.textContent = 'Nenhum achado para esta variante.'; raiz.append(p);
  }
  const nota = document.createElement('p'); nota.className = 'nota';
  nota.textContent = L.meta.aviso_geral || 'Ponto de partida esquemático. Não verifica a legislação local nem substitui projeto de profissional habilitado.';
  raiz.append(nota);
}

// ---- 3D com órbita simples (sem OrbitControls)
function montar3d(L) {
  const T = window.THREE;
  const host = $('tres'); host.textContent = '';
  if (!T) { host.textContent = 'Não foi possível carregar o three.js (CDN bloqueada).'; return; }
  const largura = host.clientWidth || 640, altura = Math.max(320, Math.min(520, largura * 0.65));
  const renderer = new T.WebGLRenderer({ antialias: true });
  renderer.setSize(largura, altura); renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  host.append(renderer.domElement);
  const cena = new T.Scene();
  const dark = matchMedia('(prefers-color-scheme: dark)').matches;
  cena.background = new T.Color(dark ? 0x17191c : 0xeceae6);
  cena.add(new T.HemisphereLight(0xffffff, 0x8a8a8a, 0.9));
  const sol = new T.DirectionalLight(0xffffff, 0.8); sol.position.set(-10, 20, 8); cena.add(sol);
  const g = montarCena(L, T); cena.add(g);
  const caixa = new T.Box3().setFromObject(g);
  const c = caixa.getCenter(new T.Vector3()); const tam = caixa.getSize(new T.Vector3());
  const raio = Math.max(tam.x, tam.z, tam.y) * 1.6 + 4;
  const cam = new T.PerspectiveCamera(40, largura / altura, 0.1, 500);
  let az = -0.6, el = 0.55, dist = raio;
  const pos = () => {
    cam.position.set(c.x + dist * Math.cos(el) * Math.sin(az), c.y + dist * Math.sin(el), c.z + dist * Math.cos(el) * Math.cos(az));
    cam.lookAt(c); renderer.render(cena, cam);
  };
  let arr = null;
  const cv = renderer.domElement; cv.style.touchAction = 'none'; cv.style.maxWidth = '100%';
  cv.onpointerdown = (e) => { arr = [e.clientX, e.clientY]; cv.setPointerCapture(e.pointerId); };
  cv.onpointerup = () => { arr = null; };
  cv.onpointermove = (e) => {
    if (!arr) return;
    az -= (e.clientX - arr[0]) * 0.008; el = Math.max(0.05, Math.min(1.45, el + (e.clientY - arr[1]) * 0.008));
    arr = [e.clientX, e.clientY]; pos();
  };
  cv.onwheel = (e) => { e.preventDefault(); dist = Math.max(3, Math.min(raio * 3, dist * (1 + e.deltaY * 0.001))); pos(); };
  pos();
}

// ---- inicialização
function init() {
  const ex = $('exemplos');
  EXEMPLOS.forEach(([nome, b]) => {
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'chip'; btn.textContent = nome;
    btn.onclick = () => { try { rodar(structuredClone(b)); msg('Exemplo carregado, sem IA.', 'ok'); } catch (e) { msg(e.message, 'erro'); } };
    ex.append(btn);
  });
  $('gerar').onclick = aoGerar;
  $('gerarjson').onclick = aoGerarJson;
  for (const v of ['planta', 'fachada', 'tres', 'brief']) $('tab-' + v).onclick = () => { estado.vista = v; desenhar(); };
  $('pav-sel').onchange = (e) => { estado.pav = Number(e.target.value); desenhar(); };
  $('face-sel').onchange = (e) => { estado.face = e.target.value; desenhar(); };
  const modo = () => {
    const m = $('modo').value;
    $('bloco-chave').hidden = m !== 'chave';
  };
  $('modo').onchange = modo; modo();
  try { $('modo').value = window.claude ? 'sample' : 'chave'; modo(); } catch { /* ignora */ }
}
init();
