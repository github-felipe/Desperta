package handler

import (
	"errors"
	"net/http"
	"time"

	"github.com/google/uuid"
	"github.com/seu-usuario/desperta/backend/internal/middleware"
	"github.com/seu-usuario/desperta/backend/internal/model"
	"github.com/seu-usuario/desperta/backend/internal/repository"
)

const limiteAlarmesPorUsuario = 30

// AlarmeHandler implementa o CRUD completo de despertadores do usuario autenticado.
type AlarmeHandler struct {
	store repository.Store
}

// NovoAlarmeHandler cria o handler de alarmes.
func NovoAlarmeHandler(store repository.Store) *AlarmeHandler {
	return &AlarmeHandler{store: store}
}

// Listar retorna todos os despertadores nao excluidos do usuario logado.
func (h *AlarmeHandler) Listar(w http.ResponseWriter, r *http.Request) {
	claims, ok := middleware.ClaimsDoContexto(r.Context())
	if !ok {
		escreverErro(w, http.StatusUnauthorized, "Sessao invalida.")
		return
	}

	alarmes, err := h.store.ListarAlarmes(r.Context(), claims.Subject)
	if err != nil {
		escreverErro(w, http.StatusInternalServerError, "Erro ao listar despertadores.")
		return
	}

	escreverJSON(w, http.StatusOK, map[string]any{
		"data": alarmes,
		"meta": map[string]int{"total": len(alarmes)},
	})
}

// Buscar retorna o detalhe de um despertador ativo do usuario.
//
// Alarme excluido responde 404, igual a Editar/Excluir: o DELETE promete
// remocao e devolver o registro em seguida contradiz o contrato — o mesmo GET
// entregava um recurso que todos os outros verbos tratam como inexistente.
// Auditoria de exclusao nao pertence a rota do usuario; se for necessaria,
// precisa de rota administrativa propria.
func (h *AlarmeHandler) Buscar(w http.ResponseWriter, r *http.Request) {
	claims, ok := middleware.ClaimsDoContexto(r.Context())
	if !ok {
		escreverErro(w, http.StatusUnauthorized, "Sessao invalida.")
		return
	}

	id := r.PathValue("id")
	alarme, err := h.store.BuscarAlarme(r.Context(), claims.Subject, id)
	if err != nil {
		if errors.Is(err, repository.ErrNaoEncontrado) {
			escreverErro(w, http.StatusNotFound, "Despertador nao encontrado.")
			return
		}
		escreverErro(w, http.StatusInternalServerError, "Erro ao buscar despertador.")
		return
	}
	if alarme.Excluido {
		escreverErro(w, http.StatusNotFound, "Despertador nao encontrado.")
		return
	}

	escreverJSON(w, http.StatusOK, map[string]any{"data": alarme})
}

// Criar cadastra um despertador vinculado ao usuario do JWT.
//
// A criacao e IDEMPOTENTE POR CONTEUDO: se o usuario ja tem um alarme ativo com
// a mesma assinatura (horario, rotulo, dias, desafios+opcoes, audio, soneca e
// limite), o registro existente e devolvido com 200 e o id original — nada e
// gravado. Conteudo novo responde 201.
//
// O 200 no replay nao e detalhe cosmetico: o cliente usa o status para saber se
// precisa reconciliar o id local com o da conta. O id devolvido e o mesmo da
// primeira chamada, entao um reenvio pode atualizar o registro local sem medo.
func (h *AlarmeHandler) Criar(w http.ResponseWriter, r *http.Request) {
	claims, ok := middleware.ClaimsDoContexto(r.Context())
	if !ok {
		escreverErro(w, http.StatusUnauthorized, "Sessao invalida.")
		return
	}

	var in model.AlarmeInput
	if err := decodificarJSON(r, &in); err != nil {
		escreverErroDecodificacao(w, err)
		return
	}

	now := time.Now().UTC().Format(time.RFC3339)

	// O payload e resolvido sobre um alarme vazio com a identidade ja definida:
	// campo ausente cai no default (rotulo "Despertador", soneca 5, audio
	// system_default) e campo presente sobrepoe.
	alarme, err := in.AplicarEm(model.Alarme{
		ID:           "alm_" + uuid.NewString()[:8],
		UsuarioID:    claims.Subject,
		Ativo:        true, // default da criacao: ativo, salvo `ativo:false` explicito
		Excluido:     false,
		CriadoEm:     now,
		AtualizadoEm: now,
	})
	if err != nil {
		escreverErro(w, http.StatusBadRequest, err.Error())
		return
	}

	// Limite conferido, idempotencia por conteudo e gravacao na mesma operacao do
	// store (CriarAlarmeComLimite): contar aqui antes de criar era o TOCTOU do
	// bug 01 — duas requisicoes concorrentes liam 29 e ambas gravavam.
	resultado, err := h.store.CriarAlarmeComLimite(r.Context(), alarme, limiteAlarmesPorUsuario)
	if err != nil {
		if errors.Is(err, repository.ErrLimiteAtingido) {
			escreverErro(w, http.StatusBadRequest, "Limite maximo de 30 despertadores por conta atingido.")
			return
		}
		escreverErro(w, http.StatusInternalServerError, "Erro ao criar despertador.")
		return
	}

	if !resultado.Criado {
		// Replay de conteudo: 200 com o registro que ja existia. O corpo e o
		// registro inteiro (nao o payload da requisicao) porque o cliente vai
		// usa-lo para adotar o id do servidor.
		escreverJSON(w, http.StatusOK, map[string]any{
			"data":    resultado.Alarme,
			"message": "Despertador ja existia com este conteudo.",
		})
		return
	}

	escreverJSON(w, http.StatusCreated, map[string]any{
		"data":    resultado.Alarme,
		"message": "Despertador criado com sucesso.",
	})
}

