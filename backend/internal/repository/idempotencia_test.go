package repository_test

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sync"
	"testing"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/feature/dynamodb/attributevalue"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb/types"
	"github.com/seu-usuario/desperta/backend/internal/model"
	"github.com/seu-usuario/desperta/backend/internal/repository"
)

// A idempotencia por conteudo precisa valer IGUAL nos dois drivers. Os testes
// deste arquivo sao escritos contra a interface Store e rodam duas vezes: no
// FileStore (em memoria) e no DynamoDB Local, quando DDB_ENDPOINT esta
// definido. Um contrato que so vale num driver e pior que contrato nenhum —
// producao usa DynamoDB e a suite antiga era toda FileStore.
//
//	podman run -d --name ddb -p 8009:8000 amazon/dynamodb-local
//	DDB_ENDPOINT=http://localhost:8009 go test ./internal/repository/ -run Idempotencia -v
func cadaDriver(t *testing.T, f func(t *testing.T, store repository.Store, semearLegado func(t *testing.T, alarmes []model.Alarme) repository.Store)) {
	t.Helper()

	t.Run("file", func(t *testing.T) {
		store, semear := fileStoreParaIdempotencia(t)
		f(t, store, semear)
	})

	t.Run("dynamodb", func(t *testing.T) {
		store, semear := dynamoStoreParaIdempotencia(t)
		f(t, store, semear)
	})
}

// fileStoreParaIdempotencia devolve um FileStore sobre arquivo temporario e uma
// funcao que grava alarmes direto no JSON, ignorando a identidade de conteudo.
// Sem esse atalho nao daria para reproduzir a conta que JA tem duplicata: a
// API corrigida nao produz esse estado, e e exatamente dele que vem o caso
// legado.
func fileStoreParaIdempotencia(t *testing.T) (repository.Store, func(t *testing.T, alarmes []model.Alarme) repository.Store) {
	t.Helper()
	caminho := filepath.Join(t.TempDir(), "desperta.json")

	store, err := repository.NovoFileStore(caminho)
	if err != nil {
		t.Fatalf("abrir file store: %v", err)
	}

	// Devolve um store NOVO: o FileStore carrega o arquivo no construtor, e
	// reabrir e mais honesto que injetar estado por dentro (e nao copia o lock).
	semear := func(t *testing.T, alarmes []model.Alarme) repository.Store {
		t.Helper()
		alvo := make(map[string]model.Alarme, len(alarmes))
		for _, a := range alarmes {
			alvo[a.ID] = a
		}
		dados, err := json.Marshal(map[string]any{"usuarios": map[string]any{}, "alarmes": alvo})
		if err != nil {
			t.Fatalf("serializar snapshot legado: %v", err)
		}
		if err := os.WriteFile(caminho, dados, 0o600); err != nil {
			t.Fatalf("gravar snapshot legado: %v", err)
		}
		recarregado, err := repository.NovoFileStore(caminho)
		if err != nil {
			t.Fatalf("reabrir file store com legado: %v", err)
		}
		return recarregado
	}
	return store, semear
}

// dynamoStoreParaIdempotencia e o mesmo para o DynamoDB Local: grava os itens
// crus, sem o item ALARM_IDEM#<assinatura> que esta correcao introduz.
func dynamoStoreParaIdempotencia(t *testing.T) (repository.Store, func(t *testing.T, alarmes []model.Alarme) repository.Store) {
	t.Helper()
	store, ctx, cli, tabela := novoStoreDynamoLocal(t)

	semear := func(t *testing.T, alarmes []model.Alarme) repository.Store {
		t.Helper()
		for _, a := range alarmes {
			item, err := attributevalue.MarshalMap(a)
			if err != nil {
				t.Fatalf("serializar alarme legado: %v", err)
			}
			item["PK"] = &types.AttributeValueMemberS{Value: "USER#" + a.UsuarioID}
			item["SK"] = &types.AttributeValueMemberS{Value: "ALARM#" + a.ID}
			if _, err := cli.PutItem(ctx, &dynamodb.PutItemInput{
				TableName: aws.String(tabela),
				Item:      item,
			}); err != nil {
				t.Fatalf("gravar alarme legado: %v", err)
			}
		}
		criarMetaVazio(t, ctx, cli, tabela, alarmes[0].UsuarioID)
		return store
	}
	return store, semear
}

