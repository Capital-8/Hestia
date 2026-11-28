//! Parser IESNA LM-63 (1986/1991/1995/2002) — perfil fotométrico em CPU.
//!
//! Fonte: `SPEC-ILUMINACAO-ARTIFICIAL §3.1` (vocabulário e validações do LM-63) e `§8.7`
//! (normalização pelo pico e textura azimute × polar). O campo `ies` de `SceneLight` é
//! reservado (`CONTRATO-CENA §3.6`); este módulo **não** toca a cena, a GPU nem o disco: só lê
//! os bytes do arquivo e entrega o perfil normalizado para o chamador virar `R16Float` depois.
//!
//! Convenções fixadas aqui:
//! - ângulos em **graus**; `theta` vertical 0 = eixo de emissão (nadir do LM-63) e 180 = zênite;
//!   `phi` azimutal = plano C do LM-63 (0 = C0), no sentido crescente do arquivo;
//! - [`IesProfile::candelas`] é a grade `[horizontal][vertical]` normalizada pelo pico (0…1),
//!   como o shader espera (`SPEC-ILUMINACAO-ARTIFICIAL §8.7`); a fotometria absoluta do pico
//!   fica em [`IesProfile::max_candela_cd`];
//! - nenhum `HashMap`, nenhuma aleatoriedade e nenhuma dependência nova: o parse é determinístico
//!   para os mesmos bytes.

use std::fmt;

/// Tamanho máximo aceito de um arquivo `.ies` (muito acima do maior perfil real, que tem poucos
/// KB; serve para recusar entrada hostil antes de tokenizar).
pub const TAMANHO_MAXIMO_BYTES: usize = 4 * 1024 * 1024;

/// Máximo de ângulos por eixo (vertical ou horizontal). Perfis de 1° cobrem 181 × 361.
pub const MAX_ANGULOS: usize = 1_024;

/// Máximo de valores de candela (`vertical × horizontal`).
pub const MAX_CANDELAS: usize = 1_048_576;

/// Máximo de pixels aceitos em [`IesProfile::reamostrar`] (4096²), evitando alocação sem teto.
pub const MAX_PIXELS_REAMOSTRA: u64 = 16_777_216;

/// Tolerância, em graus, para reconhecer as simetrias do LM-63 (`90`/`180` escritos como `90.0`).
const TOLERANCIA_SIMETRIA_GRAUS: f32 = 1.0e-3;

/// Maior candela aceita na tabela (fotometria de captura solar fica muito abaixo; o teto é um
/// guarda-corpo contra lixo numérico).
const MAX_CANDELA_TABELA: f64 = 1.0e9;

/// Tipo fotométrico do LM-63: `1` = Type C (o usual), `2` = Type B, `3` = Type A.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IesPhotometricType {
    TypeC,
    TypeB,
    TypeA,
}

/// Unidade das dimensões físicas do luminária no LM-63: `1` = pés, `2` = metros.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IesUnits {
    Feet,
    Meters,
}

impl IesUnits {
    /// Fator de conversão da unidade do arquivo para metros.
    #[must_use]
    pub const fn metros_por_unidade(self) -> f32 {
        match self {
            Self::Feet => 0.304_8,
            Self::Meters => 1.0,
        }
    }
}

/// Simetria azimutal declarada pelo número de ângulos horizontais (`LM-63`):
/// - 1 ângulo em `0` ⇒ [`IesSymmetry::Axial`] (perfil de revolução, 0–360°);
/// - 2 ângulos `[0, 90]` ⇒ [`IesSymmetry::Quadrant`] (espelha em 0–90°);
/// - 2 ângulos `[0, 180]` ⇒ [`IesSymmetry::Bilateral`] (espelha em 0–180°);
/// - qualquer outra tabela ⇒ [`IesSymmetry::None`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IesSymmetry {
    None,
    Quadrant,
    Bilateral,
    Axial,
}

/// Perfil fotométrico já validado. Construído só por [`parse`].
#[derive(Debug, Clone, PartialEq)]
pub struct IesProfile {
    /// Ângulos verticais em graus, estritamente crescentes, em `0…=180`.
    pub vertical_angles: Vec<f32>,
    /// Ângulos horizontais (planos C) em graus, estritamente crescentes, em `0…=360`.
    pub horizontal_angles: Vec<f32>,
    /// Candelas normalizadas pelo pico, em ordem `[horizontal][vertical]` (`h * nv + v`).
    pub candelas: Vec<f32>,
    /// Pico absoluto em candelas: `pico_da_tabela × candela_multiplier × ballast × ballast_lamp`.
    pub max_candela_cd: f32,
    pub symmetry: IesSymmetry,
    pub photometric_type: IesPhotometricType,
    pub units: IesUnits,
    /// Dimensões da luminária já convertidas para metros.
    pub width_m: f32,
    pub length_m: f32,
    pub height_m: f32,
    pub lamp_count: u32,
    pub lumens_per_lamp: f32,
    pub input_watts: f32,
    pub ballast_factor: f32,
    pub ballast_lamp_factor: f32,
    pub candela_multiplier: f32,
}

impl IesProfile {
    /// Número de ângulos verticais (linhas da tabela).
    #[must_use]
    pub fn n_vertical(&self) -> usize {
        self.vertical_angles.len()
    }