// Editar atualiza configuracoes, desafios ou status ativo de um despertador.
func (h *AlarmeHandler) Editar(w http.ResponseWriter, r *http.Request) {
	claims, ok := middleware.ClaimsDoContexto(r.Context())
	if !ok {
		escreverErro(w, http.StatusUnauthorized, "Sessao invalida.")
		return
	}

	id := r.PathValue("id")
	atual, err := h.store.BuscarAlarme(r.Context(), claims.Subject, id)
	if err != nil || atual.Excluido {
		if err == nil || errors.Is(err, repository.ErrNaoEncontrado) {
			escreverErro(w, http.StatusNotFound, "Despertador nao encontrado.")
			return
		}
		escreverErro(w, http.StatusInternalServerError, "Erro ao buscar despertador.")
		return
	}

	var in model.AlarmeInput
	if err := decodificarJSON(r, &in); err != nil {
		escreverErroDecodificacao(w, err)
		return
	}

	// Merge sobre o registro atual: campo omitido preserva o valor gravado.
	// Antes o handler reconstruia o alarme do zero e o PUT parcial apagava
	// dias_semana, soneca_minutos, limite_sonecas, audio e desafios.
	//
	// A edicao usa AplicarEmEdicao (tolerante a `opcoes` legadas) de proposito:
	// o app reenvia o alarme inteiro, entao um alarme gravado pelo backend
	// antigo com {"foo":123} voltaria 400 em todo PUT — switch, horario, rotulo
	// — e a conta ficaria somente-leitura. Chave desconhecida e descartada aqui
	// (e o registro saneado e regravado); na criacao continua 400.
	atualizado, err := in.AplicarEmEdicao(atual)
	if err != nil {
		escreverErro(w, http.StatusBadRequest, err.Error())
		return
	}
	atualizado.AtualizadoEm = time.Now().UTC().Format(time.RFC3339)

	if err := h.store.AtualizarAlarme(r.Context(), atualizado); err != nil {
		if errors.Is(err, repository.ErrNaoEncontrado) {
			escreverErro(w, http.StatusNotFound, "Despertador nao encontrado.")
			return
		}
		escreverErro(w, http.StatusInternalServerError, "Erro ao atualizar despertador.")
		return
	}

	escreverJSON(w, http.StatusOK, map[string]any{"data": atualizado})
}

// Excluir realiza exclusao logica (excluido = true, ativo = false).
func (h *AlarmeHandler) Excluir(w http.ResponseWriter, r *http.Request) {
	claims, ok := middleware.ClaimsDoContexto(r.Context())
	if !ok {
		escreverErro(w, http.StatusUnauthorized, "Sessao invalida.")
		return
	}

	id := r.PathValue("id")
	agora := time.Now().UTC().Format(time.RFC3339)
	if err := h.store.InativarAlarme(r.Context(), claims.Subject, id, agora); err != nil {
		if errors.Is(err, repository.ErrNaoEncontrado) {
			escreverErro(w, http.StatusNotFound, "Despertador nao encontrado.")
			return
		}
		escreverErro(w, http.StatusInternalServerError, "Erro ao remover despertador.")
		return
	}

	escreverJSON(w, http.StatusOK, map[string]string{
		"message": "Despertador removido com sucesso.",
	})
}
