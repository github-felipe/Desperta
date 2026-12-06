package handler_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/seu-usuario/desperta/backend/internal/config"
	"github.com/seu-usuario/desperta/backend/internal/repository"
	"github.com/seu-usuario/desperta/backend/internal/server"
)

// servidorComArquivo monta um servidor completo sobre um FileStore em disco.
// Cada chamada equivale a um processo novo apontando para o mesmo arquivo.
func servidorComArquivo(t *testing.T, caminho string) http.Handler {
	t.Helper()
	store, err := repository.NovoFileStore(caminho)
	if err != nil {
		t.Fatalf("abrir store em %s: %v", caminho, err)
	}
	cfg := config.Config{
		AppEnv:      "test",
		JWTSecret:   "chave-secreta-de-teste-com-pelo-menos-32-bytes",
		JWTTTLHours: 24,
		CORSOrigin:  "*",
	}
	return server.NovoRouter(store, cfg)
}

// TestLoginSobreviveAoRestartNoDriverArquivo pina o bug do SenhaHash: o driver
// file gravava o usuario sem o hash (campo `json:"-"` no model), entao depois
// de reiniciar o processo todo login respondia 401 mesmo com a senha correta.
// O teste sobe um servidor, registra, derruba (instancia descartada), sobe
// outro sobre o MESMO arquivo e exige 200 no login. Tambem confere que a
// resposta HTTP continua sem expor o hash.
func TestLoginSobreviveAoRestartNoDriverArquivo(t *testing.T) {
	caminho := filepath.Join(t.TempDir(), "desperta.json")

	// Processo 1: registra.
	srv1 := servidorComArquivo(t, caminho)
	rrReg := fazerReq(t, srv1, http.MethodPost, "/v1/auth/register", "", map[string]string{
		"nome":  "Restart",
		"email": "restart@teste.com",
		"senha": "segredo123",
	})
	if rrReg.Code != http.StatusCreated {
		t.Fatalf("registro esperava 201, recebeu %d: %s", rrReg.Code, rrReg.Body.String())
	}
	if corpo := rrReg.Body.String(); contemSenhaHash(corpo) {
		t.Fatalf("registro vazou senha_hash na resposta: %s", corpo)
	}

	// Processo 2: instancia nova, mesmo arquivo. O login tem de funcionar.
	srv2 := servidorComArquivo(t, caminho)
	rrLogin := fazerReq(t, srv2, http.MethodPost, "/v1/auth/login", "", map[string]string{
		"email": "restart@teste.com",
		"senha": "segredo123",
	})
	if rrLogin.Code != http.StatusOK {
		t.Fatalf("login apos restart esperava 200, recebeu %d: %s", rrLogin.Code, rrLogin.Body.String())
	}
	if corpo := rrLogin.Body.String(); contemSenhaHash(corpo) {
		t.Fatalf("login vazou senha_hash na resposta: %s", corpo)
	}

	// Senha errada continua 401 no processo novo (o hash sobreviveu de verdade,
	// nao virou um \"aceita tudo\").
	rrErrada := fazerReq(t, srv2, http.MethodPost, "/v1/auth/login", "", map[string]string{
		"email": "restart@teste.com",
		"senha": "senhaerrada",
	})
	if rrErrada.Code != http.StatusUnauthorized {
		t.Fatalf("senha errada apos restart esperava 401, recebeu %d: %s", rrErrada.Code, rrErrada.Body.String())
	}

	// O hash e o resto da conta tambem: o token emitido depois do restart tem
	// de valer nas rotas protegidas e os alarmes tem de continuar la. Sem isso,
	// "login 200" poderia conviver com um store que perdeu o resto do arquivo.
	var sessao struct {
		Token string `json:"token"`
	}
	if err := json.Unmarshal(rrLogin.Body.Bytes(), &sessao); err != nil || sessao.Token == "" {
		t.Fatalf("login pos-restart sem token: %s", rrLogin.Body.String())
	}
	headers := map[string]string{"Authorization": "Bearer " + sessao.Token}
	if rr := fazerReqComHeaders(t, srv2, http.MethodPost, "/v1/alarmes", headers,
		corpoAlarmeMinimo("06:30")); rr.Code != http.StatusCreated {
		t.Fatalf("criar alarme pos-restart esperava 201, recebeu %d: %s", rr.Code, rr.Body.String())
	}

	// Processo 3: mais um restart, agora conferindo o ciclo completo.
	srv3 := servidorComArquivo(t, caminho)
	rrLogin3 := fazerReq(t, srv3, http.MethodPost, "/v1/auth/login", "", map[string]string{
		"email": "restart@teste.com",
		"senha": "segredo123",
	})
	if rrLogin3.Code != http.StatusOK {
		t.Fatalf("segundo restart: login esperava 200, recebeu %d: %s", rrLogin3.Code, rrLogin3.Body.String())
	}
	if err := json.Unmarshal(rrLogin3.Body.Bytes(), &sessao); err != nil || sessao.Token == "" {
		t.Fatalf("segundo restart: login sem token: %s", rrLogin3.Body.String())
	}
	headers = map[string]string{"Authorization": "Bearer " + sessao.Token}

	if rr := fazerReqComHeaders(t, srv3, http.MethodGet, "/v1/me", headers, nil); rr.Code != http.StatusOK {
		t.Fatalf("/v1/me pos-restart esperava 200, recebeu %d: %s", rr.Code, rr.Body.String())
	}
	rrLista := fazerReqComHeaders(t, srv3, http.MethodGet, "/v1/alarmes", headers, nil)
	if rrLista.Code != http.StatusOK {
		t.Fatalf("listar alarmes pos-restart esperava 200, recebeu %d: %s", rrLista.Code, rrLista.Body.String())
	}
	if !strings.Contains(rrLista.Body.String(), "06:30") {
		t.Fatalf("alarme nao sobreviveu ao restart: %s", rrLista.Body.String())
	}
}

// fazerReqComHeaders e o fazerReq com cabecalhos extras (o helper padrao so
// aceita Authorization como string de token).
func fazerReqComHeaders(t *testing.T, srv http.Handler, metodo, path string, headers map[string]string, body any) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			t.Fatalf("serializar body: %v", err)
		}
	}
	req := httptest.NewRequest(metodo, path, &buf)
	req.Header.Set("Content-Type", "application/json")
	req.RemoteAddr = "127.0.0.1:12345"
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	rr := httptest.NewRecorder()
	srv.ServeHTTP(rr, req)
	return rr
}

func contemSenhaHash(corpo string) bool {
	return strings.Contains(corpo, `"senha_hash"`) || strings.Contains(corpo, `"SenhaHash"`)
}
