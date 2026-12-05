package handler

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
)

// erroCorpoExcedeLimite marca corpo maior que o permitido por LimitBody.
// Precisa ser um tipo (e nao so uma string) para o handler mapear ao status
// 413 do contrato sem inspecionar texto de mensagem.
var errCorpoExcedeLimite = errors.New("corpo da requisicao excede o limite permitido")

func escreverJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func escreverErro(w http.ResponseWriter, status int, msg string) {
	escreverJSON(w, status, map[string]string{"error": msg})
}

// escreverErroDecodificacao mapeia o erro de decode ao status HTTP correto:
// payload grande demais e 413 (e nao 400) porque o cliente pode reagir
// dividindo o corpo; JSON malformado continua 400.
func escreverErroDecodificacao(w http.ResponseWriter, err error) {
	if errors.Is(err, errCorpoExcedeLimite) {
		escreverErro(w, http.StatusRequestEntityTooLarge, err.Error())
		return
	}
	escreverErro(w, http.StatusBadRequest, err.Error())
}

func decodificarJSON(r *http.Request, destino any) error {
	// O net/http ja fecha o Body depois de servir a requisicao; nao ha defer
	// Close aqui de proposito (era redundante e lia como bug de double close).
	dec := json.NewDecoder(r.Body)
	if err := dec.Decode(destino); err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			return errCorpoExcedeLimite
		}
		return fmt.Errorf("JSON invalido")
	}
	return nil
}
