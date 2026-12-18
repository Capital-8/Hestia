import {
  FUNCOES_PECA_TUBULACAO,
  PAPEIS_CONDUTOR,
  type ConfigFiacao,
  TIPOS_COMANDO_ELETRICO,
  type ComandoEletrico,
  type EdicaoTipoTubulacao,
  type EscolhaCircuito,
  type FiltroSistema,
  type RotaFuga,
} from './mep029Tipos.ts';
import type { TabelasDimensionamento } from './tabelasDimensionamento.ts';
import type { CoberturaPreventivaVista } from './preventivoCobertura.ts';
import type { CampoEspecificacao, EquipamentoEspecificacao } from './preventivoEspecificacoes.ts';
import { aplicarComandoPreventivo } from './preventivoComandos.ts';
import type { Id, Project } from './types.ts';

/*
 * Comandos dos campos novos do projeto na 0.2.9 (ficha M00): edições de tipo de tubulação, notas de projeto, comandos de
 * iluminação, sugestões ignoradas, caixa do dispositivo, dimensionamento elétrico, rotas de fuga e filtro de sistemas por vista.
 * Todo comando valida antes de gravar (lança `Error` em português; o histórico trabalha sobre rascunho, então o projeto fica como
 * estava) e entra no desfazer/refazer. Nenhum campo é gravado enquanto não for usado, e o que ficou vazio é apagado.
 */

/** Vista que recebe um filtro de sistemas: o nível (planta padrão), uma planta adicional, um corte/elevação ou uma vista 3D. */
export interface AlvoFiltroSistemas {
  tipo: 'nivel' | 'planta' | 'corte' | '3d';
  /** Id do nível, da planta (`PlanView`), do corte ou da vista 3D salva; na vista 3D padrão vale `ID_VISTA_3D_PADRAO`. */
  id: Id;
}

/** Id do alvo `3d` que designa a vista 3D padrão (`Project.view3d`). */
export const ID_VISTA_3D_PADRAO = 'padrao';

export type Mep029Command =
  | { type: 'setTipoTubulacaoEdicao'; tipoId: string; edicao: EdicaoTipoTubulacao | null }
  | { type: 'setNotaProjeto'; chave: string; valor: number; conferidoPor?: string; conferidoEm?: string }
  | { type: 'resetNotaProjeto'; chave: string }
  | { type: 'addComandoEletrico'; comando: ComandoEletrico }
  | { type: 'updateComandoEletrico'; id: Id; patch: Partial<Omit<ComandoEletrico, 'id'>> }
  | { type: 'removeComandoEletrico'; id: Id }
  | { type: 'setProximoPassoIgnorado'; chave: string; ignorar: boolean }
  /** Põe o dispositivo dentro de uma caixa; `caixaId: null` solta o dispositivo. */
  | { type: 'setCaixaDoDispositivo'; dispositivoId: Id; caixaId: Id | null }
  /** Grava as tabelas editadas (campo a campo sobre o padrão); `null` volta ao padrão. */
  | { type: 'setTabelasDimensionamento'; tabelas: Partial<TabelasDimensionamento> | null }
  /** Escolha manual do circuito; sem `secaoMm2` e sem `disjuntorA` limpa a escolha. */
  | { type: 'setEscolhaCircuito'; circuitoId: Id; secaoMm2?: number; disjuntorA?: number }
  /** Ajustes da fiação (sobra, ocupação máxima, cores), campo a campo sobre o padrão; `null` volta ao padrão. */
  | { type: 'setConfigFiacao'; config: ConfigFiacao | null }
  | { type: 'addRotaFuga'; rota: RotaFuga }
  | { type: 'updateRotaFuga'; id: Id; patch: Partial<Omit<RotaFuga, 'id' | 'saidaId'>> & { saidaId?: Id | null } }
  | { type: 'removeRotaFuga'; id: Id }
  | { type: 'setFiltroSistemaVista'; alvo: AlvoFiltroSistemas; chave: string; filtro: FiltroSistema | null }
  | { type: 'setPreventivoEspecificacao'; equipamento: EquipamentoEspecificacao; campo: CampoEspecificacao; valor: string }
  | { type: 'setPreventivoNotasGerais'; linhas: string[] | undefined }
  | { type: 'setCoberturaPreventivaVista'; alvo: AlvoFiltroSistemas; cobertura: CoberturaPreventivaVista | undefined };

