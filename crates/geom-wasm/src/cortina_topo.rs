//! Como a grade e as peças se ajustam ao topo variável da parede cortina (ver `cortina_perfil`): as quebras do topo viram linhas da grade U, as travessas
//! e os montantes param sob o topo e uma peça de borda o acompanha em cada vão.

use std::collections::BTreeSet;

use crate::cortina_pecas::{Geom, PecaMont, PecaMontPoligonal};
use crate::cortina_perfil::{clip_region_under_profile, limpar_sz, simplificar_perfil, top_at, trecho};
use crate::cortina_remap::{Escolha, Ident, LinhaFinal};
use crate::cortina_tipos::*;
use crate::esquema::{ID_AUSENTE, LIMITE};

/// Uma quebra vai para uma linha da grade que esteja a até este múltiplo da largura do montante interno vertical.
const ALCANCE_ENCAIXE: f64 = 1.5;

/// Folga mínima entre a face de cima de uma travessa interna e a face de baixo da peça de borda (m).
const FOLGA_TRAVESSA: f64 = 0.05;

/// O topo de um montante vertical entre as faces laterais, e a menor e a maior altura dele.
#[derive(Clone, Debug)]
pub struct TopoMontante {
    pub teto: Vec<[f64; 2]>,
    pub z_min: f64,
    pub z_max: f64,
}

/// Põe cada quebra interior do topo numa linha da grade U: a linha já existente mais próxima, se estiver ao alcance (a quebra anda até ela), ou uma linha
/// gerada na própria quebra. Só as linhas que já havia atraem quebras. `LIMITE` se as linhas passarem do máximo.
pub fn encaixar_quebras(topo: &mut Vec<[f64; 2]>, linhas: &mut Vec<LinhaFinal>, l: f64, largura_montante: f64) -> Result<(), u32> {
    let alcance = ALCANCE_ENCAIXE * largura_montante + EPS_CONTAGEM;
    let atuais: Vec<f64> = linhas.iter().map(|f| f.pos).collect();
    for q in topo.iter_mut().filter(|q| q[0] > TOL_POS && q[0] < l - TOL_POS) {
        let perto = atuais.iter().copied().min_by(|a, b| (a - q[0]).abs().total_cmp(&(b - q[0]).abs()));
        match perto {
            Some(p) if (p - q[0]).abs() <= alcance => q[0] = p,
            _ => {
                if linhas.iter().all(|f| (f.pos - q[0]).abs() >= TOL_POS) {
                    linhas.push(LinhaFinal { pos: q[0], ident: Ident::Gerada(0), origem: ORIGEM_GERADA, montante: Escolha::Padrao, travada: false });
                }
            }
        }
    }
    linhas.sort_by(|a, b| a.pos.total_cmp(&b.pos));
    *topo = simplificar_perfil(topo);
    if linhas.len() > LIMITE_LINHAS_EIXO {
        return Err(LIMITE);
    }
    Ok(())
}

/// A peça de borda de cima existe no vão `k`: há montante na borda e o usuário não removeu o segmento.
fn borda_ativa(g: &Geom, removidos_v: &BTreeSet<(usize, usize)>, k: usize) -> bool {
    let nv = g.nv();
    g.mont_v[nv].is_some() && !removidos_v.contains(&(nv, k))
}

fn retirar(g: &mut Geom, indice: usize) {
    g.segmentos[indice].removido = true;
    g.segmentos[indice].montante = ID_AUSENTE;
}

fn topo_do_montante(g: &Geom, topo: &[[f64; 2]], i: usize) -> TopoMontante {
    let meia = g.largura_u(i) / 2.0;
    // As faces não saem da cortina, mesmo num montante de linha a menos de meia largura da ponta.
    let (esq, dir) = ((g.cu[i] - meia).max(0.0), (g.cu[i] + meia).min(g.l));
    let (antes, depois) = (top_at(topo, g.us[i], -1), top_at(topo, g.us[i], 1));
    // Num degrau na linha de um montante interno ele vai plano até o lado mais alto; senão segue o topo na largura dele.
    let teto: Vec<[f64; 2]> = if i > 0 && i < g.nu() && (antes - depois).abs() > EPS_CONTAGEM {
        let alto = antes.max(depois).min(g.h);
        vec![[esq, alto], [dir, alto]]
    } else {
        trecho(topo, esq, dir).iter().map(|q| [q[0], q[1].min(g.h)]).collect()
    };
    let (z_min, z_max) = teto.iter().fold((f64::INFINITY, 0.0_f64), |(a, b), q| (a.min(q[1]), b.max(q[1])));
    TopoMontante { teto, z_min, z_max }
}

