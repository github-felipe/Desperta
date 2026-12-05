# Testes manuais da API com `curl`

Roteiro executável de ponta a ponta para validar a API Go antes de testar pelo
celular. Todos os comandos assumem que o terminal está na **raiz do repositório**
(a pasta que contém `curl/` e `backend/`).

> **Segurança:** nunca coloque senha real em `login.example.json` ou `register.example.json`. Copie para `curl/login.json` e `curl/register.json` (já ignorados no `.gitignore`).

## Pré-requisitos

- Backend rodando: `cd backend && cp .env.example .env && make run`
  (escuta em `http://localhost:8080`, driver `file`).
- `jq` no PATH (usado para extrair token e id): `sudo dnf install jq`,
  `sudo apt install jq` ou `brew install jq`.

## Respostas esperadas

Use esta tabela para distinguir sucesso de erro — `curl -s` não mostra o status.

| Passo | Rota | Status esperado | Corpo |
| :--- | :--- | :--- | :--- |
| 1 | `GET /health` | 200 | `{"status":"ok","service":"desperta-api"}` |
| 2 | `POST /v1/auth/register` | 201 | `{"token","usuario"}` |
| 3 | `POST /v1/auth/login` | 200 | `{"token","usuario"}` |
| 4 | `GET /v1/me` | 200 | `{id,nome,email}` |
| 5 | `POST /v1/alarmes` | 201 | `{"data","message"}` |
| 6 | `GET /v1/alarmes` | 200 | `{"data":[...],"meta":{"total":N}}` |
| 7 | `GET /v1/alarmes/$ID` | 200 | `{"data"}` |
| 8 | `PUT /v1/alarmes/$ID` | 200 | `{"data"}` (substituição integral, não PATCH) |
| 9 | `DELETE /v1/alarmes/$ID` | 200 | `{"message"}` (exclusão lógica) |
| 10 | `GET /v1/alarmes` sem token | 401 | `{"error"}` |
| 11 | `POST /v1/auth/register` repetindo o e-mail | 409 | `{"error":"Ja existe uma conta cadastrada com este e-mail."}` |
| 12 | `POST /v1/auth/login` 5× com senha errada | 401 nas 5, depois 429 | `{"error"}` + `Retry-After: 900` |
| 13 | `POST /v1/alarmes` com corpo > 16 KB | 413 | `{"error":"corpo da requisicao excede o limite permitido"}` |

## Bash / Linux / macOS

```bash
export API="http://localhost:8080"

# Os dois exemplos usam o MESMO e-mail e a MESMA senha de propósito: o passo 3
# depende da conta criada no passo 2. Se editar um, edite o outro.
cp curl/register.example.json curl/register.json
cp curl/login.example.json curl/login.json

# 1. Health check
curl -s "$API/health"

# 2. Criar conta (POST /v1/auth/register)
curl -s -X POST "$API/v1/auth/register" \
  -H "Content-Type: application/json" \
  --data-binary "@curl/register.json"

# 3. Login e captura do JWT (POST /v1/auth/login) -> 200
LOGIN_RESP=$(curl -s -X POST "$API/v1/auth/login" \
  -H "Content-Type: application/json" \
  --data-binary "@curl/login.json")
TOKEN=$(echo "$LOGIN_RESP" | jq -r .token)
H="Authorization: Bearer $TOKEN"

# 4. Quem sou eu (GET /v1/me)
curl -s "$API/v1/me" -H "$H"

# 5. Criar despertador (POST /v1/alarmes)
NOVO=$(curl -s -X POST "$API/v1/alarmes" \
  -H "$H" -H "Content-Type: application/json" \
  --data-binary "@curl/novo-alarme.json")
echo "$NOVO"
ID=$(echo "$NOVO" | jq -r .data.id)

# 6. Listar despertadores (GET /v1/alarmes)
curl -s "$API/v1/alarmes" -H "$H"

# 7. Detalhe (GET /v1/alarmes/$ID)
curl -s "$API/v1/alarmes/$ID" -H "$H"

# 8. Editar despertador (PUT /v1/alarmes/$ID) -> 200
#    PUT substitui o alarme inteiro: campo omitido volta ao default e
#    `desafios` ausente apaga os desafios existentes.
curl -s -X PUT "$API/v1/alarmes/$ID" \
  -H "$H" -H "Content-Type: application/json" \
  --data-binary "@curl/editar-alarme.json"

# 9. Remover (exclusão lógica) (DELETE /v1/alarmes/$ID) -> 200
curl -s -X DELETE "$API/v1/alarmes/$ID" -H "$H"

# 10. Sem token -> 401
curl -i -s "$API/v1/alarmes"
```