const COR_HEX = /^#[0-9a-fA-F]{6}$/;
const positivo = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;
const finito = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

function chaveValida(chave: unknown, rotulo: string): string {
  if (typeof chave !== 'string' || chave.trim() === '') throw new Error(`A ${rotulo} não pode ficar vazia.`);
  return chave.trim();
}

/** Mapa sem a entrada; `undefined` quando o resultado fica vazio (o campo some do arquivo). */
function semChave<T>(m: Record<string, T> | undefined, chave: string): Record<string, T> | undefined {
  if (!m || !(chave in m)) return m;
  const { [chave]: _fora, ...resto } = m;
  return Object.keys(resto).length === 0 ? undefined : resto;
}

function atribuir<K extends keyof Project>(p: Project, campo: K, valor: Project[K] | undefined): void {
  if (valor === undefined) delete p[campo];
  else p[campo] = valor;
}

function componente(p: Project, id: Id, rotulo: string): void {
  if (p.elements[id]?.kind !== 'component') throw new Error(`${rotulo} inexistente: ${id}`);
}

// --- Tipos de tubulação ------------------------------------------------------------------------------------------------

function validarEdicaoTipo(e: EdicaoTipoTubulacao): void {
  const funcoes: readonly string[] = FUNCOES_PECA_TUBULACAO;
  const regras = (r: Record<string, unknown> | undefined, onde: string): void => {
    for (const [fn, fam] of Object.entries(r ?? {})) {
      if (!funcoes.includes(fn)) throw new Error(`Função de peça desconhecida em ${onde}: ${fn}`);
      if (typeof fam !== 'string') throw new Error(`A família da função "${fn}" em ${onde} precisa ser um id.`);
    }
  };
  regras(e.regras, 'regras do tipo');
  const faixas = e.faixas ?? [];
  faixas.forEach((f, i) => {
    if (!positivo(f.dnMin) || !positivo(f.dnMax) || f.dnMax < f.dnMin) throw new Error(`Faixa ${i + 1}: o DN máximo precisa ser maior ou igual ao mínimo, e ambos positivos.`);
    regras(f.regras, `faixa ${i + 1}`);
    for (let j = 0; j < i; j++) {
      const o = faixas[j]!;
      if (f.dnMin <= o.dnMax && o.dnMin <= f.dnMax) throw new Error(`As faixas ${j + 1} e ${i + 1} se sobrepõem.`);
    }
  });
  if (e.declividadePadrao !== undefined && !finito(e.declividadePadrao)) throw new Error('A declividade padrão precisa ser um número.');
  if (e.comprimentoBarra !== undefined) {
    const { padrao, porBitola } = e.comprimentoBarra;
    if (padrao !== undefined && !positivo(padrao)) throw new Error('O comprimento da barra precisa ser maior que zero.');
    for (const v of Object.values(porBitola ?? {})) if (!positivo(v)) throw new Error('O comprimento da barra por bitola precisa ser maior que zero.');
  }
  if (e.emendaDeBarra !== undefined && !['bolsa_direta', 'luva', 'uniao'].includes(e.emendaDeBarra)) throw new Error('Emenda de barra inválida: ' + String(e.emendaDeBarra));
  if (e.alinhamentoExcentrica !== undefined && !['fundo', 'topo'].includes(e.alinhamentoExcentrica)) throw new Error('Alinhamento da redução excêntrica inválido: ' + String(e.alinhamentoExcentrica));
  if (e.trechoMinimoEntreConexoes !== undefined && !(finito(e.trechoMinimoEntreConexoes) && e.trechoMinimoEntreConexoes >= 0)) throw new Error('O trecho mínimo entre conexões não pode ser negativo.');
}

// --- Tabelas e escolhas do dimensionamento ------------------------------------------------------------------------------

