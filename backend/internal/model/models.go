package model

import (
	"fmt"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"
)

var (
	regexHorario = regexp.MustCompile(`^([01]\d|2[0-3]):([0-5]\d)$`)

	// regexEmailASCII exige e-mail sem caracteres nao-ASCII. mail.ParseAddress
	// aceita unicode (ex.: "josé@exemplo.com"), mas contas sao indexadas pelo
	// e-mail normalizado e outros sistemas (reset de senha, integracoes)
	// divergem em IDN — normalizar/rejeitar aqui evita cadastro que funciona em
	// um fluxo e falha em outro. Acentos so em local-part (dominio IDN e
	// punycode, que e ASCII).
	regexEmailASCII = regexp.MustCompile(`^[\x00-\x7F]+$`)

	diasValidos = map[string]bool{
		"dom": true, "seg": true, "ter": true, "qua": true,
		"qui": true, "sex": true, "sab": true,
	}

	categoriasValidas = map[string]bool{
		"matematica": true,
	}

	tiposValidosPorCategoria = map[string]map[string]bool{
		"matematica": {
			"aritmetica":     true,
			"equacao_1_grau": true,
			"equacao_2_grau": true,
		},
	}

	dificuldadesValidas = map[string]bool{
		"facil":   true,
		"medio":   true,
		"dificil": true,
	}

	// objetivosValidos sao os valores aceitos em opcoes.objetivo (equacao_2_grau).
	objetivosValidos = map[string]bool{
		"maior_raiz":  true,
		"soma_raizes": true,
	}
)

// opcoesPorTipo espelha OpcoesDesafio do app: cada tipo de desafio aceita um
// conjunto fechado de chaves. Chave desconhecida ou valor de tipo errado e 400,
// para o contrato nao virar "mapa livre" que o gerador do app interpreta por
// conta propria (ex.: "incluir_subtracao": "sim" e truthy no JS e inverte a
// semantica do desafio sem nenhum erro visivel).
var opcoesPorTipo = map[string]map[string]string{
	"aritmetica":     {"incluir_subtracao": "bool"},
	"equacao_1_grau": {"permitir_negativos": "bool"},
	"equacao_2_grau": {"objetivo": "objetivo"},
}

// validarOpcoes valida o mapa de opcoes de um desafio contra o tipo declarado.
// Opcoes nil/vazio e valido (o app aplica o default do catalogo).
func validarOpcoes(tipo string, opcoes map[string]any) error {
	if len(opcoes) == 0 {
		return nil
	}
	permitidas := opcoesPorTipo[tipo]
	if permitidas == nil {
		return fmt.Errorf("desafio %s nao aceita opcoes", tipo)
	}
	for chave, valor := range opcoes {
		esperado, ok := permitidas[chave]
		if !ok {
			return fmt.Errorf("opcao desconhecida para o desafio %s: %s", tipo, chave)
		}
		switch esperado {
		case "bool":
			// Vindo de JSON o decoder da bool; vindo do DynamoDB (attributevalue)
			// pode chegar como tipos.Bool. Aceita os dois, rejeita string/numero.
			if _, ok := valor.(bool); !ok {
				return fmt.Errorf("opcao %s do desafio %s deve ser booleana", chave, tipo)
			}
		case "objetivo":
			texto, ok := valor.(string)
			if !ok || !objetivosValidos[texto] {
				return fmt.Errorf("opcao objetivo do desafio %s deve ser maior_raiz ou soma_raizes", tipo)
			}
		}
	}
	return nil
}

// ValidarEmailAceito rejeita e-mail fora da politica (deve ser chamado depois
// do TrimSpace/ToLower do handler, sobre o endereco ja normalizado).
func ValidarEmailAceito(email string) error {
	if !regexEmailASCII.MatchString(email) {
		return fmt.Errorf("e-mail deve conter apenas caracteres ASCII (sem acentos)")
	}
	return nil
}

// Usuario representa uma conta autenticavel do Desperta.
type Usuario struct {
	ID        string `json:"id" dynamodbav:"id"`
	Nome      string `json:"nome" dynamodbav:"nome"`
	Email     string `json:"email" dynamodbav:"email"`
	SenhaHash string `json:"-" dynamodbav:"senha_hash"`
	CriadoEm  string `json:"criado_em" dynamodbav:"criado_em"`
}

// DesafioConfig guarda a configuracao modular de cada desafio vinculado a um alarme.
type DesafioConfig struct {
	ID          string         `json:"id" dynamodbav:"id"`
	Categoria   string         `json:"categoria" dynamodbav:"categoria"`
	Tipo        string         `json:"tipo" dynamodbav:"tipo"`
	Quantidade  int            `json:"quantidade" dynamodbav:"quantidade"`
	Dificuldade string         `json:"dificuldade" dynamodbav:"dificuldade"`
	Opcoes      map[string]any `json:"opcoes,omitempty" dynamodbav:"opcoes,omitempty"`
}

