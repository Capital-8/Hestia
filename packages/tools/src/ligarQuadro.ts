import { ALTURA_MINIMA_DO_TETO_M, calcularCaminhoPelaLaje, conferirDentroDaConstrucao, lajeAcima, podeEncaixarDnDiferente, raioMinimoMm, tipoDaFamiliaDeTubo, type PlanoLigacao, type PortaDeEletroduto } from '@hestia/engine';
import { familiaDaBiblioteca, isComponent, levelElevation, type Id, type Project, type ProjectStore } from '@hestia/model';
import { FAMILIA_ELETRODUTO, opcoesEletroduto } from './eletrodutoTool.ts';
import { planejarLigacao, type AlternativaLigacao } from './ligarRota.ts';
import { planejarLigacaoPorCaminho } from './ligarRotaCaminho.ts';
import { planejarFlexivel } from './ligarRotaBusca.ts';
import { dnNominalDaPonta, ligacoesAbertas, type LigacaoAberta } from './tuboApoio.ts';
import { aplicarPlanoTrecho } from './tuboPegadoresPlano.ts';
import type { ToolEnv, ToolOptions } from './types.ts';

/*
 * Gravação do plano "Ligar circuito ao quadro" (ficha M54). O plano vem do motor (`planejarLigacaoDoCircuito`), puro;
 * aqui cada rota pela laje usa a rota automática da M12 (`planejarLigacaoPorCaminho` / `planejarLigacao`: sobe até
 * "topo da laje menos desconto", contorna portas e janelas e desce ao quadro com curvas e ligações nas portas), tudo
 * numa única transação (um Ctrl+Z desfaz o conjunto). Sem ação do usuário nada é gravado.
 *
 * Havendo laje de concreto acima, nenhuma rota daqui passa do topo dela nem corre solta abaixo dela: a alternativa automática só
 * vale se ficar dentro da laje ou da parede; sem isso o trecho não é criado e o motivo volta ao usuário.
 */

export interface ResultadoGravacaoLigacao {
  /** Trechos gravados. */
  gravados: number;
  /** Trechos que o motor do eletroduto recusou (a fala traz o motivo). */
  recusados: { circuitoId: Id; de: string; para: string; motivo: string; codigo?: 'fora_da_laje' }[];
  /** Trechos flexíveis sem caminho livre pela busca, gravados pela rota simples (a conferir). */
  semBusca?: { circuitoId: Id; de: string; para: string }[];
}

export interface OpcoesGravacao {
  /** Modelo com os pilares e vigas, quando não estão no próprio projeto. */
  estrutura?: Project;
  /** DN do trecho flexível quando difere do nominal da entrada. */
  dnDaRota?: (de: PortaDeEletroduto, para: PortaDeEletroduto) => number | undefined;
}

const MOTIVO_FORA_DA_LAJE = 'O eletroduto não coube dentro da laje nem da parede: trecho não criado. Use o eletroduto flexível.';

/** Ambiente mínimo para o motor de rota automática gravar fora de uma ferramenta ativa. */
function ambiente(store: ProjectStore, levelId: Id, falas: string[]): ToolEnv {
  return {
    project: () => store.project,
    levelId: () => levelId,
    selection: () => [],
    setSelection: () => {},
    exec: (c) => store.exec(c),
    transaction: (_rotulo, fn) => fn(),
    metersPerPixel: () => 0.01,
    gridStep: () => 0.1,
    say: (m: string) => { falas.push(m); },
    alert: () => {},
    done: () => {},
    options: () => ({}) as ToolOptions,
    setOptions: () => {},
  };
}

const nomeDaPorta = (q: PortaDeEletroduto): string => `${q.componentId}.${q.ligacaoId}`;

/** Cada trecho pertence ao pavimento do ponto/caixa que ele liga (não ao pavimento aberto na vista). */
function nivelDaRota(p: Project, de: PortaDeEletroduto, para: PortaDeEletroduto, padrao: Id): Id {
  const a = p.elements[de.componentId];
  if (isComponent(a)) return a.levelId;
  const b = p.elements[para.componentId];
  if (isComponent(b)) return b.levelId;
  return padrao;
}

