import type { CaixaLocal, EncaixeNaParede, FaceDeParede, Pose } from './encaixeTipos.ts';
import type { Vec2 } from '@hestia/geom';

/** Tolerância (m) para a projeção do ponto de referência cair dentro do segmento da face. */
const TOL_PROJECAO = 0.001;

/** Fator de histerese da distância quando uma face está travada durante o arrasto. */
const FATOR_FACE_TRAVADA = 1.8;

/** Opções para refinar a escolha de face de parede no encaixe (usadas pelo arrasto 3D). */
export interface OpcoesEncaixeParede {
  /** Índice travado na lista de faces: restringe a busca a essa face e amplia a tolerância de afastamento. */
  faceTravada?: number;
  /** Posição (m) da câmera no plano: descarta faces voltadas para longe do observador (quando não há trava). */
  cameraPos?: Vec2;
  /** Ponto (m) em que o ponteiro no 3D atingiu uma parede: mede projeção/distância nele e prioriza a face mais próxima. */
  pontoNaParede?: Vec2;
}

/** Ponto local (x, y) → mundo: `R(rotation) · E · local + (x, y)`, com `E` espelhando X quando `mirrored`. */
function pontoNoPlano(pose: Pose, x: number, y: number): Vec2 {
  const cos = Math.cos(pose.rotation);
  const sen = Math.sin(pose.rotation);
  const lx = pose.mirrored ? -x : x;
  return { x: pose.x + lx * cos - y * sen, y: pose.y + lx * sen + y * cos };
}

/** Ângulo para o intervalo (−π, π] (com −π virando π; −0 preservado como −0). */
function normalizar(angulo: number): number {
  let a = angulo % (2 * Math.PI);
  if (a > Math.PI) a -= 2 * Math.PI;
  else if (a <= -Math.PI) a += 2 * Math.PI;
  return a;
}

/** Face candidata ao encaixe. Guarda a geometria da face, a distância do fundo e o critério de prioridade. */
interface Candidato {
  indice: number;
  /** Direção unitária de a→b. */
  d: Vec2;
  /** Comprimento (m) do segmento da face. */
  comprimento: number;
  /** Normal unitária à esquerda de a→b (lado livre). */
  n: Vec2;
  /** Coordenada de a ao longo de d (a · d): origem do referencial relativo da face. */
  origem: number;
  /** Coordenada da face ao longo de n (qualquer ponto da face · n). */
  desloc: number;
  /** Distância (m) do fundo à face antes do encaixe. */
  distancia: number;
  /** Critério de ordenação entre candidatos (distância do fundo ou de `pontoNaParede`). */
  criterio: number;
}