// Alarme representa um despertador sincronizado na nuvem.
type Alarme struct {
	ID            string          `json:"id" dynamodbav:"id"`
	UsuarioID     string          `json:"usuario_id" dynamodbav:"usuario_id"`
	Rotulo        string          `json:"rotulo" dynamodbav:"rotulo"`
	Horario       string          `json:"horario" dynamodbav:"horario"`
	DiasSemana    []string        `json:"dias_semana" dynamodbav:"dias_semana"`
	Ativo         bool            `json:"ativo" dynamodbav:"ativo"`
	Excluido      bool            `json:"excluido" dynamodbav:"excluido"`
	SonecaMinutos int             `json:"soneca_minutos" dynamodbav:"soneca_minutos"`
	LimiteSonecas int             `json:"limite_sonecas" dynamodbav:"limite_sonecas"`
	Audio         string          `json:"audio" dynamodbav:"audio"`
	AudioNome     string          `json:"audio_nome,omitempty" dynamodbav:"audio_nome,omitempty"`
	Desafios      []DesafioConfig `json:"desafios" dynamodbav:"desafios"`
	CriadoEm      string          `json:"criado_em" dynamodbav:"criado_em"`
	AtualizadoEm  string          `json:"atualizado_em" dynamodbav:"atualizado_em"`
}

// AlarmeInput representa o payload recebido no POST e PUT /v1/alarmes.
type AlarmeInput struct {
	Rotulo        string          `json:"rotulo"`
	Horario       string          `json:"horario"`
	DiasSemana    []string        `json:"dias_semana"`
	Ativo         *bool           `json:"ativo"`
	SonecaMinutos int             `json:"soneca_minutos"`
	LimiteSonecas int             `json:"limite_sonecas"`
	Audio         string          `json:"audio"`
	AudioNome     string          `json:"audio_nome,omitempty"`
	Desafios      []DesafioConfig `json:"desafios"`
}

// NormalizarEValidar aplica defaults seguros e valida todas as regras do alarme.
func (in *AlarmeInput) NormalizarEValidar() error {
	in.Horario = strings.TrimSpace(in.Horario)
	if !regexHorario.MatchString(in.Horario) {
		return fmt.Errorf("horario deve estar no formato HH:MM (00:00 a 23:59)")
	}

	in.Rotulo = strings.TrimSpace(in.Rotulo)
	if in.Rotulo == "" {
		in.Rotulo = "Despertador"
	}
	if utf8.RuneCountInString(in.Rotulo) > 80 {
		return fmt.Errorf("rotulo deve ter no maximo 80 caracteres")
	}

	vistos := make(map[string]bool)
	diasLimpos := make([]string, 0, len(in.DiasSemana))
	for _, dia := range in.DiasSemana {
		d := strings.ToLower(strings.TrimSpace(dia))
		if !diasValidos[d] {
			return fmt.Errorf("dia da semana invalido: %s", dia)
		}
		if !vistos[d] {
			vistos[d] = true
			diasLimpos = append(diasLimpos, d)
		}
	}
	in.DiasSemana = diasLimpos

	if in.SonecaMinutos == 0 {
		in.SonecaMinutos = 5
	}
	if in.SonecaMinutos < 1 || in.SonecaMinutos > 30 {
		return fmt.Errorf("soneca_minutos deve estar entre 1 e 30")
	}

	if in.LimiteSonecas < 0 || in.LimiteSonecas > 5 {
		return fmt.Errorf("limite_sonecas deve estar entre 0 e 5")
	}

	in.Audio = strings.TrimSpace(in.Audio)
	if in.Audio == "" {
		in.Audio = "system_default"
	}
	if utf8.RuneCountInString(in.Audio) > 300 {
		return fmt.Errorf("audio deve ter no maximo 300 caracteres")
	}
	// AudioNome valida em vez de truncar: truncar em silencio faz o cliente acreditar
	// que gravou um nome que nao foi gravado. O app nunca gera nomes longos, entao
	// rejeitar nao custa nada e mantem a consistencia com rotulo/audio.
	in.AudioNome = strings.TrimSpace(in.AudioNome)
	if utf8.RuneCountInString(in.AudioNome) > 120 {
		return fmt.Errorf("audio_nome deve ter no maximo 120 caracteres")
	}

	if len(in.Desafios) > 10 {
		return fmt.Errorf("limite maximo de 10 desafios por despertador")
	}
	if in.Desafios == nil {
		in.Desafios = []DesafioConfig{}
	}

	for i := range in.Desafios {
		ch := &in.Desafios[i]
		ch.ID = strings.TrimSpace(ch.ID)
		if ch.ID == "" {
			ch.ID = "ch_" + uuid.NewString()[:8]
		}
		ch.Categoria = strings.ToLower(strings.TrimSpace(ch.Categoria))
		if ch.Categoria == "" {
			ch.Categoria = "matematica"
		}
		if !categoriasValidas[ch.Categoria] {
			return fmt.Errorf("categoria de desafio invalida: %s", ch.Categoria)
		}

		ch.Tipo = strings.ToLower(strings.TrimSpace(ch.Tipo))
		if !tiposValidosPorCategoria[ch.Categoria][ch.Tipo] {
			return fmt.Errorf("tipo de desafio invalido para %s: %s", ch.Categoria, ch.Tipo)
		}

		if ch.Quantidade < 1 || ch.Quantidade > 10 {
			return fmt.Errorf("quantidade do desafio deve estar entre 1 e 10")
		}

		ch.Dificuldade = strings.ToLower(strings.TrimSpace(ch.Dificuldade))
		if !dificuldadesValidas[ch.Dificuldade] {
			return fmt.Errorf("dificuldade invalida: %s", ch.Dificuldade)
		}

		if err := validarOpcoes(ch.Tipo, ch.Opcoes); err != nil {
			return err
		}
	}

	return nil
}