function validarTabelas(t: Partial<TabelasDimensionamento>): void {
  const lista = (v: unknown, nome: string): void => {
    if (!Array.isArray(v) || v.length === 0) throw new Error(`A tabela "${nome}" não pode ficar vazia.`);
  };
  if (t.correntePorSecao !== undefined) {
    lista(t.correntePorSecao, 'corrente por seção');
    if (!t.correntePorSecao.every((l) => positivo(l.secaoMm2) && positivo(l.correnteA))) throw new Error('Seção e corrente da tabela precisam ser maiores que zero.');
  }
  if (t.fatorAgrupamento !== undefined) {
    lista(t.fatorAgrupamento, 'fator de agrupamento');
    if (!t.fatorAgrupamento.every((l) => positivo(l.circuitos) && positivo(l.fator) && l.fator <= 1)) throw new Error('O fator de agrupamento precisa estar entre 0 e 1.');
  }
  if (t.secaoMinimaPorTipo !== undefined && !Object.values(t.secaoMinimaPorTipo).every(positivo)) throw new Error('A seção mínima precisa ser maior que zero.');
  if (t.disjuntoresA !== undefined) {
    lista(t.disjuntoresA, 'disjuntores');
    if (!t.disjuntoresA.every(positivo)) throw new Error('Os disjuntores precisam ser maiores que zero.');
  }
  if (t.quedaMaximaPct !== undefined && !positivo(t.quedaMaximaPct)) throw new Error('A queda de tensão máxima precisa ser maior que zero.');
  if (t.resistividade !== undefined && !positivo(t.resistividade)) throw new Error('A resistividade precisa ser maior que zero.');
  if (t.fatorTemperatura !== undefined && !positivo(t.fatorTemperatura)) throw new Error('O fator de temperatura precisa ser maior que zero.');
}

function setDimensionamento(p: Project, campo: 'tabelas' | 'escolhas' | 'fiacao', valor: unknown): void {
  const d = { ...(p.dimensionamentoEletrico ?? {}) } as Record<string, unknown>;
  if (valor === undefined) delete d[campo];
  else d[campo] = valor;
  atribuir(p, 'dimensionamentoEletrico', Object.keys(d).length === 0 ? undefined : (d as Project['dimensionamentoEletrico']));
}

function validarConfigFiacao(c: ConfigFiacao): ConfigFiacao {
  const out: ConfigFiacao = {};
  if (c.sobraPct !== undefined) {
    if (!finito(c.sobraPct) || c.sobraPct < 0 || c.sobraPct > 100) throw new Error('A sobra da fiação precisa estar entre 0 e 100 %.');
    out.sobraPct = c.sobraPct;
  }
  if (c.sobraPorCaixaM !== undefined) {
    if (!finito(c.sobraPorCaixaM) || c.sobraPorCaixaM < 0 || c.sobraPorCaixaM > 5) throw new Error('A sobra por caixa precisa estar entre 0 e 5 m.');
    out.sobraPorCaixaM = c.sobraPorCaixaM;
  }
  if (c.ocupacaoMaxPct !== undefined) {
    if (!finito(c.ocupacaoMaxPct) || c.ocupacaoMaxPct <= 0 || c.ocupacaoMaxPct > 100) throw new Error('A ocupação máxima do eletroduto precisa estar entre 0 e 100 %.');
    out.ocupacaoMaxPct = c.ocupacaoMaxPct;
  }
  if (c.marcasNaPlanta !== undefined) {
    if (typeof c.marcasNaPlanta !== 'boolean') throw new Error('As marcas da fiação na planta precisam ser sim ou não.');
    out.marcasNaPlanta = c.marcasNaPlanta;
  }
  if (c.cores !== undefined) {
    const cores: NonNullable<ConfigFiacao['cores']> = {};
    for (const [papel, cor] of Object.entries(c.cores)) {
      if (!(PAPEIS_CONDUTOR as readonly string[]).includes(papel)) throw new Error('Papel de condutor desconhecido: ' + papel);
      if (typeof cor !== 'string' || !COR_HEX.test(cor)) throw new Error('A cor do condutor precisa ser #rrggbb.');
      cores[papel as keyof typeof cores] = cor;
    }
    if (Object.keys(cores).length > 0) out.cores = cores;
  }
  return out;
}

// --- Comandos de iluminação e rotas ---------------------------------------------------------------------------------------

