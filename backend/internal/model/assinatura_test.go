package model_test

import (
	"testing"

	"github.com/seu-usuario/desperta/backend/internal/model"
)

// baseAssinatura devolve um alarme com todos os campos que entram na assinatura
// preenchidos, para que qualquer um deles possa ser alterado isoladamente.
func baseAssinatura() model.Alarme {
	return model.Alarme{
		ID:            "alm_1",
		UsuarioID:     "usr_1",
		Rotulo:        "Academia",
		Horario:       "06:00",
		DiasSemana:    []string{"seg", "qua", "sex"},
		Ativo:         true,
		SonecaMinutos: 10,
		LimiteSonecas: 3,
		Audio:         "bipe",
		AudioNome:     "Bipe",
		CriadoEm:      "2026-12-01T00:00:00Z",
		AtualizadoEm:  "2026-12-01T00:00:00Z",
		Desafios: []model.DesafioConfig{{
			ID:          "ch_abc",
			Categoria:   "matematica",
			Tipo:        "aritmetica",
			Quantidade:  2,
			Dificuldade: "facil",
			Opcoes:      map[string]any{"incluir_subtracao": true},
		}},
	}
}

// TestAssinaturaIgnoraCamposDoServidorEDeEstado: se algum destes entrar na
// assinatura, o relogin nunca casa e o dedupe nao serve para o caso que o
// originou (o app reenvia com id local novo).
func TestAssinaturaIgnoraCamposDoServidorEDeEstado(t *testing.T) {
	base := baseAssinatura()
	original := base.AssinaturaConteudo()
	if original == "" {
		t.Fatal("assinatura vazia")
	}
	if len(original) != 64 {
		t.Fatalf("assinatura deveria ser hex de 64 chars, tem %d: %q", len(original), original)
	}

	variacoes := map[string]func(*model.Alarme){
		"id":            func(a *model.Alarme) { a.ID = "alm_outro" },
		"usuario_id":    func(a *model.Alarme) { a.UsuarioID = "usr_outro" },
		"ativo":         func(a *model.Alarme) { a.Ativo = false },
		"excluido":      func(a *model.Alarme) { a.Excluido = true },
		"criado_em":     func(a *model.Alarme) { a.CriadoEm = "2027-01-01T00:00:00Z" },
		"atualizado_em": func(a *model.Alarme) { a.AtualizadoEm = "2027-01-01T00:00:00Z" },
		"id_do_desafio": func(a *model.Alarme) { a.Desafios[0].ID = "ch_xyz" },
	}
	for nome, alterar := range variacoes {
		t.Run(nome, func(t *testing.T) {
			a := baseAssinatura()
			alterar(&a)
			if got := a.AssinaturaConteudo(); got != original {
				t.Fatalf("%s mudou a assinatura: %s != %s", nome, got, original)
			}
		})
	}
}

// TestAssinaturaMudaComCadaCampoDeConteudo: o inverso — todo campo que o
// usuario configura precisa mudar o hash, senao dois alarmes distintos colapsam.
func TestAssinaturaMudaComCadaCampoDeConteudo(t *testing.T) {
	original := baseAssinatura().AssinaturaConteudo()

	variacoes := map[string]func(*model.Alarme){
		"rotulo":        func(a *model.Alarme) { a.Rotulo = "Trabalho" },
		"horario":       func(a *model.Alarme) { a.Horario = "06:01" },
		"dias":          func(a *model.Alarme) { a.DiasSemana = []string{"seg", "qua"} },
		"soneca":        func(a *model.Alarme) { a.SonecaMinutos = 11 },
		"limite":        func(a *model.Alarme) { a.LimiteSonecas = 4 },
		"audio":         func(a *model.Alarme) { a.Audio = "outro" },
		"audio_nome":    func(a *model.Alarme) { a.AudioNome = "Outro" },
		"desafio_tipo":  func(a *model.Alarme) { a.Desafios[0].Tipo = "equacao_1_grau" },
		"desafio_qtd":   func(a *model.Alarme) { a.Desafios[0].Quantidade = 3 },
		"desafio_dific": func(a *model.Alarme) { a.Desafios[0].Dificuldade = "medio" },
		"desafio_opcao": func(a *model.Alarme) { a.Desafios[0].Opcoes = map[string]any{"incluir_subtracao": false} },
		"qtd_desafios":  func(a *model.Alarme) { a.Desafios = nil },
	}
	for nome, alterar := range variacoes {
		t.Run(nome, func(t *testing.T) {
			a := baseAssinatura()
			alterar(&a)
			if got := a.AssinaturaConteudo(); got == original {
				t.Fatalf("%s NAO mudou a assinatura — dois alarmes distintos colapsariam", nome)
			}
		})
	}
}

