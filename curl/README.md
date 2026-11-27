# Testes manuais da API com `curl`

Seguindo o mesmo fluxo da aula (`crud-condlink`), antes de testar pelo celular você pode validar cada operação da API Go pelo terminal.

> **Segurança:** nunca coloque senha real em `login.example.json` ou `register.example.json`. Copie para `curl/login.json` e `curl/register.json` (já ignorados no `.gitignore`).

## Bash / Linux / macOS

```bash
export API="http://localhost:8080"

cp curl/register.example.json curl/register.json
cp curl/login.example.json curl/login.json

# 1. Health check
curl -s "$API/health"

# 2. Criar conta (POST /v1/auth/register)
curl -s -X POST "$API/v1/auth/register" \
  -H "Content-Type: application/json" \
  --data-binary "@curl/register.json"

# 3. Login e captura do JWT (POST /v1/auth/login)
LOGIN_RESP=$(curl -s -X POST "$API/v1/auth/login" \
  -H "Content-Type: application/json" \
  --data-binary "@curl/login.json")
TOKEN=$(echo "$LOGIN_RESP" | python3 -c "import sys,json; print(json.load(sys.stdin)['token'])")
H="Authorization: Bearer $TOKEN"

# 4. Quem sou eu (GET /v1/me)
curl -s "$API/v1/me" -H "$H"

# 5. Criar despertador (POST /v1/alarmes)
NOVO=$(curl -s -X POST "$API/v1/alarmes" \
  -H "$H" -H "Content-Type: application/json" \
  --data-binary "@curl/novo-alarme.json")
echo "$NOVO"
ID=$(echo "$NOVO" | python3 -c "import sys,json; print(json.load(sys.stdin)['data']['id'])")

# 6. Listar despertadores (GET /v1/alarmes)
curl -s "$API/v1/alarmes" -H "$H"

# 7. Detalhe (GET /v1/alarmes/$ID)
curl -s "$API/v1/alarmes/$ID" -H "$H"

# 8. Editar despertador (PUT /v1/alarmes/$ID)
curl -s -X PUT "$API/v1/alarmes/$ID" \
  -H "$H" -H "Content-Type: application/json" \
  --data-binary "@curl/editar-alarme.json"

# 9. Remover (exclusão lógica) (DELETE /v1/alarmes/$ID)
curl -s -X DELETE "$API/v1/alarmes/$ID" -H "$H"

# 10. Sem token -> 401
curl -i -s "$API/v1/alarmes"
```

## Windows PowerShell

```powershell
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$API = "http://localhost:8080"

Copy-Item curl/register.example.json curl/register.json
Copy-Item curl/login.example.json curl/login.json

curl.exe -s -X POST "$API/v1/auth/register" -H "Content-Type: application/json" --data-binary "@curl/register.json"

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