const acharPortaAberta = (abertas: readonly LigacaoAberta[], q: PortaDeEletroduto): LigacaoAberta | undefined =>
  abertas.find((l) => l.componentId === q.componentId && l.lig.id === q.ligacaoId);

const portaDaLigacao = (l: LigacaoAberta): PortaDeEletroduto => ({
  componentId: l.componentId,
  ligacaoId: l.lig.id,
  xyz: [l.lig.posicaoMundo[0]!, l.lig.posicaoMundo[1]!, l.lig.posicaoMundo[2]!],
  direcao: [l.lig.direcaoMundo[0] ?? 0, l.lig.direcaoMundo[1] ?? 0, l.lig.direcaoMundo[2] ?? 0],
});

/**
 * A rota planejada não cabe: tenta, na mesma laje, correr na altura das próprias entradas (saindo pela lateral da caixa não há
 * prumada curta para as curvas) e usar as outras entradas livres das duas peças. Devolve a primeira que fica dentro.
 */
function rotaDentroDaLaje(
  p: Project,
  nivel: Id,
  orig: LigacaoAberta,
  dest: LigacaoAberta,
  abertas: readonly LigacaoAberta[],
  cotaM: number,
  teto: { fundo: number; topo: number },
  opts: { dn: number; familiaId: Id },
  curva: { flexivel?: boolean; raioMinimoM?: number },
  dentro: (a: AlternativaLigacao) => boolean,
): AlternativaLigacao | null {
  const elev = levelElevation(p, nivel);
  const irmas = (l: LigacaoAberta): LigacaoAberta[] => [l, ...abertas.filter((o) => o.componentId === l.componentId && o.lig.dominio === l.lig.dominio && o.lig.id !== l.lig.id)];
  const entreAsFaces = (z: number): boolean => elev + z > teto.fundo && elev + z < teto.topo;
  for (const o of irmas(orig)) {
    for (const d of irmas(dest)) {
      const de = portaDaLigacao(o);
      const para = portaDaLigacao(d);
      const alturas = [de.xyz[2], para.xyz[2]].filter(entreAsFaces).map((z) => elev + z);
      for (const cota of new Set([...alturas, cotaM])) {
        const alt = planejarLigacaoPorCaminho(p, o, d, calcularCaminhoPelaLaje(p, nivel, de, para, cota, curva), opts);
        if (alt.bloqueado === undefined && dentro(alt)) return alt;
      }
    }
  }
  return null;
}

/**
 * Grava as rotas dos planos (um por circuito) numa única transação via M12.
 * Cada rota sobe pela laje na cota `plano.cotaM` desviando de aberturas e desce até o quadro/caixa ligado.
 */
