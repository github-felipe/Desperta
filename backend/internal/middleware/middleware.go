package middleware

import (
	"context"
	"encoding/json"
	"math"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/seu-usuario/desperta/backend/internal/auth"
)

type ctxKey string

const claimsKey ctxKey = "desperta_claims"

// ClaimsDoContexto extrai o usuario autenticado colocado pelo middleware Autenticar.
func ClaimsDoContexto(ctx context.Context) (*auth.Claims, bool) {
	claims, ok := ctx.Value(claimsKey).(*auth.Claims)
	return claims, ok
}

// CORS adiciona cabecalhos de acesso cruzado e trata preflight OPTIONS.
func CORS(origin string) func(http.Handler) http.Handler {
	if origin == "" {
		origin = "*"
	}
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
			w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
			if r.Method == http.MethodOptions {
				w.WriteHeader(http.StatusNoContent)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

// LimitBody restringe o tamanho maximo de payload JSON (protege memoria e banco).
func LimitBody(maxBytes int64) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Body != nil {
				r.Body = http.MaxBytesReader(w, r.Body, maxBytes)
			}
			next.ServeHTTP(w, r)
		})
	}
}

// Autenticar exige um Bearer JWT valido no cabecalho Authorization.
func Autenticar(secret string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			header := strings.TrimSpace(r.Header.Get("Authorization"))
			const prefix = "Bearer "
			if !strings.HasPrefix(header, prefix) {
				escreverErroMiddleware(w, http.StatusUnauthorized, "Token ausente ou invalido.")
				return
			}
			tokenStr := strings.TrimSpace(strings.TrimPrefix(header, prefix))
			claims, err := auth.ValidarToken(secret, tokenStr)
			if err != nil {
				escreverErroMiddleware(w, http.StatusUnauthorized, "Sessao expirada ou token invalido.")
				return
			}
			ctx := context.WithValue(r.Context(), claimsKey, claims)
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}

type tentativa struct {
	falhas        int
	bloqueadoAte  time.Time
	ultimaTentava time.Time
}

// LoginRateLimiter bloqueia temporariamente apos excesso de senhas erradas.
type LoginRateLimiter struct {
	mu            sync.Mutex
	maxFails      int
	janela        time.Duration
	entradas      map[string]tentativa
	ultimaLimpeza time.Time
}

// NovoLoginRateLimiter cria um limitador (ex: 5 falhas em 15 minutos).
func NovoLoginRateLimiter(maxFails int, janela time.Duration) *LoginRateLimiter {
	return &LoginRateLimiter{
		maxFails: maxFails,
		janela:   janela,
		entradas: make(map[string]tentativa),
	}
}

// Permitido retorna true se a chave ainda pode tentar login, ou o tempo restante de espera.
func (l *LoginRateLimiter) Permitido(chave string) (bool, time.Duration) {
	l.mu.Lock()
	defer l.mu.Unlock()

	agora := time.Now()
	// Limpeza oportunista: no maximo uma varredura por janela, para o mapa nao
	// crescer sem limite em processos de vida longa (dev e Lambda quente).
	if agora.Sub(l.ultimaLimpeza) > l.janela {
		l.limparExpiradas(agora)
	}

	t, ok := l.entradas[chave]
	if !ok {
		return true, 0
	}
	if !t.bloqueadoAte.IsZero() {
		if agora.Before(t.bloqueadoAte) {
			return false, time.Until(t.bloqueadoAte)
		}
		delete(l.entradas, chave)
		return true, 0
	}
	if agora.Sub(t.ultimaTentava) > l.janela {
		delete(l.entradas, chave)
	}
	return true, 0
}

// RegistrarFalha incrementa o contador de erros e ativa bloqueio ao atingir o limite.
func (l *LoginRateLimiter) RegistrarFalha(chave string) {
	l.mu.Lock()
	defer l.mu.Unlock()

	agora := time.Now()
	t := l.entradas[chave]
	if agora.Sub(t.ultimaTentava) > l.janela {
		t = tentativa{}
	}
	t.falhas++
	t.ultimaTentava = agora
	if t.falhas >= l.maxFails {
		t.bloqueadoAte = agora.Add(l.janela)
	}
	l.entradas[chave] = t
}

// Limpar remove o historico de falhas apos um login bem-sucedido.
func (l *LoginRateLimiter) Limpar(chave string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.entradas, chave)
}

// limparExpiradas descarta entradas que ja nao bloqueiam ninguem. Chamada no
// maximo a cada `janela`: sem isso o mapa so crescia — cada e-mail consultado
// deixava uma entrada permanente, e um atacante que varre enderecos inflava a
// memoria da Lambda sem limite.
//
// O chamador ja precisa segurar l.mu.
func (l *LoginRateLimiter) limparExpiradas(agora time.Time) {
	for chave, t := range l.entradas {
		bloqueioVencido := t.bloqueadoAte.IsZero() || agora.After(t.bloqueadoAte)
		if bloqueioVencido && agora.Sub(t.ultimaTentava) > l.janela {
			delete(l.entradas, chave)
		}
	}
	l.ultimaLimpeza = agora
}

// ChaveLogin monta um identificador combinando IP e email normalizado.
//
// O e-mail entra na chave para que um atacante num IP compartilhado (NAT,
// escola, operadora) nao derrube o dono legitimo da conta: sem ele, 5 chutes
// errados contra um e-mail bloqueavam aquele IP para TODOS os e-mails.
func ChaveLogin(r *http.Request, email string) string {
	host := r.RemoteAddr
	if ip, _, err := net.SplitHostPort(r.RemoteAddr); err == nil {
		host = ip
	}
	return host + "|" + strings.ToLower(strings.TrimSpace(email))
}

// ChaveLoginPorEmail agrupa so por e-mail, sem IP: e o que protege a conta
// quando o ataque vem de muitos IPs (o limite por IP nao ve o padrao).
func ChaveLoginPorEmail(email string) string {
	return "email|" + strings.ToLower(strings.TrimSpace(email))
}

// ResponderRateLimit envia 429 com cabecalho Retry-After em segundos.
func ResponderRateLimit(w http.ResponseWriter, espera time.Duration) {
	segundos := int(math.Ceil(espera.Seconds()))
	if segundos < 1 {
		segundos = 1
	}
	w.Header().Set("Retry-After", strconv.Itoa(segundos))
	escreverErroMiddleware(w, http.StatusTooManyRequests, "Muitas tentativas de login. Aguarde antes de tentar novamente.")
}

func escreverErroMiddleware(w http.ResponseWriter, status int, msg string) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]string{"error": msg})
}
