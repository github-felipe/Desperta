package handler_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"sync"
	"testing"
)

// TestLimiteAlarmesNaoEhBypassavelPorCorrida pina o bug 01: com 29 alarmes,
// criacoes concorrentes nao podem gravar alem de 30. Roda varias rodadas com
// usuario novo e burst simultaneo para a corrida nao passar despercebida.
func TestLimiteAlarmesNaoEhBypassavelPorCorrida(t *testing.T) {
	srv := novoServidorTeste(t)

	const (
		rodadas      = 5
		concorrentes = 32
	)
	for r := 0; r < rodadas; r++ {
		token := registrarUsuario(t, srv, "Corrida", fmt.Sprintf("corrida%d@teste.com", r), "segredo123")

		for i := 0; i < 29; i++ {
			rr := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", token, corpoAlarmeValido("06:30"))
			if rr.Code != http.StatusCreated {
				t.Fatalf("criacao %d esperava 201, recebeu %d: %s", i+1, rr.Code, rr.Body.String())
			}
		}

		var (
			wg      sync.WaitGroup
			mu      sync.Mutex
			criados int
		)
		largada := make(chan struct{})
		for i := 0; i < concorrentes; i++ {
			wg.Add(1)
			go func() {
				defer wg.Done()
				<-largada
				rr := fazerReq(t, srv, http.MethodPost, "/v1/alarmes", token, corpoAlarmeValido("07:00"))
				mu.Lock()
				defer mu.Unlock()
				switch rr.Code {
				case http.StatusCreated:
					criados++
				case http.StatusBadRequest:
				default:
					t.Errorf("status inesperado na corrida: %d %s", rr.Code, rr.Body.String())
				}
			}()
		}
		close(largada)
		wg.Wait()

		if criados != 1 {
			t.Fatalf("rodada %d: esperava exatamente 1 criacao aceita, obtive %d (total gravado %d, limite 30)",
				r, criados, 29+criados)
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
