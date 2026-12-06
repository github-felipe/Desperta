package handler_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

// servedBy executa uma requisicao ja montada (permite corpo arbitrario e
// tamanho exato, o que fazerReq nao cobre) e devolve o recorder.
func servedBy(srv http.Handler, req *http.Request) *httptest.ResponseRecorder {
	rr := httptest.NewRecorder()
	srv.ServeHTTP(rr, req)
	return rr
}

// corpoAlarmeMinimo devolve um payload minimo e valido para POST /v1/alarmes.
func corpoAlarmeMinimo(horario string) map[string]any {
	return map[string]any{
		"rotulo":  "Teste",
		"horario": horario,
	}
}

func extrairIDAlarme(t *testing.T, rr *httptest.ResponseRecorder) string {
	t.Helper()
	var resp struct {
		Data struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &resp); err != nil || resp.Data.ID == "" {
		t.Fatalf("resposta sem data.id: %s", rr.Body.String())
	}
	return resp.Data.ID
}

// TestLimiteAlarmesNaoEhBypassavelPorCorrida pina o bug 01: com 29 alarmes,
// criacoes concorrentes nao podem gravar alem de 30. A checagem e a gravacao
// acontecem sob o mesmo lock no store (CriarAlarmeComLimite).
//
// **5 rodadas x 32 concorrentes, usuario novo por rodada.** Uma unica rodada com
// 12 goroutines e mais sujeita a passar verde por sorte de escalonamento — e foi
// exatamente essa a regressao: ao consolidar os bracos, o conjunto que FICOU era
// o mais fraco (1x12) e o descartado (5x32) era o que mais apertava o eixo que o
// teste existe para pinar. Rodadas multiplas tambem cobrem um estado sujo que a
// primeira rodada esconde: contador que nao foi decrementado, vaga vazando.
func TestLimiteAlarmesNaoEhBypassavelPorCorrida(t *testing.T) {
	srv := novoServidorTeste(t)

	// Corrida forte (5 rodadas x 32 concorrentes, usuario novo por rodada —
	// restaurado da auditoria da QA) com conteudo DISTINTO por alarme e por
	// concorrente: o POST e idempotente por conteudo, entao payloads iguais
	// seriam dedupe (200) e nao encheriam a conta — mediriam idempotencia
	// em vez da corrida do limite.
	const (
		rodadas      = 5
		concorrentes = 32
	)
	for r := 0; r < rodadas; r++ {
		token := registrarUsuario(t, srv, "Corrida", fmt.Sprintf("corrida%d@teste.com", r), "segredo123")

		for i := 0; i < 29; i++ {
			rr := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", token,
				map[string]any{"rotulo": fmt.Sprintf("Cheio %02d", i), "horario": "06:30"})
			if rr.Code != http.StatusCreated {
				t.Fatalf("rodada %d, criacao %d esperava 201, recebeu %d: %s", r, i+1, rr.Code, rr.Body.String())
			}
		}
		var (
			wg       sync.WaitGroup
			mu       sync.Mutex
			criados  int
			recusado int
		)
		// Largada simultanea: sem o canal, as goroutines entram em fila e a
		// corrida nao e exercitada de verdade.
		largada := make(chan struct{})
		for i := 0; i < concorrentes; i++ {
			wg.Add(1)
			go func(n int) {
				defer wg.Done()
				<-largada
				// Conteudo distinto por concorrente: o alvo e a corrida na
				// ultima vaga do limite, nao o dedupe por conteudo.
				rr := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", token,
					map[string]any{"rotulo": fmt.Sprintf("Corrida %02d", n), "horario": "07:00"})
				mu.Lock()
				defer mu.Unlock()
				switch rr.Code {
				case http.StatusCreated:
					criados++
				case http.StatusBadRequest:
					recusado++
				default:
					t.Errorf("status inesperado na corrida: %d %s", rr.Code, rr.Body.String())
				}
			}(i)
		}
		close(largada)
		wg.Wait()

		if criados != 1 || recusado != concorrentes-1 {
			t.Fatalf("rodada %d: esperava exatamente 1 criacao aceita e %d recusadas; obtive criados=%d recusados=%d",
				r, concorrentes-1, criados, recusado)
		}

		rr := fazerReq(t, srv, http.MethodGet, "/v1/alarmes", token, nil)
		var listResp struct {
			Meta struct {
				Total int `json:"total"`
			} `json:"meta"`
		}
		_ = json.Unmarshal(rr.Body.Bytes(), &listResp)
		if listResp.Meta.Total != 30 {
			t.Fatalf("rodada %d: esperava total 30 apos a corrida, veio %d", r, listResp.Meta.Total)
		}
	}
}

