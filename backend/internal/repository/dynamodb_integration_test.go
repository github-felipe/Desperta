package repository_test

import (
	"context"
	"errors"
	"os"
	"reflect"
	"strconv"
	"testing"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	awsconfig "github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb/types"
	"github.com/seu-usuario/desperta/backend/internal/model"
	"github.com/seu-usuario/desperta/backend/internal/repository"
)

// TestDynamoDBContadorDeAlarmes pina o contrato do contador `total_alarmes` no
// driver de producao (DynamoDB), que e onde o bug existia: a suite antiga so
// exercitava o FileStore, que conta alarmes varrendo o mapa em vez de manter um
// contador — por isso um decremento gravado na chave errada passava verde.
//
// Roda apenas com DynamoDB Local:
//
//	podman run -d --name ddb -p 8009:8000 amazon/dynamodb-local
//	DDB_ENDPOINT=http://localhost:8009 go test ./internal/repository/ -run DynamoDB -v
func TestDynamoDBContadorDeAlarmes(t *testing.T) {
	store, ctx, cli, tabela := novoStoreDynamoLocal(t)
	usuarioID := "usr_teste"
	criarMetaVazio(t, ctx, cli, tabela, usuarioID)

	const limite = 30
	ids := make([]string, 0, limite)
	for i := 0; i < limite; i++ {
		// Conteudo distinto por alarme: o POST e idempotente por conteudo desde a
		// correcao do D1, entao 30 payloads iguais dariam 1 alarme + 29 replays e
		// o contador nunca chegaria a 30 — o teste mediria dedupe, nao limite.
		a := alarmeTeste(usuarioID, "alm_"+strconv.Itoa(i))
		a.Rotulo = "Alarme " + strconv.Itoa(i)
		if _, err := store.CriarAlarmeComLimite(ctx, a, limite); err != nil {
			t.Fatalf("criar alarme %d: %v", i+1, err)
		}
		ids = append(ids, a.ID)
	}

	if got := lerContador(t, ctx, cli, tabela, usuarioID); got != limite {
		t.Fatalf("contador apos criar %d alarmes: esperava %d, veio %d", limite, limite, got)
	}

	// No limite: criar tem de ser recusado.
	if _, err := store.CriarAlarmeComLimite(ctx, alarmeTeste(usuarioID, "alm_excedente"), limite); !errors.Is(err, repository.ErrLimiteAtingido) {
		t.Fatalf("no limite, criar deveria devolver ErrLimiteAtingido, veio %v", err)
	}

	// R1: excluir tem de decrementar o contador NO ITEM META.
	if err := store.InativarAlarme(ctx, usuarioID, ids[0], time.Now().UTC().Format(time.RFC3339)); err != nil {
		t.Fatalf("inativar alarme: %v", err)
	}
	if got := lerContador(t, ctx, cli, tabela, usuarioID); got != limite-1 {
		t.Fatalf("R1: contador apos excluir 1 de %d: esperava %d, veio %d", limite, limite-1, got)
	}

	// O item do alarme nao pode ganhar atributo espurio de contador.
	if _, existe := atributoDoItem(t, ctx, cli, tabela, usuarioID, "ALARM#"+ids[0], "total_alarmes"); existe {
		t.Fatalf("R1: item ALARM#%s ganhou atributo total_alarmes (o decremento foi gravado no item errado)", ids[0])
	}

	// E a vaga liberada tem de ser utilizavel: o defeito original travava em 30.
	if _, err := store.CriarAlarmeComLimite(ctx, alarmeTeste(usuarioID, "alm_novo_apos_delete"), limite); err != nil {
		t.Fatalf("criar apos excluir deveria liberar vaga, veio %v", err)
	}
	if got := lerContador(t, ctx, cli, tabela, usuarioID); got != limite {
		t.Fatalf("contador apos excluir 1 e criar 1: esperava %d, veio %d", limite, got)
	}
}

// TestDynamoDBExclusaoEmContaLegadaSemContador cobre a conta criada antes do
// contador existir (sem backfill): o DELETE precisa continuar excluindo o
// alarme de verdade. Uma condicao impossivel no item META cancelava a
// transacao inteira enquanto o handler respondia 200 — exclusao que mente.
func TestDynamoDBExclusaoEmContaLegadaSemContador(t *testing.T) {
	store, ctx, cli, tabela := novoStoreDynamoLocal(t)
	usuarioID := "usr_legado"
	criarMetaVazio(t, ctx, cli, tabela, usuarioID)

	// Conta legada: o alarme ja existe, mas o META nao tem total_alarmes.
	alarme := alarmeTeste(usuarioID, "alm_legado")
	gravarAlarmeCru(t, ctx, cli, tabela, alarme)

	if err := store.InativarAlarme(ctx, usuarioID, alarme.ID, time.Now().UTC().Format(time.RFC3339)); err != nil {
		t.Fatalf("inativar alarme de conta legada: %v", err)
	}

	// O que o handler respondeu (200) tem de ser verdade no banco.
	excluido, existe := atributoDoItem(t, ctx, cli, tabela, usuarioID, "ALARM#"+alarme.ID, "excluido")
	if !existe {
		t.Fatalf("DELETE de conta legada nao gravou excluido no item do alarme (200 mentiroso)")
	}
	if b, ok := excluido.(*types.AttributeValueMemberBOOL); !ok || !b.Value {
		t.Fatalf("DELETE de conta legada deveria marcar excluido=true, veio %#v", excluido)
	}
}