function validarComando(p: Project, c: ComandoEletrico): void {
  if (typeof c.id !== 'string' || c.id === '') throw new Error('O comando elétrico precisa de um id.');
  componente(p, c.interruptorId, 'Interruptor');
  if (c.luminariaIds.length === 0) throw new Error('O comando precisa ligar pelo menos uma luminária.');
  if (new Set(c.luminariaIds).size !== c.luminariaIds.length) throw new Error('Luminária repetida no comando.');
  for (const id of c.luminariaIds) componente(p, id, 'Luminária');
  if (c.luminariaIds.includes(c.interruptorId)) throw new Error('O interruptor não pode ser também luminária do comando.');
  const extras = c.interruptoresExtras ?? [];
  if (new Set(extras).size !== extras.length) throw new Error('Interruptor repetido no comando.');
  for (const id of extras) {
    componente(p, id, 'Interruptor');
    if (id === c.interruptorId) throw new Error('O interruptor principal não pode repetir nos extras.');
    if (c.luminariaIds.includes(id)) throw new Error('O interruptor não pode ser também luminária do comando.');
  }
  if (!TIPOS_COMANDO_ELETRICO.includes(c.tipo)) throw new Error('Tipo de comando inválido: ' + String(c.tipo));
}

function validarRota(p: Project, r: RotaFuga): void {
  if (!p.levels.some((l) => l.id === r.nivelId)) throw new Error('O nível da rota de fuga não existe: ' + r.nivelId);
  if (typeof r.nome !== 'string' || r.nome.trim() === '') throw new Error('A rota de fuga precisa de um nome.');
  if (!Array.isArray(r.pontos) || r.pontos.length < 2) throw new Error('A rota de fuga precisa de pelo menos dois pontos.');
  if (!r.pontos.every((q) => Array.isArray(q) && q.length === 2 && finito(q[0]) && finito(q[1]))) throw new Error('Os pontos da rota de fuga precisam ser números.');
  if (r.saidaId !== undefined && p.elements[r.saidaId]?.kind !== 'door') throw new Error('A saída da rota precisa ser uma porta: ' + r.saidaId);
}

// --- Filtro de sistemas por vista -----------------------------------------------------------------------------------------

/** O objeto da vista que guarda `sistemas`; lança se a vista não existe. */
function vistaDoAlvo(p: Project, a: AlvoFiltroSistemas): { sistemas?: Record<string, FiltroSistema> } {
  switch (a.tipo) {
    case 'nivel': {
      const l = p.levels.find((x) => x.id === a.id);
      if (!l) throw new Error('Nível inexistente: ' + a.id);
      return l;
    }
    case 'planta': {
      const v = p.planViews?.find((x) => x.id === a.id);
      if (!v) throw new Error('Planta inexistente: ' + a.id);
      return v;
    }
    case 'corte': {
      const v = p.views.find((x) => x.id === a.id);
      if (!v) throw new Error('Corte ou elevação inexistente: ' + a.id);
      return v;
    }
    case '3d': {
      if (a.id === ID_VISTA_3D_PADRAO) {
        p.view3d = (p.view3d ?? {}) as NonNullable<Project['view3d']>;
        return p.view3d;
      }
      const v = p.view3dViews?.find((x) => x.id === a.id);
      if (!v) throw new Error('Vista 3D inexistente: ' + a.id);
      return v.settings;
    }
    default:
      throw new Error('Tipo de vista inválido: ' + String((a as { tipo: unknown }).tipo));
  }
}

function filtroLimpo(f: FiltroSistema): FiltroSistema | undefined {
  if (f.tom !== undefined && f.tom !== 'normal' && f.tom !== 'halftone') throw new Error('Tom do filtro inválido: ' + String(f.tom));
  if (f.cor !== undefined && !COR_HEX.test(f.cor)) throw new Error('A cor do filtro precisa ser #rrggbb.');
  const out: FiltroSistema = {};
  if (f.oculto !== undefined) out.oculto = f.oculto;
  if (f.tom !== undefined) out.tom = f.tom;
  if (f.cor !== undefined) out.cor = f.cor;
  return Object.keys(out).length === 0 ? undefined : out;
}

