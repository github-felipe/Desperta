package handler

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
)

// errCorpoExcedeLimite marca corpo maior que o permitido por LimitBody.
// Precisa ser um typo (e nao so uma string) para o handler mapear ao status
// 413 do contrato sem inspecionar texto de mensagem.
var errCorpoExcedeLimite = errors.New("corpo da requisicao excede o limite permitido")

// errJSONInvalido cobre JSON malformado e corpo com conteudo extra depois do
// primeiro objeto — os dois sao erro do cliente e viram 400.
var errJSONInvalido = errors.New("JSON invalido")

func escreverJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func escreverErro(w http.ResponseWriter, status int, msg string) {
	escreverJSON(w, status, map[string]string{"error": msg})
}

// escreverErroDecodificacao mapeia o erro de decode ao status HTTP correto:
// payload grande demais vira 413 (o cliente pode reagir dividindo o corpo);
// JSON malformado continua 400.
func escreverErroDecodificacao(w http.ResponseWriter, err error) {
	if errors.Is(err, errCorpoExcedeLimite) {
		escreverErro(w, http.StatusRequestEntityTooLarge, err.Error())
		return
	}
	escreverErro(w, http.StatusBadRequest, err.Error())
}

// decodificarJSON exige exatamente um objeto JSON no corpo.
//
// O Decode unico aceitava lixo depois do objeto: `{"rotulo":"A"}{"rotulo":"B"}`
// gravava A e ignorava B em silencio, e `{...} lixo` respondia 201. Um cliente
// que concatena payloads (retry, script mal montado) recebia sucesso sem que o
// segundo objeto fosse sequer lido. Aqui o segundo Decode precisa devolver EOF.
func decodificarJSON(r *http.Request, destino any) error {
	// O net/http ja fecha o Body depois de servir a requisicao; nao ha defer
	// Close aqui de proposito.
	dec := json.NewDecoder(r.Body)
	if err := dec.Decode(destino); err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			return errCorpoExcedeLimite
		}
		return errJSONInvalido
	}

	// Qualquer coisa alem de EOF significa conteudo extra no corpo -> 400.
	if err := dec.Decode(new(json.RawMessage)); !errors.Is(err, io.EOF) {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			return errCorpoExcedeLimite
		}
		return fmt.Errorf("%w: envie apenas um objeto JSON por requisicao", errJSONInvalido)
	}

	return nil
}
