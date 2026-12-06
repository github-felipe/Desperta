# Contribuindo com o Desperta

Obrigado pelo interesse. Este documento descreve o fluxo mínimo para que uma
mudança seja revisada e aceita sem retrabalho.

## Antes de começar

Leia o [README](README.md), especialmente:

- [Pré-requisitos](README.md#pré-requisitos) — Node, Go e (opcional) SAM CLI;
- [Como rodar localmente](README.md#como-rodar-localmente) — backend + app;
- [Limitações conhecidas](README.md#limitações-conhecidas) — o que ainda não está
  implementado e não deve ser "consertado" por suposição.

## Escopo do repositório

| Pasta | O que entra |
| :--- | :--- |
| `mobile/` | App React Native (Expo + TypeScript). Código novo em `src/`. |
| `backend/` | API em Go. Lógica em `internal/`, entrypoint em `cmd/api/`. |
| `curl/` | Payloads e roteiro de teste manual. Nunca versione credenciais reais. |

Não versione: `.env`, `backend/data/`, `backend/samconfig.toml`,
`curl/login.json`, `curl/register.json`, `mobile/.expo/`, `node_modules/`.
Todos já estão cobertos pelo `.gitignore` — se precisar de uma exceção,
justifique no PR.

## Fluxo de branches e commits

1. Crie a branch a partir de `main`: `git switch -c tipo/assunto-curto`.
2. Commits pequenos e com escopo claro. Mensagens no imperativo, em português
   ou inglês, seguindo o padrão `tipo: resumo` — tipos usados no histórico:
   `feat`, `fix`, `docs`, `chore`, `refactor`, `test`.
3. Um PR = uma intenção. Refactor + feature nova no mesmo PR dificulta a
   revisão e o `git revert`.

## Checks obrigatórios

Rode localmente antes de abrir o PR — o mesmo conjunto que a revisão vai rodar:

```bash
# Backend
cd backend
go vet ./...
go test ./...

# Mobile
cd mobile
npm run typecheck     # = npx tsc --noEmit (TypeScript em modo strict)
npm run verificar     # gerador, agenda/sonecas, contraste, permissões Android
npx expo-doctor       # dependências e configuração do Expo
```

`npx expo-doctor` acusa problemas de versionamento que o TypeScript não vê
(ex.: peer dependency ausente, versão fora do esperado pelo SDK). Trate os
avisos antes de pedir revisão.

O passo do `verificar` que prova os sons em `res/raw` roda `expo prebuild`
(compilação nativa) e por isso vive numa bateria separada: `npm run verificar`
nunca toca nativo, e `npm run verificar:prebuild` roda só esse passo.

```bash
npm run verificar            # seguro em máquina pequena
npm run verificar:prebuild   # na máquina de build
```

Sem a segunda, o passo é pulado e o rodapé reporta `VERDE PARCIAL — N
pulado(s)`, nunca `TUDO VERDE` — pulo visível, não verde por omissão.

`npm run verificar` é o que cobre as armadilhas que o type checker não vê neste
projeto: geração de questões de matemática sem identidade/questão impossível,
limite de sonecas persistido, sincronização que não apaga soneca pendente, teto
de notificações do sistema, alarme de ocorrência única sendo reagendado e a
permissão `SCHEDULE_EXACT_ALARM` chegando ao manifesto Android. Mudanças em
`src/desafios/gerador.ts` ou `src/servicos/agendaLocal.ts` devem vir com a
suíte passando — são as duas áreas em que já houve defeito que compila e falha
em produção.

## Dependências no app mobile

Sempre instale com o Expo CLI, nunca com `npm install` direto:

```bash
cd mobile
npx expo install <pacote>
```

O `expo install` resolve a versão compatível com o SDK 58; `npm install` pega a
última versão publicada e pode quebrar o build nativo sem aviso.

Depois de instalar, confira com `npx expo-doctor` e commite o `package.json`
**e** o `package-lock.json` juntos.

## Mudanças no contrato da API

O contrato é consumido pelo app (`mobile/src/api/`) e pelo roteiro `curl/`. Se
sua mudança toca rotas, payloads ou códigos de erro:

1. Atualize `curl/README.md` e os exemplos JSON em `curl/` no mesmo PR.
2. Atualize os tipos em `mobile/src/tipos.ts` e as chamadas em
   `mobile/src/api/`.
3. Rode `go test ./...` — os testes de handler em
   `backend/internal/handler/api_test.go` cobrem o CRUD e o rate-limit; um
   contrato alterado deve vir com teste alterado.
4. Não renomeie um campo existente sem uma janela de compatibilidade: o app
   instalado em um aparelho conversa com um backend que pode estar em outra
   versão.

## Estilo de código

- **Go:** `gofmt`/`go vet` limpos. Erros são retornados, não logados e
  ignorados. Mensagens de erro voltadas ao usuário em português, sem detalhes
  internos (o backend responde `{"error": "..."}`).
- **TypeScript/React Native:** `strict` já está ligado no `tsconfig.json`; não
  use `any` para silenciar erro de tipo. Componentes em
  `mobile/src/componentes/`, telas em `mobile/src/telas/`, acesso a dados em
  `mobile/src/api/` e `mobile/src/servicos/`.
- **Sem lint configurado:** ainda não existe ESLint no projeto. Se você quiser
  introduzir, use `npx expo lint` (cria `eslint.config.js` com
  `eslint-config-expo`) em um PR separado, para não misturar configuração com
  feature.

## Acessibilidade

Telas novas devem manter: alvo de toque mínimo confortável, `accessibilityLabel`
em controles sem texto visível (ícones), contraste suficiente nos dois temas
(claro e escuro, definidos em `mobile/src/tema.ts`) e funcionamento com fonte do
sistema ampliada.

## Segurança

- Não inclua segredos, tokens, senhas, Account IDs ou ARNs pessoais em código,
  testes, documentação ou capturas de tela.
- Toda configuração sensível entra por variável de ambiente com valor padrão
  seguro em `.env.example` (nunca um valor real).
- Vulnerabilidades: **não** abra issue pública. Descreva o problema em contato
  privado com o mantenedor do repositório.

## Ao abrir o PR

Inclua no corpo:

- **O que muda** e **por quê** (o problema que existia antes).
- **Como você verificou** — comandos rodados e o resultado (cole a saída
  relevante, não apenas "funciona").
- **Riscos e o que ficou de fora**, se houver.

PRs que mudam comportamento de alarme (agendamento, soneca, desafios) devem
descrever o cenário testado em aparelho real ou emulador, com versão de Android
ou iOS — esse é o tipo de mudança em que o type checker não pega o defeito.