// alarmeIdem devolve um alarme com conteudo completo, para que a assinatura
// cubra todos os campos e nao so o horario.
func alarmeIdem(usuarioID, id, rotulo, horario string) model.Alarme {
	a := alarmeTeste(usuarioID, id)
	a.Rotulo = rotulo
	a.Horario = horario
	a.DiasSemana = []string{"seg", "qua", "sex"}
	a.SonecaMinutos = 10
	a.LimiteSonecas = 3
	a.Audio = "bipe"
	a.AudioNome = "Bipe"
	a.Desafios = []model.DesafioConfig{{
		Categoria:   "matematica",
		Tipo:        "aritmetica",
		Quantidade:  2,
		Dificuldade: "facil",
		Opcoes:      map[string]any{"incluir_subtracao": true},
	}}
	return a
}

// TestIdempotenciaMesmoConteudoDevolveMesmoAlarme pina o contrato central: o
// segundo POST do mesmo conteudo nao cria e devolve o id do primeiro.
func TestIdempotenciaMesmoConteudoDevolveMesmoAlarme(t *testing.T) {
	cadaDriver(t, func(t *testing.T, store repository.Store, semearLegado func(t *testing.T, alarmes []model.Alarme) repository.Store) {
		ctx := context.Background()
		const usuario = "usr_idem"

		primeiro := alarmeIdem(usuario, "alm_primeiro", "Academia", "06:00")
		r1, err := store.CriarAlarmeComLimite(ctx, primeiro, 30)
		if err != nil {
			t.Fatalf("primeira criacao: %v", err)
		}
		if !r1.Criado || r1.Alarme.ID != primeiro.ID {
			t.Fatalf("primeira criacao deveria Criado=true com id %s, veio %#v", primeiro.ID, r1)
		}

		// Payload identico, id gerado de novo pelo handler (e o que o relogin faz).
		segundo := alarmeIdem(usuario, "alm_segundo", "Academia", "06:00")
		r2, err := store.CriarAlarmeComLimite(ctx, segundo, 30)
		if err != nil {
			t.Fatalf("reenvio do mesmo conteudo: %v", err)
		}
		if r2.Criado {
			t.Fatalf("reenvio do mesmo conteudo criou um segundo alarme (id %s)", r2.Alarme.ID)
		}
		if r2.Alarme.ID != primeiro.ID {
			t.Fatalf("reenvio devolveu id %s, esperava %s", r2.Alarme.ID, primeiro.ID)
		}

		lista, err := store.ListarAlarmes(ctx, usuario)
		if err != nil {
			t.Fatalf("listar: %v", err)
		}
		if len(lista) != 1 {
			t.Fatalf("esperava 1 alarme apos dois POSTs identicos, veio %d", len(lista))
		}
	})
}

// TestIdempotenciaCicloSairEntrar roda o caso medido pela QA: 2 alarmes locais,
// 4 ciclos de relogin (4 reenvios de cada) -> 2 alarmes, sempre os mesmos ids.
func TestIdempotenciaCicloSairEntrar(t *testing.T) {
	cadaDriver(t, func(t *testing.T, store repository.Store, semearLegado func(t *testing.T, alarmes []model.Alarme) repository.Store) {
		ctx := context.Background()
		const usuario = "usr_ciclo"

		locais := []struct{ rotulo, horario string }{
			{"Academia", "06:00"},
			{"Trabalho", "07:30"},
		}
		ids := make([]string, len(locais))
		for i, local := range locais {
			r, err := store.CriarAlarmeComLimite(ctx,
				alarmeIdem(usuario, "alm_inicial_"+local.rotulo, local.rotulo, local.horario), 30)
			if err != nil {
				t.Fatalf("criacao inicial %d: %v", i, err)
			}
			ids[i] = r.Alarme.ID
		}

		for ciclo := 1; ciclo <= 4; ciclo++ {
			for i, local := range locais {
				// Id local novo a cada ciclo: o app reenvia do aparelho, nao do
				// id que o servidor deu.
				r, err := store.CriarAlarmeComLimite(ctx,
					alarmeIdem(usuario, "alm_ciclo_"+local.rotulo, local.rotulo, local.horario), 30)
				if err != nil {
					t.Fatalf("ciclo %d, alarme %d: %v", ciclo, i, err)
				}
				if r.Criado {
					t.Fatalf("ciclo %d, alarme %d (%s): criou de novo em vez de reusar",
						ciclo, i, local.rotulo)
				}
				if r.Alarme.ID != ids[i] {
					t.Fatalf("ciclo %d, alarme %d: id %s virou %s", ciclo, i, ids[i], r.Alarme.ID)
				}
			}
			lista, err := store.ListarAlarmes(ctx, usuario)
			if err != nil {
				t.Fatalf("listar no ciclo %d: %v", ciclo, err)
			}
			if len(lista) != len(locais) {
				t.Fatalf("apos %d ciclo(s): %d alarmes (esperava %d)", ciclo, len(lista), len(locais))
			}
		}
	})
}

