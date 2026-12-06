package handler_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"sync"
	"testing"
)

// corpoAlarmeCompleto devolve um payload de alarme cujos campos cobrem toda a
// identidade de conteudo que o servidor compara (horario, dias, desafios,
// opcoes, audio, soneca e limite).
func corpoAlarmeCompleto(rotulo, horario string) map[string]any {
	return map[string]any{
		"rotulo":         rotulo,
		"horario":        horario,
		"dias_semana":    []string{"seg", "qua", "sex"},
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
}

func totalAlarmes(t *testing.T, srv http.Handler, token string) int {
	t.Helper()
	rr := fazerReq(t, srv, http.MethodGet, "/v1/alarmes", token, nil)
	if rr.Code != http.StatusOK {
		t.Fatalf("listar alarmes esperava 200, recebeu %d: %s", rr.Code, rr.Body.String())
	}
	var resp struct {
		Meta struct {
			Total int `json:"total"`
		} `json:"meta"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &resp); err != nil {
		t.Fatalf("resposta da listagem invalida: %v (%s)", err, rr.Body.String())
	}
	return resp.Meta.Total
}

// TestPOSTMesmoConteudoDevolveOMesmoAlarme pina o D1 da QA na sua raiz: o POST
// de Criar nao consultava o que ja existia e gerava id novo sempre, entao um
// reenvio (retry de rede, relogin do modo convidado) virava um segundo alarme
// indistinguivel do primeiro na tela.
//
// Contrato novo: mesmo conteudo + mesmo usuario = mesmo registro. A segunda
// chamada responde 200 (nada foi criado) com o id da primeira (201).
func TestPOSTMesmoConteudoDevolveOMesmoAlarme(t *testing.T) {
	srv := novoServidorTeste(t)
	token := registrarUsuario(t, srv, "Idem", "idem@teste.com", "segredo123")

	payload := corpoAlarmeCompleto("Academia", "06:00")

	rr1 := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", token, payload)
	if rr1.Code != http.StatusCreated {
		t.Fatalf("primeira criacao esperava 201, recebeu %d: %s", rr1.Code, rr1.Body.String())
	}
	id1 := extrairIDAlarme(t, rr1)

	rr2 := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", token, payload)
	if rr2.Code != http.StatusOK {
		t.Fatalf("reenvio do mesmo conteudo esperava 200 (nada criado), recebeu %d: %s",
			rr2.Code, rr2.Body.String())
	}
	id2 := extrairIDAlarme(t, rr2)

	if id1 != id2 {
		t.Fatalf("D1: reenvio do mesmo conteudo criou outro alarme (id %s virou %s)", id1, id2)
	}
	if total := totalAlarmes(t, srv, token); total != 1 {
		t.Fatalf("D1: esperava 1 alarme apos duas requisicoes identicas, veio %d", total)
	}

	// A resposta do reenvio devolve o registro inteiro, nao um esqueleto: o
	// cliente usa esse corpo para reconciliar o id local com o da conta.
	var resp struct {
		Data struct {
			Horario       string   `json:"horario"`
			DiasSemana    []string `json:"dias_semana"`
			SonecaMinutos int      `json:"soneca_minutos"`
			Audio         string   `json:"audio"`
			Desafios      []struct {
				Tipo string `json:"tipo"`
			} `json:"desafios"`
		} `json:"data"`
	}
	if err := json.Unmarshal(rr2.Body.Bytes(), &resp); err != nil {
		t.Fatalf("resposta do reenvio invalida: %v (%s)", err, rr2.Body.String())
	}
	if resp.Data.Horario != "06:00" || resp.Data.SonecaMinutos != 10 || resp.Data.Audio != "bipe" ||
		len(resp.Data.DiasSemana) != 3 || len(resp.Data.Desafios) != 1 {
		t.Fatalf("reenvio devolveu registro incompleto: %s", rr2.Body.String())
	}
}

// TestCicloSairEntrarNaoMultiplicaAlarmes reproduz a medicao da QA: a cada
// ciclo sair/entrar o app faz POST de TODOS os locais. Com 2 despertadores, 4
// ciclos levavam a conta a 10 (+2 por ciclo) e ~15 ciclos esgotavam o limite de
// 30 — o usuario recebia "limite atingido" tendo 2 alarmes.
func TestCicloSairEntrarNaoMultiplicaAlarmes(t *testing.T) {
	srv := novoServidorTeste(t)
	token := registrarUsuario(t, srv, "Ciclos", "ciclos@teste.com", "segredo123")

	locais := []map[string]any{
		corpoAlarmeCompleto("Academia", "06:00"),
		corpoAlarmeCompleto("Trabalho", "07:30"),
	}
	ids := make(map[int]string, len(locais))
	for i, payload := range locais {
		rr := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", token, payload)
		if rr.Code != http.StatusCreated {
			t.Fatalf("criacao inicial %d esperava 201, recebeu %d: %s", i, rr.Code, rr.Body.String())
		}
		ids[i] = extrairIDAlarme(t, rr)
	}

	const ciclos = 4
	for ciclo := 1; ciclo <= ciclos; ciclo++ {
		for i, payload := range locais {
			rr := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", token, payload)
			if rr.Code != http.StatusOK {
				t.Fatalf("ciclo %d, alarme %d: reenvio esperava 200, recebeu %d: %s",
					ciclo, i, rr.Code, rr.Body.String())
			}
			if id := extrairIDAlarme(t, rr); id != ids[i] {
				t.Fatalf("ciclo %d, alarme %d: id mudou de %s para %s", ciclo, i, ids[i], id)
			}
		}
		if total := totalAlarmes(t, srv, token); total != len(locais) {
			t.Fatalf("D1: apos %d ciclo(s) de sair/entrar a conta tem %d alarmes (esperava %d)",
				ciclo, total, len(locais))
		}
	}
}

// TestConteudoDiferenteCriaAlarmeDistinto garante que a idempotencia nao virou
// "colapsa tudo": qualquer campo configuravel diferente e um alarme novo.
func TestConteudoDiferenteCriaAlarmeDistinto(t *testing.T) {
	srv := novoServidorTeste(t)
	token := registrarUsuario(t, srv, "Distintos", "distintos@teste.com", "segredo123")

	base := corpoAlarmeCompleto("Academia", "06:00")
	rrBase := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", token, base)
	if rrBase.Code != http.StatusCreated {
		t.Fatalf("criacao base esperava 201, recebeu %d: %s", rrBase.Code, rrBase.Body.String())
	}
	idBase := extrairIDAlarme(t, rrBase)

	casos := []struct {
		nome    string
		alterar func(map[string]any)
	}{
		{"horario", func(p map[string]any) { p["horario"] = "06:01" }},
		{"rotulo", func(p map[string]any) { p["rotulo"] = "Trabalho" }},
		{"dias_semana", func(p map[string]any) { p["dias_semana"] = []string{"seg", "qua", "sex", "dom"} }},
		{"soneca", func(p map[string]any) { p["soneca_minutos"] = 15 }},
		{"limite_sonecas", func(p map[string]any) { p["limite_sonecas"] = 2 }},
		{"audio", func(p map[string]any) { p["audio"] = "alarme_forte" }},
		{"audio_nome", func(p map[string]any) { p["audio_nome"] = "Outro nome" }},
		{"desafio_quantidade", func(p map[string]any) {
			p["desafios"] = []map[string]any{{
				"categoria": "matematica", "tipo": "aritmetica", "quantidade": 3,
				"dificuldade": "facil", "opcoes": map[string]any{"incluir_subtracao": true},
			}}
		}},
		{"desafio_opcoes", func(p map[string]any) {
			p["desafios"] = []map[string]any{{
				"categoria": "matematica", "tipo": "aritmetica", "quantidade": 2,
				"dificuldade": "facil", "opcoes": map[string]any{"incluir_subtracao": false},
			}}
		}},
	}

	for i, caso := range casos {
		t.Run(caso.nome, func(t *testing.T) {
			payload := corpoAlarmeCompleto("Academia", "06:00")
			caso.alterar(payload)
			rr := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", token, payload)
			if rr.Code != http.StatusCreated {
				t.Fatalf("%s diferente deveria criar alarme novo (201), recebeu %d: %s",
					caso.nome, rr.Code, rr.Body.String())
			}
			if id := extrairIDAlarme(t, rr); id == idBase {
				t.Fatalf("%s diferente devolveu o alarme antigo (%s)", caso.nome, idBase)
			}
			if total := totalAlarmes(t, srv, token); total != i+2 {
				t.Fatalf("apos %s distinto esperava %d alarmes, veio %d", caso.nome, i+2, total)
			}
		})
	}
}

// TestOrdemDeDiasEDesafiosNaoMudaAIdentidade: o usuario nao distingue a ordem,
// e dois clientes serializam a mesma lista em ordens diferentes (o app ja
// ordena na assinatura dele). Se a ordem contasse, o reenvio do relogin criaria
// duplicata sempre que a ordem mudasse.
func TestOrdemDeDiasEDesafiosNaoMudaAIdentidade(t *testing.T) {
	srv := novoServidorTeste(t)
	token := registrarUsuario(t, srv, "Ordem", "ordem@teste.com", "segredo123")

	primeiro := corpoAlarmeCompleto("Academia", "06:00")
	primeiro["desafios"] = []map[string]any{
		{"categoria": "matematica", "tipo": "aritmetica", "quantidade": 2, "dificuldade": "facil"},
		{"categoria": "matematica", "tipo": "equacao_1_grau", "quantidade": 1, "dificuldade": "medio"},
	}
	rr := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", token, primeiro)
	if rr.Code != http.StatusCreated {
		t.Fatalf("criacao inicial esperava 201, recebeu %d: %s", rr.Code, rr.Body.String())
	}
	id := extrairIDAlarme(t, rr)

	reordenado := corpoAlarmeCompleto("Academia", "06:00")
	reordenado["dias_semana"] = []string{"sex", "seg", "qua"}
	reordenado["desafios"] = []map[string]any{
		{"categoria": "matematica", "tipo": "equacao_1_grau", "quantidade": 1, "dificuldade": "medio"},
		{"categoria": "matematica", "tipo": "aritmetica", "quantidade": 2, "dificuldade": "facil"},
	}
	rr2 := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", token, reordenado)
	if rr2.Code != http.StatusOK {
		t.Fatalf("mesma identidade em outra ordem esperava 200, recebeu %d: %s", rr2.Code, rr2.Body.String())
	}
	if id2 := extrairIDAlarme(t, rr2); id2 != id {
		t.Fatalf("ordem de dias/desafios criou alarme novo (%s virou %s)", id, id2)
	}
	if total := totalAlarmes(t, srv, token); total != 1 {
		t.Fatalf("esperava 1 alarme, veio %d", total)
	}
}

// TestDuplicataNaoConsomeVagaNoLimite: a checagem de conteudo vem ANTES do
// limite. Reenviar um alarme que ja existe nao pode responder
// "Limite maximo de 30 despertadores" — era exatamente esse 400 que aparecia
// para quem tinha 2 alarmes e 4 ciclos de relogin.
func TestDuplicataNaoConsomeVagaNoLimite(t *testing.T) {
	srv := novoServidorTeste(t)
	token := registrarUsuario(t, srv, "Cheio", "cheio@teste.com", "segredo123")

	ids := make([]string, 0, 30)
	for i := 0; i < 30; i++ {
		// 30 horarios distintos e validos: 00:00 .. 29 nao cabe em HH:MM.
		rr := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", token,
			corpoAlarmeCompleto(fmt.Sprintf("Alarme %02d", i), fmt.Sprintf("%02d:%02d", i/4, (i%4)*15)))
		if rr.Code != http.StatusCreated {
			t.Fatalf("criacao %d esperava 201, recebeu %d: %s", i+1, rr.Code, rr.Body.String())
		}
		ids = append(ids, extrairIDAlarme(t, rr))
	}

	// Conta cheia: reenviar o primeiro alarme continua sendo 200 com o mesmo id.
	rr := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", token,
		corpoAlarmeCompleto("Alarme 00", "00:00"))
	if rr.Code != http.StatusOK {
		t.Fatalf("duplicata com a conta cheia esperava 200, recebeu %d: %s", rr.Code, rr.Body.String())
	}
	if id := extrairIDAlarme(t, rr); id != ids[0] {
		t.Fatalf("duplicata devolveu id %s, esperava %s", id, ids[0])
	}

	// Conteudo novo na conta cheia continua 400.
	rrNovo := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", token,
		corpoAlarmeCompleto("Extra", "23:59"))
	if rrNovo.Code != http.StatusBadRequest {
		t.Fatalf("conteudo novo com a conta cheia esperava 400, recebeu %d: %s",
			rrNovo.Code, rrNovo.Body.String())
	}
	if total := totalAlarmes(t, srv, token); total != 30 {
		t.Fatalf("esperava 30 alarmes, veio %d", total)
	}
}

// TestExclusaoLiberaAIdentidadeDoConteudo: depois do DELETE o mesmo conteudo
// volta a poder ser criado. Sem isso, apagar e recriar o despertador seria um
// no-op silencioso devolvendo um registro excluido (que responde 404).
func TestExclusaoLiberaAIdentidadeDoConteudo(t *testing.T) {
	srv := novoServidorTeste(t)
	token := registrarUsuario(t, srv, "Recria", "recria@teste.com", "segredo123")

	payload := corpoAlarmeCompleto("Academia", "06:00")
	rr := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", token, payload)
	if rr.Code != http.StatusCreated {
		t.Fatalf("criacao esperava 201, recebeu %d: %s", rr.Code, rr.Body.String())
	}
	id := extrairIDAlarme(t, rr)

	if rrDel := fazerReq(t, srv, http.MethodDelete, "/v1/alarmes/"+id, token, nil); rrDel.Code != http.StatusOK {
		t.Fatalf("DELETE esperava 200, recebeu %d: %s", rrDel.Code, rrDel.Body.String())
	}

	rrRecria := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", token, payload)
	if rrRecria.Code != http.StatusCreated {
		t.Fatalf("recriar apos DELETE esperava 201, recebeu %d: %s", rrRecria.Code, rrRecria.Body.String())
	}
	if novoID := extrairIDAlarme(t, rrRecria); novoID == id {
		t.Fatalf("recriacao reusou o id do alarme excluido (%s)", id)
	}
	if total := totalAlarmes(t, srv, token); total != 1 {
		t.Fatalf("esperava 1 alarme apos recriar, veio %d", total)
	}
}

// TestPUTMudaAIdentidadeDoConteudo: editar o horario muda a assinatura, senao
// um POST do conteudo antigo devolveria o registro editado (que ja nao e o
// alarme que o cliente pediu) — o rotulo/label mentiria sobre o conteudo.
func TestPUTMudaAIdentidadeDoConteudo(t *testing.T) {
	srv := novoServidorTeste(t)
	token := registrarUsuario(t, srv, "Editado", "editado@teste.com", "segredo123")

	original := corpoAlarmeCompleto("Academia", "06:00")
	rr := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", token, original)
	if rr.Code != http.StatusCreated {
		t.Fatalf("criacao esperava 201, recebeu %d: %s", rr.Code, rr.Body.String())
	}
	id := extrairIDAlarme(t, rr)

	if rrPut := fazerReq(t, srv, http.MethodPut, "/v1/alarmes/"+id, token,
		map[string]any{"horario": "07:00"}); rrPut.Code != http.StatusOK {
		t.Fatalf("PUT esperava 200, recebeu %d: %s", rrPut.Code, rrPut.Body.String())
	}

	// Conteudo antigo ja nao existe na conta: cria de novo (201, id novo).
	rrAntigo := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", token, original)
	if rrAntigo.Code != http.StatusCreated {
		t.Fatalf("conteudo antigo apos PUT esperava 201, recebeu %d: %s",
			rrAntigo.Code, rrAntigo.Body.String())
	}
	if novoID := extrairIDAlarme(t, rrAntigo); novoID == id {
		t.Fatalf("conteudo antigo devolveu o registro editado (%s)", id)
	}

	// Conteudo novo ja existe: devolve o editado, sem criar outro.
	editado := corpoAlarmeCompleto("Academia", "07:00")
	rrEditado := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", token, editado)
	if rrEditado.Code != http.StatusOK {
		t.Fatalf("conteudo do PUT esperava 200, recebeu %d: %s", rrEditado.Code, rrEditado.Body.String())
	}
	if idEditado := extrairIDAlarme(t, rrEditado); idEditado != id {
		t.Fatalf("conteudo editado devolveu %s, esperava %s", idEditado, id)
	}
	if total := totalAlarmes(t, srv, token); total != 2 {
		t.Fatalf("esperava 2 alarmes, veio %d", total)
	}
}

// TestAtivoForaDaIdentidadeDoConteudo: `ativo` e estado, nao identidade.
// Desligar um alarme e reenvia-lo do aparelho nao pode virar um segundo alarme
// na conta (o POST nao altera o estado — quem faz isso e o PUT).
func TestAtivoForaDaIdentidadeDoConteudo(t *testing.T) {
	srv := novoServidorTeste(t)
	token := registrarUsuario(t, srv, "Ativo", "ativoidem@teste.com", "segredo123")

	desligado := corpoAlarmeCompleto("Academia", "06:00")
	desligado["ativo"] = false
	rr := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", token, desligado)
	if rr.Code != http.StatusCreated {
		t.Fatalf("criacao esperava 201, recebeu %d: %s", rr.Code, rr.Body.String())
	}
	id := extrairIDAlarme(t, rr)

	ligado := corpoAlarmeCompleto("Academia", "06:00")
	ligado["ativo"] = true
	rr2 := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", token, ligado)
	if rr2.Code != http.StatusOK {
		t.Fatalf("mesmo conteudo com ativo diferente esperava 200, recebeu %d: %s",
			rr2.Code, rr2.Body.String())
	}
	if id2 := extrairIDAlarme(t, rr2); id2 != id {
		t.Fatalf("ativo entrou na identidade: criou %s, esperava %s", id2, id)
	}
	if total := totalAlarmes(t, srv, token); total != 1 {
		t.Fatalf("esperava 1 alarme, veio %d", total)
	}

	var resp struct {
		Data struct {
			Ativo bool `json:"ativo"`
		} `json:"data"`
	}
	_ = json.Unmarshal(rr2.Body.Bytes(), &resp)
	if resp.Data.Ativo {
		t.Fatalf("POST nao pode ligar um alarme existente: estado e do PUT")
	}
}

// TestCriacaoConcorrenteDoMesmoConteudoCriaUmSo: a checagem de conteudo roda
// na mesma secao critica do limite. Sem isso, N requisicoes simultaneas do
// mesmo payload (retry em paralelo do cliente, duas abas) passariam todas.
func TestCriacaoConcorrenteDoMesmoConteudoCriaUmSo(t *testing.T) {
	srv := novoServidorTeste(t)
	token := registrarUsuario(t, srv, "CorridaIdem", "corrida-idem@teste.com", "segredo123")

	payload := corpoAlarmeCompleto("Academia", "06:00")
	const concorrentes = 8
	var (
		wg      sync.WaitGroup
		mu      sync.Mutex
		criados []string
		reusos  int
	)
	for i := 0; i < concorrentes; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			rr := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", token, payload)
			mu.Lock()
			defer mu.Unlock()
			switch rr.Code {
			case http.StatusCreated:
				criados = append(criados, extrairIDAlarme(t, rr))
			case http.StatusOK:
				reusos++
			default:
				t.Errorf("status inesperado na corrida: %d %s", rr.Code, rr.Body.String())
			}
		}()
	}
	wg.Wait()

	if len(criados) != 1 || reusos != concorrentes-1 {
		t.Fatalf("esperava 1 criacao e %d reusos; obtive criados=%d reusos=%d",
			concorrentes-1, len(criados), reusos)
	}
	if total := totalAlarmes(t, srv, token); total != 1 {
		t.Fatalf("esperava 1 alarme apos a corrida, veio %d", total)
	}
}