// TestDynamoDBUsuarioRoundTripComSenhaHash audita o lado producao do ciclo
// save/load: o driver DynamoDB sempre serializou o hash via dynamodbav, mas
// nenhum teste pinava isso. Se alguem trocar a tag para json ou mudar a forma
// do item, o login passaria a falhar em producao depois de qualquer restart de
// container/Lambda — exatamente o que o FileStore sofreu com json.
func TestDynamoDBUsuarioRoundTripComSenhaHash(t *testing.T) {
	store, ctx, cli, tabela := novoStoreDynamoLocal(t)

	original := model.Usuario{
		ID:        "usr_ddb_hash",
		Nome:      "Acentuacao ok",
		Email:     "ddb@teste.com",
		SenhaHash: "$2a$10$hashNoDynamoQuePrecisaVoltar",
		CriadoEm:  "2026-12-06T03:04:05Z",
	}
	if err := store.CriarUsuario(ctx, original); err != nil {
		t.Fatalf("criar usuario: %v", err)
	}

	// O atributo cru precisa existir no item do perfil.
	if _, existe := atributoDoItem(t, ctx, cli, tabela, original.ID, "PROFILE", "senha_hash"); !existe {
		t.Fatalf("item PROFILE gravado sem senha_hash")
	}

	porEmail, err := store.BuscarUsuarioPorEmail(ctx, "ddb@teste.com")
	if err != nil {
		t.Fatalf("buscar por email: %v", err)
	}
	if porEmail.SenhaHash != original.SenhaHash {
		t.Fatalf("hash perdido no round-trip por email: esperava %q, veio %q",
			original.SenhaHash, porEmail.SenhaHash)
	}
	if !reflect.DeepEqual(original, porEmail) {
		t.Fatalf("usuario divergiu no round-trip por email:\n original: %#v\n gravado:  %#v", original, porEmail)
	}

	porID, err := store.BuscarUsuarioPorID(ctx, original.ID)
	if err != nil {
		t.Fatalf("buscar por id: %v", err)
	}
	if !reflect.DeepEqual(original, porID) {
		t.Fatalf("usuario divergiu no round-trip por id:\n original: %#v\n gravado:  %#v", original, porID)
	}
}

func novoStoreDynamoLocal(t *testing.T) (*repository.DynamoDBStore, context.Context, *dynamodb.Client, string) {
	t.Helper()
	endpoint := os.Getenv("DDB_ENDPOINT")
	if endpoint == "" {
		t.Skip("DDB_ENDPOINT nao definido: teste de integracao com DynamoDB Local ignorado")
	}
	ctx := context.Background()
	t.Setenv("AWS_ENDPOINT_URL_DYNAMODB", endpoint)
	t.Setenv("AWS_REGION", "us-east-1")
	t.Setenv("AWS_ACCESS_KEY_ID", "local")
	t.Setenv("AWS_SECRET_ACCESS_KEY", "local")

	cfg, err := awsconfig.LoadDefaultConfig(ctx,
		awsconfig.WithCredentialsProvider(credentials.NewStaticCredentialsProvider("local", "local", "")),
		awsconfig.WithRegion("us-east-1"),
	)
	if err != nil {
		t.Fatalf("config aws: %v", err)
	}
	cli := dynamodb.NewFromConfig(cfg)

	tabela := "desperta_teste_" + strconv.FormatInt(time.Now().UnixNano(), 10)
	criarTabela(t, ctx, cli, tabela)
	t.Cleanup(func() {
		_, _ = cli.DeleteTable(context.Background(), &dynamodb.DeleteTableInput{TableName: aws.String(tabela)})
	})

	store, err := repository.NovoDynamoDBStore(ctx, tabela)
	if err != nil {
		t.Fatalf("abrir store dynamodb: %v", err)
	}
	return store, ctx, cli, tabela
}