// TestIdempotenciaConteudoDiferenteCriaNovo garante que o dedupe nao colapsou
// tudo: cada campo configuravel muda a identidade.
func TestIdempotenciaConteudoDiferenteCriaNovo(t *testing.T) {
	cadaDriver(t, func(t *testing.T, store repository.Store, semearLegado func(t *testing.T, alarmes []model.Alarme) repository.Store) {
		ctx := context.Background()
		const usuario = "usr_distinto"

		base := alarmeIdem(usuario, "alm_base", "Academia", "06:00")
		if _, err := store.CriarAlarmeComLimite(ctx, base, 30); err != nil {
			t.Fatalf("criacao base: %v", err)
		}

		casos := []struct {
			nome    string
			alterar func(*model.Alarme)
		}{
			{"horario", func(a *model.Alarme) { a.Horario = "06:01" }},
			{"rotulo", func(a *model.Alarme) { a.Rotulo = "Trabalho" }},
			{"dias", func(a *model.Alarme) { a.DiasSemana = []string{"seg", "qua"} }},
			{"soneca", func(a *model.Alarme) { a.SonecaMinutos = 15 }},
			{"limite_sonecas", func(a *model.Alarme) { a.LimiteSonecas = 2 }},
			{"audio", func(a *model.Alarme) { a.Audio = "alarme_forte" }},
			{"audio_nome", func(a *model.Alarme) { a.AudioNome = "Outro" }},
			{"desafio_quantidade", func(a *model.Alarme) { a.Desafios[0].Quantidade = 3 }},
			{"desafio_opcoes", func(a *model.Alarme) {
				a.Desafios[0].Opcoes = map[string]any{"incluir_subtracao": false}
			}},
		}

		for i, caso := range casos {
			alterado := alarmeIdem(usuario, "alm_distinto_"+caso.nome, "Academia", "06:00")
			caso.alterar(&alterado)
			r, err := store.CriarAlarmeComLimite(ctx, alterado, 30)
			if err != nil {
				t.Fatalf("%s diferente: %v", caso.nome, err)
			}
			if !r.Criado {
				t.Fatalf("%s diferente deveria criar alarme novo, veio reuso de %s", caso.nome, r.Alarme.ID)
			}
			lista, err := store.ListarAlarmes(ctx, usuario)
			if err != nil {
				t.Fatalf("listar apos %s: %v", caso.nome, err)
			}
			if len(lista) != i+2 {
				t.Fatalf("apos %s distinto esperava %d alarmes, veio %d", caso.nome, i+2, len(lista))
			}
		}
	})
}

