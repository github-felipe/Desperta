# Como contribuir

Obrigado pelo interesse. Este documento cobre o ciclo completo: clonar, rodar,
alterar e abrir PR.

## 1. Antes de começar

- **Node.js 20+** (`node -v`) — exigido pelo Expo SDK 58 / RN 0.88 / React 19.
- **Go 1.23+** (`go version`) — backend.
- **Expo Go** instalado no celular (opcional, para testar no aparelho) na mesma
  rede Wi-Fi da máquina.
- Git e um editor com suporte a TypeScript.

## 2. Setup

```bash
git clone <url-do-repo> && cd Desperta

# backend
cd backend && cp .env.example .env && cd ..

# mobile
cd mobile && cp .env.example .env && npm install && cd ..
```

No celular físico, troque `EXPO_PUBLIC_API_URL` em `mobile/.env` pelo IP local
da sua máquina (o README raiz explica como descobrir por sistema).

## 3. Rodar local

```bash
# terminal 1
cd backend && go run ./cmd/api

# terminal 2
cd mobile && npx expo start -c
```

Fluxo mínimo para validar de ponta a ponta: registrar conta → criar alarme com
um desafio → testar pelo botão ▶ da lista → resolver a questão.

## 4. Verificações antes do PR

| Onde | Comando | Obrigatório |
| :--- | :--- | :--- |
| `mobile/` | `npx tsc --noEmit` | sim |
| `backend/` | `go test ./...` (ou `make test`) | sim |
| `backend/` | `go vet ./...` | recomendado |

O mobile ainda não tem lint configurado (não existe eslint no projeto). Rode
`npx expo-doctor` se mexeu em dependências.

## 5. Convenção de commits e branches

Commits no imperativo, em português, com prefixo de tipo:

```text
fix(mobile): teclado do Android aceita resposta negativa
feat(mobile): alvo de toque 48 no seletor de dias
docs: LICENSE própria e AGENTS.md do projeto real
refactor(api): extrai validação de opções por tipo
```

Um commit = uma mudança lógica. Não misture refatoração de formatação com
correção de comportamento no mesmo commit.

Branches: `feat/<tema>`, `fix/<tema>`, `docs/<tema>`. Abra o PR contra a branch
principal, descrevendo o problema, a causa e como você verificou (cole a saída
de `tsc`/`go test`).

## 6. Escopo de PR

- Mudança de comportamento no app exige `npx tsc --noEmit` limpo.
- Mudança no backend exige teste que falhe antes e passe depois.
- Não edite `ios/`/`android/` — eles não são versionados; configure via
  `app.json` e config plugins.
- Não commite `.env`, `backend/data/`, `curl/login.json` nem `samconfig.toml`.
- Se a mudança toca a identidade visual (paleta, pesos, raio do card, sheet),
  ela não é "melhoria": abra uma issue antes.

## 7. Conduta

Seja direto e respeitoso na revisão: critique o código, não a pessoa. Assuma
boa-fé, explique o "porquê" junto com o "o quê" e prefira apontar um caminho
concreto em vez de só rejeitar. Assédio, discriminação e exposição de dados
pessoais não são tolerados.

## 8. Contato

Abra uma issue no repositório. Para segurança, não publique detalhes
exploráveis em issue pública — descreva o impacto e peça um canal privado.