// TestAssinaturaIgnoraOrdem cobre os dois eixos de ordem. O app ordena na
// assinatura dele; se o servidor nao ordenasse, a mesma lista serializada em
// outra ordem criaria duplicata no relogin.
func TestAssinaturaIgnoraOrdem(t *testing.T) {
	a := baseAssinatura()
	a.Desafios = []model.DesafioConfig{
		{Categoria: "matematica", Tipo: "aritmetica", Quantidade: 2, Dificuldade: "facil"},
		{Categoria: "matematica", Tipo: "equacao_1_grau", Quantidade: 1, Dificuldade: "medio"},
	}
	b := baseAssinatura()
	b.DiasSemana = []string{"sex", "seg", "qua"}
	b.Desafios = []model.DesafioConfig{
		{Categoria: "matematica", Tipo: "equacao_1_grau", Quantidade: 1, Dificuldade: "medio"},
		{Categoria: "matematica", Tipo: "aritmetica", Quantidade: 2, Dificuldade: "facil"},
	}
	if a.AssinaturaConteudo() != b.AssinaturaConteudo() {
		t.Fatal("ordem de dias/desafios mudou a assinatura")
	}
}

// TestAssinaturaIgnoraOrdemDasChavesDeOpcoes: mapas nao tem ordem em Go, mas a
// serializacao precisa ser estavel. Um encoder ingenuo de mapa (ou `fmt`) pode
// variar; o teste pina que nao varia.
func TestAssinaturaIgnoraOrdemDasChavesDeOpcoes(t *testing.T) {
	a := baseAssinatura()
	a.Desafios[0].Opcoes = map[string]any{"incluir_subtracao": true, "extra": "x"}
	b := baseAssinatura()
	b.Desafios[0].Opcoes = map[string]any{"extra": "x", "incluir_subtracao": true}
	if a.AssinaturaConteudo() != b.AssinaturaConteudo() {
		t.Fatal("ordem de insercao nas opcoes mudou a assinatura")
	}
}

// TestAssinaturaNaoConfundeCamposVizinhos cobre a ambiguidade de concatenacao:
// com separador simples, ("ab","c") e ("a","bc") geram a mesma string. O
// prefixo de tamanho existe exatamente para isso.
func TestAssinaturaNaoConfundeCamposVizinhos(t *testing.T) {
	a := baseAssinatura()
	a.Rotulo = "ab"
	a.Audio = "c"

	b := baseAssinatura()
	b.Rotulo = "a"
	b.Audio = "bc"

	if a.AssinaturaConteudo() == b.AssinaturaConteudo() {
		t.Fatal("campos vizinhos colidiram: a assinatura precisa separar por tamanho, nao so por delimitador")
	}
}

// TestAssinaturaDistingueTiposDeOpcao: `true` (bool) e "true" (string) nao
// podem produzir o mesmo hash. A validacao ja rejeita o tipo errado, mas a
// assinatura nao deve depender disso para ser correta.
func TestAssinaturaDistingueTiposDeOpcao(t *testing.T) {
	a := baseAssinatura()
	a.Desafios[0].Opcoes = map[string]any{"incluir_subtracao": true}
	b := baseAssinatura()
	b.Desafios[0].Opcoes = map[string]any{"incluir_subtracao": "true"}
	if a.AssinaturaConteudo() == b.AssinaturaConteudo() {
		t.Fatal("bool true e a string \"true\" produziram a mesma assinatura")
	}
}

// TestAssinaturaDesafiosVaziosENilCoincidem: o handler normaliza nil para
// lista vazia na validacao, mas o store nao deve depender disso — os dois
// significam "sem desafios" para o usuario.
func TestAssinaturaDesafiosVaziosENilCoincidem(t *testing.T) {
	a := baseAssinatura()
	a.Desafios = nil
	b := baseAssinatura()
	b.Desafios = []model.DesafioConfig{}
	if a.AssinaturaConteudo() != b.AssinaturaConteudo() {
		t.Fatal("desafios nil e lista vazia produziram assinaturas diferentes")
	}
}