### Caminhos de erro (conta descartável)

```bash
# 11. E-mail duplicado -> 409
curl -i -s -X POST "$API/v1/auth/register" \
  -H "Content-Type: application/json" \
  --data-binary "@curl/register.json"

# 12. Rate limit: 5 falhas -> 401; a 6ª -> 429 com Retry-After em segundos.
#     A chave do bloqueio é IP + e-mail e dura 15 minutos (limiter em memória:
#     reinicie o backend para liberar durante os testes).
for i in 1 2 3 4 5; do
  curl -s -o /dev/null -w "tentativa $i: %{http_code}\n" -X POST "$API/v1/auth/login" \
    -H "Content-Type: application/json" \
    -d '{"email":"rate@example.com","senha":"errada"}'
done
curl -i -s -X POST "$API/v1/auth/login" \
  -H "Content-Type: application/json" \
  -d '{"email":"rate@example.com","senha":"errada"}'

# 13. Corpo acima de 16 KB -> 413 (e não 400 genérico)
python3 -c "print('{\"nome\":\"' + 'a'*20000 + '\"}')" > /tmp/grande.json
curl -i -s -X POST "$API/v1/alarmes" -H "$H" \
  -H "Content-Type: application/json" --data-binary @/tmp/grande.json
```

## Windows PowerShell

```powershell
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$API = "http://localhost:8080"

# Rodar a partir da raiz do repositório (onde ficam curl/ e backend/).
Copy-Item curl/register.example.json curl/register.json
Copy-Item curl/login.example.json curl/login.json

# 1. Health -> 200
curl.exe -i -s "$API/health"

# 2. Criar conta -> 201
curl.exe -i -s -X POST "$API/v1/auth/register" -H "Content-Type: application/json" --data-binary "@curl/register.json"

# 3. Login: o header usa o token devolvido pela API, não um valor fixo
$login = curl.exe -s -X POST "$API/v1/auth/login" -H "Content-Type: application/json" --data-binary "@curl/login.json" | ConvertFrom-Json
if (-not $login.token) { throw "login falhou: confira e-mail/senha em curl/login.json" }
$H = "Authorization: Bearer $($login.token)"

# 4. /v1/me -> 200
curl.exe -i -s "$API/v1/me" -H $H

# 5. Criar alarme -> 201
$novo = curl.exe -s -X POST "$API/v1/alarmes" -H $H -H "Content-Type: application/json" --data-binary "@curl/novo-alarme.json" | ConvertFrom-Json
$ID = $novo.data.id

# 6-9. Listar, detalhe, editar (PUT = substituição integral), remover
curl.exe -i -s "$API/v1/alarmes" -H $H
curl.exe -i -s "$API/v1/alarmes/$ID" -H $H
curl.exe -i -s -X PUT "$API/v1/alarmes/$ID" -H $H -H "Content-Type: application/json" --data-binary "@curl/editar-alarme.json"
curl.exe -i -s -X DELETE "$API/v1/alarmes/$ID" -H $H

# 10. Sem token -> 401
curl.exe -i -s "$API/v1/alarmes"

# 11. E-mail duplicado -> 409
curl.exe -i -s -X POST "$API/v1/auth/register" -H "Content-Type: application/json" --data-binary "@curl/register.json"

# 12. Rate limit -> 429 na 6ª tentativa (Retry-After em segundos)
1..5 | ForEach-Object {
  curl.exe -s -o NUL -w "tentativa $_`: %{http_code}`n" -X POST "$API/v1/auth/login" -H "Content-Type: application/json" -d '{"email":"rate@example.com","senha":"errada"}'
}
curl.exe -i -s -X POST "$API/v1/auth/login" -H "Content-Type: application/json" -d '{"email":"rate@example.com","senha":"errada"}'
```

## Notas de contrato

- `PUT` é substituição integral: o handler reconstrói o alarme a partir do
  payload. Enviar `desafios` vazio apaga todos os desafios.
- Exclusão é lógica: após o `DELETE`, o `GET` do detalhe continua **200** com
  `excluido: true` e `ativo: false` (auditoria). O alarme sai da listagem e
  deixa de contar para o limite de 30.
- Limite de 30 alarmes por conta: a criação seguinte responde 400 com
  `Limite maximo de 30 despertadores por conta atingido.` A checagem é atômica,
  então requisições concorrentes não furam o limite.
- E-mail: somente ASCII. `josé@exemplo.com` responde 400 `E-mail invalido.`