function aplicarFiltro(p: Project, c: Extract<Mep029Command, { type: 'setFiltroSistemaVista' }>): void {
  const chave = chaveValida(c.chave, 'chave do sistema');
  const novo = c.filtro === null ? undefined : filtroLimpo(c.filtro);
  const vista = vistaDoAlvo(p, c.alvo);
  const sistemas = { ...(vista.sistemas ?? {}) };
  if (novo === undefined) delete sistemas[chave];
  else sistemas[chave] = novo;
  if (Object.keys(sistemas).length === 0) delete vista.sistemas;
  else vista.sistemas = sistemas;
  // A vista 3D padrão nasce vazia só para receber o filtro: sem nada dentro, o campo some.
  if (c.alvo.tipo === '3d' && c.alvo.id === ID_VISTA_3D_PADRAO && p.view3d && Object.keys(p.view3d).length === 0) delete p.view3d;
}

// --- Aplicação ------------------------------------------------------------------------------------------------------------

export function applyMep029Command(p: Project, c: Mep029Command): void {
  switch (c.type) {
    case 'setTipoTubulacaoEdicao': {
      const id = chaveValida(c.tipoId, 'identificação do tipo de tubulação');
      if (c.edicao === null || Object.keys(c.edicao).length === 0) {
        atribuir(p, 'tiposTubulacaoEdicoes', semChave(p.tiposTubulacaoEdicoes, id));
        break;
      }
      validarEdicaoTipo(c.edicao);
      p.tiposTubulacaoEdicoes = { ...(p.tiposTubulacaoEdicoes ?? {}), [id]: structuredClone(c.edicao) };
      break;
    }
    case 'setNotaProjeto': {
      const chave = chaveValida(c.chave, 'chave da nota');
      if (!finito(c.valor)) throw new Error('O valor da nota precisa ser um número.');
      const nota: { valor: number; conferidoPor?: string; conferidoEm?: string } = { valor: c.valor };
      if (c.conferidoPor !== undefined && c.conferidoPor.trim() !== '') nota.conferidoPor = c.conferidoPor.trim();
      if (c.conferidoEm !== undefined && c.conferidoEm.trim() !== '') nota.conferidoEm = c.conferidoEm.trim();
      p.notasProjeto = { ...(p.notasProjeto ?? {}), [chave]: nota };
      break;
    }
    case 'resetNotaProjeto':
      atribuir(p, 'notasProjeto', semChave(p.notasProjeto, chaveValida(c.chave, 'chave da nota')));
      break;
    case 'addComandoEletrico': {
      validarComando(p, c.comando);
      if (p.comandosEletricos?.[c.comando.id]) throw new Error('Já existe um comando elétrico com o id ' + c.comando.id);
      p.comandosEletricos = { ...(p.comandosEletricos ?? {}), [c.comando.id]: structuredClone(c.comando) };
      break;
    }
    case 'updateComandoEletrico': {
      const atual = p.comandosEletricos?.[c.id];
      if (!atual) throw new Error('Comando elétrico inexistente: ' + c.id);
      const novo: ComandoEletrico = { ...atual, ...structuredClone(c.patch), id: atual.id };
      validarComando(p, novo);
      p.comandosEletricos = { ...p.comandosEletricos, [c.id]: novo };
      break;
    }
    case 'removeComandoEletrico':
      if (!p.comandosEletricos?.[c.id]) throw new Error('Comando elétrico inexistente: ' + c.id);
      atribuir(p, 'comandosEletricos', semChave(p.comandosEletricos, c.id));
      break;
    case 'setProximoPassoIgnorado': {
      const chave = chaveValida(c.chave, 'chave da sugestão');
      const lista = (p.proximoPassoIgnorados ?? []).filter((k) => k !== chave);
      if (c.ignorar) lista.push(chave);
      atribuir(p, 'proximoPassoIgnorados', lista.length === 0 ? undefined : lista);
      break;
    }
    case 'setCaixaDoDispositivo': {
      componente(p, c.dispositivoId, 'Dispositivo');
      const disp = p.elements[c.dispositivoId];
      if (disp?.kind !== 'component') break;
      if (c.caixaId === null) {
        delete disp.caixaId;
        break;
      }
      componente(p, c.caixaId, 'Caixa');
      if (c.caixaId === c.dispositivoId) throw new Error('Um dispositivo não pode ser a própria caixa.');
      disp.caixaId = c.caixaId;
      break;
    }
    case 'setTabelasDimensionamento': {
      if (c.tabelas === null || Object.keys(c.tabelas).length === 0) {
        setDimensionamento(p, 'tabelas', undefined);
        break;
      }
      validarTabelas(c.tabelas);
      setDimensionamento(p, 'tabelas', structuredClone(c.tabelas));
      break;
    }
    case 'setEscolhaCircuito': {
      if (!p.circuitosEletricos?.[c.circuitoId]) throw new Error('Circuito inexistente: ' + c.circuitoId);
      const escolhas = { ...(p.dimensionamentoEletrico?.escolhas ?? {}) };
      if (c.secaoMm2 === undefined && c.disjuntorA === undefined) {
        delete escolhas[c.circuitoId];
      } else {
        if (c.secaoMm2 !== undefined && !positivo(c.secaoMm2)) throw new Error('A seção do condutor precisa ser maior que zero.');
        if (c.disjuntorA !== undefined && !positivo(c.disjuntorA)) throw new Error('O disjuntor precisa ser maior que zero.');
        const e: EscolhaCircuito = {};
        if (c.secaoMm2 !== undefined) e.secaoMm2 = c.secaoMm2;
        if (c.disjuntorA !== undefined) e.disjuntorA = c.disjuntorA;
        escolhas[c.circuitoId] = e;
      }
      setDimensionamento(p, 'escolhas', Object.keys(escolhas).length === 0 ? undefined : escolhas);
      break;
    }
    case 'setConfigFiacao': {
      if (c.config === null || Object.keys(c.config).length === 0) {
        setDimensionamento(p, 'fiacao', undefined);
        break;
      }
      setDimensionamento(p, 'fiacao', validarConfigFiacao(c.config));
      break;
    }
    case 'addRotaFuga': {
      validarRota(p, c.rota);
      if (typeof c.rota.id !== 'string' || c.rota.id === '') throw new Error('A rota de fuga precisa de um id.');
      if (p.rotasFuga?.[c.rota.id]) throw new Error('Já existe uma rota de fuga com o id ' + c.rota.id);
      p.rotasFuga = { ...(p.rotasFuga ?? {}), [c.rota.id]: structuredClone(c.rota) };
      break;
    }
    case 'updateRotaFuga': {
      const atual = p.rotasFuga?.[c.id];
      if (!atual) throw new Error('Rota de fuga inexistente: ' + c.id);
      const { saidaId, ...resto } = structuredClone(c.patch);
      const nova: RotaFuga = { ...atual, ...resto, id: atual.id };
      if (saidaId === null) delete nova.saidaId;
      else if (saidaId !== undefined) nova.saidaId = saidaId;
      validarRota(p, nova);
      p.rotasFuga = { ...p.rotasFuga, [c.id]: nova };
      break;
    }
    case 'removeRotaFuga':
      if (!p.rotasFuga?.[c.id]) throw new Error('Rota de fuga inexistente: ' + c.id);
      atribuir(p, 'rotasFuga', semChave(p.rotasFuga, c.id));
      break;
    case 'setFiltroSistemaVista':
      aplicarFiltro(p, c);
      break;
    case 'setPreventivoEspecificacao':
    case 'setPreventivoNotasGerais':
    case 'setCoberturaPreventivaVista':
      aplicarComandoPreventivo(p, c);
      break;
  }
}