function candidato(
  i: number,
  f: FaceDeParede,
  centro: Vec2,
  fundo: Vec2,
  referencia: Vec2,
  distanciaMax: number,
  opcoes: OpcoesEncaixeParede | undefined,
  travado: boolean,
): Candidato | null {
  const dxBruto = f.b.x - f.a.x;
  const dyBruto = f.b.y - f.a.y;
  const comp = Math.hypot(dxBruto, dyBruto);
  if (comp === 0) return null;
  const d: Vec2 = { x: dxBruto / comp, y: dyBruto / comp };
  const n: Vec2 = { x: -d.y, y: d.x };

  if (!travado && opcoes?.cameraPos) {
    const meioX = (f.a.x + f.b.x) / 2;
    const meioY = (f.a.y + f.b.y) / 2;
    if ((opcoes.cameraPos.x - meioX) * n.x + (opcoes.cameraPos.y - meioY) * n.y <= 0) return null;
  }

  // O lado livre vale se o CENTRO do móvel ou o CURSOR (referência da pose) está nele. Só o centro fazia a peça perto da parede ser
  // rejeitada na face interna (o centro já entrou na espessura) e encaixar na face externa; com o cursor como alternativa, ela fica na
  // face mais próxima de quem está movendo, mesmo com o fundo dentro da parede. O cursor exatamente sobre a linha da face conta como
  // livre (tolerância de projeção): clicar na face norte com a peça de frente para o lado livre e a caixa a avançar para o sólido não
  // pode ser confundido com cursor atrás da face — caso contrário a peça nem encaixa e fica dentro da parede (inclusive no canto).
  if (!travado) {
    const centroLivre = (centro.x - f.a.x) * n.x + (centro.y - f.a.y) * n.y > 0;
    const cursorLivre = (referencia.x - f.a.x) * n.x + (referencia.y - f.a.y) * n.y >= -TOL_PROJECAO;
    if (!centroLivre && !cursorLivre) return null;
  }

  const distFundo = (fundo.x - f.a.x) * n.x + (fundo.y - f.a.y) * n.y;
  const pontoNaParede = opcoes?.pontoNaParede;
  const ref = pontoNaParede ?? fundo;
  const aoLongo = (ref.x - f.a.x) * d.x + (ref.y - f.a.y) * d.y;
  if (aoLongo < -TOL_PROJECAO || aoLongo > comp + TOL_PROJECAO) return null;

  const distanciaMedida = pontoNaParede
    ? Math.abs((pontoNaParede.x - f.a.x) * n.x + (pontoNaParede.y - f.a.y) * n.y)
    : distFundo;
  if (distanciaMedida > distanciaMax) return null;

  return {
    indice: i,
    d,
    comprimento: comp,
    n,
    origem: f.a.x * d.x + f.a.y * d.y,
    desloc: f.a.x * n.x + f.a.y * n.y,
    distancia: distFundo,
    criterio: distanciaMedida,
  };
}

/** Tolerância (m) para reconhecer um extremo de face encostado em outra face (quina de paredes). */
const TOL_QUINA = 0.35;

/**
 * Pontos de quina nos dois extremos da face `i`: a coordenada `s` (m, de a para b) onde outra face não paralela cruza
 * a reta desta face perto de cada extremo. `inicio` é o limite do lado de a (recuo mínimo = meia largura a partir dele) e
 * `fim` o limite do lado de b; `null` quando aquele extremo é livre. Em cada lado fica o limite mais restritivo (a face
 * interna da parede vizinha, não a externa).
 */
function quinasDaFace(faces: readonly FaceDeParede[], i: number): { inicio: number | null; fim: number | null } {
  const f = faces[i]!;
  const dx = f.b.x - f.a.x;
  const dy = f.b.y - f.a.y;
  const comp = Math.hypot(dx, dy);
  if (comp === 0) return { inicio: null, fim: null };
  const d: Vec2 = { x: dx / comp, y: dy / comp };
  let inicio: number | null = null;
  let fim: number | null = null;
  for (let j = 0; j < faces.length; j++) {
    if (j === i) continue;
    const g = faces[j]!;
    const ex = g.b.x - g.a.x;
    const ey = g.b.y - g.a.y;
    const gc = Math.hypot(ex, ey);
    if (gc === 0) continue;
    const e: Vec2 = { x: ex / gc, y: ey / gc };
    const denom = d.x * e.y - d.y * e.x;
    if (Math.abs(denom) < 1e-9) continue; // paralelas (as duas faces da mesma parede) não formam quina
    const rx = g.a.x - f.a.x;
    const ry = g.a.y - f.a.y;
    const s = (rx * e.y - ry * e.x) / denom;
    const t = (rx * d.y - ry * d.x) / denom;
    if (t < -TOL_QUINA || t > gc + TOL_QUINA) continue;
    if (Math.abs(s) <= TOL_QUINA) inicio = inicio === null ? s : Math.max(inicio, s);
    if (Math.abs(s - comp) <= TOL_QUINA) fim = fim === null ? s : Math.min(fim, s);
  }
  return { inicio, fim };
}

/**
 * Encaixa o FUNDO do móvel (plano local y = caixa.max[1]) numa face de parede: gira o móvel para o fundo ficar paralelo à face
 * (frente voltada para o lado livre, a esquerda de a→b), encosta o fundo na face e preserva a posição ao longo da face. Escolhe a face
 * mais próxima do fundo dentro de `distanciaMax` (m, padrão 0,30), entre as que o móvel enxerga de frente (a frente está do lado livre).
 * Sem face dentro do alcance devolve null. Não altera `z` nem `mirrored`. Ver `encaixeTipos.ts` para as convenções.
 */
