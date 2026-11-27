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

// Buscar retorna o detalhe de um despertador do usuario (inclusive inativo para auditoria).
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

	escreverJSON(w, http.StatusOK, map[string]any{"data": alarme})
}

// Criar cadastra um novo despertador vinculado ao usuario do JWT.
func (h *AlarmeHandler) Criar(w http.ResponseWriter, r *http.Request) {
	claims, ok := middleware.ClaimsDoContexto(r.Context())
	if !ok {
		escreverErro(w, http.StatusUnauthorized, "Sessao invalida.")
		return
	}

	var in model.AlarmeInput
	if err := decodificarJSON(r, &in); err != nil {
		escreverErro(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := in.NormalizarEValidar(); err != nil {
		escreverErro(w, http.StatusBadRequest, err.Error())
		return
	}

	existentes, err := h.store.ListarAlarmes(r.Context(), claims.Subject)
	if err != nil {
		escreverErro(w, http.StatusInternalServerError, "Erro ao verificar limite de despertadores.")
		return
	}
	if len(existentes) >= limiteAlarmesPorUsuario {
		escreverErro(w, http.StatusBadRequest, "Limite maximo de 30 despertadores por conta atingido.")
		return
	}

	ativo := true
	if in.Ativo != nil {
		ativo = *in.Ativo
	}
	agora := time.Now().UTC().Format(time.RFC3339)

	alarme := model.Alarme{
		ID:            "alm_" + uuid.NewString()[:8],
		UsuarioID:     claims.Subject,
		Rotulo:        in.Rotulo,
		Horario:       in.Horario,
		DiasSemana:    in.DiasSemana,
		Ativo:         ativo,
		Excluido:      false,
		SonecaMinutos: in.SonecaMinutos,
		LimiteSonecas: in.LimiteSonecas,
		Audio:         in.Audio,
		AudioNome:     in.AudioNome,
		Desafios:      in.Desafios,
		CriadoEm:      agora,
		AtualizadoEm:  agora,
	}

	if err := h.store.CriarAlarme(r.Context(), alarme); err != nil {
		escreverErro(w, http.StatusInternalServerError, "Erro ao criar despertador.")
		return
	}

	escreverJSON(w, http.StatusCreated, map[string]any{
		"data":    alarme,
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
		escreverErro(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := in.NormalizarEValidar(); err != nil {
		escreverErro(w, http.StatusBadRequest, err.Error())
		return
	}

	ativo := atual.Ativo
	if in.Ativo != nil {
		ativo = *in.Ativo
	}

	atualizado := model.Alarme{
		ID:            atual.ID,
		UsuarioID:     atual.UsuarioID,
		Rotulo:        in.Rotulo,
		Horario:       in.Horario,
		DiasSemana:    in.DiasSemana,
		Ativo:         ativo,
		Excluido:      false,
		SonecaMinutos: in.SonecaMinutos,
		LimiteSonecas: in.LimiteSonecas,
		Audio:         in.Audio,
		AudioNome:     in.AudioNome,
		Desafios:      in.Desafios,
		CriadoEm:      atual.CriadoEm,
		AtualizadoEm:  time.Now().UTC().Format(time.RFC3339),
	}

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