func criarTabela(t *testing.T, ctx context.Context, cli *dynamodb.Client, tabela string) {
	t.Helper()
	_, err := cli.CreateTable(ctx, &dynamodb.CreateTableInput{
		TableName: aws.String(tabela),
		AttributeDefinitions: []types.AttributeDefinition{
			{AttributeName: aws.String("PK"), AttributeType: types.ScalarAttributeTypeS},
			{AttributeName: aws.String("SK"), AttributeType: types.ScalarAttributeTypeS},
		},
		KeySchema: []types.KeySchemaElement{
			{AttributeName: aws.String("PK"), KeyType: types.KeyTypeHash},
			{AttributeName: aws.String("SK"), KeyType: types.KeyTypeRange},
		},
		BillingMode: types.BillingModePayPerRequest,
	})
	if err != nil {
		t.Fatalf("criar tabela %s: %v", tabela, err)
	}
}

// criarMetaVazio grava apenas a chave do item META (sem total_alarmes), como o
// resto do desenho single-table faria antes do contador existir.
func criarMetaVazio(t *testing.T, ctx context.Context, cli *dynamodb.Client, tabela, usuarioID string) {
	t.Helper()
	_, err := cli.PutItem(ctx, &dynamodb.PutItemInput{
		TableName: aws.String(tabela),
		Item: map[string]types.AttributeValue{
			"PK": &types.AttributeValueMemberS{Value: "USER#" + usuarioID},
			"SK": &types.AttributeValueMemberS{Value: "META"},
		},
	})
	if err != nil {
		t.Fatalf("gravar META: %v", err)
	}
}

func gravarAlarmeCru(t *testing.T, ctx context.Context, cli *dynamodb.Client, tabela string, a model.Alarme) {
	t.Helper()
	item := map[string]types.AttributeValue{
		"PK":             &types.AttributeValueMemberS{Value: "USER#" + a.UsuarioID},
		"SK":             &types.AttributeValueMemberS{Value: "ALARM#" + a.ID},
		"id":             &types.AttributeValueMemberS{Value: a.ID},
		"usuario_id":     &types.AttributeValueMemberS{Value: a.UsuarioID},
		"rotulo":         &types.AttributeValueMemberS{Value: a.Rotulo},
		"horario":        &types.AttributeValueMemberS{Value: a.Horario},
		"ativo":          &types.AttributeValueMemberBOOL{Value: true},
		"excluido":       &types.AttributeValueMemberBOOL{Value: false},
		"soneca_minutos": &types.AttributeValueMemberN{Value: "5"},
		"limite_sonecas": &types.AttributeValueMemberN{Value: "2"},
		"audio":          &types.AttributeValueMemberS{Value: "system_default"},
		"desafios":       &types.AttributeValueMemberL{Value: []types.AttributeValue{}},
		"criado_em":      &types.AttributeValueMemberS{Value: a.CriadoEm},
		"atualizado_em":  &types.AttributeValueMemberS{Value: a.AtualizadoEm},
	}
	if _, err := cli.PutItem(ctx, &dynamodb.PutItemInput{TableName: aws.String(tabela), Item: item}); err != nil {
		t.Fatalf("gravar alarme cru: %v", err)
	}
}

func lerContador(t *testing.T, ctx context.Context, cli *dynamodb.Client, tabela, usuarioID string) int {
	t.Helper()
	attr, ok := atributoDoItem(t, ctx, cli, tabela, usuarioID, "META", "total_alarmes")
	if !ok {
		t.Fatalf("META de %s sem total_alarmes", usuarioID)
	}
	n, ok := attr.(*types.AttributeValueMemberN)
	if !ok {
		t.Fatalf("total_alarmes nao e numero: %#v", attr)
	}
	v, err := strconv.Atoi(n.Value)
	if err != nil {
		t.Fatalf("total_alarmes=%q nao e inteiro: %v", n.Value, err)
	}
	return v
}

func atributoDoItem(t *testing.T, ctx context.Context, cli *dynamodb.Client, tabela, usuarioID, sk, nome string) (types.AttributeValue, bool) {
	t.Helper()
	out, err := cli.GetItem(ctx, &dynamodb.GetItemInput{
		TableName: aws.String(tabela),
		Key: map[string]types.AttributeValue{
			"PK": &types.AttributeValueMemberS{Value: "USER#" + usuarioID},
			"SK": &types.AttributeValueMemberS{Value: sk},
		},
	})
	if err != nil {
		t.Fatalf("GetItem %s: %v", sk, err)
	}
	v, ok := out.Item[nome]
	return v, ok
}

func alarmeTeste(usuarioID, id string) model.Alarme {
	agora := time.Now().UTC().Format(time.RFC3339)
	return model.Alarme{
		ID:            id,
		UsuarioID:     usuarioID,
		Rotulo:        "Teste",
		Horario:       "06:30",
		DiasSemana:    []string{"seg"},
		Ativo:         true,
		SonecaMinutos: 5,
		LimiteSonecas: 2,
		Audio:         "system_default",
		CriadoEm:      agora,
		AtualizadoEm:  agora,
	}
}