    /// Número de ângulos horizontais (colunas da tabela).
    #[must_use]
    pub fn n_horizontal(&self) -> usize {
        self.horizontal_angles.len()
    }

    /// Intensidade normalizada em `(theta_vertical, phi_horizontal)`, em graus.
    ///
    /// `theta` é medido a partir do eixo de emissão (`0` = nadir do LM-63). A interpolação é
    /// **bilinear** nos dois eixos; fora da tabela vertical o valor é o da borda; no azimute a
    /// tabela é tratada como periódica e as simetrias dobram o ângulo antes de interpolar.
    /// Entrada não finita devolve `0.0` (nunca propaga `NaN`).
    #[must_use]
    pub fn intensidade(&self, theta_vertical: f32, phi_horizontal: f32) -> f32 {
        if !theta_vertical.is_finite() || !phi_horizontal.is_finite() {
            return 0.0;
        }
        let theta = theta_vertical.clamp(0.0, 180.0);
        if self.symmetry == IesSymmetry::Axial {
            return self.valor_coluna(0, theta);
        }
        self.interpolar_azimute(self.dobrar_azimute(phi_horizontal), theta)
    }

    /// Grade `largura × altura` (linha maior, `altura` linhas) pronta para virar textura.
    ///
    /// Amostra no **centro** de cada pixel: coluna `x` ⇒ `phi = (x + 0,5) · 360 / largura`;
    /// linha `y` ⇒ `theta = (y + 0,5) · 180 / altura`, com `theta = 0` na primeira linha (eixo de
    /// emissão). Largura ou altura zero, ou acima de [`MAX_PIXELS_REAMOSTRA`], devolve vetor vazio.
    #[must_use]
    pub fn reamostrar(&self, largura: u32, altura: u32) -> Vec<f32> {
        if largura == 0 || altura == 0 {
            return Vec::new();
        }
        let total = u64::from(largura) * u64::from(altura);
        if total > MAX_PIXELS_REAMOSTRA {
            return Vec::new();
        }
        let mut grade = Vec::with_capacity(total as usize);
        for y in 0..altura {
            let theta = (y as f32 + 0.5) * 180.0 / altura as f32;
            for x in 0..largura {
                let phi = (x as f32 + 0.5) * 360.0 / largura as f32;
                grade.push(self.intensidade(theta, phi));
            }
        }
        grade
    }

    /// Valor da coluna `col` interpolado em `theta` (borda vertical fora da tabela).
    fn valor_coluna(&self, col: usize, theta: f32) -> f32 {
        let angulos = &self.vertical_angles;
        let n = angulos.len();
        let base = col * n;
        if n == 1 || theta <= angulos[0] {
            return self.candelas[base];
        }
        if theta >= angulos[n - 1] {
            return self.candelas[base + n - 1];
        }
        let i = angulos.partition_point(|angulo| *angulo <= theta) - 1;
        let t = (theta - angulos[i]) / (angulos[i + 1] - angulos[i]);
        self.candelas[base + i] * (1.0 - t) + self.candelas[base + i + 1] * t
    }

    /// Dobra `phi` para o domínio coberto pela tabela conforme a simetria.
    fn dobrar_azimute(&self, phi: f32) -> f32 {
        let p = phi.rem_euclid(360.0);
        match self.symmetry {
            IesSymmetry::Axial => 0.0,
            IesSymmetry::Quadrant => {
                if p <= 90.0 {
                    p
                } else if p <= 180.0 {
                    180.0 - p
                } else if p <= 270.0 {
                    p - 180.0
                } else {
                    360.0 - p
                }
            }
            IesSymmetry::Bilateral => {
                if p <= 180.0 {
                    p
                } else {
                    360.0 - p
                }
            }
            IesSymmetry::None => p,
        }
    }

    /// Interpola colunas no azimute já dobrado; a tabela horizontal é periódica.
    fn interpolar_azimute(&self, p: f32, theta: f32) -> f32 {
        let angulos = &self.horizontal_angles;
        let n = angulos.len();
        if n == 1 {
            return self.valor_coluna(0, theta);
        }
        if p <= angulos[0] {
            if p == angulos[0] {
                return self.valor_coluna(0, theta);
            }
            // p abaixo do primeiro plano: intervalo periódico (último − 360°, primeiro).
            let intervalo = angulos[0] + 360.0 - angulos[n - 1];
            if intervalo <= 0.0 {
                return self.valor_coluna(n - 1, theta);
            }
            let t = (p + 360.0 - angulos[n - 1]) / intervalo;
            return Self::misturar(self.valor_coluna(n - 1, theta), self.valor_coluna(0, theta), t);
        }
        if p >= angulos[n - 1] {
            if p == angulos[n - 1] {
                return self.valor_coluna(n - 1, theta);
            }
            let intervalo = angulos[0] + 360.0 - angulos[n - 1];
            if intervalo <= 0.0 {
                return self.valor_coluna(n - 1, theta);
            }
            let t = (p - angulos[n - 1]) / intervalo;
            return Self::misturar(self.valor_coluna(n - 1, theta), self.valor_coluna(0, theta), t);
        }
        let i = angulos.partition_point(|angulo| *angulo <= p) - 1;
        let t = (p - angulos[i]) / (angulos[i + 1] - angulos[i]);
        Self::misturar(self.valor_coluna(i, theta), self.valor_coluna(i + 1, theta), t)
    }

