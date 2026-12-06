# Testes manuais da API com `curl`

Seguindo o mesmo fluxo da aula (`crud-condlink`), antes de testar pelo celular você pode validar cada operação da API Go pelo terminal.

> **Segurança:** nunca coloque senha real em `login.example.json` ou `register.example.json`. Copie para `curl/login.json` e `curl/register.json` (já ignorados no `.gitignore`).

> **Os dois arquivos precisam ter a mesma senha.** `register.json` cria a conta com uma senha e `login.json` autentica com ela; se divergirem, o passo 3 devolve `401 E-mail ou senha incorretos.` Os dois exemplos já vêm com `TroquePorUmaSenhaForte123`.

## Pré-requisitos

- **`curl`** — nativo no Linux/macOS; no Windows chame `curl.exe`.
- **`jq`** — usado para extrair o token e o ID das respostas. Linux: `sudo dnf install jq` (ou `apt install jq`). macOS: `brew install jq`. Windows: `winget install jqlang.jq`.
- **Todos os comandos partem da raiz do repositório** (a pasta com `backend/`, `curl/` e `mobile/`). Os caminhos `curl/register.json` são relativos à raiz — rodar de dentro de `backend/` falha com `No such file or directory`.

## Bash / Linux / macOS

```bash
cd "$(git rev-parse --show-toplevel)"   # garante a raiz, mesmo vindo de backend/
export API="http://localhost:8080"

cp curl/register.example.json curl/register.json
cp curl/login.example.json curl/login.json

# 1. Health check -> {"status":"ok","service":"desperta-api"}
curl -s "$API/health"

# 2. Criar conta (POST /v1/auth/register) -> 201 com token
curl -s -X POST "$API/v1/auth/register" \
  -H "Content-Type: application/json" \
  --data-binary "@curl/register.json"

# 3. Login e captura do JWT (POST /v1/auth/login) -> 200
LOGIN_RESP=$(curl -s -X POST "$API/v1/auth/login" \
  -H "Content-Type: application/json" \
  --data-binary "@curl/login.json")
TOKEN=$(echo "$LOGIN_RESP" | jq -r .token)
H="Authorization: Bearer $TOKEN"
echo "token: ${TOKEN:0:24}..."

# 4. Quem sou eu (GET /v1/me) -> 200
curl -s "$API/v1/me" -H "$H"

# 5. Criar despertador (POST /v1/alarmes) -> 201
NOVO=$(curl -s -X POST "$API/v1/alarmes" \
  -H "$H" -H "Content-Type: application/json" \
  --data-binary "@curl/novo-alarme.json")
echo "$NOVO"
ID=$(echo "$NOVO" | jq -r .data.id)

# 6. Listar despertadores (GET /v1/alarmes) -> 200
curl -s "$API/v1/alarmes" -H "$H"

# 7. Detalhe (GET /v1/alarmes/$ID) -> 200
curl -s "$API/v1/alarmes/$ID" -H "$H"

# 8. Editar despertador (PUT /v1/alarmes/$ID) -> 200
#    O PUT faz merge: campo omitido preserva o valor gravado.
curl -s -X PUT "$API/v1/alarmes/$ID" \
  -H "$H" -H "Content-Type: application/json" \
  --data-binary "@curl/editar-alarme.json"

# 9. Remover (exclusão lógica) (DELETE /v1/alarmes/$ID) -> 200
curl -s -X DELETE "$API/v1/alarmes/$ID" -H "$H"

# 10. Sem token -> 401
curl -i -s "$API/v1/alarmes"
```

### Login depois de reiniciar o servidor

O passo 3 prova o login contra o processo que acabou de cadastrar a conta. O que
quebrava era o **reinício**: o arquivo local não guardava o hash da senha, então
tudo funcionava em memória e o primeiro login depois de `Ctrl+C` + `go run ./cmd/api`
devolvia 401 para sempre. Repita o passo 3 com o servidor reiniciado — precisa
continuar 200:

```bash
# reinicie o servidor (Ctrl+C e suba de novo), depois:
curl -s -X POST "$API/v1/auth/login" \
  -H "Content-Type: application/json" \
  --data-binary "@curl/login.json" | jq -r .token
# e confira que o hash esta no arquivo (uma linha por conta):
jq -r '.usuarios[] | "\(.email) \(.senha_hash[0:7])"' backend/data/desperta.json
```

## Windows PowerShell

```powershell
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Set-Location (git rev-parse --show-toplevel | Select-Object -First 1)
$API = "http://localhost:8080"

Copy-Item curl/register.example.json curl/register.json
Copy-Item curl/login.example.json curl/login.json

curl.exe -s -X POST "$API/v1/auth/register" -H "Content-Type: application/json" --data-binary "@curl/register.json"

# O header e montado a partir do objeto ja convertido; nao use string literal.
$login = curl.exe -s -X POST "$API/v1/auth/login" -H "Content-Type: application/json" --data-binary "@curl/login.json" | ConvertFrom-Json
$H = "Authorization: Bearer $($login.token)"

curl.exe -s "$API/v1/me" -H $H

$novo = curl.exe -s -X POST "$API/v1/alarmes" -H $H -H "Content-Type: application/json" --data-binary "@curl/novo-alarme.json" | ConvertFrom-Json
$ID = $novo.data.id

curl.exe -s "$API/v1/alarmes" -H $H
curl.exe -s "$API/v1/alarmes/$ID" -H $H
curl.exe -s -X PUT "$API/v1/alarmes/$ID" -H $H -H "Content-Type: application/json" --data-binary "@curl/editar-alarme.json"
curl.exe -s -X DELETE "$API/v1/alarmes/$ID" -H $H
```

## O que deve dar errado (checklist de contrato)

Se algum destes devolver 2xx, é bug — não é "só um aviso":

| Requisição | Esperado | Corpo/motivo |
| :--- | :--- | :--- |
| repetir o passo 2 (mesmo e-mail) | **409** | `Ja existe uma conta cadastrada com este e-mail.` |
| passo 3 com senha errada, 5× | **401**, e a 6ª **429** | 429 vem com header `Retry-After` em segundos |
| passo 10 (sem `Authorization`) | **401** | `Token ausente ou invalido.` |
| POST do 31º alarme | **400** | `Limite maximo de 30 despertadores por conta atingido.` |
| POST com `horario: "25:99"` | **400** | `horario deve estar no formato HH:MM (00:00 a 23:59)` |
| POST com `opcoes` fora do contrato do tipo | **400** | ex.: `incluir_subtracao: "sim"` (string num campo booleano) |
| POST com corpo acima de 16 KB | **413** | `corpo da requisicao excede o limite permitido` |
| POST com dois objetos JSON no corpo | **400** | `JSON invalido: envie apenas um objeto JSON por requisicao` |
| ler alarme de outra conta | **404** | não 403: não confirma que o ID existe |
| `GET`/`PUT`/`DELETE` de alarme já excluído | **404** | depois do DELETE o registro some da API, não "volta com excluido:true" |

O limite de 30 é por conta e conta **apenas alarmes não excluídos** — remover libera vaga.
