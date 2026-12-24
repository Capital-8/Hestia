/** Chamadas do corte da escada: cada texto em lugar livre, sem linha de chamada cruzando texto ou outra chamada. */
import type { Vec2 } from '@hestia/geom';
import type { LanceEscada } from '@hestia/model';
import type { ConcretoDoCorte } from './escadaConcreto.ts';
import { caixasOcupadas, cruzaCaixa, segmentosDe, type Segmento } from './escadaDesdobrada.ts';
import { ESTILO_DESENHO_DETALHAMENTO, larguraTextoMm } from './estilo.ts';
import { Pincel, caixaDoTexto, caixasSeCruzam, type CaixaTextoMm } from './pincel.ts';

export interface Alvo {
  texto: string;
  ponto: Vec2;
  inclinado: boolean;
}

interface Lugar {
  em: Vec2;
  caixa: CaixaTextoMm;
  linha: Vec2[];
}

const lado = (a: Vec2, b: Vec2, q: Vec2): number => Math.sign((b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x));
const seCruzam = ([a, b]: Segmento, [c, d]: Segmento): boolean => lado(a, b, c) * lado(a, b, d) < 0 && lado(c, d, a) * lado(c, d, b) < 0;

/**
 * Coloca as chamadas em ordem da posição do ponto apontado. A linha sai inclinada para o lado da laje; sem lugar limpo,
 * desce do ponto e vira para o texto. Se uma ordem deixa alguma sem lugar, tenta outra antes de desenhar.
 */
export function colocarChamadas(p: Pincel, alvos: readonly Alvo[], l: LanceEscada, c: ConcretoDoCorte): void {
  const segs = (papeis: readonly string[]): Segmento[] => p.lista().strokes.filter((s) => papeis.includes(s.role ?? '')).flatMap((s) => segmentosDe(s.pts, !!s.closed));
  const fixo: Ocupacao = { lideres: segs(['lider']), textos: caixasOcupadas(p), linhas: segs(['cota', 'barra', 'barra-negativa', 'barra-desdobrada']) };
  const daDireita = [...alvos].sort((u, v) => v.ponto.x - u.ponto.x);
  let melhor: Tentativa | null = null;
  for (const [ordem, soDireita] of [[daDireita, false], [daDireita, true], [[...daDireita].reverse(), false], [[...daDireita].reverse(), true]] as const) {
    const t = tentar(p, ordem, soDireita, fixo, l, c);
    if (!melhor || t.semLugar < melhor.semLugar) melhor = t;
    if (t.semLugar === 0) break;
  }
  for (const { texto, lugar } of melhor!.feitas) {
    p.texto(lugar.em, texto, {});
    p.linha('lider', lugar.linha);
  }
}

interface Ocupacao {
  lideres: readonly Segmento[];
  textos: readonly CaixaTextoMm[];
  linhas: readonly Segmento[];
}

interface Tentativa {
  feitas: { texto: string; lugar: Lugar }[];
  semLugar: number;
}

function tentar(p: Pincel, alvos: readonly Alvo[], soDireita: boolean, fixo: Ocupacao, l: LanceEscada, c: ConcretoDoCorte): Tentativa {
  const sen = l.tan * l.cos;
  const folga = p.m(1.5);
  const lideres = [...fixo.lideres];
  const textos = [...fixo.textos];
  const out: Tentativa = { feitas: [], semLugar: 0 };
  for (const a of alvos) {
    const largura = p.m(larguraTextoMm(a.texto, ESTILO_DESENHO_DETALHAMENTO.texto.corpoMm));
    // `volta`: o texto fica à esquerda da quina e a linha chega pela direita dele.
    const lugar = (em: Vec2, descendo: boolean, volta = false): Lugar => {
      const caixa = caixaDoTexto(p, em, a.texto);
      const y = (caixa.y0 + caixa.y1) / 2;
      const quina = descendo ? { x: a.ponto.x, y } : { x: caixa.x0 - p.m(2), y };
      return { em, caixa, linha: [a.ponto, quina, { x: volta ? caixa.x1 + p.m(0.8) : caixa.x0 - p.m(0.8), y }] };
    };
    const livre = ({ caixa, linha }: Lugar): boolean => {
      // A própria linha também não passa por cima do texto dela.
      if (segmentosDe(linha).some((t) => cruzaCaixa(t, caixa))) return false;
      if (segmentosDe(linha).some((t) => lideres.some((s) => seCruzam(s, t)) || textos.some((q) => cruzaCaixa(t, q)))) return false;
      if (fixo.linhas.some((s) => cruzaCaixa(s, caixa)) || lideres.some((s) => cruzaCaixa(s, caixa))) return false;
      return !textos.some((q) => caixasSeCruzam(caixa, q, folga)) && !c.vigas.some((v) => caixasSeCruzam(caixa, { x0: v.s0, y0: v.z0, x1: v.s1, y1: v.z1 }, folga));
    };
    const dir = a.inclinado ? { x: sen, y: -l.cos } : { x: 0.35, y: -0.94 };
    const inclinadas = [13, 19, 26, 33, 41, 50, 58, 66, 74, 82, 90, 98].flatMap((d) =>
      [0, 14, -14, 28, -28, -45, -60, 45, 60, -80].map((dx) => lugar({ x: a.ponto.x + dir.x * p.m(d) + p.m(dx), y: a.ponto.y + dir.y * p.m(d) }, false)),
    );
    const degraus = Array.from({ length: 40 }, (_, i) => 10 + i * 4);
    const descendo = degraus.flatMap((d) => [2, 8, 16, 28].map((dx) => lugar({ x: a.ponto.x + p.m(dx), y: a.ponto.y - p.m(d) }, true)));
    const aEsquerda = degraus.flatMap((d) => [2, 8, 16, 28].map((dx) => lugar({ x: a.ponto.x - largura - p.m(dx), y: a.ponto.y - p.m(d) }, true, true)));
    const achado = inclinadas.filter((q) => !soDireita || q.caixa.x0 >= a.ponto.x).find(livre) ?? descendo.find(livre) ?? aEsquerda.find(livre);
    if (!achado) out.semLugar += 1;
    const escolhido = achado ?? descendo[descendo.length - 1]!;
    out.feitas.push({ texto: a.texto, lugar: escolhido });
    textos.push(escolhido.caixa);
    lideres.push(...segmentosDe(escolhido.linha));
  }
  return out;
}
