import { barrasDoElemento, gerarArmaduraEstrutural, isBeam, isColumn, isSlab, levelElevation, type ArmaduraBarra, type Beam, type PosicaoBarra, type Project, type Slab } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import { chaveOpcoes, comCache } from './cacheDetalhe.ts';
import { corDaMalha } from './chamadas.ts';
import { extensao } from './baseElemento.ts';
import { blocoDe, comporBlocosEmLinhas } from './compor.ts';
import { ESTILO_DESENHO_DETALHAMENTO, larguraTextoMm, textoCota, textoCotaMm } from './estilo.ts';
import { cotasComPernas, formaDaPosicao } from './formaTrechos.ts';
import { montarContextoLaje, type ContextoLaje } from './laje.ts';
import { rotuloDoVao } from './lajePano.ts';
import { caixaDoTexto, caixasSeCruzam, Pincel } from './pincel.ts';
import { direcaoDoGrupo, malhasPorDirecao } from './sapataContexto.ts';
import { textoEscalaImpresso, tx } from './textos.ts';
import type { DesenhoDetalhe, DetalheElemento, OpcoesDetalhe } from './tipos.ts';
import { opcoesComEscalasDoProjeto } from './escalasDetalhamento.ts';
import { apoiosDasLajes, desenharPecasDeApoio, type ApoioLaje } from './lajeApoios.ts';
import { dadosTabelaElemento, desenharTabelaFerros, type SecaoTabelaFerros } from './tabelaFerrosDesenho.ts';
import { cortesDoPavimento } from './lajeNivelCortes.ts';
import { formasDoPavimento } from './lajeNivelFormas.ts';
import { lugarForaDaPlanta, niveisForaDoPredominante } from './lajeNivelRotulo.ts';
import { centroDoAnel, lugarDoCirculo, cruza, cruzDe, doQuadro, ehSuperior, faixasDoGrupo, FOLGA_VIGAS_M, marcaDe, pontoNoAnel, segmentoCruzaCaixa, segmentoCruzaTexto, sobreposicao, type Caixa, type LajeDoNivel, type ResultadoFace } from './lajeNivelGeom.ts';
import { desenharNotasDaFace, type Aperto, type FaixaPosta } from './lajeNivelNotas.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

/** Planta densa: a maior parte dos textos não coube no lugar natural; separa a armadura por direção. */
const plantaDensa = (comprimidos: number, faixas: number): boolean => comprimidos >= 12 && comprimidos > faixas * 0.6;