/// Retira os segmentos que o topo não deixa existir: travessas internas sem folga sob a peça de borda, a borda plana de cima (a peça inclinada a
/// substitui) e os trechos de montante que começam no topo ou acima dele. Devolve a última travessa mantida de cada vão (0 se nenhuma) e o topo de cada
/// montante.
pub fn ajustar_sob_topo(g: &mut Geom, topo: &[[f64; 2]], removidos_v: &BTreeSet<(usize, usize)>) -> (Vec<usize>, Vec<TopoMontante>) {
    let (nu, nv) = (g.nu(), g.nv());
    let base_v = (nu + 1) * nv;
    let mut j_last = vec![0; nu];
    for (k, ultima) in j_last.iter_mut().enumerate() {
        let baixo = trecho(topo, g.us[k], g.us[k + 1]).iter().map(|q| q[1]).fold(f64::INFINITY, f64::min);
        let borda = if borda_ativa(g, removidos_v, k) { g.largura_v(nv) } else { 0.0 };
        // Comparação sem tolerância: no empate decimal vale a conta em ponto flutuante.
        let limite = baixo - borda - FOLGA_TRAVESSA;
        for j in 1..nv {
            if g.cv[j] + g.largura_v(j) / 2.0 <= limite {
                *ultima = j;
            } else {
                retirar(g, base_v + j * nu + k);
            }
        }
        retirar(g, base_v + nv * nu + k);
    }
    let montantes: Vec<TopoMontante> = (0..=nu).map(|i| topo_do_montante(g, topo, i)).collect();
    for (i, m) in montantes.iter().enumerate() {
        for k in 0..nv {
            if g.vs[k] >= m.z_max - TOL_POS {
                retirar(g, i * nv + k);
            }
        }
    }
    (j_last, montantes)
}

/// Até onde vai a peça de borda no lado do montante `i`: a face dele (`face`), se algum trecho ativo dele cruza a faixa que a peça ocupa na linha (encostar por baixo conta) (vista do
/// lado do vão); senão a linha.
fn ponta_da_borda(g: &Geom, topo: &[[f64; 2]], i: usize, face: f64, lado: i32, largura: f64) -> f64 {
    let cima = top_at(topo, g.us[i], lado).min(g.h);
    let existe = (0..g.nv()).any(|k| g.vs[k] < cima - TOL_POS && g.vs[k + 1] >= cima - largura - TOL_POS && g.seg_com_montante(EIXO_U, i, k));
    if existe {
        face
    } else {
        g.us[i]
    }
}

/// O topo entre `a` e `b`, com um ponto também onde ele cruza cada uma das `cotas`; limitado à altura da cortina.
fn amostras(g: &Geom, topo: &[[f64; 2]], a: f64, b: f64, cotas: &[f64]) -> Vec<[f64; 2]> {
    let t: Vec<[f64; 2]> = trecho(topo, a, b).iter().map(|q| [q[0], q[1].min(g.h)]).collect();
    let mut out: Vec<[f64; 2]> = t.iter().take(1).copied().collect();
    for w in t.windows(2) {
        let (p, q) = (w[0], w[1]);
        let mut f: Vec<f64> = cotas.iter().filter(|&&c| (p[1] - c) * (q[1] - c) < 0.0).map(|&c| (c - p[1]) / (q[1] - p[1])).collect();
        f.sort_by(f64::total_cmp);
        out.extend(f.iter().map(|f| [p[0] + f * (q[0] - p[0]), p[1] + f * (q[1] - p[1])]));
        out.push(q);
    }
    out
}

/// O contorno que as peças horizontais de baixo respeitam: o topo, levantado até o lado mais alto na largura do montante de um degrau, que vai plano.
pub fn contorno_com_degraus(g: &Geom, topo: &[[f64; 2]]) -> Vec<[f64; 2]> {
    let mut t = topo.to_vec();
    for i in 1..g.nu() {
        let (antes, depois) = (top_at(&t, g.us[i], -1), top_at(&t, g.us[i], 1));
        if (antes - depois).abs() <= EPS_CONTAGEM || !(0..g.nv()).any(|k| g.seg_com_montante(EIXO_U, i, k)) {
            continue;
        }
        let meia = g.largura_u(i) / 2.0;
        let (esq, dir, alto) = (g.cu[i] - meia, g.cu[i] + meia, antes.max(depois));
        let (ze, zd) = (top_at(&t, esq, -1), top_at(&t, dir, 1));
        let depois_dele: Vec<[f64; 2]> = t.iter().copied().filter(|q| q[0] > dir + TOL_POS).collect();
        t.retain(|q| q[0] < esq - TOL_POS);
        t.extend([[esq, ze], [esq, alto], [dir, alto], [dir, zd]]);
        t.extend(depois_dele);
    }
    t
}