export function encaixarNaParede(
  pose: Pose,
  caixa: CaixaLocal,
  faces: readonly FaceDeParede[],
  distanciaMax = 0.3,
  opcoes?: OpcoesEncaixeParede,
): EncaixeNaParede | null {
  const centroLocalX = (caixa.min[0] + caixa.max[0]) / 2;
  const centroLocalY = (caixa.min[1] + caixa.max[1]) / 2;
  const fundoY = caixa.max[1];
  const centro = pontoNoPlano(pose, centroLocalX, centroLocalY);
  const fundo = pontoNoPlano(pose, centroLocalX, fundoY);
  const referencia: Vec2 = { x: pose.x, y: pose.y };
  let melhor: Candidato | null = null;
  if (opcoes?.faceTravada !== undefined) {
    const i = opcoes.faceTravada;
    const f = Number.isInteger(i) ? faces[i] : undefined;
    if (!f) return null;
    melhor = candidato(i, f, centro, fundo, referencia, distanciaMax * FATOR_FACE_TRAVADA, opcoes, true);
  } else {
    for (let i = 0; i < faces.length; i++) {
      const c = candidato(i, faces[i]!, centro, fundo, referencia, distanciaMax, opcoes, false);
      if (c && (!melhor || c.criterio < melhor.criterio)) melhor = c;
    }
  }
  if (!melhor) return null;
  // Rotação que põe a frente (local −Y) na normal n: R · (0, −1) = n ⟺ cos = −d.x, sen = −d.y.
  const rotation = normalizar(Math.atan2(-melhor.d.y, -melhor.d.x));
  // Com essa rotação, o ponto local (x, y) fica em p − (mx)·d − y·n (mx = x espelhado se `mirrored`).
  // Encostar o fundo: p · n = desloc + fundoY. Preservar o centro ao longo da face: p · d = centro · d + mx.
  const mx = pose.mirrored ? -centroLocalX : centroLocalX;
  const largura = Math.max(0, caixa.max[0] - caixa.min[0]);
  // `quinasDaFace` mede `s` relativo ao início da face (a→b); converte o centro para o mesmo referencial antes de limitar e
  // volta para o mundo somando a origem (a · d). Misturar os dois referenciais levava ao canto errado em paredes fora da origem.
  let centroAoLongo = centro.x * melhor.d.x + centro.y * melhor.d.y;
  let naoCoube = false;
  if (largura > 0) {
    const quinas = quinasDaFace(faces, melhor.indice);
    if (quinas.inicio !== null || quinas.fim !== null) {
      const meia = largura / 2;
      const minimo = quinas.inicio !== null ? quinas.inicio + meia : -Infinity;
      const maximo = quinas.fim !== null ? quinas.fim - meia : Infinity;
      const centroRelativo = centroAoLongo - melhor.origem;
      if (minimo > maximo) {
        // O trecho entre as quinas é menor que a peça: fica no ponto mais próximo válido (meio do trecho) e o chamador
        // avisa na barra de status.
        centroAoLongo = (minimo + maximo) / 2 + melhor.origem;
        naoCoube = true;
      } else {
        // Em quina a peça encosta numa face só, recuada meia largura do canto para não entrar na parede vizinha.
        centroAoLongo = Math.min(maximo, Math.max(minimo, centroRelativo)) + melhor.origem;
      }
    }
  }
  const aoLongoPose = centroAoLongo + mx;
  const naNormal = melhor.desloc + fundoY;
  return {
    pose: {
      x: aoLongoPose * melhor.d.x + naNormal * melhor.n.x,
      y: aoLongoPose * melhor.d.y + naNormal * melhor.n.y,
      rotation,
      mirrored: pose.mirrored,
      z: pose.z,
    },
    face: melhor.indice,
    distancia: Math.max(0, melhor.distancia),
    ...(naoCoube ? { naoCoube: true } : {}),
  };
}