// TestIdempotenciaOrdemNaoMudaIdentidade: dois clientes serializam a mesma
// lista em ordens diferentes e o usuario nao distingue.
func TestIdempotenciaOrdemNaoMudaIdentidade(t *testing.T) {
	cadaDriver(t, func(t *testing.T, store repository.Store, semearLegado func(t *testing.T, alarmes []model.Alarme) repository.Store) {
		ctx := context.Background()
		const usuario = "usr_ordem"

		primeiro := alarmeIdem(usuario, "alm_ordem_a", "Academia", "06:00")
		primeiro.DiasSemana = []string{"seg", "qua", "sex"}
		primeiro.Desafios = []model.DesafioConfig{
			{Categoria: "matematica", Tipo: "aritmetica", Quantidade: 2, Dificuldade: "facil"},
			{Categoria: "matematica", Tipo: "equacao_1_grau", Quantidade: 1, Dificuldade: "medio"},
		}
		if _, err := store.CriarAlarmeComLimite(ctx, primeiro, 30); err != nil {
			t.Fatalf("criacao: %v", err)
		}

		reordenado := alarmeIdem(usuario, "alm_ordem_b", "Academia", "06:00")
		reordenado.DiasSemana = []string{"sex", "seg", "qua"}
		reordenado.Desafios = []model.DesafioConfig{
			{Categoria: "matematica", Tipo: "equacao_1_grau", Quantidade: 1, Dificuldade: "medio"},
			{Categoria: "matematica", Tipo: "aritmetica", Quantidade: 2, Dificuldade: "facil"},
		}
		r, err := store.CriarAlarmeComLimite(ctx, reordenado, 30)
		if err != nil {
			t.Fatalf("reenvio reordenado: %v", err)
		}
		if r.Criado || r.Alarme.ID != primeiro.ID {
			t.Fatalf("ordem mudou a identidade: criado=%v id=%s (esperava reuso de %s)",
				r.Criado, r.Alarme.ID, primeiro.ID)
		}
	})
}

// TestIdempotenciaNaoConsomeVagaNoLimite: o conteudo e checado antes do limite.
// Reenviar um alarme da conta cheia nao pode dar "limite atingido".
func TestIdempotenciaNaoConsomeVagaNoLimite(t *testing.T) {
	cadaDriver(t, func(t *testing.T, store repository.Store, semearLegado func(t *testing.T, alarmes []model.Alarme) repository.Store) {
		ctx := context.Background()
		const usuario = "usr_teto"
		const limite = 3

		for i := 0; i < limite; i++ {
			a := alarmeIdem(usuario, "alm_teto_"+string(rune('a'+i)), "Alarme", "0"+string(rune('6'+i))+":00")
			if _, err := store.CriarAlarmeComLimite(ctx, a, limite); err != nil {
				t.Fatalf("criacao %d: %v", i, err)
			}
		}

		// Conta cheia, conteudo existente: reuso, nao erro.
		replay := alarmeIdem(usuario, "alm_teto_replay", "Alarme", "06:00")
		r, err := store.CriarAlarmeComLimite(ctx, replay, limite)
		if err != nil {
			t.Fatalf("replay com a conta cheia deveria reusar, veio erro: %v", err)
		}
		if r.Criado {
			t.Fatalf("replay com a conta cheia criou alarme novo")
		}

		// Conta cheia, conteudo novo: continua recusado.
		novo := alarmeIdem(usuario, "alm_teto_novo", "Extra", "23:59")
		if _, err := store.CriarAlarmeComLimite(ctx, novo, limite); !errors.Is(err, repository.ErrLimiteAtingido) {
			t.Fatalf("conteudo novo com a conta cheia deveria dar ErrLimiteAtingido, veio %v", err)
		}
	})
}

// TestIdempotenciaExclusaoLiberaConteudo: depois do DELETE o mesmo conteudo
// volta a poder ser criado (apagar e recriar o despertador tem de funcionar).
func TestIdempotenciaExclusaoLiberaConteudo(t *testing.T) {
	cadaDriver(t, func(t *testing.T, store repository.Store, semearLegado func(t *testing.T, alarmes []model.Alarme) repository.Store) {
		ctx := context.Background()
		const usuario = "usr_recria"

		original := alarmeIdem(usuario, "alm_recria_a", "Academia", "06:00")
		r1, err := store.CriarAlarmeComLimite(ctx, original, 30)
		if err != nil {
			t.Fatalf("criacao: %v", err)
		}
		if err := store.InativarAlarme(ctx, usuario, r1.Alarme.ID, "2026-12-06T00:00:00Z"); err != nil {
			t.Fatalf("inativar: %v", err)
		}

		recriado := alarmeIdem(usuario, "alm_recria_b", "Academia", "06:00")
		r2, err := store.CriarAlarmeComLimite(ctx, recriado, 30)
		if err != nil {
			t.Fatalf("recriar apos DELETE: %v", err)
		}
		if !r2.Criado {
			t.Fatalf("recriar apos DELETE deveria criar (Criado=true), veio reuso de %s", r2.Alarme.ID)
		}
		if r2.Alarme.ID == r1.Alarme.ID {
			t.Fatalf("recriacao reusou o id do alarme excluido (%s)", r1.Alarme.ID)
		}

		lista, err := store.ListarAlarmes(ctx, usuario)
		if err != nil {
			t.Fatalf("listar: %v", err)
		}
		if len(lista) != 1 {
			t.Fatalf("esperava 1 alarme ativo apos recriar, veio %d", len(lista))
		}
	})
}

