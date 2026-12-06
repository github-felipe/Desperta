package handler

import (
	"errors"
	"net/http"
	"net/mail"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/seu-usuario/desperta/backend/internal/auth"
	"github.com/seu-usuario/desperta/backend/internal/config"
	"github.com/seu-usuario/desperta/backend/internal/middleware"
	"github.com/seu-usuario/desperta/backend/internal/model"
	"github.com/seu-usuario/desperta/backend/internal/repository"
)

// AuthHandler concentra cadastro, login e leitura do perfil autenticado.
type AuthHandler struct {
	store   repository.Store
	cfg     config.Config
	limiter *middleware.LoginRateLimiter
}

// NovoAuthHandler instancia o handler de autenticacao.
func NovoAuthHandler(store repository.Store, cfg config.Config, limiter *middleware.LoginRateLimiter) *AuthHandler {
	return &AuthHandler{store: store, cfg: cfg, limiter: limiter}
}

type registerRequest struct {
	Nome  string `json:"nome"`
	Email string `json:"email"`
	Senha string `json:"senha"`
}

type loginRequest struct {
	Email string `json:"email"`
	Senha string `json:"senha"`
}

// hashSenhaFicticio e um hash bcrypt valido de uma senha que ninguem usa.
//
// Login precisa gastar o mesmo trabalho de bcrypt exista ou nao o e-mail. Com o
// curto-circuito `err != nil || !VerificarSenha(...)`, e-mail inexistente
// respondia sem tocar no bcrypt: a diferenca de tempo (~15ms vs ~10us) permitia
// enumerar contas cadastradas so cronometrando a resposta.
var hashSenhaFicticio = "$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy"

// Register cria uma nova conta e ja devolve o token JWT.
func (h *AuthHandler) Register(w http.ResponseWriter, r *http.Request) {
	var req registerRequest
	if err := decodificarJSON(r, &req); err != nil {
		escreverErroDecodificacao(w, err)
		return
	}

	nome := strings.TrimSpace(req.Nome)
	email := strings.ToLower(strings.TrimSpace(req.Email))

	if utf8.RuneCountInString(nome) < 2 || utf8.RuneCountInString(nome) > 80 {
		escreverErro(w, http.StatusBadRequest, "Nome deve ter entre 2 e 80 caracteres.")
		return
	}
	// ParseAddress valida a forma, mas aceita "Nome <a@b.com>" e devolve o
	// endereco real em addr.Address. Gravar a entrada crua criava conta com
	// e-mail diferente do que o usuario digitaria no login (conta orfa) e
	// burlava a unicidade: o mesmo endereco entrava duas vezes.
	addr, err := mail.ParseAddress(email)
	if err != nil || !strings.Contains(email, ".") {
		escreverErro(w, http.StatusBadRequest, "E-mail invalido.")
		return
	}
	email = strings.ToLower(addr.Address)
	// Politica adicional: so ASCII. "jose@exemplo.com" com acento passaria no
	// parser e divergiria de fluxos que normalizam IDN.
	if err := model.ValidarEmailAceito(email); err != nil {
		escreverErro(w, http.StatusBadRequest, "E-mail invalido.")
		return
	}
	// Politica adicional ao ParseAddress: so ASCII. "josé@exemplo.com" passaria
	// no parser e seria gravado, mas diverge de fluxos que normalizam IDN.
	if err := model.ValidarEmailAceito(email); err != nil {
		escreverErro(w, http.StatusBadRequest, "E-mail invalido.")
		return
	}
	if len(req.Senha) < 6 || len(req.Senha) > 72 {
		escreverErro(w, http.StatusBadRequest, "A senha deve ter entre 6 e 72 caracteres.")
		return
	}

	hash, err := auth.GerarHashSenha(req.Senha)
	if err != nil {
		escreverErro(w, http.StatusInternalServerError, "Erro ao processar senha.")
		return
	}

	usuario := model.Usuario{
		ID:        uuid.NewString(),
		Nome:      nome,
		Email:     email,
		SenhaHash: hash,
		CriadoEm:  time.Now().UTC().Format(time.RFC3339),
	}

	if err := h.store.CriarUsuario(r.Context(), usuario); err != nil {
		if errors.Is(err, repository.ErrConflito) {
			escreverErro(w, http.StatusConflict, "Ja existe uma conta cadastrada com este e-mail.")
			return
		}
		escreverErro(w, http.StatusInternalServerError, "Erro ao criar conta.")
		return
	}

	token, err := auth.GerarToken(h.cfg.JWTSecret, usuario.ID, usuario.Nome, usuario.Email, h.cfg.JWTTTLHours)
	if err != nil {
		escreverErro(w, http.StatusInternalServerError, "Erro ao gerar token.")
		return
	}

	escreverJSON(w, http.StatusCreated, map[string]any{
		"token": token,
		"usuario": map[string]string{
			"id":    usuario.ID,
			"nome":  usuario.Nome,
			"email": usuario.Email,
		},
	})
}

