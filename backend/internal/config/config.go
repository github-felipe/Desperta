package config

import (
	"bufio"
	"fmt"
	"os"
	"strconv"
	"strings"
)

// Config centraliza as variaveis de ambiente usadas localmente e na AWS Lambda.
type Config struct {
	AppEnv        string
	Port          string
	JWTSecret     string
	JWTTTLHours   int
	StorageDriver string
	LocalDataFile string
	DynamoDBTable string
	CORSOrigin    string
	IsLambda      bool
}

// Carregar le o arquivo .env (apenas fora da Lambda) e aplica valores padrao.
func Carregar() (Config, error) {
	isLambda := os.Getenv("AWS_LAMBDA_FUNCTION_NAME") != ""
	if !isLambda {
		carregarArquivoEnv(".env")
	}

	ttl, err := strconv.Atoi(envOr("JWT_TTL_HOURS", "24"))
	if err != nil || ttl <= 0 {
		ttl = 24
	}

	cfg := Config{
		AppEnv:        envOr("APP_ENV", "dev"),
		Port:          envOr("PORT", "8080"),
		JWTSecret:     os.Getenv("JWT_SECRET"),
		JWTTTLHours:   ttl,
		StorageDriver: strings.ToLower(envOr("STORAGE_DRIVER", "file")),
		LocalDataFile: envOr("LOCAL_DATA_FILE", "data/desperta.json"),
		DynamoDBTable: envOr("DYNAMODB_TABLE", "desperta"),
		CORSOrigin:    envOr("CORS_ORIGIN", "*"),
		IsLambda:      isLambda,
	}

	if cfg.IsLambda && len(cfg.JWTSecret) < 32 {
		return Config{}, fmt.Errorf("JWT_SECRET deve ter pelo menos 32 caracteres na AWS Lambda")
	}
	if cfg.JWTSecret == "" {
		return Config{}, fmt.Errorf("JWT_SECRET nao definida: configure no arquivo .env ou nas variaveis de ambiente")
	}

	return cfg, nil
}

func envOr(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func carregarArquivoEnv(path string) {
	f, err := os.Open(path)
	if err != nil {
		return
	}
	defer f.Close()

	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		k, v, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		k = strings.TrimSpace(k)
		v = strings.Trim(strings.TrimSpace(v), `"'`)
		if os.Getenv(k) == "" {
			_ = os.Setenv(k, v)
		}
	}
}