    fn misturar(a: f32, b: f32, t: f32) -> f32 {
        a * (1.0 - t) + b * t
    }
}

/// Erros do parser. Todos são recusas explícitas: nada é corrigido em silêncio.
#[derive(Debug, Clone, PartialEq)]
pub enum IesError {
    /// Arquivo sem nenhum byte (ou só espaços em branco).
    Vazio,
    /// Acima de [`TAMANHO_MAXIMO_BYTES`].
    ArquivoGrande { bytes: usize, max: usize },
    /// Primeira linha não é `IESNA…` nem `TILT=…`.
    CabecalhoInvalido,
    /// Não há linha `TILT=` (obrigatória no LM-63).
    SemTilt,
    /// Linha de dados não é UTF-8 (o cabeçalho de metadados pode ser, mas os números não).
    LinhaInvalida { linha: usize },
    /// O arquivo termina antes do número de campos exigido.
    Truncado { campo: &'static str },
    /// Token que deveria ser número não converte.
    NumeroInvalido { campo: &'static str, linha: usize },
    /// Número finito, mas fora da faixa física do campo.
    NumeroForaDeFaixa { campo: &'static str, valor: f64, linha: usize },
    /// Ângulos do eixo não estritamente crescentes.
    AngulosNaoCrescentes { eixo: &'static str, linha: usize },
    /// Tabela de candelas toda zero (LM-63: "Candela data is zero.").
    CandelasZero,
    /// Contagem de ângulos/candelas acima do limite do módulo.
    ContagemExcedida { conjunto: &'static str, max: usize },
}

impl fmt::Display for IesError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Vazio => f.write_str("arquivo IES vazio"),
            Self::ArquivoGrande { bytes, max } => write!(f, "arquivo IES com {bytes} bytes excede o limite de {max}"),
            Self::CabecalhoInvalido => f.write_str("cabeçalho IES inválido: esperado IESNA… ou TILT=…"),
            Self::SemTilt => f.write_str("arquivo IES sem a linha TILT= obrigatória"),
            Self::LinhaInvalida { linha } => write!(f, "linha {linha} do IES não é UTF-8 válido"),
            Self::Truncado { campo } => write!(f, "arquivo IES truncado ao ler {campo}"),
            Self::NumeroInvalido { campo, linha } => write!(f, "número inválido em {campo} (linha {linha})"),
            Self::NumeroForaDeFaixa { campo, valor, linha } => write!(f, "valor {valor} fora da faixa de {campo} (linha {linha})"),
            Self::AngulosNaoCrescentes { eixo, linha } => write!(f, "ângulos de {eixo} não são estritamente crescentes (linha {linha})"),
            Self::CandelasZero => f.write_str("tabela de candelas zerada (LM-63: \"Candela data is zero.\")"),
            Self::ContagemExcedida { conjunto, max } => write!(f, "{conjunto} excede o limite de {max}"),
        }
    }
}

impl std::error::Error for IesError {}

/// Lê um LM-63 dos bytes do arquivo (1986, 1991, 1995 ou 2002).
///
/// O cabeçalho de metadados (`IESNA…` e linhas `[CHAVE] valor`) é ignorado; `TILT=NONE` e
/// `TILT=INCLUDE` são aceitos (`TILT=<arquivo>` é tratado como `NONE`, que é o que o LM-63 manda
/// quando os dados de tilt não estão embutidos) e o tilt embutido é aplicado às candelas.
pub fn parse(bytes: &[u8]) -> Result<IesProfile, IesError> {
    let bytes = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF][..]).unwrap_or(bytes);
    if bytes.iter().all(|byte| byte.is_ascii_whitespace()) {
        return Err(IesError::Vazio);
    }
    if bytes.len() > TAMANHO_MAXIMO_BYTES {
        return Err(IesError::ArquivoGrande {
            bytes: bytes.len(),
            max: TAMANHO_MAXIMO_BYTES,
        });
    }

    let linhas: Vec<&[u8]> = bytes
        .split(|byte| *byte == b'\n')
        .map(|linha| linha.strip_suffix(b"\r").unwrap_or(linha))
        .collect();

    let primeira = linhas
        .iter()
        .map(|linha| aparar(linha))
        .find(|linha| !linha.is_empty())
        .ok_or(IesError::Vazio)?;
    let reconhecido = primeira.len() >= 5 && (primeira[..5].eq_ignore_ascii_case(b"IESNA") || primeira[..5].eq_ignore_ascii_case(b"TILT="));
    if !reconhecido {
        return Err(IesError::CabecalhoInvalido);
    }

    let tilt_idx = (0..linhas.len())
        .find(|indice| {
            let linha = aparar(linhas[*indice]);
            linha.len() >= 5 && linha[..5].eq_ignore_ascii_case(b"TILT=")
        })
        .ok_or(IesError::SemTilt)?;
    let valor_tilt = aparar(&aparar(linhas[tilt_idx])[5..]);
    let incluir_tilt = valor_tilt.eq_ignore_ascii_case(b"INCLUDE");