// TestPerfilDeEmailComNomeDeExibicao pina o bug do e-mail orfao: registrar
// "Felipe <a@b.com>" tem que gravar a@b.com, de modo que o login pelo endereco
// real funcione e o mesmo endereco nao possa ser cadastrado de novo.
func TestPerfilDeEmailComNomeDeExibicao(t *testing.T) {
	srv := novoServidorTeste(t)

	rr := fazerReq(t, srv, http.MethodPost, "/v1/auth/register", "", map[string]string{
		"nome":  "Felipe",
		"email": "Felipe <felipe@teste.com>",
		"senha": "segredo123",
	})
	if rr.Code != http.StatusCreated {
		t.Fatalf("esperava 201 no cadastro com nome de exibicao, recebeu %d: %s", rr.Code, rr.Body.String())
	}

	var registro struct {
		Usuario struct {
			Email string `json:"email"`
		} `json:"usuario"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &registro)
	if registro.Usuario.Email != "felipe@teste.com" {
		t.Fatalf("esperava e-mail normalizado felipe@teste.com, gravou %q", registro.Usuario.Email)
	}

	// Login com o endereco real tem que funcionar.
	rrLogin := fazerReq(t, srv, http.MethodPost, "/v1/auth/login", "", map[string]string{
		"email": "felipe@teste.com",
		"senha": "segredo123",
	})
	if rrLogin.Code != http.StatusOK {
		t.Fatalf("esperava 200 no login pelo endereco real, recebeu %d: %s", rrLogin.Code, rrLogin.Body.String())
	}

	// E o mesmo endereco real nao pode cadastrar de novo.
	rrDup := fazerReq(t, srv, http.MethodPost, "/v1/auth/register", "", map[string]string{
		"nome":  "Outro",
		"email": "felipe@teste.com",
		"senha": "segredo123",
	})
	if rrDup.Code != http.StatusConflict {
		t.Fatalf("esperava 409 para o mesmo endereco real, recebeu %d: %s", rrDup.Code, rrDup.Body.String())
	}
}

// TestPUTParcialPreservaCamposNaoEnviados pina o bug 03: editar so rotulo e
// horario nao pode apagar dias_semana, soneca, audio nem desafios.
func TestPUTParcialPreservaCamposNaoEnviados(t *testing.T) {
	srv := novoServidorTeste(t)
	token := registrarUsuario(t, srv, "Parcial", "parcial@teste.com", "segredo123")

	completo := map[string]any{
		"rotulo":         "Academia",
		"horario":        "06:00",
		"dias_semana":    []string{"seg", "qua", "sex"},
		"ativo":          true,
		"soneca_minutos": 10,
		"limite_sonecas": 3,
		"audio":          "bipe",
		"audio_nome":     "Bipe",
		"desafios": []map[string]any{{
			"categoria":   "matematica",
			"tipo":        "aritmetica",
			"quantidade":  2,
			"dificuldade": "facil",
			"opcoes":      map[string]any{"incluir_subtracao": true},
		}},
	}
	rrCria := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", token, completo)
	if rrCria.Code != http.StatusCreated {
		t.Fatalf("esperava 201 na criacao, recebeu %d: %s", rrCria.Code, rrCria.Body.String())
	}
	id := extrairIDAlarme(t, rrCria)

	// PUT com apenas dois campos.
	rrEdit := fazerReq(t, srv, http.MethodPut, "/v1/alarmes/"+id, token, map[string]any{
		"rotulo":  "Academia Nova",
		"horario": "07:00",
	})
	if rrEdit.Code != http.StatusOK {
		t.Fatalf("esperava 200 no PUT parcial, recebeu %d: %s", rrEdit.Code, rrEdit.Body.String())
	}

	var resp struct {
		Data struct {
			Rotulo        string   `json:"rotulo"`
			Horario       string   `json:"horario"`
			DiasSemana    []string `json:"dias_semana"`
			SonecaMinutos int      `json:"soneca_minutos"`
			LimiteSonecas int      `json:"limite_sonecas"`
			Audio         string   `json:"audio"`
			AudioNome     string   `json:"audio_nome"`
			Ativo         bool     `json:"ativo"`
			Desafios      []struct {
				Tipo string `json:"tipo"`
			} `json:"desafios"`
		} `json:"data"`
	}
	if err := json.Unmarshal(rrEdit.Body.Bytes(), &resp); err != nil {
		t.Fatalf("resposta invalida: %s", rrEdit.Body.String())
	}

	if resp.Data.Rotulo != "Academia Nova" || resp.Data.Horario != "07:00" {
		t.Fatalf("campos enviados nao foram aplicados: %+v", resp.Data)
	}
	if len(resp.Data.DiasSemana) != 3 || resp.Data.DiasSemana[0] != "seg" {
		t.Fatalf("dias_semana deveria ter sido preservado, veio %v", resp.Data.DiasSemana)
	}
	if resp.Data.SonecaMinutos != 10 || resp.Data.LimiteSonecas != 3 {
		t.Fatalf("soneca deveria ter sido preservada, veio min=%d limite=%d",
			resp.Data.SonecaMinutos, resp.Data.LimiteSonecas)
	}
	if resp.Data.Audio != "bipe" || resp.Data.AudioNome != "Bipe" {
		t.Fatalf("audio deveria ter sido preservado, veio %q / %q", resp.Data.Audio, resp.Data.AudioNome)
	}
	if !resp.Data.Ativo {
		t.Fatalf("ativo deveria continuar true quando o PUT nao o envia")
	}
	if len(resp.Data.Desafios) != 1 || resp.Data.Desafios[0].Tipo != "aritmetica" {
		t.Fatalf("desafios deveriam ter sido preservados, veio %+v", resp.Data.Desafios)
	}
}

// TestCamposExplicitosSaoAplicados garante que o merge nao virou "ignora tudo":
// campo enviado (inclusive zero/false) tem que valer.
func TestCamposExplicitosSaoAplicados(t *testing.T) {
	srv := novoServidorTeste(t)
	token := registrarUsuario(t, srv, "Explicito", "explicito@teste.com", "segredo123")

	rrCria := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", token, map[string]any{
		"rotulo":         "Original",
		"horario":        "06:00",
		"dias_semana":    []string{"seg"},
		"soneca_minutos": 10,
		"limite_sonecas": 3,
		"audio":          "bipe",
	})
	id := extrairIDAlarme(t, rrCria)

	rrEdit := fazerReq(t, srv, http.MethodPut, "/v1/alarmes/"+id, token, map[string]any{
		"limite_sonecas": 0,
		"dias_semana":    []string{},
		"ativo":          false,
	})
	if rrEdit.Code != http.StatusOK {
		t.Fatalf("esperava 200, recebeu %d: %s", rrEdit.Code, rrEdit.Body.String())
	}

	var resp struct {
		Data struct {
			DiasSemana    []string `json:"dias_semana"`
			LimiteSonecas int      `json:"limite_sonecas"`
			Ativo         bool     `json:"ativo"`
		} `json:"data"`
	}
	_ = json.Unmarshal(rrEdit.Body.Bytes(), &resp)
	if len(resp.Data.DiasSemana) != 0 {
		t.Fatalf("dias_semana explicito como [] deveria zerar, veio %v", resp.Data.DiasSemana)
	}
	if resp.Data.LimiteSonecas != 0 {
		t.Fatalf("limite_sonecas=0 explicito deveria valer, veio %d", resp.Data.LimiteSonecas)
	}
	if resp.Data.Ativo {
		t.Fatalf("ativo=false explicito deveria valer")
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
			payload := corpoAlarmeMinimo("06:30")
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
	payload := corpoAlarmeMinimo("06:30")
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

// TestAudioNomeLongoEh400 pina o bug 08: truncar em silencio escondia que o
// nome nao foi gravado.
func TestAudioNomeLongoEh400(t *testing.T) {
	srv := novoServidorTeste(t)
	token := registrarUsuario(t, srv, "Audio", "audio@teste.com", "segredo123")

	payload := corpoAlarmeMinimo("06:30")
	payload["audio_nome"] = strings.Repeat("a", 121)
	rr := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", token, payload)
	if rr.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400 para audio_nome de 121 chars, recebeu %d: %s", rr.Code, rr.Body.String())
	}

	payload["audio_nome"] = strings.Repeat("a", 120)
	rrOk := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", token, payload)
	if rrOk.Code != http.StatusCreated {
		t.Fatalf("esperava 201 para audio_nome de 120 chars, recebeu %d: %s", rrOk.Code, rrOk.Body.String())
	}
}

// TestEmailUnicodeEhRecusado pina o bug 10.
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

// TestCorpoGrandeResponde413 pina o bug 17.
func TestCorpoGrandeResponde413(t *testing.T) {
	srv := novoServidorTeste(t)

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
	reqMal, _ := http.NewRequest(http.MethodPost, "/v1/auth/login", strings.NewReader(`{"email":`))
	reqMal.Header.Set("Content-Type", "application/json")
	reqMal.RemoteAddr = "127.0.0.1:12345"
	rrMal := servedBy(srv, reqMal)
	if rrMal.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400 para JSON malformado, recebeu %d: %s", rrMal.Code, rrMal.Body.String())
	}
}

// TestCorpoComDoisObjetosEh400 pina o bug 06: o decoder antigo gravava o
// primeiro objeto e ignorava o resto em silencio.
func TestCorpoComDoisObjetosEh400(t *testing.T) {
	srv := novoServidorTeste(t)
	token := registrarUsuario(t, srv, "Duplo", "duplo@teste.com", "segredo123")

	casos := []struct {
		nome string
		body string
	}{
		{"dois objetos", `{"rotulo":"Primeiro","horario":"06:30"}{"rotulo":"SEGUNDO-IGNORADO","horario":"07:00"}`},
		{"objeto e lixo", `{"rotulo":"Valido","horario":"06:30"} lixo-lixo-lixo`},
	}

	for _, caso := range casos {
		t.Run(caso.nome, func(t *testing.T) {
			req, _ := http.NewRequest(http.MethodPost, "/v1/alarmes", strings.NewReader(caso.body))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("Authorization", "Bearer "+token)
			req.RemoteAddr = "127.0.0.1:12345"
			rr := servedBy(srv, req)
			if rr.Code != http.StatusBadRequest {
				t.Fatalf("esperava 400 para %s, recebeu %d: %s", caso.nome, rr.Code, rr.Body.String())
			}
		})
	}

	// Nada foi gravado no caminho de erro.
	rrLista := fazerReq(t, srv, http.MethodGet, "/v1/alarmes", token, nil)
	var listResp struct {
		Meta struct {
			Total int `json:"total"`
		} `json:"meta"`
	}
	_ = json.Unmarshal(rrLista.Body.Bytes(), &listResp)
	if listResp.Meta.Total != 0 {
		t.Fatalf("requisicao com corpo invalido gravou %d alarme(s)", listResp.Meta.Total)
	}
}

// TestRemoverLiberaVagaNoLimite pina o ciclo criar/remover: o limite conta so
// alarmes nao excluidos, entao remover precisa devolver a vaga. Se o contador
// (ou a contagem) so crescesse, a conta ficaria bloqueada para sempre.
func TestRemoverLiberaVagaNoLimite(t *testing.T) {
	srv := novoServidorTeste(t)
	token := registrarUsuario(t, srv, "Ciclo", "ciclo@teste.com", "segredo123")

	// Enche o limite e remove tudo. Conteudo distinto: 30 payloads iguais seriam
	// 1 alarme + 29 replays desde que o POST virou idempotente por conteudo.
	ids := make([]string, 0, 30)
	for i := 0; i < 30; i++ {
		rr := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", token,
			map[string]any{"rotulo": fmt.Sprintf("Ciclo %02d", i), "horario": "06:30"})
		if rr.Code != http.StatusCreated {
			t.Fatalf("criacao %d esperava 201, recebeu %d", i+1, rr.Code)
		}
		ids = append(ids, extrairIDAlarme(t, rr))
	}
	for _, id := range ids {
		if rr := fazerReq(t, srv, http.MethodDelete, "/v1/alarmes/"+id, token, nil); rr.Code != http.StatusOK {
			t.Fatalf("DELETE de %s esperava 200, recebeu %d", id, rr.Code)
		}
	}

	// Com 0 alarmes ativos, criar tem que funcionar de novo — 30 vezes.
	for i := 0; i < 30; i++ {
		rr := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", token,
			map[string]any{"rotulo": fmt.Sprintf("Recria %02d", i), "horario": "08:00"})
		if rr.Code != http.StatusCreated {
			t.Fatalf("recriacao %d apos esvaziar a conta esperava 201, recebeu %d: %s",
				i+1, rr.Code, rr.Body.String())
		}
	}

	rr := fazerReq(t, srv, http.MethodGet, "/v1/alarmes", token, nil)
	var listResp struct {
		Meta struct {
			Total int `json:"total"`
		} `json:"meta"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &listResp)
	if listResp.Meta.Total != 30 {
		t.Fatalf("esperava 30 alarmes ativos no ciclo, veio %d", listResp.Meta.Total)
	}
}

// TestLoginNaoVazaExistenciaDeContaPorTempo mede que e-mail inexistente gasta
// tempo comparavel ao existente (bug 02). O limiar e folgado de proposito: o
// defeito original tinha ordem de 1000x, maquina lenta nao deve falhar.
//
// Cada amostra usa um e-mail (e portanto uma chave de rate limit) diferente:
// medir a mesma conta varias vezes faria a 5a tentativa bater no 429, que
// responde rapido e contaminaria a comparacao.
func TestLoginNaoVazaExistenciaDeContaPorTempo(t *testing.T) {
	srv := novoServidorTeste(t)

	medir := func(email string) time.Duration {
		inicio := time.Now()
		fazerReq(t, srv, http.MethodPost, "/v1/auth/login", "", map[string]string{
			"email": email,
			"senha": "errada-mas-valida",
		})
		return time.Since(inicio)
	}

	// Aquece o bcrypt: a primeira chamada paga inicializacao de pacote e
	// alocacao, que nao fazem parte do que se quer medir.
	medir("aquecimento@teste.com")

	var existente, inexistente time.Duration
	for i := 0; i < 3; i++ {
		email := fmt.Sprintf("existe%d@teste.com", i)
		registrarUsuario(t, srv, "Tempo", email, "segredo123")
		if d := medir(email); d > existente {
			existente = d
		}
		if d := medir(fmt.Sprintf("naoexiste%d@teste.com", i)); d > inexistente {
			inexistente = d
		}
	}

	if existente <= 0 || inexistente <= 0 {
		t.Fatalf("medicao invalida: existente=%v inexistente=%v", existente, inexistente)
	}
	razao := float64(existente) / float64(inexistente)
	if razao < 0.2 || razao > 5 {
		t.Fatalf("tempo de login vaza existencia da conta: existente=%v inexistente=%v (razao %.1fx)",
			existente, inexistente, razao)
	}
}