/// A menor e a maior cota livre entre `a` e `b` sob o topo, já descontado `off_top` e limitada à altura `h`.
pub fn faixa_de_topo(topo: &[[f64; 2]], a: f64, b: f64, off_top: f64, h: f64) -> (f64, f64) {
    trecho(topo, a, b).iter().map(|q| (q[1] - off_top).min(h)).fold((f64::INFINITY, f64::NEG_INFINITY), |(x, y), z| (x.min(z), y.max(z)))
}

/// Os trechos seguidos de `pts` acima de `cota`, cada um com o vizinho de cada ponta.
fn corridas(pts: &[[f64; 2]], cota: f64) -> Vec<&[[f64; 2]]> {
    let acima = |q: &[f64; 2]| q[1] > cota + TOL_POS;
    let mut out = Vec::new();
    let mut i = 0;
    while i < pts.len() {
        if !acima(&pts[i]) {
            i += 1;
            continue;
        }
        let fim = i + pts[i..].iter().take_while(|q| acima(q)).count();
        out.push(&pts[i.saturating_sub(1)..(fim + 1).min(pts.len())]);
        i = fim + 1;
    }
    out
}

/// Sob o topo saem segmentos, e o nó onde a peça contínua para fica com metade sem cobertura (a que cruza termina na face dela). A contínua passa então
/// até a outra face: a travessa, na prioridade horizontal; o montante, na vertical.
pub fn fechar_nos(g: &mut Geom, topo: &[[f64; 2]], horizontal_continua: bool) {
    let (nu, nv) = (g.nu(), g.nv());
    for x in 0..g.pecas.len() {
        let p = g.pecas[x];
        let (linha, k) = (p.linha as usize, p.k as usize);
        let (mut de, mut ate) = (p.de, p.ate);
        if horizontal_continua && p.eixo == EIXO_V {
            if k > 0 && !g.seg_com_montante(EIXO_V, linha, k - 1) && g.face_u(k, linha) > 0.0 {
                de = g.cu[k] - g.largura_u(k) / 2.0;
            }
            if k + 1 < nu && !g.seg_com_montante(EIXO_V, linha, k + 1) && g.face_u(k + 1, linha) > 0.0 {
                ate = g.cu[k + 1] + g.largura_u(k + 1) / 2.0;
            }
        } else if !horizontal_continua && p.eixo == EIXO_U {
            let (esq, dir) = (g.cu[linha] - p.m.largura / 2.0, g.cu[linha] + p.m.largura / 2.0);
            let teto = trecho(topo, esq.max(0.0), dir.min(g.l)).iter().map(|q| q[1]).fold(g.h, f64::min);
            if k > 0 && !g.seg_com_montante(EIXO_U, linha, k - 1) && g.face_v(k, linha) > 0.0 {
                de = de.min(g.cv[k] - g.largura_v(k) / 2.0);
            }
            if k + 1 < nv && !g.seg_com_montante(EIXO_U, linha, k + 1) && g.face_v(k + 1, linha) > 0.0 {
                ate = ate.max((g.cv[k + 1] + g.largura_v(k + 1) / 2.0).min(teto));
            }
        }
        (g.pecas[x].de, g.pecas[x].ate) = (de, ate);
    }
}

/// Nenhuma peça horizontal (a borda de baixo, sobretudo) passa do topo: onde ele desce abaixo da face de cima dela, o prisma vira um polígono recortado.
pub fn recortar_horizontais(g: &mut Geom, topo: &[[f64; 2]]) {
    let mut ficam = Vec::with_capacity(g.pecas.len());
    for p in std::mem::take(&mut g.pecas) {
        let face = p.pos + p.m.largura / 2.0;
        if p.eixo != EIXO_V {
            ficam.push(p);
            continue;
        }
        let pts = amostras(g, topo, p.de, p.ate, &[face]);
        if pts.iter().all(|q| q[1] >= face - TOL_POS) {
            ficam.push(p);
            continue;
        }
        let base = p.pos - p.m.largura / 2.0;
        let pts: Vec<[f64; 2]> = amostras(g, topo, p.de, p.ate, &[face, base]).iter().map(|q| [q[0], q[1].min(face).max(base)]).collect();
        // Cada trecho seguido com o topo acima da face de baixo é uma peça.
        for corrida in corridas(&pts, base) {
            let mut poligono = vec![[corrida[0][0], base], [corrida[corrida.len() - 1][0], base]];
            poligono.extend(corrida.iter().rev().copied());
            let poligono = limpar_sz(poligono);
            if poligono.len() >= 3 {
                let comprimento = corrida[corrida.len() - 1][0] - corrida[0][0];
                g.pecas_pol.push(PecaMontPoligonal { eixo: EIXO_V, linha: p.linha, k: p.k, papel: p.papel, m: p.m, poligono, comprimento });
            }
        }
    }
    g.pecas = ficam;
}