    let dados = &linhas[tilt_idx + 1..];
    let mut textos = Vec::with_capacity(dados.len());
    for (indice, linha) in dados.iter().enumerate() {
        let texto = std::str::from_utf8(linha).map_err(|_| IesError::LinhaInvalida { linha: tilt_idx + indice + 2 })?;
        textos.push(texto);
    }
    let mut cursor = Cursor::novo(textos, tilt_idx + 1);

    let mut tilt: Option<Vec<Vec<(f32, f32)>>> = None;
    let mut tilt_planos = 0u32;
    let mut tilt_linha_planos = 0usize;
    if incluir_tilt {
        let _geometria = cursor.inteiro("TILT.lamp_to_luminaire_geometry", 1, 3)?;
        let (n_pares, _) = cursor.inteiro("TILT.number_of_angles", 1, MAX_ANGULOS as u32)?;
        let (n_planos, linha_planos) = cursor.inteiro("TILT.number_of_multipliers", 1, MAX_ANGULOS as u32)?;
        tilt_planos = n_planos;
        tilt_linha_planos = linha_planos;
        if n_pares as usize * n_planos as usize > MAX_CANDELAS {
            return Err(IesError::ContagemExcedida {
                conjunto: "TILT",
                max: MAX_CANDELAS,
            });
        }
        let mut planos: Vec<Vec<(f32, f32)>> = Vec::with_capacity(n_planos as usize);
        for _ in 0..n_planos {
            let mut pares = Vec::with_capacity(n_pares as usize);
            let mut anterior = f32::NEG_INFINITY;
            for _ in 0..n_pares {
                let (angulo, linha_angulo) = cursor.faixa("TILT.angle", 0.0, 180.0)?;
                let angulo = angulo as f32;
                if angulo <= anterior {
                    return Err(IesError::AngulosNaoCrescentes {
                        eixo: "TILT",
                        linha: linha_angulo,
                    });
                }
                anterior = angulo;
                let (multiplicador, _) = cursor.faixa("TILT.multiplier", 0.0, 10_000.0)?;
                pares.push((angulo, multiplicador as f32));
            }
            planos.push(pares);
        }
        tilt = Some(planos);
    }

    let (lamp_count, _) = cursor.inteiro("number_of_lamps", 1, 10_000)?;
    let (lumens_per_lamp, linha_lumens) = cursor.numero("lumens_per_lamp")?;
    if lumens_per_lamp != -1.0 && !(0.0..=10_000_000.0).contains(&lumens_per_lamp) {
        return Err(IesError::NumeroForaDeFaixa {
            campo: "lumens_per_lamp",
            valor: lumens_per_lamp,
            linha: linha_lumens,
        });
    }
    let (candela_multiplier, linha_mult) = cursor.numero("candela_multiplier")?;
    if !(candela_multiplier > 0.0 && candela_multiplier <= 1_000_000.0) {
        return Err(IesError::NumeroForaDeFaixa {
            campo: "candela_multiplier",
            valor: candela_multiplier,
            linha: linha_mult,
        });
    }
    let (n_vertical, _) = cursor.inteiro("number_of_vertical_angles", 1, MAX_ANGULOS as u32)?;
    let (n_horizontal, _) = cursor.inteiro("number_of_horizontal_angles", 1, MAX_ANGULOS as u32)?;
    if incluir_tilt && tilt_planos != 1 && tilt_planos != n_horizontal {
        return Err(IesError::NumeroForaDeFaixa {
            campo: "TILT.number_of_multipliers",
            valor: f64::from(tilt_planos),
            linha: tilt_linha_planos,
        });
    }
    let total_candelas = n_vertical as usize * n_horizontal as usize;
    if total_candelas > MAX_CANDELAS {
        return Err(IesError::ContagemExcedida {
            conjunto: "candelas",
            max: MAX_CANDELAS,
        });
    }
    let (photometric_type, _) = cursor.inteiro("photometric_type", 1, 3)?;
    let (units, _) = cursor.inteiro("units_type", 1, 2)?;
    let (width, _) = cursor.faixa("width", 0.0, 10_000.0)?;
    let (length, _) = cursor.faixa("length", 0.0, 10_000.0)?;
    let (height, _) = cursor.faixa("height", 0.0, 10_000.0)?;
    let (ballast_factor, _) = cursor.faixa("ballast_factor", 0.0, 1_000.0)?;
    let (ballast_lamp_factor, _) = cursor.faixa("ballast_lamp_factor", 0.0, 1_000.0)?;
    let (input_watts, _) = cursor.faixa("input_watts", 0.0, 10_000_000.0)?;

    let vertical_angles = ler_angulos(&mut cursor, n_vertical as usize, "vertical_angles", 180.0)?;
    let horizontal_angles = ler_angulos(&mut cursor, n_horizontal as usize, "horizontal_angles", 360.0)?;

    let mut candelas = Vec::with_capacity(total_candelas);
    for _ in 0..total_candelas {
        let (valor, linha) = cursor.numero("candela_values")?;
        if !(0.0..=MAX_CANDELA_TABELA).contains(&valor) {
            return Err(IesError::NumeroForaDeFaixa {
                campo: "candela_values",
                valor,
                linha,
            });
        }
        candelas.push(valor as f32);
    }

    if let Some(planos) = &tilt {
        for h in 0..n_horizontal as usize {
            let plano = &planos[if planos.len() == 1 { 0 } else { h }];
            for (v, theta) in vertical_angles.iter().enumerate() {
                candelas[h * n_vertical as usize + v] *= fator_tilt(plano, *theta);
            }
        }
    }