// TestIdempotenciaPUTMoveOConteudo: editar o horario muda a identidade do
// alarme nos dois drivers. O conteudo antigo fica livre (nao existe mais) e o
// novo passa a apontar para o registro editado.
func TestIdempotenciaPUTMoveOConteudo(t *testing.T) {
	cadaDriver(t, func(t *testing.T, store repository.Store, semearLegado func(t *testing.T, alarmes []model.Alarme) repository.Store) {
		ctx := context.Background()
		const usuario = "usr_editado"

		original := alarmeIdem(usuario, "alm_editado", "Academia", "06:00")
		r, err := store.CriarAlarmeComLimite(ctx, original, 30)
		if err != nil {
			t.Fatalf("criacao: %v", err)
		}

		editado := r.Alarme
		editado.Horario = "07:00"
		if err := store.AtualizarAlarme(ctx, editado); err != nil {
			t.Fatalf("editar: %v", err)
		}

		// O conteudo NOVO ja existe (e o registro editado): reuso.
		novo := alarmeIdem(usuario, "alm_editado_novo", "Academia", "07:00")
		rNovo, err := store.CriarAlarmeComLimite(ctx, novo, 30)
		if err != nil {
			t.Fatalf("POST do conteudo editado: %v", err)
		}
		if rNovo.Criado || rNovo.Alarme.ID != original.ID {
			t.Fatalf("conteudo do PUT deveria reusar %s; criado=%v id=%s",
				original.ID, rNovo.Criado, rNovo.Alarme.ID)
		}

		// O conteudo ANTIGO foi liberado: cria de novo, com id novo.
		antigo := alarmeIdem(usuario, "alm_editado_antigo", "Academia", "06:00")
		rAntigo, err := store.CriarAlarmeComLimite(ctx, antigo, 30)
		if err != nil {
			t.Fatalf("POST do conteudo antigo: %v", err)
		}
		if !rAntigo.Criado || rAntigo.Alarme.ID == original.ID {
			t.Fatalf("conteudo antigo deveria criar registro novo; criado=%v id=%s (original %s)",
				rAntigo.Criado, rAntigo.Alarme.ID, original.ID)
		}

		lista, err := store.ListarAlarmes(ctx, usuario)
		if err != nil {
			t.Fatalf("listar: %v", err)
		}
		if len(lista) != 2 {
			t.Fatalf("esperava 2 alarmes (editado + antigo recriado), veio %d", len(lista))
		}
	})
}

// TestIdempotenciaAtivoForaDaIdentidade: `ativo` e estado, nao identidade —
// vale nos dois drivers, senao desligar um alarme e reenvia-lo duplicaria.
func TestIdempotenciaAtivoForaDaIdentidade(t *testing.T) {
	cadaDriver(t, func(t *testing.T, store repository.Store, semearLegado func(t *testing.T, alarmes []model.Alarme) repository.Store) {
		ctx := context.Background()
		const usuario = "usr_ativo"

		desligado := alarmeIdem(usuario, "alm_ativo_a", "Academia", "06:00")
		desligado.Ativo = false
		if _, err := store.CriarAlarmeComLimite(ctx, desligado, 30); err != nil {
			t.Fatalf("criacao: %v", err)
		}

		ligado := alarmeIdem(usuario, "alm_ativo_b", "Academia", "06:00")
		ligado.Ativo = true
		r, err := store.CriarAlarmeComLimite(ctx, ligado, 30)
		if err != nil {
			t.Fatalf("reenvio com ativo diferente: %v", err)
		}
		if r.Criado {
			t.Fatalf("`ativo` entrou na identidade: criou alarme novo")
		}
		if r.Alarme.Ativo {
			t.Fatalf("POST nao pode ligar um alarme existente: estado e do PUT")
		}
	})
}