/** Planta de uma face com todas as lajes do nível, círculos por pano, chamadas e tabela de faixas. */
function desenharFace(
  project: Project,
  lajes: readonly LajeDoNivel[],
  apoios: readonly ApoioLaje[],
  face: 'inf' | 'sup',
  nomeNivel: string,
  base: Vec2,
  lang: ContextoLaje['base']['lang'],
  perfil: ContextoLaje['base']['perfil'],
  escala: number,
  soDir?: 'u' | 'v',
): ResultadoFace | null {
  const trechos = lajes.map((l) => ({
    l,
    faixas: malhasPorDirecao(l.c.base.grupos)
      .filter((g) => ehSuperior(g.barras[0]!) === (face === 'sup'))
      .filter((g) => soDir === undefined || direcaoDoGrupo(g) === soDir)
      .flatMap(faixasDoGrupo),
  }));
  if (trechos.every((t) => t.faixas.length === 0)) return null;
  const p = new Pincel(escala, perfil);
  const loc = (q: Vec2): Vec2 => ({ x: q.x - base.x, y: q.y - base.y });
  const cantos = lajes.flatMap((l) => l.c.slab.boundary.map(loc));
  const janela: Caixa = {
    x0: Math.min(...cantos.map((q) => q.x)) - FOLGA_VIGAS_M,
    x1: Math.max(...cantos.map((q) => q.x)) + FOLGA_VIGAS_M,
    y0: Math.min(...cantos.map((q) => q.y)) - FOLGA_VIGAS_M,
    y1: Math.max(...cantos.map((q) => q.y)) + FOLGA_VIGAS_M,
  };
  const pecasDesenhadas = desenharPecasDeApoio(p, apoios, loc, janela);

  // Acumuladores de obstáculos: tudo que um texto novo não pode cruzar.
  const segmentos: Array<{ a: Vec2; b: Vec2 }> = [];
  const areas: Caixa[] = [];
  const caixasPecas: Caixa[] = pecasDesenhadas.map((d) => d.caixa);
  const caixasExtras: Caixa[] = [];
  // Linhas finas (distribuição, cotas e contorno sobre a viga) cedem lugar a um texto quando não há espaço livre; barras não.
  const finas: Array<{ a: Vec2; b: Vec2 }> = [];
  const addSeg = (a: Vec2, b: Vec2): void => { if (Math.hypot(a.x - b.x, a.y - b.y) > 1e-9) segmentos.push({ a, b }); };
  const addFina = (a: Vec2, b: Vec2): void => { finas.push({ a, b }); };
  const addContorno = (pts: readonly Vec2[], closed = true): void => {
    for (let i = 0; i + 1 < pts.length; i++) addSeg(pts[i]!, pts[i + 1]!);
    if (closed && pts.length > 1) addSeg(pts[pts.length - 1]!, pts[0]!);
  };
  // Contornos das lajes e furos, e o nome do vão no meio de cada furo.
  for (const l of lajes) {
    const contorno = l.c.slab.boundary.map(loc);
    p.linha('contorno-concreto', contorno, { closed: true });
    contorno.forEach((q, i) => addFina(q, contorno[(i + 1) % contorno.length]!));
    for (const furo of l.c.slab.holes ?? []) {
      const f = furo.map(loc);
      p.linha('contorno-concreto', f, { closed: true });
      addContorno(f);
      const local = furo.map((q) => l.c.local(q));
      const texto = rotuloDoVao(project, l.c, local, lang);
      // No vão não entra texto nenhum além do nome dele.
      areas.push({ x0: Math.min(...f.map((v) => v.x)), x1: Math.max(...f.map((v) => v.x)), y0: Math.min(...f.map((v) => v.y)), y1: Math.max(...f.map((v) => v.y)) });
      const q = centroDoAnel(f);
      const fTxt = E.texto.notaMm;
      const at = { x: q.x, y: q.y - p.m(fTxt * 0.4) };
      p.texto(at, texto, { center: true, fontMm: fTxt });
      caixasExtras.push(caixaDoTexto(p, at, texto, { center: true, fontMm: fTxt }));
    }
  }

  // Cotas totais no desfecho: reservam lugar antes de qualquer chamada de barra.
  const todos = lajes.flatMap((l) => l.c.slab.boundary.map(loc));
  const minX = Math.min(...todos.map((q) => q.x));
  const maxX = Math.max(...todos.map((q) => q.x));
  const minY = Math.min(...todos.map((q) => q.y));
  const maxY = Math.max(...todos.map((q) => q.y));
  const xCotaV = minX - p.m(8);
  const yCotaH = minY - p.m(8);
  areas.push({ x0: xCotaV - p.m(20), x1: minX, y0: minY - p.m(20), y1: maxY });
  areas.push({ x0: minX - p.m(20), x1: maxX + p.m(20), y0: yCotaH - p.m(12), y1: minY });

  const ocupadas: Caixa[] = [...areas];
  const caixasPostas: Caixa[] = [];
  // 1 se algo ocupa a caixa (para no primeiro obstáculo: é a conta mais repetida da planta), 0 se está livre.
  const colisoesDaCaixa = (caixa: Caixa, folga = p.m(0.35), apertado: Aperto = false): number => {
    const naCaixa = (o: Caixa): boolean => cruza(caixa, o, folga);
    const cortada = (s: { a: Vec2; b: Vec2 }): boolean => segmentoCruzaTexto(s.a, s.b, caixa, folga);
    const ocupado = (apertado !== true && caixasPecas.some(naCaixa)) || (!apertado && finas.some(cortada)) || caixasPostas.some(naCaixa) || ocupadas.some(naCaixa)
      || p.caixasDeTexto().some((o) => caixasSeCruzam(caixa, o, folga)) || segmentos.some(cortada);
    return ocupado ? 1 : 0;
  };

  const P = (giro: number, dir: 'u' | 'v', ao: number, cr: number): Vec2 => loc(doQuadro(giro, dir === 'u' ? { x: ao, y: cr } : { x: cr, y: ao }));

  // Posição da barra representativa e desenho das linhas, dobras e faixas.
  const postas: Array<{ giro: number; dir: 'u' | 'v'; a0: number; a1: number; k: number; k0: number; k1: number; bitola: number; laje: Slab }> = [];
  const faixasPostas: FaixaPosta[] = [];
  for (const { l, faixas: fs } of trechos) {
    for (const t of fs) {
      const giro = l.c.giro;
      const cruz = cruzDe(t.dir);
      const ks = t.barras.map((b) => extensao(b, cruz).min).sort((a, b) => a - b);
      const eixoBarra = t.dir === 'u' ? l.origem.x : l.origem.y;
      const eixoCruz = t.dir === 'u' ? l.origem.y : l.origem.x;
      const e = extensao(t.barras[0]!, t.dir);
      const a0 = e.min + eixoBarra;
      const a1 = e.max + eixoBarra;
      const k0 = ks[0]! + eixoCruz;
      const k1 = ks[ks.length - 1]! + eixoCruz;
      const bitola = t.grupo.posicao.bitolaMm;
      const emendada = postas.find((o) => o.dir === t.dir && o.laje === l.c.slab && o.bitola === bitola && o.k0 < k1 + 0.05 && o.k1 > k0 - 0.05 && sobreposicao(o, a0, a1) > 0);
      const meio = t.dir === 'u' ? 0.42 : 0.58;
      const candidatas = [meio, 0.5, 0.3, 0.7, 0.18, 0.82, 0.06, 0.94].map((f) => ks[Math.round(f * (ks.length - 1))]! + eixoCruz);
      const afastada = (k: number): boolean => !postas.some((o) => o.giro === giro && o.dir === t.dir && Math.abs(o.k - k) < p.m(7) && o.a0 < a1 && o.a1 > a0);
      const k = emendada ? Math.min(k1, Math.max(k0, emendada.k + p.m(2.4))) : (candidatas.find(afastada) ?? candidatas[0]!);
      const barraRep = t.barras[0]!;
      const cotas = cotasComPernas(formaDaPosicao(barraRep.barra, t.grupo.posicao.comprimentoUnitarioCm));
      const papel = corDaMalha(t.grupo);
      const qA = P(giro, t.dir, a0, k);
      const qB = P(giro, t.dir, a1, k);
      p.linha(papel, [qA, qB]);
      addSeg(qA, qB);
      const eixo = extensao(barraRep, t.dir);
      const coordIni = barraRep.pts[0]?.[t.dir] ?? eixo.min;
      const coordFim = barraRep.pts[barraRep.pts.length - 1]?.[t.dir] ?? eixo.max;
      const inicioEmA0 = Math.abs(coordIni - eixo.min) <= Math.abs(coordIni - eixo.max);
      const fimEmA0 = Math.abs(coordFim - eixo.min) < Math.abs(coordFim - eixo.max);
      if (cotas?.inicio !== undefined) {
        const ao = inicioEmA0 ? a0 : a1;
        const l0 = P(giro, t.dir, ao, k);
        const l1 = P(giro, t.dir, ao, k - p.m(2));
        p.linha(papel, [l0, l1]);
        addSeg(l0, l1);
      }
      if (cotas?.fim !== undefined) {
        const ao = fimEmA0 ? a0 : a1;
        const l0 = P(giro, t.dir, ao, k);
        const l1 = P(giro, t.dir, ao, k - p.m(2));
        p.linha(papel, [l0, l1]);
        addSeg(l0, l1);
      }
      const propria = { x0: Math.min(qA.x, qB.x), x1: Math.max(qA.x, qB.x), y0: Math.min(qA.y, qB.y), y1: Math.max(qA.y, qB.y), giro };
      if (emendada) {
        const de = Math.max(a0, emendada.a0);
        const ate = Math.min(a1, emendada.a1);
        const alto = Math.max(k, emendada.k) + p.m(1.4);
        const s0 = P(giro, t.dir, de, alto);
        const s1 = P(giro, t.dir, ate, alto);
        p.linha('cota', [s0, s1]);
        addFina(s0, s1);
        for (const x of [de, ate]) {
          const v0 = P(giro, t.dir, x, Math.min(k, emendada.k) - p.m(0.8));
          const v1 = P(giro, t.dir, x, alto + p.m(0.8));
          p.linha('cota', [v0, v1]);
          addFina(v0, v1);
        }
      }
      postas.push({ giro, dir: t.dir, a0, a1, k, k0, k1, bitola, laje: l.c.slab });
      if (ks.length > 1) {
        const ao = a0 + (a1 - a0) * (t.dir === 'u' ? 0.14 : 0.86);
        const b0 = P(giro, t.dir, ao, k0);
        const b1 = P(giro, t.dir, ao, k1);
        p.linha('cota', [b0, b1]);
        addFina(b0, b1);
        p.tique(b0);
        p.tique(b1);
        p.ponto(P(giro, t.dir, ao, k), 0, p.paleta.cota);
      }
      faixasPostas.push({ l, t, ks, a0, a1, k, k0, k1, cotas, propria, inicioEmA0, fimEmA0 });
    }
  }

  // Círculo com marca e espessura (e o nível, se difere do predominante) dentro de cada pano, antes dos textos de barra.
  const niveis = niveisForaDoPredominante(project, lajes.map((l) => l.c.slab), lang);
  for (const l of lajes) {
    const contorno = l.c.slab.boundary.map(loc);
    const furos = (l.c.slab.holes ?? []).map((h) => h.map(loc));
    const xs = contorno.map((q) => q.x);
    const ys = contorno.map((q) => q.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const raioCheio = Math.min(p.m(8), Math.max(p.m(3), Math.min(x1 - x0, y1 - y0) * 0.28));
    const dentro = (q: Vec2, r: number): boolean => {
      for (let i = 0; i < 16; i++) {
        const a = (2 * Math.PI * i) / 16;
        const pt = { x: q.x + r * Math.cos(a), y: q.y + r * Math.sin(a) };
        if (!pontoNoAnel(pt, contorno) || furos.some((h) => pontoNoAnel(pt, h))) return false;
      }
      return pontoNoAnel(q, contorno) && !furos.some((h) => pontoNoAnel(q, h));
    };
    const caixaDoCirculo = (q: Vec2, r: number): Caixa => ({ x0: q.x - r, x1: q.x + r, y0: q.y - r, y1: q.y + r });
    // O menor círculo ainda contém o nome e a espessura.
    const marcaTxt = marcaDe(project, l.c.slab);
    const espTxt = `${tx(lang, 'espessura')}=${textoCotaMm(l.c.espessura * 1000, lang)}`;
    const nivelTxt = niveis.get(l.c.slab.id);
    const sobe = nivelTxt ? E.texto.notaMm * 0.6 : 0;
    const raioDoTexto = p.m(Math.max(larguraTextoMm(marcaTxt, E.texto.notaMm), larguraTextoMm(espTxt, E.texto.notaMm)) / 2 + 0.8 + sobe / 2);
    const lugar = lugarDoCirculo(
      { x0, x1, y0, y1 }, [Math.max(raioCheio, raioDoTexto), raioDoTexto], dentro,
      // Apertado, o círculo pode cruzar linha fina, mas nunca fica sobre viga ou pilar.
      (q, r, apertado) => colisoesDaCaixa(caixaDoCirculo(q, r + p.m(0.4)), p.m(0.2), apertado) === 0 && !caixasPecas.some((c) => cruza(caixaDoCirculo(q, r), c)),
    );
    let rc = lugar?.r ?? p.m(8);
    let escolhido = lugar?.q;
    // Sem círculo livre que contenha o texto (faixa estreita), o de tamanho normal sai da planta, com linha de chamada.
    const marcaNoCirculo = Math.min(E.texto.corpoMm, Math.max(p.mm(rc * 1.35), E.texto.notaMm));
    const cabe = rc >= p.m(Math.hypot(larguraTextoMm(marcaTxt, marcaNoCirculo) / 2, marcaNoCirculo * 0.5) + 0.3);
    if (!escolhido || !cabe) {
      rc = p.m(8);
      // A chamada toca a própria faixa (numa laje em L ou em anel, o centro cai fora dela) e não passa por outra laje.
      const naLaje: Vec2[] = [];
      for (let i = 1; i < 80; i++) for (let j = 1; j < 80; j++) {
        const q = { x: x0 + ((x1 - x0) * i) / 80, y: y0 + ((y1 - y0) * j) / 80 };
        if (dentro(q, p.m(0.8))) naLaje.push(q);
      }
      // A ponta fica à vista, fora de viga e pilar, sempre que a faixa tiver trecho à vista.
      const aVista = naLaje.filter((q) => !caixasPecas.some((c) => cruza(caixaDoCirculo(q, p.m(2)), c)));
      const outras = lajes.filter((o) => o !== l).map((o) => o.c.slab.boundary.map(loc));
      const fora = lugarForaDaPlanta(
        aVista.length > 0 ? aVista : naLaje.length > 0 ? naLaje : [contorno[0]!], { x0: minX, x1: maxX, y0: minY, y1: maxY }, rc,
        (q, a) => colisoesDaCaixa(caixaDoCirculo(q, rc + p.m(0.4)), p.m(0.3)) === 0
          && !Array.from({ length: 40 }, (_, i) => ({ x: a.x + ((q.x - a.x) * i) / 40, y: a.y + ((q.y - a.y) * i) / 40 }))
            .some((pt) => !dentro(pt, 0) && outras.some((anel) => pontoNoAnel(pt, anel))),
        (q, a) => caixasPecas.some((c) => segmentoCruzaCaixa(a, q, c, 0)),
      );
      const ancora = fora.ancora;
      escolhido = fora.q;
      const d = Math.hypot(escolhido.x - ancora.x, escolhido.y - ancora.y) || 1;
      const borda = { x: escolhido.x + ((ancora.x - escolhido.x) / d) * rc, y: escolhido.y + ((ancora.y - escolhido.y) / d) * rc };
      p.linha('lider', [ancora, borda]);
      addSeg(ancora, borda);
    }
    const circulo = p.pontosArco(escolhido, rc, 0, 360, 24);
    p.preencher(circulo, p.paleta.papel);
    p.linha('contorno-concreto', circulo, { closed: true });
    addContorno(circulo);
    const fMarca = Math.min(E.texto.corpoMm, Math.max(p.mm(rc * 1.35), E.texto.notaMm));
    const atMarca = { x: escolhido.x, y: escolhido.y + p.m(0.2 + sobe) };
    p.texto(atMarca, marcaTxt, { center: true, fontMm: fMarca });
    caixasExtras.push(caixaDoTexto(p, atMarca, marcaTxt, { center: true, fontMm: fMarca }));
    const atEsp = { x: escolhido.x, y: escolhido.y - p.m(E.texto.corpoMm * 0.95 - sobe) };
    const linhas = [[atEsp, espTxt], ...(nivelTxt ? [[{ x: atEsp.x, y: atEsp.y - p.m(E.texto.notaMm * 1.25) }, nivelTxt] as const] : [])] as const;
    for (const [at, texto] of linhas) {
      p.texto(at, texto, { center: true, fontMm: E.texto.notaMm });
      caixasExtras.push(caixaDoTexto(p, at, texto, { center: true, fontMm: E.texto.notaMm }));
    }
  }

  const comprimidos = desenharNotasDaFace({
    p,
    project,
    face,
    lang,
    escala,
    minX,
    maxX,
    minY,
    maxY,
    pecasDesenhadas,
    caixasPostas,
    faixasPostas,
    colisoesDaCaixa,
    addSeg,
    P,
    loc,
  });

  // Cotas totais e título.
  p.cotaH(minX, maxX, yCotaH, textoCota(maxX - minX), { abaixo: true });
  p.cotaV(minY, maxY, xCotaV, textoCota(maxY - minY), { lado: 'esq' });
  const nomeFace = tx(lang, face === 'inf' ? 'armacaoPositiva' : 'armacaoNegativa');
  const sufixoDir = soDir ? ` ${tx(lang, soDir === 'u' ? 'direcaoX' : 'direcaoY')}` : '';
  const nome = `${nomeFace}${sufixoDir} - ${nomeNivel.toUpperCase()}`;
  const cb = p.caixa();
  // O título entra depois, na altura comum às plantas do pavimento: assim todas começam na mesma altura da folha.
  const titular = (acima: number): DesenhoDetalhe => {
    p.titulo({ x: cb.minX, y: maxY + acima + p.m(E.texto.tituloMm + 6) }, nome, textoEscalaImpresso(lang, escala), { elemento: true });
  const id = `${face === 'inf' ? 'nivel-positiva' : 'nivel-negativa'}${soDir ? `-${soDir === 'u' ? 'x' : 'y'}` : ''}`;
    return { id, tipo: 'elevacao', titulo: nome, escala, textoEscala: textoEscalaImpresso(lang, escala), lista: p.lista(), caixa: p.caixa() };
  };
  return { titular, acima: cb.maxY - maxY, separar: plantaDensa(comprimidos, faixasPostas.length) };
}

/** Prefixo do id virtual da planta de armação de um nível. */
export const PREFIXO_ARMACAO_NIVEL = 'nivel:';

/**
 * Planta de armação do pavimento: todas as lajes do nível numa planta só, uma para a armadura positiva e outra para a
 * negativa, cada posição cotada por trecho (chamada, comprimentos e faixa coberta). Os detalhes por laje continuam à parte.
 */
/** Nível a que a laje pertence de fato: o do topo estrutural (cota do nível + `heightOffset`), quando coincide com um nível. */
export function nivelEfetivoDaLaje(project: Project, slab: Slab): string {
  const cota = levelElevation(project, slab.levelId) + (slab.heightOffset ?? 0);
  const nivel = project.levels.find((l) => Math.abs(l.elevation - cota) < 1e-4);
  return nivel?.id ?? slab.levelId;
}

export function detalharArmacaoDoNivel(project: Project, levelId: string, opcoes: OpcoesDetalhe = {}): DetalheElemento {
  const id = `${PREFIXO_ARMACAO_NIVEL}${levelId}`;
  const nivel = project.levels.find((l) => l.id === levelId);
  const usarEfetivo = opcoes.nivelEfetivo === true;
  const slabs = Object.values(project.elements).filter((e): e is Slab => isSlab(e) && (usarEfetivo ? nivelEfetivoDaLaje(project, e) === levelId : e.levelId === levelId) && barrasDoElemento(project, e).length > 0);
  if (!nivel || slabs.length === 0) return { elementoId: id, marca: nivel?.name ?? levelId, desenhos: [], avisos: ['sem-armadura'] };
  opcoes = opcoesComEscalasDoProjeto(project, opcoes);
  const escala = opcoes.escalaPlanta ?? opcoes.escalaElevacao ?? 50;
  const vigas = Object.values(project.elements).filter((e): e is Beam => isBeam(e) && e.levelId === levelId);
  const pilares = Object.values(project.elements).filter((e) => isColumn(e) && e.levelId === levelId);
  const deps: unknown[] = [...vigas, ...pilares, project.settings.cortesDeLaje, project.levels, project.slabTypes, project.beamTypes, project.columnTypes, ...slabs.flatMap((s) => [s, gerarArmaduraEstrutural(project, s)])];
  return comCache(slabs[0]!, `nivel|${usarEfetivo ? 'ef' : 'br'}|${chaveOpcoes(opcoes, project)}`, deps, () => {
    const contextos = slabs.map((s) => montarContextoLaje(project, s.id, opcoes)!);
    const base = { x: Math.min(...slabs.flatMap((s) => s.boundary.map((q) => q.x))), y: Math.min(...slabs.flatMap((s) => s.boundary.map((q) => q.y))) };
    const lajes: LajeDoNivel[] = contextos.map((c) => {
      const anel = c.slab.boundary.map((q) => doQuadro(-c.giro, q));
      return { c, origem: { x: Math.min(...anel.map((q) => q.x)), y: Math.min(...anel.map((q) => q.y)) } };
    });
    const { lang, perfil } = contextos[0]!.base;
    const apoios = apoiosDasLajes(project, slabs);
    const desenhos: DesenhoDetalhe[] = [];
    const plantas: ResultadoFace[] = [];
    for (const face of ['inf', 'sup'] as const) {
      const combinado = desenharFace(project, lajes, apoios, face, nivel.name, base, lang, perfil, escala);
      if (!combinado) continue;
      if (!combinado.separar) {
        plantas.push(combinado);
        continue;
      }
      for (const dir of ['u', 'v'] as const) {
        const parte = desenharFace(project, lajes, apoios, face, nivel.name, base, lang, perfil, escala, dir);
        if (parte) plantas.push(parte);
      }
    }
    const acima = Math.max(0, ...plantas.map((f) => f.acima));
    desenhos.push(...plantas.map((f) => f.titular(acima)));
    // A folha sai só com plantas; os cortes locais (balanço, rebaixo, espessura) são uma opção avançada do projeto.
    if (opcoes.cortesDeLaje ?? project.settings.cortesDeLaje) desenhos.push(...cortesDoPavimento(project, slabs, contextos));
    desenhos.push(...formasDoPavimento(project, slabs, lang, perfil));

    // Tabela única do pavimento, agrupada por pano; a negativa entre panos está num só dono e conta uma vez.
    const secoes: SecaoTabelaFerros[] = [];
    for (const s of slabs) {
      const d = dadosTabelaElemento(project, s.id, marcaDe(project, s), lang);
      secoes.push({ titulo: marcaDe(project, s), posicoes: d.posicoes, barras: d.barras });
    }
    const montarTabela = (partes: readonly SecaoTabelaFerros[]): DesenhoDetalhe => {
      const barras = new Map<string, ArmaduraBarra>();
      const posicoes: PosicaoBarra[] = [];
      for (const sec of partes) {
        for (const [k, b] of sec.barras ?? []) if (!barras.has(k)) barras.set(k, b);
        posicoes.push(...sec.posicoes);
      }
      return desenharTabelaFerros(
        { marca: nivel.name, pecas: slabs.length, posicoes, volumeM3: null, areaFormaM2: null, barras, secoes: partes },
        lang,
        perfil,
      );
    };
    const limiteAltura = 0.42;
    const grupos: SecaoTabelaFerros[][] = [];
    let atualSecoes: SecaoTabelaFerros[] = [];
    let tabelaAtual: DesenhoDetalhe | null = null;
    for (const sec of secoes) {
      const tentativa = [...atualSecoes, sec];
      const des = montarTabela(tentativa);
      if (atualSecoes.length > 0 && des.caixa.maxY - des.caixa.minY > limiteAltura) {
        grupos.push(atualSecoes);
        tabelaAtual = montarTabela([sec]);
        atualSecoes = [sec];
      } else {
        atualSecoes = tentativa;
        tabelaAtual = des;
      }
    }
    if (atualSecoes.length > 0) grupos.push(atualSecoes);
    desenhos.push({ ...(grupos.length === 1 && tabelaAtual ? tabelaAtual : grupos[0] ? montarTabela(grupos[0]) : tabelaAtual!), id: 'nivel-tabela-ferros' });
    for (let i = 1; i < grupos.length; i++) desenhos.push({ ...montarTabela(grupos[i]!), id: `nivel-tabela-ferros-${i + 1}` });
    const { desenhos: postos, composicao } = comporBlocosEmLinhas([desenhos.map(blocoDe)]);
    return { elementoId: id, marca: nivel.name, desenhos: postos, composicao, avisos: [] };
  });
}