// Login valida e-mail/senha, aplica rate limit e devolve JWT.
func (h *AuthHandler) Login(w http.ResponseWriter, r *http.Request) {
	var req loginRequest
	if err := decodificarJSON(r, &req); err != nil {
		escreverErroDecodificacao(w, err)
		return
	}

	email := strings.ToLower(strings.TrimSpace(req.Email))
	if email == "" || req.Senha == "" {
		escreverErro(w, http.StatusBadRequest, "Informe e-mail e senha.")
		return
	}

	chave := middleware.ChaveLogin(r, email)
	if ok, espera := h.limiter.Permitido(chave); !ok {
		middleware.ResponderRateLimit(w, espera)
		return
	}

	usuario, err := h.store.BuscarUsuarioPorEmail(r.Context(), email)
	if err != nil && !errors.Is(err, repository.ErrNaoEncontrado) {
		// Falha de infraestrutura (timeout do DynamoDB, disco) nao e credencial
		// errada: colapsar em 401 fazia o usuario concluir que a senha esta
		// errada e nunca enxerga o 5xx. Tambem nao penaliza o rate limit, para
		// uma queda do banco nao bloquear a conta.
		escreverErro(w, http.StatusServiceUnavailable, "Servico temporariamente indisponivel. Tente novamente.")
		return
	}

	// bcrypt roda sempre, com o hash real ou com o ficticio: e-mail inexistente
	// nao pode responder mais rapido que e-mail existente (oraculo de
	// enumeracao de contas por tempo).
	hash := usuario.SenhaHash
	if err != nil {
		hash = hashSenhaFicticio
	}
	if !auth.VerificarSenha(hash, req.Senha) {
		h.limiter.RegistrarFalha(chave)
		escreverErro(w, http.StatusUnauthorized, "E-mail ou senha incorretos.")
		return
	}

	h.limiter.Limpar(chave)

	token, err := auth.GerarToken(h.cfg.JWTSecret, usuario.ID, usuario.Nome, usuario.Email, h.cfg.JWTTTLHours)
	if err != nil {
		escreverErro(w, http.StatusInternalServerError, "Erro ao gerar token.")
		return
	}

	escreverJSON(w, http.StatusOK, map[string]any{
		"token": token,
		"usuario": map[string]string{
			"id":    usuario.ID,
			"nome":  usuario.Nome,
			"email": usuario.Email,
		},
	})
}

// Me retorna os dados basicos do usuario autenticado (equivalente ao app-pessoa-me).
func (h *AuthHandler) Me(w http.ResponseWriter, r *http.Request) {
	claims, ok := middleware.ClaimsDoContexto(r.Context())
	if !ok {
		escreverErro(w, http.StatusUnauthorized, "Sessao invalida.")
		return
	}

	usuario, err := h.store.BuscarUsuarioPorID(r.Context(), claims.Subject)
	if err != nil {
		if errors.Is(err, repository.ErrNaoEncontrado) {
			escreverErro(w, http.StatusUnauthorized, "Usuario nao encontrado.")
			return
		}
		escreverErro(w, http.StatusInternalServerError, "Erro ao buscar perfil.")
		return
	}

	escreverJSON(w, http.StatusOK, map[string]string{
		"id":    usuario.ID,
		"nome":  usuario.Nome,
		"email": usuario.Email,
	})
}
