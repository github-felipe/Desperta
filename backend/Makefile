.PHONY: run test build-lambda build-DespertaApiFunction clean

run:
	go run ./cmd/api

test:
	go test -v ./...

# Build local do binario de deploy (grava ./bootstrap na raiz do modulo).
build-lambda:
	GOOS=linux GOARCH=arm64 CGO_ENABLED=0 go build -tags lambda.norpc -o bootstrap ./cmd/api

# Alvo exigido pelo `BuildMethod: makefile` do SAM: o nome tem que ser
# exatamente `build-<LogicalId>` do template.yaml. O SAM chama este alvo com
# ARTIFACTS_DIR apontando para a pasta que ele empacota, e espera o binario
# `bootstrap` ali dentro. Sem GOOS=linux/GOARCH=arm64 o binario sairia para a
# maquina local e a Lambda falharia com "exec format error".
build-DespertaApiFunction:
	GOOS=linux GOARCH=arm64 CGO_ENABLED=0 go build -tags lambda.norpc -o $(ARTIFACTS_DIR)/bootstrap ./cmd/api

clean:
	rm -f bootstrap
	rm -rf .aws-sam