    let mut pico = 0.0f32;
    for &valor in &candelas {
        pico = pico.max(valor);
    }
    if pico <= 0.0 || !pico.is_finite() {
        return Err(IesError::CandelasZero);
    }
    for valor in &mut candelas {
        *valor /= pico;
    }

    let units = if units == 1 { IesUnits::Feet } else { IesUnits::Meters };
    let fator_metros = units.metros_por_unidade();
    let photometric_type = match photometric_type {
        1 => IesPhotometricType::TypeC,
        2 => IesPhotometricType::TypeB,
        _ => IesPhotometricType::TypeA,
    };

    Ok(IesProfile {
        symmetry: simetria_de(&horizontal_angles),
        vertical_angles,
        horizontal_angles,
        candelas,
        max_candela_cd: pico * candela_multiplier as f32 * ballast_factor as f32 * ballast_lamp_factor as f32,
        photometric_type,
        units,
        width_m: width as f32 * fator_metros,
        length_m: length as f32 * fator_metros,
        height_m: height as f32 * fator_metros,
        lamp_count,
        lumens_per_lamp: lumens_per_lamp as f32,
        input_watts: input_watts as f32,
        ballast_factor: ballast_factor as f32,
        ballast_lamp_factor: ballast_lamp_factor as f32,
        candela_multiplier: candela_multiplier as f32,
    })
}

/// Conveniência para chamadores que já têm o arquivo como texto.
pub fn parse_str(texto: &str) -> Result<IesProfile, IesError> {
    parse(texto.as_bytes())
}

/// Classifica a simetria pela tabela horizontal (regras do LM-63 descritas em [`IesSymmetry`]).
fn simetria_de(horizontal: &[f32]) -> IesSymmetry {
    match horizontal {
        [_] => IesSymmetry::Axial,
        [primeiro, segundo] if *primeiro == 0.0 && (*segundo - 90.0).abs() <= TOLERANCIA_SIMETRIA_GRAUS => IesSymmetry::Quadrant,
        [primeiro, segundo] if *primeiro == 0.0 && (*segundo - 180.0).abs() <= TOLERANCIA_SIMETRIA_GRAUS => IesSymmetry::Bilateral,
        _ => IesSymmetry::None,
    }
}

/// Lê `quantidade` ângulos crescentes em `0…=limite`.
fn ler_angulos(cursor: &mut Cursor<'_>, quantidade: usize, eixo: &'static str, limite: f64) -> Result<Vec<f32>, IesError> {
    let mut angulos = Vec::with_capacity(quantidade);
    let mut anterior = f32::NEG_INFINITY;
    for _ in 0..quantidade {
        let (valor, linha) = cursor.faixa(eixo, 0.0, limite)?;
        let valor = valor as f32;
        if valor <= anterior {
            return Err(IesError::AngulosNaoCrescentes { eixo, linha });
        }
        angulos.push(valor);
        anterior = valor;
    }
    Ok(angulos)
}

/// Multiplicador de tilt em `theta`, interpolado linearmente e limitado às bordas.
fn fator_tilt(pares: &[(f32, f32)], theta: f32) -> f32 {
    if pares.is_empty() {
        return 1.0;
    }
    let ultimo = pares.len() - 1;
    if theta <= pares[0].0 {
        return pares[0].1;
    }
    if theta >= pares[ultimo].0 {
        return pares[ultimo].1;
    }
    let i = pares.partition_point(|(angulo, _)| *angulo <= theta) - 1;
    let (angulo0, multiplicador0) = pares[i];
    let (angulo1, multiplicador1) = pares[i + 1];
    multiplicador0 + (multiplicador1 - multiplicador0) * (theta - angulo0) / (angulo1 - angulo0)
}

/// Apara espaços ASCII nas duas pontas (linhas do cabeçalho podem vir com `\r`/tabs).
fn aparar(bytes: &[u8]) -> &[u8] {
    let mut inicio = 0;
    let mut fim = bytes.len();
    while inicio < fim && bytes[inicio].is_ascii_whitespace() {
        inicio += 1;
    }
    while fim > inicio && bytes[fim - 1].is_ascii_whitespace() {
        fim -= 1;
    }
    &bytes[inicio..fim]
}

/// Cursor de tokens que atravessa linhas (o LM-63 permite quebrar listas em qualquer ponto).
struct Cursor<'a> {
    linhas: Vec<&'a str>,
    proxima: usize,
    atual: Option<std::str::SplitAsciiWhitespace<'a>>,
    linha_atual: usize,
    base_linha: usize,
}

impl<'a> Cursor<'a> {
    fn novo(linhas: Vec<&'a str>, base_linha: usize) -> Self {
        Self {
            linhas,
            proxima: 0,
            atual: None,
            linha_atual: base_linha + 1,
            base_linha,
        }
    }

    /// Próximo token e a linha (1-based) de onde veio; erro se os dados acabarem.
    fn proximo(&mut self, campo: &'static str) -> Result<(&'a str, usize), IesError> {
        loop {
            if let Some(iterador) = self.atual.as_mut() {
                if let Some(token) = iterador.next() {
                    return Ok((token, self.linha_atual));
                }
            }
            if self.proxima >= self.linhas.len() {
                return Err(IesError::Truncado { campo });
            }
            let texto = self.linhas[self.proxima];
            self.proxima += 1;
            self.linha_atual = self.base_linha + self.proxima;
            self.atual = Some(texto.split_ascii_whitespace());
        }
    }

