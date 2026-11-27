package server

import (
	"net/http"
	"time"

	"github.com/seu-usuario/desperta/backend/internal/config"
	"github.com/seu-usuario/desperta/backend/internal/handler"
	"github.com/seu-usuario/desperta/backend/internal/middleware"
	"github.com/seu-usuario/desperta/backend/internal/repository"
)

// NovoRouter monta todas as rotas HTTP com CORS, limite de payload e autenticacao JWT.
func NovoRouter(store repository.Store, cfg config.Config) http.Handler {
	mux := http.NewServeMux()
	limiter := middleware.NovoLoginRateLimiter(5, 15*time.Minute)

	authH := handler.NovoAuthHandler(store, cfg, limiter)
	alarmeH := handler.NovoAlarmeHandler(store)
	proteger := middleware.Autenticar(cfg.JWTSecret)

	mux.HandleFunc("GET /health", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"status":"ok","service":"desperta-api"}`))
	})

	// Rotas publicas
	mux.HandleFunc("POST /v1/auth/register", authH.Register)
	mux.HandleFunc("POST /v1/auth/login", authH.Login)

	// Rotas protegidas por Bearer JWT
	mux.Handle("GET /v1/me", proteger(http.HandlerFunc(authH.Me)))
	mux.Handle("GET /v1/alarmes", proteger(http.HandlerFunc(alarmeH.Listar)))
	mux.Handle("POST /v1/alarmes", proteger(http.HandlerFunc(alarmeH.Criar)))
	mux.Handle("GET /v1/alarmes/{id}", proteger(http.HandlerFunc(alarmeH.Buscar)))
	mux.Handle("PUT /v1/alarmes/{id}", proteger(http.HandlerFunc(alarmeH.Editar)))
	mux.Handle("DELETE /v1/alarmes/{id}", proteger(http.HandlerFunc(alarmeH.Excluir)))

	// 16 KB de limite maximo por requisicao para proteger a Lambda e o DynamoDB
	handlerFinal := middleware.LimitBody(16 * 1024)(mux)
	handlerFinal = middleware.CORS(cfg.CORSOrigin)(handlerFinal)
	return handlerFinal
}
