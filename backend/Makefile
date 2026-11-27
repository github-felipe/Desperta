.PHONY: run test build-lambda clean

run:
	go run ./cmd/api

test:
	go test -v ./...

build-lambda:
	GOOS=linux GOARCH=arm64 CGO_ENABLED=0 go build -tags lambda.norpc -o bootstrap ./cmd/api

clean:
	rm -f bootstrap