export function mep029CommandLabel(c: Mep029Command): string {
  switch (c.type) {
    case 'setTipoTubulacaoEdicao': return c.edicao === null ? 'Restaurar tipo de tubulação' : 'Editar tipo de tubulação';
    case 'setNotaProjeto': return 'Alterar nota de projeto';
    case 'resetNotaProjeto': return 'Restaurar nota de projeto';
    case 'addComandoEletrico': return 'Criar comando de iluminação';
    case 'updateComandoEletrico': return 'Alterar comando de iluminação';
    case 'removeComandoEletrico': return 'Apagar comando de iluminação';
    case 'setProximoPassoIgnorado': return c.ignorar ? 'Ignorar sugestão' : 'Mostrar sugestão de novo';
    case 'setCaixaDoDispositivo': return c.caixaId === null ? 'Soltar dispositivo da caixa' : 'Pôr dispositivo na caixa';
    case 'setTabelasDimensionamento': return c.tabelas === null ? 'Restaurar tabelas de dimensionamento' : 'Editar tabelas de dimensionamento';
    case 'setEscolhaCircuito': return 'Escolher condutor e disjuntor do circuito';
    case 'setConfigFiacao': return c.config === null ? 'Restaurar ajustes da fiação' : 'Alterar ajustes da fiação';
    case 'addRotaFuga': return 'Criar rota de fuga';
    case 'updateRotaFuga': return 'Alterar rota de fuga';
    case 'removeRotaFuga': return 'Apagar rota de fuga';
    case 'setFiltroSistemaVista': return c.filtro === null ? 'Limpar filtro de sistema da vista' : 'Filtrar sistema na vista';
    case 'setPreventivoEspecificacao': return 'Alterar especificação do preventivo';
    case 'setPreventivoNotasGerais': return c.linhas === undefined ? 'Restaurar notas gerais do preventivo' : 'Alterar notas gerais do preventivo';
    case 'setCoberturaPreventivaVista': return c.cobertura === undefined ? 'Desligar cobertura do preventivo na vista' : 'Alterar cobertura do preventivo na vista';
  }
}

