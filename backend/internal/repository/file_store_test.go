package repository_test

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"testing"

	"github.com/seu-usuario/desperta/backend/internal/model"
	"github.com/seu-usuario/desperta/backend/internal/repository"
)

// TestFileStorePersisteSenhaHash pina o bug de login pos-restart no driver
// arquivo: o model marca SenhaHash com `json:"-"` (protege a resposta HTTP) e o
// FileStore salvava o model direto, gravando o usuario SEM hash. Depois de
// reiniciar o processo, BuscarUsuarioPorEmail devolvia SenhaHash vazio e todo
// login respondia 401. Producao usa DynamoDB (dynamodbav), entao o bug so
// atingia quem clona o projeto e roda local — que e justamente o publico
// open-source.
func TestFileStorePersisteSenhaHash(t *testing.T) {
	ctx := context.Background()
	caminho := filepath.Join(t.TempDir(), "desperta.json")

	original := model.Usuario{
		ID:        "usr_hash",
		Nome:      "Felipe",
		Email:     "felipe@teste.com",
		SenhaHash: "$2a$10$hashqueprecisasobreviver",
		CriadoEm:  "2026-12-06T00:00:00Z",
	}

	store, err := repository.NovoFileStore(caminho)
	if err != nil {
		t.Fatalf("abrir store: %v", err)
	}
	if err := store.CriarUsuario(ctx, original); err != nil {
		t.Fatalf("criar usuario: %v", err)
	}

	// Restart: instancia nova lendo do mesmo arquivo.
	reaberto, err := repository.NovoFileStore(caminho)
	if err != nil {
		t.Fatalf("reabrir store: %v", err)
	}
	recuperado, err := reaberto.BuscarUsuarioPorEmail(ctx, "felipe@teste.com")
	if err != nil {
		t.Fatalf("buscar apos restart: %v", err)
	}
	if recuperado.SenhaHash != original.SenhaHash {
		t.Fatalf("hash nao sobreviveu ao restart: esperava %q, veio %q",
			original.SenhaHash, recuperado.SenhaHash)
	}
}

// TestFileStoreRoundTripTodosOsCampos audita o ciclo save/load inteiro: todo
// campo do Usuario e do Alarme gravado tem de voltar identico na instancia
// seguinte. Serve de rede para um campo novo do model que ganhe `json:"-"` (ou
// que nao seja mapeado na forma de disco) e passe a se perder em silencio.
func TestFileStoreRoundTripTodosOsCampos(t *testing.T) {
	ctx := context.Background()
	caminho := filepath.Join(t.TempDir(), "desperta.json")

	usuario := model.Usuario{
		ID:        "usr_rt",
		Nome:      "Acentuacao e aprovação",
		Email:     "rt@teste.com",
		SenhaHash: "$2a$10$outroHashQueNaoPodeSumir",
		CriadoEm:  "2026-12-06T01:02:03Z",
	}
	alarme := model.Alarme{
		ID:            "alm_rt",
		UsuarioID:     "usr_rt",
		Rotulo:        "Acordar cedo",
		Horario:       "06:45",
		DiasSemana:    []string{"seg", "qua", "sex"},
		Ativo:         true,
		Excluido:      false,
		SonecaMinutos: 7,
		LimiteSonecas: 2,
		Audio:         "audio/custom.mp3",
		AudioNome:     "meu despertador.mp3",
		CriadoEm:      "2026-12-06T01:02:03Z",
		AtualizadoEm:  "2026-12-06T02:03:04Z",
		Desafios: []model.DesafioConfig{{
			ID:          "ch_1",
			Categoria:   "matematica",
			Tipo:        "equacao_2_grau",
			Quantidade:  3,
			Dificuldade: "dificil",
			Opcoes:      map[string]any{"objetivo": "soma_raizes"},
		}},
	}

	store, err := repository.NovoFileStore(caminho)
	if err != nil {
		t.Fatalf("abrir store: %v", err)
	}
	if err := store.CriarUsuario(ctx, usuario); err != nil {
		t.Fatalf("criar usuario: %v", err)
	}
	if _, err := store.CriarAlarmeComLimite(ctx, alarme, 30); err != nil {
		t.Fatalf("criar alarme: %v", err)
	}

	reaberto, err := repository.NovoFileStore(caminho)
	if err != nil {
		t.Fatalf("reabrir store: %v", err)
	}

	usuarioVolta, err := reaberto.BuscarUsuarioPorEmail(ctx, "rt@teste.com")
	if err != nil {
		t.Fatalf("buscar usuario: %v", err)
	}
	if !reflect.DeepEqual(usuario, usuarioVolta) {
		t.Fatalf("usuario divergiu no round-trip:\n original: %#v\n gravado:  %#v",
			usuario, usuarioVolta)
	}

	alarmeVolta, err := reaberto.BuscarAlarme(ctx, "usr_rt", "alm_rt")
	if err != nil {
		t.Fatalf("buscar alarme: %v", err)
	}
	// Opcoes e map[string]any: o JSON devolve numeros como float64, entao
	// compara-se o alarme normalizado pelo mesmo caminho de ida e volta.
	if !reflect.DeepEqual(normalizarViaJSON(t, alarme), alarmeVolta) {
		t.Fatalf("alarme divergiu no round-trip:\n original(normalizado): %#v\n gravado: %#v",
			normalizarViaJSON(t, alarme), alarmeVolta)
	}
}

