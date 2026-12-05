.PHONY: run test test-race build-lambda build-DespertaApiFunction clean

run:
	go run ./cmd/api

test:
	go test -v ./...

# Gate minimo para codigo concorrente (LoginRateLimiter, FileStore).
test-race:
	go test -race ./...

build-lambda:
	GOOS=linux GOARCH=arm64 CGO_ENABLED=0 go build -tags lambda.norpc -o bootstrap ./cmd/api

# Alvo chamado pelo `sam build` (BuildMethod: makefile no template.yaml).
# O SAM exporta ARTIFACTS_DIR; o binario precisa se chamar bootstrap por causa
# do Handler: bootstrap no runtime provided.al2023.
build-DespertaApiFunction:
	GOOS=linux GOARCH=arm64 CGO_ENABLED=0 go build -tags lambda.norpc -o $(ARTIFACTS_DIR)/bootstrap ./cmd/api

clean:
	rm -f bootstrap