// --- Limpeza ao excluir -----------------------------------------------------------------------------------------------------

/**
 * Depois de excluir elementos (componentes, portas): tira dos comandos elétricos o interruptor e as luminárias excluídos (o comando
 * que perde o interruptor ou todas as luminárias some), solta os dispositivos cuja caixa saiu, e apaga a `saidaId` das rotas de fuga
 * que apontavam para a porta excluída. Chamado por `removerMembrosExcluidos`, na mesma transação.
 */
export function limparMep029Excluidos(p: Project, excluidos: ReadonlySet<Id>): void {
  if (p.comandosEletricos) {
    const novo: Record<Id, ComandoEletrico> = {};
    for (const [id, cmd] of Object.entries(p.comandosEletricos)) {
      if (excluidos.has(cmd.interruptorId)) continue;
      const luminariaIds = cmd.luminariaIds.filter((l) => !excluidos.has(l));
      if (luminariaIds.length === 0) continue;
      const extras = (cmd.interruptoresExtras ?? []).filter((x) => !excluidos.has(x));
      const extrasMudaram = extras.length !== (cmd.interruptoresExtras ?? []).length;
      if (luminariaIds.length === cmd.luminariaIds.length && !extrasMudaram) {
        novo[id] = cmd;
        continue;
      }
      const { interruptoresExtras: _antigos, ...base } = cmd;
      // Perdeu um interruptor: o tipo acompanha o que sobrou (um simples, dois paralelo, três ou mais intermediário).
      const n = 1 + extras.length;
      const tipo = extrasMudaram ? (n >= 3 ? 'intermediario' : n === 2 ? 'paralelo' : 'simples') : base.tipo;
      novo[id] = { ...base, tipo, luminariaIds, ...(extras.length > 0 ? { interruptoresExtras: extras } : {}) };
    }
    atribuir(p, 'comandosEletricos', Object.keys(novo).length === 0 ? undefined : novo);
  }
  for (const e of Object.values(p.elements)) {
    if (e.kind === 'component' && e.caixaId !== undefined && excluidos.has(e.caixaId)) delete e.caixaId;
  }
  if (p.rotasFuga) {
    for (const [id, r] of Object.entries(p.rotasFuga)) {
      if (r.saidaId !== undefined && excluidos.has(r.saidaId)) {
        const { saidaId: _s, ...resto } = r;
        p.rotasFuga[id] = resto;
      }
    }
  }
}

/** Depois de excluir um circuito: apaga a escolha manual dele. */
export function limparEscolhaDoCircuito(p: Project, circuitoId: Id): void {
  const escolhas = p.dimensionamentoEletrico?.escolhas;
  if (!escolhas || !(circuitoId in escolhas)) return;
  setDimensionamento(p, 'escolhas', semChave(escolhas, circuitoId));
}

/** Depois de excluir um nível: apaga as rotas de fuga dele. */
export function limparRotasDoNivel(p: Project, nivelId: Id): void {
  if (!p.rotasFuga) return;
  const sobra = Object.fromEntries(Object.entries(p.rotasFuga).filter(([, r]) => r.nivelId !== nivelId));
  atribuir(p, 'rotasFuga', Object.keys(sobra).length === 0 ? undefined : sobra);
}