/// Em cada vão com borda de cima, a peça que acompanha o topo, com a largura do montante medida na vertical para baixo: prisma comum no trecho plano,
/// polígono no inclinado (o comprimento é o real). Ela não desce da face de cima da peça de base (sem base, da própria base da cortina) e não existe
/// onde o topo passa abaixo dessa face.
pub fn pecas_de_borda(g: &mut Geom, topo: &[[f64; 2]], removidos_v: &BTreeSet<(usize, usize)>, continuo: bool) {
    let nv = g.nv();
    let Some(m) = g.mont_v[nv] else { return };
    for k in 0..g.nu() {
        if !borda_ativa(g, removidos_v, k) {
            continue;
        }
        let a = ponta_da_borda(g, topo, k, g.cu[k] + g.largura_u(k) / 2.0, 1, m.largura);
        let b = ponta_da_borda(g, topo, k + 1, g.cu[k + 1] - g.largura_u(k + 1) / 2.0, -1, m.largura);
        if b - a <= TOL_POS {
            continue;
        }
        let piso = if g.seg_com_montante(EIXO_V, 0, k) { g.cv[0] + g.largura_v(0) / 2.0 } else { 0.0 };
        let (za, zb) = (top_at(topo, a, 1).min(g.h), top_at(topo, b, -1).min(g.h));
        let (linha, k, papel) = (nv as u32, k as u32, g.papel_v[nv]);
        if (za - zb).abs() < TOL_POS && za - m.largura >= piso - EPS_CONTAGEM {
            g.pecas.push(PecaMont { eixo: EIXO_V, linha, k, papel, m, pos: za - m.largura / 2.0, de: a, ate: b, continuo });
            continue;
        }
        let pts = amostras(g, topo, a, b, &[piso, piso + m.largura]);
        // Cada trecho seguido com o topo acima do piso é uma peça (nas pontas dele a espessura é nula).
        for corrida in corridas(&pts, piso) {
            let mut poligono: Vec<[f64; 2]> = corrida.iter().map(|q| [q[0], (q[1] - m.largura).max(piso.min(q[1]))]).collect();
            poligono.extend(corrida.iter().rev().copied());
            let poligono = limpar_sz(poligono);
            let (p, q) = (corrida[0], corrida[corrida.len() - 1]);
            if poligono.len() >= 3 {
                g.pecas_pol.push(PecaMontPoligonal { eixo: EIXO_V, linha, k, papel, m, poligono, comprimento: (q[0] - p[0]).hypot(q[1] - p[1]) });
            }
        }
    }
}

/// O retângulo com encaixe de um painel sob o topo: faixa `[ua, ub]`, cota de baixo, topo e o que se desconta dele.
pub struct BrutoSobTopo<'a> {
    pub ua: f64,
    pub ub: f64,
    pub za: f64,
    pub teto: &'a [[f64; 2]],
    pub off_top: f64,
}

/// Junta a cada parte visível o contorno bruto dela. Com mais de uma parte, a faixa bruta se divide no meio do vão entre elas. Painel vazio, ou sem
/// bruto, repete o visível.
pub fn paineis_sob_topo(partes: Vec<Vec<[f64; 2]>>, bruto: &BrutoSobTopo, vazio: bool) -> Vec<(Vec<[f64; 2]>, Vec<[f64; 2]>)> {
    let faixas: Vec<(f64, f64)> = partes.iter().map(|p| p.iter().fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), q| (a.min(q[0]), b.max(q[0])))).collect();
    let n = partes.len();
    partes
        .into_iter()
        .enumerate()
        .map(|(k, visivel)| {
            if vazio {
                return (visivel.clone(), visivel);
            }
            let ua = if k == 0 { bruto.ua } else { (faixas[k - 1].1 + faixas[k].0) / 2.0 };
            let ub = if k + 1 == n { bruto.ub } else { (faixas[k].1 + faixas[k + 1].0) / 2.0 };
            let largo = clip_region_under_profile(ua, ub, bruto.za, bruto.teto, bruto.off_top).into_iter().find(|p| p.iter().any(|q| q[0] < faixas[k].1) && p.iter().any(|q| q[0] > faixas[k].0));
            let largo = largo.unwrap_or_else(|| visivel.clone());
            (visivel, largo)
        })
        .collect()
}