    /// Número finito (o sinal é validado pelo chamador quando importa).
    fn numero(&mut self, campo: &'static str) -> Result<(f64, usize), IesError> {
        let (token, linha) = self.proximo(campo)?;
        let valor = token.parse::<f64>().map_err(|_| IesError::NumeroInvalido { campo, linha })?;
        if !valor.is_finite() {
            return Err(IesError::NumeroForaDeFaixa { campo, valor, linha });
        }
        Ok((valor, linha))
    }

    /// Número dentro de `[min, max]`.
    fn faixa(&mut self, campo: &'static str, min: f64, max: f64) -> Result<(f64, usize), IesError> {
        let (valor, linha) = self.numero(campo)?;
        if !(min..=max).contains(&valor) {
            return Err(IesError::NumeroForaDeFaixa { campo, valor, linha });
        }
        Ok((valor, linha))
    }

    /// Inteiro sem parte fracionária dentro de `[min, max]`.
    fn inteiro(&mut self, campo: &'static str, min: u32, max: u32) -> Result<(u32, usize), IesError> {
        let (valor, linha) = self.faixa(campo, f64::from(min), f64::from(max))?;
        if valor.fract() != 0.0 {
            return Err(IesError::NumeroForaDeFaixa { campo, valor, linha });
        }
        Ok((valor as u32, linha))
    }
}

/// Gera um perfil fotométrico normalizado embutido para [`crate::scene::IesPreset`].
#[must_use]
pub fn preset_profile(preset: crate::scene::IesPreset) -> IesProfile {
    use crate::scene::IesPreset;
    let (vertical_angles, horizontal_angles, candelas, symmetry) = match preset {
        IesPreset::DownlightOpen => (
            vec![0.0, 5.0, 10.0, 20.0, 30.0, 40.0, 50.0, 60.0, 70.0, 80.0, 85.0, 90.0, 105.0, 180.0],
            vec![0.0],
            vec![1.0, 0.99, 0.97, 0.91, 0.80, 0.64, 0.45, 0.25, 0.11, 0.03, 0.008, 0.0, 0.0, 0.0],
            IesSymmetry::Axial,
        ),
        IesPreset::SpotNarrow => (
            vec![0.0, 3.0, 6.0, 10.0, 15.0, 20.0, 25.0, 32.0, 40.0, 55.0, 90.0, 180.0],
            vec![0.0],
            vec![1.0, 0.96, 0.85, 0.62, 0.34, 0.14, 0.04, 0.008, 0.0, 0.0, 0.0, 0.0],
            IesSymmetry::Axial,
        ),
        IesPreset::WallWasher => (
            vec![0.0, 10.0, 20.0, 30.0, 40.0, 50.0, 60.0, 75.0, 90.0, 110.0, 180.0],
            vec![0.0, 45.0, 90.0, 135.0, 180.0],
            vec![
                0.55, 0.78, 0.96, 1.00, 0.92, 0.74, 0.50, 0.18, 0.02, 0.0, 0.0, // C0 (parede)
                0.55, 0.70, 0.82, 0.84, 0.76, 0.60, 0.39, 0.14, 0.015, 0.0, 0.0, // C45
                0.55, 0.56, 0.54, 0.48, 0.39, 0.28, 0.17, 0.06, 0.005, 0.0, 0.0, // C90
                0.55, 0.44, 0.34, 0.25, 0.17, 0.11, 0.06, 0.02, 0.0, 0.0, 0.0, // C135
                0.55, 0.40, 0.28, 0.20, 0.13, 0.08, 0.04, 0.01, 0.0, 0.0, 0.0, // C180
            ],
            IesSymmetry::Bilateral,
        ),
        IesPreset::Diffuse => (
            vec![0.0, 15.0, 30.0, 45.0, 60.0, 75.0, 90.0, 110.0, 135.0, 180.0],
            vec![0.0],
            vec![1.0, 0.98, 0.93, 0.85, 0.73, 0.57, 0.35, 0.15, 0.04, 0.0],
            IesSymmetry::Axial,
        ),
    };
    IesProfile {
        vertical_angles,
        horizontal_angles,
        candelas,
        max_candela_cd: 1.0,
        symmetry,
        photometric_type: IesPhotometricType::TypeC,
        units: IesUnits::Meters,
        width_m: 0.0,
        length_m: 0.0,
        height_m: 0.0,
        lamp_count: 1,
        lumens_per_lamp: -1.0,
        input_watts: 0.0,
        ballast_factor: 1.0,
        ballast_lamp_factor: 1.0,
        candela_multiplier: 1.0,
    }
}