func normalizarViaJSON(t *testing.T, a model.Alarme) model.Alarme {
	t.Helper()
	raw, err := json.Marshal(a)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	var saida model.Alarme
	if err := json.Unmarshal(raw, &saida); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	return saida
}

// TestArquivoNaoGravaHashEmClaroNoPayloadDaAPI garante o outro lado do
// contrato: persistir o hash no disco NAO pode reabrir o vazamento na resposta
// HTTP. A serializacao do model (usada em qualquer handler futuro) continua
// omitindo o campo.
func TestArquivoNaoGravaHashEmClaroNoPayloadDaAPI(t *testing.T) {
	raw, err := json.Marshal(model.Usuario{ID: "x", SenhaHash: "hash-secreto"})
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	var comoMapa map[string]any
	if err := json.Unmarshal(raw, &comoMapa); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if _, existe := comoMapa["senha_hash"]; existe {
		t.Fatalf("model.Usuario vazou senha_hash no JSON de resposta: %s", raw)
	}
	if _, existe := comoMapa["SenhaHash"]; existe {
		t.Fatalf("model.Usuario vazou SenhaHash no JSON de resposta: %s", raw)
	}
}

// TestArquivoTemSenhaHashNoJSON verifica o formato do arquivo em disco: o hash
// precisa estar sob a chave senha_hash (snake_case, igual ao resto do arquivo),
// nao escondido num nome que so o codigo conhece.
func TestArquivoTemSenhaHashNoJSON(t *testing.T) {
	ctx := context.Background()
	caminho := filepath.Join(t.TempDir(), "desperta.json")
	store, err := repository.NovoFileStore(caminho)
	if err != nil {
		t.Fatalf("abrir store: %v", err)
	}
	if err := store.CriarUsuario(ctx, model.Usuario{
		ID: "usr_json", Nome: "N", Email: "n@teste.com", SenhaHash: "hash-em-disco",
	}); err != nil {
		t.Fatalf("criar usuario: %v", err)
	}

	dados, err := os.ReadFile(caminho)
	if err != nil {
		t.Fatalf("ler arquivo: %v", err)
	}
	var bruto map[string]any
	if err := json.Unmarshal(dados, &bruto); err != nil {
		t.Fatalf("arquivo nao e JSON valido: %v", err)
	}
	usuarios, ok := bruto["usuarios"].(map[string]any)
	if !ok || len(usuarios) != 1 {
		t.Fatalf("secao usuarios inesperada: %s", dados)
	}
	item, ok := usuarios["usr_json"].(map[string]any)
	if !ok {
		t.Fatalf("usuario ausente no arquivo: %s", dados)
	}
	if item["senha_hash"] != "hash-em-disco" {
		t.Fatalf("esperava senha_hash gravado no arquivo, veio: %s", dados)
	}
}