export function gravarLigacoes(store: ProjectStore, levelId: Id, planos: readonly PlanoLigacao[], opcoes: OpcoesGravacao = {}): ResultadoGravacaoLigacao {
  const resultado: ResultadoGravacaoLigacao = { gravados: 0, recusados: [] };
  const rotasParaGravar = planos.filter((pl) => pl.rotas.length > 0);
  if (rotasParaGravar.length === 0) return resultado;

  const falas: string[] = [];
  const env = ambiente(store, levelId, falas);
  // O tipo do eletroduto vem de UM só lugar: as propriedades da ferramenta (rígido ou flexível), igual ao Ligar.
  const familiaTubo = opcoesEletroduto.familiaId ?? FAMILIA_ELETRODUTO;
  const tipoTubo = tipoDaFamiliaDeTubo(familiaTubo, store.project);
  const flexivel = Boolean(tipoTubo?.raioMinimoCurvatura);
  store.transaction('Ligar circuitos ao quadro', () => {
    for (const plano of rotasParaGravar) {
      for (const planejada of plano.rotas) {
        let r = planejada;
        falas.length = 0;
        const nivel = nivelDaRota(store.project, r.de, r.para, levelId);
        const envRota = nivel === levelId ? env : ambiente(store, nivel, falas);
        const abertas = ligacoesAbertas(store.project);
        let orig = acharPortaAberta(abertas, r.de);
        let dest = acharPortaAberta(abertas, r.para);
        // Uma rota anterior pode ter saído por outra entrada e ocupado a planejada: com laje, vale outra entrada livre da mesma peça.
        if ((!orig || !dest) && lajeAcima(store.project, { x: r.de.xyz[0], y: r.de.xyz[1] }, levelElevation(store.project, nivel) + ALTURA_MINIMA_DO_TETO_M)) {
          const outra = (q: PortaDeEletroduto): LigacaoAberta | undefined => abertas.find((l) => l.componentId === q.componentId && l.lig.dominio === 'eletroduto' && l.lig.id !== 'e');
          orig ??= outra(r.de);
          dest ??= outra(r.para);
          if (orig && dest) r = { circuitoId: r.circuitoId, distanciaM: r.distanciaM, de: { ...portaDaLigacao(orig), ...(r.de.dn !== undefined ? { dn: r.de.dn } : {}) }, para: { ...portaDaLigacao(dest), ...(r.para.dn !== undefined ? { dn: r.para.dn } : {}) } };
        }
        if (!orig || !dest) {
          resultado.recusados.push({ circuitoId: plano.circuitoId, de: nomeDaPorta(r.de), para: nomeDaPorta(r.para), motivo: 'Porta indisponível ou já conectada.' });
          continue;
        }
        // O eletroduto nasce no DN nominal da porta (o da origem): quando o destino tem outro DN, só grava se houver redução/ampliação;
        // sem peça de redução, recusa a rota em vez de gravar um tubo "DN incoerente".
        const dnDe = r.de.dn ?? dnNominalDaPonta(store.project, orig);
        const dnPara = r.para.dn ?? dnNominalDaPonta(store.project, dest);
        if (Math.abs(dnDe - dnPara) > 0.5 && !podeEncaixarDnDiferente(store.project, familiaTubo, 'eletroduto', dnPara, dnDe)) {
          resultado.recusados.push({
            circuitoId: plano.circuitoId,
            de: nomeDaPorta(r.de),
            para: nomeDaPorta(r.para),
            motivo: `DN diferente sem redução: origem DN ${dnDe} mm e destino DN ${dnPara} mm.`,
          });
          continue;
        }
        const famTubo = store.project.componentFamilies?.[familiaTubo] ?? familiaDaBiblioteca(familiaTubo);
        const raioM = flexivel && tipoTubo && famTubo ? (raioMinimoMm(tipoTubo, famTubo, dnDe) ?? 120) / 1000 : 0.12;
        if (flexivel && tipoTubo && famTubo) {
          const dn = opcoes.dnDaRota?.(r.de, r.para) ?? dnDe;
          const antes = new Set(Object.keys(store.project.elements));
          const achada = planejarFlexivel(store.project, {
            nivel, de: r.de, para: r.para, abertas, dn, curvaM: (raioMinimoMm(tipoTubo, famTubo, dn) ?? 120) / 1000, familiaId: familiaTubo,
            ...(opcoes.estrutura ? { estrutura: opcoes.estrutura } : {}),
          });
          const feita = achada ? aplicarPlanoTrecho(envRota, achada, 'Ligar circuitos ao quadro') : null;
          if (process.env.ROTA_LOG && feita && !feita.ok) console.error('recusa ao gravar', r.de.componentId, r.para.componentId, feita.motivo);
          if (achada && feita?.ok) {
            for (const e of Object.values(store.project.elements)) {
              if (!antes.has(e.id) && isComponent(e) && e.values?.DN !== dn) store.exec({ type: 'updateComponent', id: e.id, patch: { values: { ...e.values, DN: dn } } });
            }
            resultado.gravados += Math.max(1, achada.fantasmas.length);
            continue;
          }
          (resultado.semBusca ??= []).push({ circuitoId: plano.circuitoId, de: nomeDaPorta(r.de), para: nomeDaPorta(r.para) });
        }
        const caminho = flexivel
          ? calcularCaminhoPelaLaje(store.project, nivel, r.de, r.para, plano.cotaM, { flexivel: true, raioMinimoM: raioM })
          : (r.pontos ?? calcularCaminhoPelaLaje(store.project, nivel, r.de, r.para, plano.cotaM));
        // Raio do tubo: metade do DN nominal (o diâmetro externo do eletroduto é o nominal).
        const raioTubo = dnDe / 2000;
        const dentro = (a: AlternativaLigacao): boolean => conferirDentroDaConstrucao(store.project, nivel, a.fantasmas, raioTubo) === null;
        const foraDaLaje = (): void => {
          resultado.recusados.push({ circuitoId: plano.circuitoId, de: nomeDaPorta(r.de), para: nomeDaPorta(r.para), motivo: MOTIVO_FORA_DA_LAJE, codigo: 'fora_da_laje' });
        };
        const porLaje = planejarLigacaoPorCaminho(store.project, orig, dest, caminho, { dn: dnDe, familiaId: familiaTubo });
        if (porLaje.bloqueado === undefined && dentro(porLaje)) {
          const applied = aplicarPlanoTrecho(envRota, porLaje, 'Ligar circuitos ao quadro');
          if (applied.ok) resultado.gravados += Math.max(1, porLaje.fantasmas.length);
          else resultado.recusados.push({ circuitoId: plano.circuitoId, de: nomeDaPorta(r.de), para: nomeDaPorta(r.para), motivo: applied.motivo });
          continue;
        }
        const teto = lajeAcima(store.project, { x: r.de.xyz[0], y: r.de.xyz[1] }, levelElevation(store.project, nivel) + ALTURA_MINIMA_DO_TETO_M);
        if (teto) {
          const curva = flexivel ? { flexivel: true, raioMinimoM: raioM } : {};
          const outra = rotaDentroDaLaje(store.project, nivel, orig, dest, abertas, plano.cotaM, teto, { dn: dnDe, familiaId: familiaTubo }, curva, dentro);
          if (outra) {
            const applied = aplicarPlanoTrecho(envRota, outra, 'Ligar circuitos ao quadro');
            if (applied.ok) { resultado.gravados += Math.max(1, outra.fantasmas.length); continue; }
          }
        }
        // Caixas antigas (`fam_caixa_4x4`, De=25mm) vs quadro (DN=20mm): aceita rota pela laje quando o único conflito é a bitola da ponta.
        const bitolaMista = Math.abs(orig.lig.diametro - dest.lig.diametro) > 0.0005;
        if (bitolaMista) {
          const comTolerancia = planejarLigacaoPorCaminho(store.project, orig, dest, caminho, { dn: dnDe, familiaId: familiaTubo, ignorarBitolaPonta: true });
          if (comTolerancia.bloqueado === undefined && dentro(comTolerancia) && (comTolerancia.passos ?? []).every((passo) => passo(envRota, []))) {
            resultado.gravados += Math.max(1, comTolerancia.fantasmas.length);
            continue;
          }
        }
        const livres = planejarLigacao(store.project, orig, { tipo: 'porta', alvo: dest }, { familiaId: familiaTubo }).filter((a) => a.bloqueado === undefined);
        const alternativa = livres.find(dentro);
        if (!alternativa) {
          // Com laje acima (ou com caminho que só existia por fora dela) o motivo é o da laje; sem laje, o do motor.
          if (teto || livres.length > 0 || porLaje.bloqueado === undefined) foraDaLaje();
          else resultado.recusados.push({ circuitoId: plano.circuitoId, de: nomeDaPorta(r.de), para: nomeDaPorta(r.para), motivo: porLaje.bloqueado });
          continue;
        }
        if (alternativa.bloqueado !== undefined) {
          resultado.recusados.push({ circuitoId: plano.circuitoId, de: nomeDaPorta(r.de), para: nomeDaPorta(r.para), motivo: alternativa.bloqueado });
          continue;
        }
        const applied = aplicarPlanoTrecho(envRota, alternativa, 'Ligar circuitos ao quadro');
        if (applied.ok) resultado.gravados += Math.max(1, alternativa.fantasmas.length);
        else resultado.recusados.push({ circuitoId: plano.circuitoId, de: nomeDaPorta(r.de), para: nomeDaPorta(r.para), motivo: applied.motivo });
      }
    }
  });
  return resultado;
}
