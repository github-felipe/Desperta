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
	// aceita unicode ("jose@exemplo.com" com acento), mas a conta e indexada
	// pelo e-mail normalizado e outros fluxos (reset de senha, integracoes)
	// divergem em IDN — rejeitar aqui evita cadastro que funciona num caminho
	// e falha em outro. Dominio IDN em punycode e ASCII, entao a regra so
	// atinge o que de fato diverge.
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
//
// `sanear` existe para o PUT: alarmes gravados pelo backend antigo tem chaves
// fora do contrato ({"foo":123}) e o cliente reenvia o alarme inteiro. Rejeitar
// ali deixava a conta legada somente-leitura — ligar/desligar o switch ou mudar
// o horario respondia 400 culpando uma opcao que o usuario nunca digitou (QA R7).
// Na edicao a chave desconhecida e descartada; na criacao continua 400, porque
// ai o cliente esta mandando um campo que o servidor nao conhece e o silencio
// esconderia o erro de integracao. Valor de tipo errado em chave CONHECIDA
// continua 400 nos dois caminhos: isso e bug ativo do cliente, nao residuo.
func validarOpcoes(tipo string, opcoes map[string]any, sanear bool) error {
	if len(opcoes) == 0 {
		return nil
	}
	permitidas := opcoesPorTipo[tipo]
	for chave, valor := range opcoes {
		esperado, ok := permitidas[chave]
		if !ok {
			if sanear {
				delete(opcoes, chave)
				continue
			}
			return fmt.Errorf("opcao desconhecida para o desafio %s: %s", tipo, chave)
		}
		switch esperado {
		case "bool":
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

// ValidarEmailAceito rejeita e-mail fora da politica ASCII. Deve ser chamado
// sobre o endereco ja normalizado (TrimSpace + ToLower + addr.Address).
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
//
// Todos os campos sao ponteiros de proposito: o mesmo tipo serve a criacao
// (todos ausentes = defaults) e a edicao (ausente = preserva o valor atual).
// Sem ponteiros nao ha como distinguir "nao enviado" de "enviado como zero", e
// o PUT zerava em silencio tudo o que o cliente omitia.
type AlarmeInput struct {
	Rotulo        *string          `json:"rotulo"`
	Horario       *string          `json:"horario"`
	DiasSemana    *[]string        `json:"dias_semana"`
	Ativo         *bool            `json:"ativo"`
	SonecaMinutos *int             `json:"soneca_minutos"`
	LimiteSonecas *int             `json:"limite_sonecas"`
	Audio         *string          `json:"audio"`
	AudioNome     *string          `json:"audio_nome"`
	Desafios      *[]DesafioConfig `json:"desafios"`
}

// AplicarEm resolve o payload sobre `base` e valida o resultado.
//
// `base` e o zero-value (com ID/dono ja preenchidos) na criacao e o registro
// atual na edicao — por isso campo ausente do JSON preserva o que estava
// gravado em vez de virar zero. Os campos de identidade (ID, UsuarioID,
// CriadoEm) nunca vem do cliente.
func (in *AlarmeInput) AplicarEm(base Alarme) (Alarme, error) {
	return in.aplicarEm(base, false)
}

// AplicarEmEdicao e o mesmo merge, mas tolerante ao legado nas `opcoes` do
// desafio: chaves desconhecidas sao descartadas em vez de recusadas (ver
// validarOpcoes). Usado pelo PUT, onde o corpo e o alarme inteiro que o app
// copiou do servidor — inclusive residuo de contrato antigo.
func (in *AlarmeInput) AplicarEmEdicao(base Alarme) (Alarme, error) {
	return in.aplicarEm(base, true)
}

func (in *AlarmeInput) aplicarEm(base Alarme, sanearOpcoes bool) (Alarme, error) {
	saida := base

	if in.Rotulo != nil {
		saida.Rotulo = *in.Rotulo
	}
	if in.Horario != nil {
		saida.Horario = *in.Horario
	}
	if in.DiasSemana != nil {
		saida.DiasSemana = *in.DiasSemana
	}
	if in.Ativo != nil {
		saida.Ativo = *in.Ativo
	}
	if in.SonecaMinutos != nil {
		saida.SonecaMinutos = *in.SonecaMinutos
	}
	if in.LimiteSonecas != nil {
		saida.LimiteSonecas = *in.LimiteSonecas
	}
	if in.Audio != nil {
		saida.Audio = *in.Audio
	}
	if in.AudioNome != nil {
		saida.AudioNome = *in.AudioNome
	}
	desafiosFornecidos := in.Desafios != nil
	if desafiosFornecidos {
		saida.Desafios = *in.Desafios
	}

	if err := validarAlarme(&saida, desafiosFornecidos, sanearOpcoes); err != nil {
		return Alarme{}, err
	}
	return saida, nil
}

// validarAlarme aplica defaults e valida um alarme ja resolvido. `validarDesafios`
// fica false quando o payload nao trouxe `desafios`: nesse caso os desafios vem
// do registro gravado, ja validados na escrita original, e revalidar rejeitaria
// dados antigos que o contrato tenha endurecido depois.
func validarAlarme(in *Alarme, validarDesafios, sanearOpcoes bool) error {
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

	if in.Desafios == nil {
		in.Desafios = []DesafioConfig{}
	}
	if !validarDesafios {
		return nil
	}

	if len(in.Desafios) > 10 {
		return fmt.Errorf("limite maximo de 10 desafios por despertador")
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

		if err := validarOpcoes(ch.Tipo, ch.Opcoes, sanearOpcoes); err != nil {
			return err
		}
	}

	return nil
}