// TestIdempotenciaConcorrenteCriaUmSo: N POSTs simultaneos do mesmo payload.
// E o caso em que ler-depois-gravar falha e a transacao/indice unico nao.
func TestIdempotenciaConcorrenteCriaUmSo(t *testing.T) {
	cadaDriver(t, func(t *testing.T, store repository.Store, semearLegado func(t *testing.T, alarmes []model.Alarme) repository.Store) {
		ctx := context.Background()
		const usuario = "usr_corrida_idem"
		const concorrentes = 8

		var (
			wg      sync.WaitGroup
			mu      sync.Mutex
			criados []string
			reusos  int
			falhas  []error
		)
		for i := 0; i < concorrentes; i++ {
			wg.Add(1)
			go func(n int) {
				defer wg.Done()
				a := alarmeIdem(usuario, "alm_corrida_"+string(rune('a'+n)), "Academia", "06:00")
				r, err := store.CriarAlarmeComLimite(ctx, a, 30)
				mu.Lock()
				defer mu.Unlock()
				if err != nil {
					falhas = append(falhas, err)
					return
				}
				if r.Criado {
					criados = append(criados, r.Alarme.ID)
				} else {
					reusos++
				}
			}(i)
		}
		wg.Wait()

		if len(falhas) != 0 {
			t.Fatalf("corrida devolveu erro: %v", falhas[0])
		}
		if len(criados) != 1 || reusos != concorrentes-1 {
			t.Fatalf("esperava 1 criacao e %d reusos; obtive criados=%d reusos=%d",
				concorrentes-1, len(criados), reusos)
		}
		lista, err := store.ListarAlarmes(ctx, usuario)
		if err != nil {
			t.Fatalf("listar: %v", err)
		}
		if len(lista) != 1 {
			t.Fatalf("esperava 1 alarme apos a corrida, veio %d", len(lista))
		}
	})
}

// TestIdempotenciaAdotaDuplicataLegada cobre a conta que JA tem duplicata,
// gravada antes desta correcao (sem item de identidade no DynamoDB). O proximo
// POST nao pode somar uma terceira: adota a identidade do mais antigo.
func TestIdempotenciaAdotaDuplicataLegada(t *testing.T) {
	cadaDriver(t, func(t *testing.T, store repository.Store, semearLegado func(t *testing.T, alarmes []model.Alarme) repository.Store) {
		ctx := context.Background()
		const usuario = "usr_legado_idem"

		// Duas copias do mesmo conteudo, com ids e horarios de criacao distintos
		// — exatamente o residuo do bug: nada as distingue na tela.
		antigo := alarmeIdem(usuario, "alm_legado_a", "Academia", "06:00")
		antigo.CriadoEm = "2026-12-01T00:00:00Z"
		antigo.AtualizadoEm = antigo.CriadoEm
		recente := alarmeIdem(usuario, "alm_legado_b", "Academia", "06:00")
		recente.CriadoEm = "2026-12-02T00:00:00Z"
		recente.AtualizadoEm = recente.CriadoEm

		store = semearLegado(t, []model.Alarme{antigo, recente})

		r, err := store.CriarAlarmeComLimite(ctx, alarmeIdem(usuario, "alm_legado_c", "Academia", "06:00"), 30)
		if err != nil {
			t.Fatalf("POST sobre conta duplicada: %v", err)
		}
		if r.Criado {
			t.Fatalf("conta com duplicata legada ganhou um terceiro alarme")
		}
		if r.Alarme.ID != antigo.ID {
			t.Fatalf("adotou %s, esperava o mais antigo (%s)", r.Alarme.ID, antigo.ID)
		}

		// A duplicata preexistente NAO e apagada: dado do usuario fica.
		lista, err := store.ListarAlarmes(ctx, usuario)
		if err != nil {
			t.Fatalf("listar: %v", err)
		}
		if len(lista) != 2 {
			t.Fatalf("esperava as 2 duplicatas preservadas, veio %d", len(lista))
		}

		// E o proximo POST continua reusando, sem criar mais nada.
		r2, err := store.CriarAlarmeComLimite(ctx, alarmeIdem(usuario, "alm_legado_d", "Academia", "06:00"), 30)
		if err != nil {
			t.Fatalf("segundo POST sobre conta duplicada: %v", err)
		}
		if r2.Criado || r2.Alarme.ID != antigo.ID {
			t.Fatalf("segundo POST deveria reusar %s; criado=%v id=%s", antigo.ID, r2.Criado, r2.Alarme.ID)
		}
	})
}
