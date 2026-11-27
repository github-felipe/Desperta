package main

import (
	"context"
	"log"
	"net/http"
	"time"

	"github.com/aws/aws-lambda-go/lambda"
	"github.com/awslabs/aws-lambda-go-api-proxy/httpadapter"
	"github.com/seu-usuario/desperta/backend/internal/config"
	"github.com/seu-usuario/desperta/backend/internal/repository"
	"github.com/seu-usuario/desperta/backend/internal/server"
)

func main() {
	cfg, err := config.Carregar()
	if err != nil {
		log.Fatalf("erro de configuracao: %v", err)
	}

	ctx := context.Background()
	var store repository.Store

	switch cfg.StorageDriver {
	case "dynamodb":
		store, err = repository.NovoDynamoDBStore(ctx, cfg.DynamoDBTable)
		if err != nil {
			log.Fatalf("erro ao conectar ao DynamoDB: %v", err)
		}
	default:
		store, err = repository.NovoFileStore(cfg.LocalDataFile)
		if err != nil {
			log.Fatalf("erro ao iniciar armazenamento local: %v", err)
		}
	}

	router := server.NovoRouter(store, cfg)

	if cfg.IsLambda {
		adapter := httpadapter.NewV2(router)
		lambda.Start(adapter.ProxyWithContext)
		return
	}

	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           router,
		ReadHeaderTimeout: 5 * time.Second,
	}
	log.Printf("Desperta API ouvindo em http://localhost:%s (driver=%s)", cfg.Port, cfg.StorageDriver)
	if err := srv.ListenAndServe(); err != nil {
		log.Fatalf("erro no servidor HTTP: %v", err)
	}
}
