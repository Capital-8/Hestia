import { chaveAresta, VINCO_VIVO, type MalhaControle } from './malhaEditavel.ts';
import { adicionarAcabamentos, LIMITE_TRIANGULOS_PESPONTO } from './estofadoAcabamentos.ts';
import {
  adicionarCalotasBotoes,
  LIMITE_TRIANGULOS_CAPITONE,
  type ParametrosCapitone,
} from './estofadoCapitoes.ts';
import { pontoDoContorno } from './estofadoContorno.ts';
import {
  adicionarAneisFrente,
  deslocamentoCapitone,
  marcarVincosCapitoneFrente,
  marcarVincosCapitoneTopo,
  prepararCapitoneFrente,
  prepararCapitoneTopo,
  type PreparoCapitoneFrente,
} from './estofadoCapitoneMalha.ts';
import { MIN_M, normalizar, numero, type MedidasNormalizadas, type OpcoesEstofadoInflar } from './estofadoOpcoes.ts';
import {
  dimensoesColchaSimulada,
  dimensoesTravesseiroSimulado,
  simularColcha,
  simularTravesseiro,
} from './estofadoSimulacao.ts';
import type { Corpo } from './tiposCorpo.ts';

export { LIMITE_TRIANGULOS_PESPONTO, LIMITE_TRIANGULOS_CAPITONE };
export type { FaceCapitone, PadraoCapitone } from './estofadoCapitoes.ts';
export type { ContornoEstofado } from './estofadoContorno.ts';
export type { OpcoesEstofadoInflar };

/*
 * Estofado inflado GERADO E CONGELADO (0.3.0): uma almofada/colchão é uma malha editável comum, fechada e manifold,
 * montada a partir de uma grade (N+1)×(N+1) no topo e outra igual na base, ligadas por uma faixa lateral no contorno.
 *
 * Convenção: as posições de saída são NORMALIZADAS (x, y, z em [0, 1]) pelas medidas do corpo, como em `malhaEditavel.ts`.
 * O topo e a base têm perfis independentes: `pressaoM` estufa o topo e `pressaoBaseM` (padrão 0) estufa a base para
 * baixo; a altura externa é `espessuraBordaM + pressaoM + pressaoBaseM`. As bordas do topo e da base (a linha de costura)
 * recebem o vinco escolhido para continuarem marcadas na subdivisão.
 *
 * Índices estáveis: a grade do topo ocupa 0..(N+1)²−1 (linha j, coluna i) e a da base o mesmo deslocamento; os índices não
 * dependem das medidas nem da pressão, só da contagem de divisões.
 */


function opcoesTravesseiroDe(m: MedidasNormalizadas) {
  const alturaM = m.alturaM;
  return {
    larguraM: m.larguraM,
    profundidadeM: m.profundidadeM,
    alturaM,
    espessuraBordaM: Math.min(m.espessuraBordaM, alturaM * 0.7),
    pressaoM: m.pressaoM + m.pressaoBaseM * 0.5,
    vincos: m.vincos,
    semente: m.semente,
    limiteTriangulos: m.limiteTriangulos,
  };
}

function opcoesColchaDe(m: MedidasNormalizadas) {
  return {
    larguraM: m.larguraM,
    profundidadeM: m.profundidadeM,
    alturaColchaoM: m.alturaColchaoM,
    quedaM: m.quedaM,
    dobraCabeca: m.dobraCabeca,
    semente: m.semente,
    limiteTriangulos: m.limiteTriangulos,
  };
}

/** Medidas externas efetivas da malha, em metros (as mesmas que a malha normalizada representa). */
export function dimensoesEstofado(o: OpcoesEstofadoInflar): [number, number, number] {
  const m = normalizar(o);
  if (m.simulacao === 'travesseiro') return dimensoesTravesseiroSimulado(opcoesTravesseiroDe(m));
  if (m.simulacao === 'colcha') return dimensoesColchaSimulada(opcoesColchaDe(m));
  return [m.larguraM, m.profundidadeM, m.espessuraBordaM + m.pressaoM + m.pressaoBaseM];
}

