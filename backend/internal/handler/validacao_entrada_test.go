package handler_test

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// servedBy executa uma requisicao ja montada (permite corpo arbitrario e
// tamanho exato, o que fazerReq nao cobre) e devolve o recorder.
func servedBy(srv http.Handler, req *http.Request) *httptest.ResponseRecorder {
	rr := httptest.NewRecorder()
	srv.ServeHTTP(rr, req)
	return rr
}

// corpoAlarmeValido devolve um payload minimo e valido para POST /v1/alarmes.
func corpoAlarmeValido(horario string) map[string]any {
	return map[string]any{
		"rotulo":         "Teste",
		"horario":        horario,
		"dias_semana":    []string{"seg"},
		"soneca_minutos": 5,
		"limite_sonecas": 1,
		"audio":          "system_default",
	}
}

// TestDesafioOpcoesForaDoContratoEh400 pina o bug 07: chaves de outro tipo,
// chaves desconhecidas e valores de tipo errado devem ser recusados.
func TestDesafioOpcoesForaDoContratoEh400(t *testing.T) {
	srv := novoServidorTeste(t)
	token := registrarUsuario(t, srv, "Opcoes", "opcoes@teste.com", "segredo123")

	casos := []struct {
		nome   string
		tipo   string
		opcoes map[string]any
	}{
		{"chave desconhecida", "aritmetica", map[string]any{"foo": 123}},
		{"opcao de outro tipo", "aritmetica", map[string]any{"objetivo": "soma_raizes"}},
		{"bool como string", "aritmetica", map[string]any{"incluir_subtracao": "sim"}},
		{"objetivo invalido", "equacao_2_grau", map[string]any{"objetivo": "menor_raiz"}},
		{"objetivo como numero", "equacao_2_grau", map[string]any{"objetivo": 1}},
	}

	for _, caso := range casos {
		t.Run(caso.nome, func(t *testing.T) {
			payload := corpoAlarmeValido("06:30")
			payload["desafios"] = []map[string]any{{
				"categoria":   "matematica",
				"tipo":        caso.tipo,
				"quantidade":  1,
				"dificuldade": "facil",
				"opcoes":      caso.opcoes,
			}}
			rr := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", token, payload)
			if rr.Code != http.StatusBadRequest {
				t.Fatalf("esperava 400 para %s, recebeu %d: %s", caso.nome, rr.Code, rr.Body.String())
			}
		})
	}

	// Controle positivo: opcoes validas por tipo continuam aceitas.
	payload := corpoAlarmeValido("06:30")
	payload["desafios"] = []map[string]any{
		{"categoria": "matematica", "tipo": "aritmetica", "quantidade": 1, "dificuldade": "facil",
			"opcoes": map[string]any{"incluir_subtracao": true}},
		{"categoria": "matematica", "tipo": "equacao_1_grau", "quantidade": 1, "dificuldade": "medio",
			"opcoes": map[string]any{"permitir_negativos": false}},
		{"categoria": "matematica", "tipo": "equacao_2_grau", "quantidade": 1, "dificuldade": "medio",
			"opcoes": map[string]any{"objetivo": "soma_raizes"}},
	}
	rr := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", token, payload)
	if rr.Code != http.StatusCreated {
		t.Fatalf("esperava 201 com opcoes validas, recebeu %d: %s", rr.Code, rr.Body.String())
	}
}

// TestEmailUnicodeEhRecusado pina o bug 10: "josé@exemplo.com" nao pode ser
// cadastrado; ASCII continua funcionando.
func TestEmailUnicodeEhRecusado(t *testing.T) {
	srv := novoServidorTeste(t)

	for _, email := range []string{"josé@exemplo.com", "usuario@exémplo.com", "ñ@teste.com"} {
		rr := fazerReq(t, srv, http.MethodPost, "/v1/auth/register", "", map[string]string{
			"nome":  "Unicode",
			"email": email,
			"senha": "segredo123",
		})
		if rr.Code != http.StatusBadRequest {
			t.Fatalf("esperava 400 para e-mail %q, recebeu %d: %s", email, rr.Code, rr.Body.String())
		}
	}

	rr := fazerReq(t, srv, http.MethodPost, "/v1/auth/register", "", map[string]string{
		"nome":  "Ascii",
		"email": "ascii@exemplo.com",
		"senha": "segredo123",
	})
	if rr.Code != http.StatusCreated {
		t.Fatalf("esperava 201 para e-mail ASCII, recebeu %d: %s", rr.Code, rr.Body.String())
	}
}

// TestCorpoGrandeResponde413 pina o bug 17: corpo acima do limite de 16 KB
// responde 413 (e nao 400 generico), e JSON malformado pequeno segue 400.
func TestCorpoGrandeResponde413(t *testing.T) {
	srv := novoServidorTeste(t)
	token := registrarUsuario(t, srv, "Grande", "grande@teste.com", "segredo123")

	corpoGrande := fmt.Sprintf(`{"nome":"%s","email":"grande2@teste.com","senha":"segredo123"}`,
		strings.Repeat("a", 20*1024))
	req, err := http.NewRequest(http.MethodPost, "/v1/auth/register", strings.NewReader(corpoGrande))
	if err != nil {
		t.Fatalf("montar requisicao: %v", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.RemoteAddr = "127.0.0.1:12345"
	rr := servedBy(srv, req)
	if rr.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("esperava 413 para corpo de 20KB, recebeu %d: %s", rr.Code, rr.Body.String())
	}

	// JSON malformado (pequeno) continua 400.
	reqMal, _ := http.NewRequest(http.MethodPost, "/v1/alarmes", strings.NewReader(`{"horario":`))
	reqMal.Header.Set("Content-Type", "application/json")
	reqMal.Header.Set("Authorization", "Bearer "+token)
	reqMal.RemoteAddr = "127.0.0.1:12345"
	rrMal := servedBy(srv, reqMal)
	if rrMal.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400 para JSON malformado, recebeu %d: %s", rrMal.Code, rrMal.Body.String())
	}
}
