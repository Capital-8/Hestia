//! Como a grade e as peças se ajustam ao topo variável da parede cortina (ver `cortina_perfil`): as quebras do topo viram linhas da grade U, as travessas
//! e os montantes param sob o topo e uma peça de borda o acompanha em cada vão.

use std::collections::BTreeSet;

use crate::cortina_pecas::{Geom, PecaMont, PecaMontPoligonal};
use crate::cortina_perfil::{limpar_sz, simplificar_perfil, top_at, trecho};
use crate::cortina_remap::{Escolha, Ident, LinhaFinal};
use crate::cortina_tipos::*;
use crate::esquema::{ID_AUSENTE, LIMITE};

/// Uma quebra vai para uma linha da grade que esteja a até este múltiplo da largura do montante interno vertical.
const ALCANCE_ENCAIXE: f64 = 1.5;

/// Folga mínima entre a face de cima de uma travessa interna e a face de baixo da peça de borda (m).
const FOLGA_TRAVESSA: f64 = 0.05;

/// O topo de um montante vertical: as faces laterais, a quebra na linha dele (se houver) e as alturas em cada uma.
#[derive(Clone, Copy, Debug)]
pub struct TopoMontante {
    pub esq: f64,
    pub dir: f64,
    pub quebra: Option<f64>,
    pub z_esq: f64,
    pub z_dir: f64,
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
    let (linha, esq, dir) = (g.us[i], (g.cu[i] - meia).max(0.0), (g.cu[i] + meia).min(g.l));
    let interno = i > 0 && i < g.nu();
    let (antes, depois) = (top_at(topo, linha, -1), top_at(topo, linha, 1));
    let degrau = interno && (antes - depois).abs() > EPS_CONTAGEM;
    // Num degrau na linha dele o montante vai plano até o lado mais alto; senão segue o topo medido nas duas faces.
    let (z_esq, z_dir) = if degrau { (antes.max(depois), antes.max(depois)) } else { (top_at(topo, esq, 1), top_at(topo, dir, -1)) };
    let quebra = (interno && !degrau && topo.iter().any(|q| (q[0] - linha).abs() < EPS_CONTAGEM)).then(|| depois.min(g.h));
    let (z_esq, z_dir) = (z_esq.min(g.h), z_dir.min(g.h));
    TopoMontante { esq, dir, quebra, z_esq, z_dir, z_max: z_esq.max(z_dir).max(quebra.unwrap_or(0.0)) }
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

/// Em cada vão com borda de cima, a peça que acompanha o topo, com a largura do montante medida na vertical para baixo: prisma comum no trecho plano,
/// polígono no inclinado (o comprimento é o real). Depende de as quebras já estarem em linhas da grade, então cada vão tem um trecho só.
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
        let (za, zb) = (top_at(topo, a, 1).min(g.h), top_at(topo, b, -1).min(g.h));
        let (linha, k, papel) = (nv as u32, k as u32, g.papel_v[nv]);
        if (za - zb).abs() < TOL_POS && za - m.largura >= -EPS_CONTAGEM {
            g.pecas.push(PecaMont { eixo: EIXO_V, linha, k, papel, m, pos: za - m.largura / 2.0, de: a, ate: b, continuo });
        } else {
            let poligono = limpar_sz(vec![[a, (za - m.largura).max(0.0)], [b, (zb - m.largura).max(0.0)], [b, zb], [a, za]]);
            g.pecas_pol.push(PecaMontPoligonal { eixo: EIXO_V, linha, k, papel, m, poligono, comprimento: (b - a).hypot(zb - za) });
        }
    }
}
