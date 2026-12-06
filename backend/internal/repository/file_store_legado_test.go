package repository_test

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/seu-usuario/desperta/backend/internal/model"
	"github.com/seu-usuario/desperta/backend/internal/repository"
)

// TestFileStoreCarregaArquivoSemHash garante compatibilidade de leitura com
// arquivos gravados pela versao que perdia o hash: o arquivo continua abrindo e
// as contas e os alarmes nao podem desaparecer so porque o campo nao esta la.
// Essas contas nao tem como autenticar (o hash se perdeu — nao ha o que
// recuperar), mas apaga-las em silencio seria pior: o dono veria a conta sumir
// sem explicacao e o e-mail voltaria a ficar livre sem aviso.
func TestFileStoreCarregaArquivoSemHash(t *testing.T) {
	caminho := filepath.Join(t.TempDir(), "desperta.json")
	legado := `{
  "usuarios": {
    "u1": {"id": "u1", "nome": "Antigo", "email": "antigo@teste.com", "criado_em": "2025-01-01T00:00:00Z"}
  },
  "alarmes": {
    "a1": {"id": "a1", "usuario_id": "u1", "rotulo": "Velho", "horario": "07:00", "dias_semana": ["seg"], "ativo": true, "soneca_minutos": 5, "desafios": []}
  }
}`
	if err := os.WriteFile(caminho, []byte(legado), 0o600); err != nil {
		t.Fatalf("escrever arquivo legado: %v", err)
	}

	store, err := repository.NovoFileStore(caminho)
	if err != nil {
		t.Fatalf("arquivo legado deveria continuar abrindo, falhou: %v", err)
	}

	ctx := context.Background()
	u, err := store.BuscarUsuarioPorEmail(ctx, "antigo@teste.com")
	if err != nil {
		t.Fatalf("conta legada sumiu do store: %v", err)
	}
	if u.Email != "antigo@teste.com" {
		t.Fatalf("conta legada veio trocada: %+v", u)
	}

	alarmes, err := store.ListarAlarmes(ctx, "u1")
	if err != nil {
		t.Fatalf("listar alarmes legados: %v", err)
	}
	if len(alarmes) != 1 || alarmes[0].Horario != "07:00" {
		t.Fatalf("alarme legado deveria ser preservado: %+v", alarmes)
	}

	// Regravar o arquivo (qualquer escrita) nao pode inventar `senha_hash: ""`
	// na conta legada: o campo vazio esconderia que a senha se perdeu.
	if err := store.CriarUsuario(ctx, model.Usuario{
		ID: "u2", Nome: "Novo", Email: "novo@teste.com", SenhaHash: "$2a$10$x",
	}); err != nil {
		t.Fatalf("criar usuario novo: %v", err)
	}
	regravado, err := os.ReadFile(caminho)
	if err != nil {
		t.Fatalf("ler arquivo regravado: %v", err)
	}
	if strings.Contains(string(regravado), `"senha_hash": ""`) ||
		strings.Contains(string(regravado), `"senha_hash":""`) {
		t.Fatalf("conta legada ganhou senha_hash vazio ao regravar: %s", regravado)
	}
}