/** Altura externa efetiva (m): espessura da borda mais as duas pressões. */
export function alturaEstofado(o: Pick<OpcoesEstofadoInflar, 'espessuraBordaM' | 'pressaoM' | 'pressaoBaseM'>): number {
  return Math.max(MIN_M, numero(o.espessuraBordaM, 0.1)) + Math.max(0, numero(o.pressaoM, 0)) + Math.max(0, numero(o.pressaoBaseM, 0));
}

/**
 * Malha editável de almofada/colchão inflada: fechada, manifold, normais para fora, determinística e simétrica nos dois
 * eixos centrais. Devolve `MalhaControle` com vértices normalizados [0, 1]³ e vincos na linha de costura. Os acabamentos
 * de costura (vivo, costura rebaixada com gomos e pesponto) são acrescentados como geometria fechada na mesma malha; o
 * corpo principal mantém os mesmos vértices e faces de base.
 */
export function inflarEstofado(o: OpcoesEstofadoInflar): MalhaControle {
  const m = normalizar(o);
  if (m.simulacao === 'travesseiro') return simularTravesseiro(opcoesTravesseiroDe(m));
  if (m.simulacao === 'colcha') return simularColcha(opcoesColchaDe(m));
  const a = m.larguraM / 2;
  const b = m.profundidadeM / 2;
  const altura = m.espessuraBordaM + m.pressaoM + m.pressaoBaseM;
  const n = m.divisoes;
  const lado = n + 1;
  const base = lado * lado;

  const perfilSulco = (u: number, v: number): number => {
    if (m.costuraRebaixadaM <= 0) return 0;
    const borda = Math.max(Math.abs(u), Math.abs(v));
    const t = Math.min(1, Math.max(0, 1 - (1 - borda) / 0.18));
    return t * t * (3 - 2 * t);
  };
  const perfilGomos = (coord: number, divisoes: number): number => {
    if (divisoes < 2) return 0;
    const passo = 2 / divisoes;
    const largura = Math.min(0.5, passo * 0.5);
    const fundo = largura * 0.45;
    let maior = 0;
    for (let k = 1; k < divisoes; k++) {
      const d = Math.abs(coord - (-1 + (2 * k) / divisoes));
      if (d < largura) {
        const t = d <= fundo ? 1 : 1 - (d - fundo) / (largura - fundo);
        const s = t * t * (3 - 2 * t);
        if (s > maior) maior = s;
      }
    }
    return maior;
  };
  /** Perfil de abaulamento (0 na borda, 1 no centro): a curva intermediária mantém r=0,5 e arredonda a pança perto da borda. */
  const bojoDe = (raio: number): number => {
    const r2 = raio * raio;
    const base = Math.max(0, 1 - r2);
    return Math.max(0, base + 0.5 * r2 * base * (4 * r2 - 1));
  };
  const zTopoBaseDe = (u: number, v: number): number => {
    const raio = Math.max(Math.abs(u), Math.abs(v));
    const bojo = bojoDe(raio);
    let zTopo = m.pressaoBaseM + m.espessuraBordaM + m.pressaoM * bojo;
    const sulco = m.costuraRebaixadaM > 0 ? m.costuraRebaixadaM * perfilSulco(u, v) : 0;
    const gomos = m.gomosProfundidadeM > 0
      ? m.gomosProfundidadeM * Math.max(perfilGomos(u, m.gomosLargura), perfilGomos(v, m.gomosComprimento))
      : 0;
    if (sulco + gomos > 0) zTopo = Math.max(0.0001 * altura, zTopo - sulco - gomos);
    return zTopo;
  };

  const capitonParams: ParametrosCapitone = {
    padrao: m.capitonePadrao,
    linhas: m.capitoneLinhas,
    colunas: m.capitoneColunas,
    margemM: m.capitoneMargemM,
    puxaoM: m.capitonePuxaoM,
    raioM: m.capitoneRaioM,
    botoes: m.capitoneBotoes,
    botaoMaterial: m.capitoneBotaoMaterial,
  };
  const capTopo = m.capitone && m.capitoneFace === 'topo';
  const capFrente = m.capitone && m.capitoneFace === 'frente';
  const prepTopo = capTopo
    ? prepararCapitoneTopo(m.larguraM, m.profundidadeM, a, b, m.contorno, m.raioCantoM, altura, capitonParams, zTopoBaseDe)
    : null;
  const gradeTopo = prepTopo?.grade ?? null;
  const centrosTopo = prepTopo?.centros ?? [];
  const botoesTopo = prepTopo?.botoes ?? [];
  const prepFrente: PreparoCapitoneFrente | null = capFrente
    ? prepararCapitoneFrente(
        m.larguraM,
        a,
        b,
        m.contorno,
        m.raioCantoM,
        m.espessuraBordaM,
        m.pressaoBaseM,
        m.costuraRebaixadaM,
        n,
        capitonParams,
      )
    : null;
  const gradeFrente = prepFrente?.grade ?? null;
  const centrosFrente = prepFrente?.centros ?? [];
  const botoesFrente = prepFrente?.botoes ?? [];
  const niveisFrente: number[] = prepFrente?.niveis ?? [0, 1];
  let aneisFrente: number[][] | null = null;
  const triFrenteExtra = prepFrente?.triExtra ?? 0;

  const vertices: number[] = [];
  const topo = (i: number, j: number): number => j * lado + i;
  const fundo = (i: number, j: number): number => base + j * lado + i;

  const coord = (k: number): number => (-1 + (2 * k) / n);
  for (let j = 0; j <= n; j++) {
    const v = coord(j);
    for (let i = 0; i <= n; i++) {
      const u = coord(i);
      const [x, y] = pontoDoContorno(u, v, a, b, m.contorno, m.raioCantoM);
      let zTopo = zTopoBaseDe(u, v);
      if (capTopo && gradeTopo !== null) {
        const desloc = deslocamentoCapitone(x, y, centrosTopo, gradeTopo, m.capitoneRaioM, m.capitonePuxaoM);
        if (desloc > 0) zTopo = Math.max(0.0001 * altura, zTopo - desloc);
      }
      const xNorm = (x + a) / m.larguraM;
      const yNorm = (y + b) / m.profundidadeM;
      vertices.push(xNorm === 0 ? 0 : xNorm, yNorm === 0 ? 0 : yNorm, zTopo / altura);
    }
  }
  for (let j = 0; j <= n; j++) {
    const v = coord(j);
    for (let i = 0; i <= n; i++) {
      const u = coord(i);
      const [x, y] = pontoDoContorno(u, v, a, b, m.contorno, m.raioCantoM);
      const raio = Math.max(Math.abs(u), Math.abs(v));
      let zBase = m.pressaoBaseM * (1 - bojoDe(raio));
      if (m.costuraRebaixadaM > 0) zBase += m.costuraRebaixadaM * perfilSulco(u, v);
      const xNorm = (x + a) / m.larguraM;
      const yNorm = (y + b) / m.profundidadeM;
      vertices.push(xNorm === 0 ? 0 : xNorm, yNorm === 0 ? 0 : yNorm, zBase === 0 ? 0 : zBase / altura);
    }
  }

  const faces: number[][] = [];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a0 = topo(i, j);
      const a1 = topo(i + 1, j);
      const a2 = topo(i + 1, j + 1);
      const a3 = topo(i, j + 1);
      faces.push([a0, a1, a2, a3]);
      const b0 = fundo(i, j);
      const b1 = fundo(i + 1, j);
      const b2 = fundo(i + 1, j + 1);
      const b3 = fundo(i, j + 1);
      faces.push([b0, b3, b2, b1]);
    }
  }

  // Contorno anti-horário visto de cima, sem repetir o primeiro vértice, com os pares (i, j) da grade.
  const contorno: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) contorno.push([i, 0]);
  for (let j = 0; j < n; j++) contorno.push([n, j]);
  for (let i = n; i > 0; i--) contorno.push([i, n]);
  for (let j = n; j > 0; j--) contorno.push([0, j]);
  if (capFrente && gradeFrente !== null) {
    const intervalos = niveisFrente.length - 1;
    aneisFrente = adicionarAneisFrente(
      vertices,
      contorno,
      topo,
      fundo,
      niveisFrente,
      gradeFrente,
      centrosFrente,
      m.capitonePuxaoM,
      m.capitoneRaioM,
      m.larguraM,
      m.profundidadeM,
      b,
      altura,
      n,
    );
    for (let k = 0; k < contorno.length; k++) {
      const k2 = (k + 1) % contorno.length;
      const anel0 = aneisFrente[k]!;
      const anel1 = aneisFrente[k2]!;
      for (let l = 0; l < intervalos; l++) {
        faces.push([anel0[l + 1]!, anel0[l]!, anel1[l]!, anel1[l + 1]!]);
      }
    }
  } else {
    for (let k = 0; k < contorno.length; k++) {
      const [i0, j0] = contorno[k]!;
      const [i1, j1] = contorno[(k + 1) % contorno.length]!;
      const t0 = topo(i0, j0);
      const t1 = topo(i1, j1);
      const f0 = fundo(i0, j0);
      const f1 = fundo(i1, j1);
      faces.push([t0, f0, f1, t1]);
    }
  }

  const botoesGeom = capTopo ? botoesTopo : capFrente ? botoesFrente : [];
  const orcamentoBotoes = Math.max(0, LIMITE_TRIANGULOS_CAPITONE - triFrenteExtra);
  const raioBotao = Math.min(0.012, Math.max(0.0025, m.capitoneRaioM * 0.16));
  const alturaBotao = Math.min(raioBotao * 0.55, Math.max(0.0004, m.capitonePuxaoM * 0.3));
  let faixaBotoes = { inicio: faces.length, fim: faces.length, quantidade: 0 };
  if ((capTopo || capFrente) && m.capitoneBotoes && botoesGeom.length > 0) {
    faixaBotoes = adicionarCalotasBotoes(
      vertices,
      faces,
      botoesGeom,
      raioBotao,
      alturaBotao,
      { larguraM: m.larguraM, profundidadeM: m.profundidadeM, altura },
      orcamentoBotoes,
    );
  }

  /** Converte a posição normalizada de um vértice da malha para metros centralizados em XY e com z a partir da base. */
  const emMetros = (v: number): [number, number, number] => [
    (vertices[v * 3]! - 0.5) * m.larguraM,
    (vertices[v * 3 + 1]! - 0.5) * m.profundidadeM,
    vertices[v * 3 + 2]! * altura,
  ];
  const anelDe = (idx: (i: number, j: number) => number): Array<[number, number, number]> =>
    contorno.map(([i, j]) => emMetros(idx(i, j)));

  const { inicioVivo, fimVivo, inicioPesponto, fimPesponto } = adicionarAcabamentos(
    vertices,
    faces,
    anelDe(topo),
    anelDe(fundo),
    {
      vivo: m.vivo,
      vivoDiametroM: m.vivoDiametroM,
      pesponto: m.pesponto,
      pespontoPassoM: m.pespontoPassoM,
      larguraM: m.larguraM,
      profundidadeM: m.profundidadeM,
      altura,
    },
  );

  const vincosCapitone: Record<string, number> = {};
  const valorVincoCapitone = Math.min(VINCO_VIVO, Math.max(1, Math.round(0.55 * VINCO_VIVO)));
  if (capTopo && gradeTopo !== null && centrosTopo.length > 0) {
    marcarVincosCapitoneTopo(
      vincosCapitone,
      vertices,
      topo,
      n,
      centrosTopo,
      gradeTopo,
      m.capitoneRaioM,
      m.larguraM,
      m.profundidadeM,
      valorVincoCapitone,
    );
  }
  if (capFrente && gradeFrente !== null && aneisFrente !== null && centrosFrente.length > 0) {
    marcarVincosCapitoneFrente(
      vincosCapitone,
      vertices,
      aneisFrente,
      niveisFrente,
      n,
      centrosFrente,
      gradeFrente,
      m.capitoneRaioM,
      m.larguraM,
      altura,
      valorVincoCapitone,
    );
  }

  const malha: MalhaControle = { vertices, faces };
  const materialVivo = m.vivo ? m.vivoMaterial : '';
  const materialPesponto = m.pesponto ? m.pespontoMaterial : '';
  const materialBotao = (capTopo || capFrente) && m.capitoneBotoes ? m.capitoneBotaoMaterial : '';
  const temMaterialBotao = materialBotao !== '' && faixaBotoes.fim > faixaBotoes.inicio;
  if (materialVivo !== '' || materialPesponto !== '' || temMaterialBotao) {
    const materiais = faces.map(() => '');
    for (let i = inicioVivo; i < fimVivo; i++) materiais[i] = materialVivo;
    for (let i = inicioPesponto; i < fimPesponto; i++) materiais[i] = materialPesponto;
    if (temMaterialBotao) {
      for (let i = faixaBotoes.inicio; i < faixaBotoes.fim; i++) materiais[i] = materialBotao;
    }
    malha.materiais = materiais;
  }
  const vincos: Record<string, number> = {};
  const marcarVinco = (v0: number, v1: number, valor: number): void => {
    const chave = chaveAresta(v0, v1);
    if ((vincos[chave] ?? 0) < valor) vincos[chave] = valor;
  };
  const valorDetalhe = Math.min(VINCO_VIVO, Math.max(1, Math.round(0.65 * VINCO_VIVO)));
  const vincoBorda = m.vincoBorda > 0
    ? Math.min(VINCO_VIVO, Math.max(1, Math.round(m.vincoBorda * VINCO_VIVO)))
    : 0;
  const valorBorda = m.costuraRebaixadaM > 0 ? Math.max(vincoBorda, valorDetalhe) : vincoBorda;
  if (valorBorda > 0) {
    for (let k = 0; k < contorno.length; k++) {
      const [i0, j0] = contorno[k]!;
      const [i1, j1] = contorno[(k + 1) % contorno.length]!;
      marcarVinco(topo(i0, j0), topo(i1, j1), valorBorda);
      marcarVinco(fundo(i0, j0), fundo(i1, j1), valorBorda);
    }
  }
  if (m.gomosProfundidadeM > 0 && (m.gomosLargura >= 2 || m.gomosComprimento >= 2)) {
    for (let j = 0; j <= n; j++) {
      const v = coord(j);
      for (let i = 0; i <= n; i++) {
        const u = coord(i);
        if (i < n && perfilGomos(v, m.gomosComprimento) >= 0.35) marcarVinco(topo(i, j), topo(i + 1, j), valorDetalhe);
        if (j < n && perfilGomos(u, m.gomosLargura) >= 0.35) marcarVinco(topo(i, j), topo(i, j + 1), valorDetalhe);
      }
    }
  }
  for (const [k, v] of Object.entries(vincosCapitone)) {
    if ((vincos[k] ?? 0) < v) vincos[k] = v;
  }
  if (Object.keys(vincos).length > 0) malha.vincos = vincos;
  return malha;
}

/** Arredonda milímetros para texto com até 3 casas (medidas do corpo são texto em mm). */
function mmTexto(valorM: number): string {
  return String(Math.round(valorM * 1e6) / 1e3);
}

/** Monta o corpo de estofado congelado (malha editável comum, sem receita de re-simulação). */
export function corpoEstofadoInflado(
  id: string,
  nome: string,
  opcoes: OpcoesEstofadoInflar,
  extra: Partial<Omit<Corpo, 'id' | 'nome' | 'forma'>> = {},
): Corpo {
  const malha = inflarEstofado(opcoes);
  const [larguraM, profundidadeM, alturaM] = dimensoesEstofado(opcoes);
  return {
    id,
    nome,
    papel: 'estofado',
    quadro: { origem: ['0', '0', '0'] },
    forma: {
      tipo: 'malhaEditavel',
      largura: mmTexto(larguraM),
      profundidade: mmTexto(profundidadeM),
      altura: mmTexto(alturaM),
      vertices: malha.vertices,
      faces: malha.faces,
      ...(malha.vincos !== undefined ? { vincos: malha.vincos } : {}),
      ...(malha.materiais !== undefined ? { materiais: malha.materiais } : {}),
    },
    material: 'mat_estofado',
    ...extra,
  };
}
