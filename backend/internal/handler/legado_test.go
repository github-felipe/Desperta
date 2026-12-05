package handler_test

import (
	"encoding/json"
	"net/http"
	"testing"
)

// TestPUTLegadoComOpcoesDesconhecidasSana pina o QA R7: alarmes gravados pelo
// backend antigo tem `opcoes` fora do contrato ({"foo":123}) e o app reenvia o
// alarme inteiro no PUT. Recusar deixava a conta somente-leitura — ligar/desligar
// o switch, mudar horario e salvar davam 400 culpando uma opcao que o usuario
// nunca digitou. Politica: no PUT a chave desconhecida e descartada (200,
// registro saneado); no POST continua 400.
func TestPUTLegadoComOpcoesDesconhecidasSana(t *testing.T) {
	srv := novoServidorTeste(t)
	token := registrarUsuario(t, srv, "Legado", "legado@teste.com", "segredo123")

	criar := corpoAlarmeMinimo("06:30")
	criar["desafios"] = []map[string]any{{
		"categoria": "matematica", "tipo": "aritmetica", "quantidade": 1,
		"dificuldade": "facil", "opcoes": map[string]any{"incluir_subtracao": true},
	}}
	rr := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", token, criar)
	if rr.Code != http.StatusCreated {
		t.Fatalf("criacao inicial esperava 201, recebeu %d: %s", rr.Code, rr.Body.String())
	}
	id := extrairIDAlarme(t, rr)

	// O PUT reenvia o alarme inteiro como o app faz (TelaAlarmes.alternarAtivo
	// manda desafios do servidor), agora com a chave legada no meio.
	put := map[string]any{
		"rotulo":  "Legado",
		"horario": "07:15",
		"ativo":   false,
		"desafios": []map[string]any{{
			"categoria": "matematica", "tipo": "aritmetica", "quantidade": 1,
			"dificuldade": "facil",
			"opcoes":      map[string]any{"foo": float64(123), "incluir_subtracao": true},
		}},
	}
	rrPut := fazerReq(t, srv, http.MethodPut, "/v1/alarmes/"+id, token, put)
	if rrPut.Code != http.StatusOK {
		t.Fatalf("R7: PUT de alarme legado deveria ser aceito e sanear, recebeu %d: %s",
			rrPut.Code, rrPut.Body.String())
	}

	var resp struct {
		Data struct {
			Horario  string `json:"horario"`
			Ativo    bool   `json:"ativo"`
			Desafios []struct {
				Opcoes map[string]any `json:"opcoes"`
			} `json:"desafios"`
		} `json:"data"`
	}
	if err := json.Unmarshal(rrPut.Body.Bytes(), &resp); err != nil {
		t.Fatalf("resposta do PUT invalida: %v (%s)", err, rrPut.Body.String())
	}
	if resp.Data.Horario != "07:15" || resp.Data.Ativo {
		t.Fatalf("PUT legado nao aplicou horario/ativo: horario=%q ativo=%v",
			resp.Data.Horario, resp.Data.Ativo)
	}
	if len(resp.Data.Desafios) != 1 {
		t.Fatalf("esperava 1 desafio preservado, veio %d", len(resp.Data.Desafios))
	}
	opcoes := resp.Data.Desafios[0].Opcoes
	if _, ficou := opcoes["foo"]; ficou {
		t.Fatalf("R7: chave desconhecida `foo` deveria ter sido descartada, opcoes=%v", opcoes)
	}
	if v, ok := opcoes["incluir_subtracao"].(bool); !ok || !v {
		t.Fatalf("R7: opcao valida `incluir_subtracao` foi perdida no saneamento: %v", opcoes)
	}

	// O registro saneado persiste: um segundo PUT (agora sem residuo) segue 200.
	put["desafios"].([]map[string]any)[0]["opcoes"] = map[string]any{"incluir_subtracao": true}
	if rr2 := fazerReq(t, srv, http.MethodPut, "/v1/alarmes/"+id, token, put); rr2.Code != http.StatusOK {
		t.Fatalf("PUT subsequente deveria continuar 200, recebeu %d: %s", rr2.Code, rr2.Body.String())
	}
}

// TestPUTLegadoAindaRejeitaValorDeTipoErrado garante que o saneamento do PUT
// nao virou "aceita qualquer coisa": chave CONHECIDA com valor do tipo errado
// e bug ativo do cliente e continua 400.
func TestPUTLegadoAindaRejeitaValorDeTipoErrado(t *testing.T) {
	srv := novoServidorTeste(t)
	token := registrarUsuario(t, srv, "TipoErrado", "tipoerrado@teste.com", "segredo123")

	criar := corpoAlarmeMinimo("06:30")
	criar["desafios"] = []map[string]any{{
		"categoria": "matematica", "tipo": "aritmetica", "quantidade": 1,
		"dificuldade": "facil", "opcoes": map[string]any{"incluir_subtracao": true},
	}}
	rr := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", token, criar)
	if rr.Code != http.StatusCreated {
		t.Fatalf("criacao inicial esperava 201, recebeu %d: %s", rr.Code, rr.Body.String())
	}
	id := extrairIDAlarme(t, rr)

	put := map[string]any{
		"horario": "07:15",
		"desafios": []map[string]any{{
			"categoria": "matematica", "tipo": "aritmetica", "quantidade": 1,
			"dificuldade": "facil",
			"opcoes":      map[string]any{"incluir_subtracao": "sim"},
		}},
	}
	if rrPut := fazerReq(t, srv, http.MethodPut, "/v1/alarmes/"+id, token, put); rrPut.Code != http.StatusBadRequest {
		t.Fatalf("PUT com valor de tipo errado deveria continuar 400, recebeu %d: %s",
			rrPut.Code, rrPut.Body.String())
	}
}

// TestPOSTAindaRejeitaOpcaoDesconhecida confirma que a tolerancia e exclusiva
// da edicao: na criacao, chave fora do contrato continua 400.
func TestPOSTAindaRejeitaOpcaoDesconhecida(t *testing.T) {
	srv := novoServidorTeste(t)
	token := registrarUsuario(t, srv, "POSTEstrito", "postestrito@teste.com", "segredo123")

	payload := corpoAlarmeMinimo("06:30")
	payload["desafios"] = []map[string]any{{
		"categoria": "matematica", "tipo": "aritmetica", "quantidade": 1,
		"dificuldade": "facil", "opcoes": map[string]any{"foo": 123},
	}}
	if rr := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", token, payload); rr.Code != http.StatusBadRequest {
		t.Fatalf("POST com opcao desconhecida deveria continuar 400, recebeu %d: %s",
			rr.Code, rr.Body.String())
	}
}
