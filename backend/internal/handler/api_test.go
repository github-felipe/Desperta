package handler_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/seu-usuario/desperta/backend/internal/config"
	"github.com/seu-usuario/desperta/backend/internal/repository"
	"github.com/seu-usuario/desperta/backend/internal/server"
)

func novoServidorTeste(t *testing.T) http.Handler {
	t.Helper()
	store, err := repository.NovoFileStore("")
	if err != nil {
		t.Fatalf("erro ao criar store em memoria: %v", err)
	}
	cfg := config.Config{
		AppEnv:      "test",
		JWTSecret:   "chave-secreta-de-teste-com-pelo-menos-32-bytes",
		JWTTTLHours: 24,
		CORSOrigin:  "*",
	}
	return server.NovoRouter(store, cfg)
}

func fazerReq(t *testing.T, srv http.Handler, metodo, path, token string, body any) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			t.Fatalf("erro ao serializar body: %v", err)
		}
	}
	req := httptest.NewRequest(metodo, path, &buf)
	req.Header.Set("Content-Type", "application/json")
	req.RemoteAddr = "127.0.0.1:12345"
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rr := httptest.NewRecorder()
	srv.ServeHTTP(rr, req)
	return rr
}

func registrarUsuario(t *testing.T, srv http.Handler, nome, email, senha string) string {
	t.Helper()
	rr := fazerReq(t, srv, http.MethodPost, "/v1/auth/register", "", map[string]string{
		"nome":  nome,
		"email": email,
		"senha": senha,
	})
	if rr.Code != http.StatusCreated {
		t.Fatalf("esperava 201 no registro, recebeu %d: %s", rr.Code, rr.Body.String())
	}
	var resp struct {
		Token string `json:"token"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &resp); err != nil || resp.Token == "" {
		t.Fatalf("token ausente na resposta: %s", rr.Body.String())
	}
	return resp.Token
}

func TestAuthEFluxoCRUDAlarmes(t *testing.T) {
	srv := novoServidorTeste(t)

	// Sem token deve retornar 401
	rr := fazerReq(t, srv, http.MethodGet, "/v1/alarmes", "", nil)
	if rr.Code != http.StatusUnauthorized {
		t.Fatalf("esperava 401 sem token, recebeu %d", rr.Code)
	}

	// Registro de usuario + conflito 409 ao repetir email
	tokenA := registrarUsuario(t, srv, "Felipe", "felipe@teste.com", "segredo123")
	rrDup := fazerReq(t, srv, http.MethodPost, "/v1/auth/register", "", map[string]string{
		"nome":  "Outro",
		"email": "felipe@teste.com",
		"senha": "segredo123",
	})
	if rrDup.Code != http.StatusConflict {
		t.Fatalf("esperava 409 para email duplicado, recebeu %d", rrDup.Code)
	}

	// /v1/me
	rrMe := fazerReq(t, srv, http.MethodGet, "/v1/me", tokenA, nil)
	if rrMe.Code != http.StatusOK {
		t.Fatalf("esperava 200 em /v1/me, recebeu %d: %s", rrMe.Code, rrMe.Body.String())
	}

	// Validacao 400 para horario invalido
	rrInv := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", tokenA, map[string]any{
		"rotulo":  "Invalido",
		"horario": "25:99",
	})
	if rrInv.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400 para horario invalido, recebeu %d", rrInv.Code)
	}

	// Criar alarme valido com Aritmetica e Equacao 2o grau
	rrCreate := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", tokenA, map[string]any{
		"rotulo":         "Aula Fatec",
		"horario":        "06:30",
		"dias_semana":    []string{"seg", "qua", "sex"},
		"soneca_minutos": 5,
		"limite_sonecas": 2,
		"audio":          "system_default",
		"desafios": []map[string]any{
			{
				"categoria":   "matematica",
				"tipo":        "aritmetica",
				"quantidade":  2,
				"dificuldade": "facil",
				"opcoes":      map[string]any{"incluir_subtracao": true},
			},
			{
				"categoria":   "matematica",
				"tipo":        "equacao_2_grau",
				"quantidade":  1,
				"dificuldade": "medio",
				"opcoes":      map[string]any{"objetivo": "maior_raiz"},
			},
		},
	})
	if rrCreate.Code != http.StatusCreated {
		t.Fatalf("esperava 201 ao criar alarme, recebeu %d: %s", rrCreate.Code, rrCreate.Body.String())
	}
	var createResp struct {
		Data struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	_ = json.Unmarshal(rrCreate.Body.Bytes(), &createResp)
	alarmeID := createResp.Data.ID

	// Isolamento entre usuarios: usuario B nao pode ver nem editar alarme do usuario A
	tokenB := registrarUsuario(t, srv, "Ana", "ana@teste.com", "segredo123")
	rrOutro := fazerReq(t, srv, http.MethodGet, "/v1/alarmes/"+alarmeID, tokenB, nil)
	if rrOutro.Code != http.StatusNotFound {
		t.Fatalf("esperava 404 para alarme de outro usuario, recebeu %d", rrOutro.Code)
	}

	// Editar alarme
	rrEdit := fazerReq(t, srv, http.MethodPut, "/v1/alarmes/"+alarmeID, tokenA, map[string]any{
		"rotulo":         "Aula Fatec Editado",
		"horario":        "07:00",
		"dias_semana":    []string{"seg", "ter"},
		"ativo":          false,
		"soneca_minutos": 10,
		"limite_sonecas": 1,
		"audio":          "bipe",
		"desafios": []map[string]any{
			{
				"categoria":   "matematica",
				"tipo":        "equacao_1_grau",
				"quantidade":  3,
				"dificuldade": "dificil",
			},
		},
	})
	if rrEdit.Code != http.StatusOK {
		t.Fatalf("esperava 200 ao editar, recebeu %d: %s", rrEdit.Code, rrEdit.Body.String())
	}

	// Listar deve retornar 1 alarme atualizado
	rrList := fazerReq(t, srv, http.MethodGet, "/v1/alarmes", tokenA, nil)
	if rrList.Code != http.StatusOK {
		t.Fatalf("esperava 200 na listagem, recebeu %d", rrList.Code)
	}
	var listResp struct {
		Data []map[string]any `json:"data"`
		Meta struct {
			Total int `json:"total"`
		} `json:"meta"`
	}
	_ = json.Unmarshal(rrList.Body.Bytes(), &listResp)
	if listResp.Meta.Total != 1 || listResp.Data[0]["horario"] != "07:00" {
		t.Fatalf("listagem inesperada: %s", rrList.Body.String())
	}

	// Exclusao logica (DELETE)
	rrDel := fazerReq(t, srv, http.MethodDelete, "/v1/alarmes/"+alarmeID, tokenA, nil)
	if rrDel.Code != http.StatusOK {
		t.Fatalf("esperava 200 no DELETE, recebeu %d: %s", rrDel.Code, rrDel.Body.String())
	}

	// Lista deve ficar vazia
	rrList2 := fazerReq(t, srv, http.MethodGet, "/v1/alarmes", tokenA, nil)
	_ = json.Unmarshal(rrList2.Body.Bytes(), &listResp)
	if listResp.Meta.Total != 0 {
		t.Fatalf("esperava total 0 apos DELETE, veio %d", listResp.Meta.Total)
	}

	// Detalhe de alarme excluido responde 404: o DELETE remove, e o mesmo GET
	// nao pode entregar o registro que todos os outros verbos tratam como
	// inexistente.
	rrDet := fazerReq(t, srv, http.MethodGet, "/v1/alarmes/"+alarmeID, tokenA, nil)
	if rrDet.Code != http.StatusNotFound {
		t.Fatalf("esperava 404 no detalhe apos DELETE, recebeu %d: %s", rrDet.Code, rrDet.Body.String())
	}
}

func TestLoginERateLimit429(t *testing.T) {
	srv := novoServidorTeste(t)
	_ = registrarUsuario(t, srv, "Teste", "rate@teste.com", "correta123")

	// 5 tentativas erradas devem responder 401
	for i := 0; i < 5; i++ {
		rr := fazerReq(t, srv, http.MethodPost, "/v1/auth/login", "", map[string]string{
			"email": "rate@teste.com",
			"senha": "errada",
		})
		if rr.Code != http.StatusUnauthorized {
			t.Fatalf("tentativa %d esperava 401, recebeu %d", i+1, rr.Code)
		}
	}

	// 6a tentativa deve responder 429
	rr429 := fazerReq(t, srv, http.MethodPost, "/v1/auth/login", "", map[string]string{
		"email": "rate@teste.com",
		"senha": "correta123",
	})
	if rr429.Code != http.StatusTooManyRequests {
		t.Fatalf("esperava 429 apos 5 falhas, recebeu %d", rr429.Code)
	}
}
