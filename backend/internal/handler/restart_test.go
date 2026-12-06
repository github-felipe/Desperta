package handler_test

import (
	"net/http"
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
}

func contemSenhaHash(corpo string) bool {
	return strings.Contains(corpo, `"senha_hash"`) || strings.Contains(corpo, `"SenhaHash"`)
}