impl crate::scene::IesPreset {
    /// Devolve o perfil fotométrico embutido deste preset.
    #[must_use]
    pub fn profile(self) -> IesProfile {
        preset_profile(self)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::hash::blake3_hex;

    const FEIXE_ESTREITO: &str = "\
IESNA:LM-63-2002
[TEST] feixe estreito de teste W11c
TILT=NONE
1 1000 1 5 1 1 2 0.1 0.1 0.0
1.0 1.0 1.0
0 10 20 90 180
0
1000 500 0 0 0
";

    // Batwing: dois lóbulos em 60° e 120°, vale no nadir e em 90°. Simetria em 0–90°.
    const BATWING: &str = "\
IESNA91
[TEST] batwing de teste W11c
TILT=NONE
1 2000 1 7 2 1 2 0.2 0.2 0.0
1.0 1.0 1.0
0 30 60 90 120 150 180
0 90
100 400 900 300 900 400 100
50 200 450 150 450 200 50
";

    // Sem simetria: quatro planos C com picos diferentes, dados quebrados em várias linhas.
    const SEM_SIMETRIA: &str = "\
IESNA:LM-63-1995
[TEST] sem simetria de teste W11c
[MANUFAC] Hestia
TILT=NONE
1 -1 1 3 4 1 2 0.3 0.4 0.5
0.95 1.0 12.0
0 90
180
0 90 180 270
10 20 30
40 50
60
70 80 90
100 110 120
";

    const TILT_MEIO: &str = "\
IESNA:LM-63-2002
[TEST] tilt constante de teste W11c
TILT=INCLUDE
1 2 1
0 0.5
180 0.5
1 1000 1 5 1 1 2 0.1 0.1 0.0
1.0 1.0 1.0
0 10 20 90 180
0
1000 500 0 0 0
";

    fn perfil(texto: &str) -> IesProfile {
        parse_str(texto).expect("fixture IES válida")
    }

    fn aproximado(a: f32, b: f32) -> bool {
        (a - b).abs() <= 1.0e-6
    }

    #[test]
    fn feixe_estreito_normaliza_o_pico_e_anula_a_90_graus() {
        let p = perfil(FEIXE_ESTREITO);
        assert_eq!(p.symmetry, IesSymmetry::Axial);
        assert_eq!(p.photometric_type, IesPhotometricType::TypeC);
        assert_eq!(p.units, IesUnits::Meters);
        assert_eq!(p.n_vertical(), 5);
        assert_eq!(p.n_horizontal(), 1);
        assert_eq!(p.candelas, vec![1.0, 0.5, 0.0, 0.0, 0.0]);
        assert_eq!(p.max_candela_cd, 1000.0);
        assert_eq!(p.intensidade(0.0, 0.0), 1.0);
        assert_eq!(p.intensidade(0.0, 123.0), 1.0);
        assert_eq!(p.intensidade(5.0, 0.0), 0.75);
        assert_eq!(p.intensidade(15.0, 0.0), 0.25);
        assert_eq!(p.intensidade(90.0, 0.0), 0.0);
        assert_eq!(p.intensidade(180.0, 0.0), 0.0);
    }

    #[test]
    fn batwing_tem_dois_lobulos_e_simetria_de_quadrante() {
        let p = perfil(BATWING);
        assert_eq!(p.symmetry, IesSymmetry::Quadrant);
        assert_eq!(p.candelas.len(), 14);
        assert_eq!(p.intensidade(60.0, 0.0), 1.0);
        assert_eq!(p.intensidade(120.0, 0.0), 1.0);
        assert!(aproximado(p.intensidade(90.0, 0.0), 0.333_333_34));
        assert!(aproximado(p.intensidade(0.0, 0.0), 0.111_111_11));
        assert!(aproximado(p.intensidade(60.0, 90.0), 0.5));
        assert!(aproximado(p.intensidade(60.0, 45.0), 0.75));
        // 0–90° espelha: 30°, 150°, 210° e 330° caem no mesmo plano.
        let referencia = p.intensidade(60.0, 30.0);
        assert!(aproximado(referencia, 0.833_333_3));
        for phi in [150.0, 210.0, 330.0, -30.0] {
            assert_eq!(p.intensidade(60.0, phi), referencia, "phi = {phi}");
        }
        assert!(aproximado(p.intensidade(60.0, 270.0), 0.5));
    }

    #[test]
    fn sem_simetria_interpola_os_quatro_planos_e_fecha_a_volta() {
        let p = perfil(SEM_SIMETRIA);
        assert_eq!(p.symmetry, IesSymmetry::None);
        assert_eq!(p.n_vertical(), 3);
        assert_eq!(p.n_horizontal(), 4);
        // Pico 120 cd × ballast 0,95 (o fixture usa o fator para exercitar a conta absoluta).
        assert!(aproximado(p.max_candela_cd, 114.0));
        assert!(aproximado(p.intensidade(0.0, 0.0), 0.083_333_336));
        assert!(aproximado(p.intensidade(90.0, 90.0), 0.416_666_66));
        assert!(aproximado(p.intensidade(180.0, 180.0), 0.75));
        assert!(aproximado(p.intensidade(0.0, 270.0), 0.833_333_3));
        assert!(aproximado(p.intensidade(90.0, 270.0), 0.916_666_7));
        // Meio caminho entre 0° e 90° no plano vertical de 90°: (20 + 50) / 2 / 120.
        assert!(aproximado(p.intensidade(90.0, 45.0), 0.291_666_66));
        // Volta periódica entre 270° e 360° (= 0°): (110 + 20) / 2 / 120.
        assert!(aproximado(p.intensidade(90.0, 315.0), 0.541_666_6));
    }

    #[test]
    fn tilt_embutido_multiplica_as_candelas_absolutas() {
        let p = perfil(TILT_MEIO);
        assert_eq!(p.candelas, vec![1.0, 0.5, 0.0, 0.0, 0.0]);
        assert_eq!(p.max_candela_cd, 500.0);
        assert_eq!(p.intensidade(5.0, 0.0), 0.75);
    }

    #[test]
    fn reamostrar_gera_a_grade_no_centro_dos_pixels() {
        let p = perfil(BATWING);
        let grade = p.reamostrar(3, 3);
        assert_eq!(grade.len(), 9);
        let esperado = [
            0.296_296_3,
            0.444_444_45,
            0.296_296_3, // theta = 30°
            0.222_222_22,
            0.333_333_34,
            0.222_222_22, // theta = 90°
            0.296_296_3,
            0.444_444_45,
            0.296_296_3, // theta = 150°
        ];
        for (indice, (valor, referencia)) in grade.iter().zip(esperado).enumerate() {
            assert!(aproximado(*valor, referencia), "pixel {indice}: {valor} != {referencia}");
        }
        assert!(p.reamostrar(0, 8).is_empty());
        assert!(p.reamostrar(8, 0).is_empty());
    }

    #[test]
    fn determinismo_do_parse_e_da_reamostragem() {
        let hash = |p: &IesProfile| {
            let mut bytes = Vec::new();
            for valor in p.reamostrar(16, 8) {
                bytes.extend_from_slice(&valor.to_bits().to_le_bytes());
            }
            blake3_hex(&bytes)
        };
        let primeira = perfil(SEM_SIMETRIA);
        let segunda = perfil(SEM_SIMETRIA);
        let terceira = perfil(SEM_SIMETRIA);
        assert_eq!(primeira, segunda);
        assert_eq!(hash(&primeira), hash(&segunda));
        assert_eq!(hash(&segunda), hash(&terceira));
    }

    #[test]
    fn recusa_arquivo_truncado() {
        let truncado = FEIXE_ESTREITO.replace("1000 500 0 0 0", "1000 500 0 0");
        assert_eq!(parse_str(&truncado), Err(IesError::Truncado { campo: "candela_values" }));
    }

    #[test]
    fn recusa_angulos_nao_crescentes() {
        let quebrado = FEIXE_ESTREITO.replace("0 10 20 90 180", "0 10 10 90 180");
        assert_eq!(
            parse_str(&quebrado),
            Err(IesError::AngulosNaoCrescentes {
                eixo: "vertical_angles",
                linha: 6
            })
        );
    }

    #[test]
    fn recusa_numero_fora_de_faixa() {
        let negativo = FEIXE_ESTREITO.replace("1000 500 0 0 0", "1000 500 0 0 -1");
        assert!(matches!(parse_str(&negativo), Err(IesError::NumeroForaDeFaixa { campo: "candela_values", .. })));
        let vertical_181 = FEIXE_ESTREITO.replace("0 10 20 90 180", "0 10 20 90 181");
        assert!(matches!(
            parse_str(&vertical_181),
            Err(IesError::NumeroForaDeFaixa { campo: "vertical_angles", .. })
        ));
    }

    #[test]
    fn recusa_candelas_zeradas() {
        let zero = FEIXE_ESTREITO.replace("1000 500 0 0 0", "0 0 0 0 0");
        assert_eq!(parse_str(&zero), Err(IesError::CandelasZero));
    }

    #[test]
    fn recusa_cabecalho_invalido_e_arquivo_grande() {
        assert_eq!(parse_str("FOO\nTILT=NONE\n"), Err(IesError::CabecalhoInvalido));
        assert_eq!(parse_str("IESNA:LM-63-2002\n1 2 3\n"), Err(IesError::SemTilt));
        let grande = vec![b'A'; TAMANHO_MAXIMO_BYTES + 1];
        assert_eq!(
            parse(&grande),
            Err(IesError::ArquivoGrande {
                bytes: TAMANHO_MAXIMO_BYTES + 1,
                max: TAMANHO_MAXIMO_BYTES
            })
        );
    }

    #[test]
    fn presets_embutidos_validos_normalizados_e_assimetrico_em_wall_washer() {
        use crate::scene::IesPreset;
        for preset in [IesPreset::DownlightOpen, IesPreset::SpotNarrow, IesPreset::WallWasher, IesPreset::Diffuse] {
            let p = preset_profile(preset);
            let grid = p.reamostrar(32, 16);
            assert_eq!(grid.len(), 32 * 16);
            assert!(grid.iter().all(|v| v.is_finite() && (0.0..=1.0).contains(v)));
            assert!(p.candelas.iter().copied().fold(0.0_f32, f32::max) >= 0.999);
        }
        let open = preset_profile(IesPreset::DownlightOpen);
        let narrow = preset_profile(IesPreset::SpotNarrow);
        assert!(open.intensidade(30.0, 0.0) > narrow.intensidade(30.0, 0.0));
        let washer = preset_profile(IesPreset::WallWasher);
        assert!(washer.intensidade(30.0, 0.0) > washer.intensidade(30.0, 180.0));
        let diffuse = preset_profile(IesPreset::Diffuse);
        assert!(diffuse.intensidade(90.0, 0.0) > 0.3);
    }
}
