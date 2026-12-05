package repository

import (
	"context"
	"errors"
	"sort"
	"strconv"
	"strings"

	"github.com/aws/aws-sdk-go-v2/aws"
	awsconfig "github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/feature/dynamodb/attributevalue"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb/types"
	"github.com/seu-usuario/desperta/backend/internal/model"
)

// DynamoDBStore implementa Store em tabela unica (Single-Table Design) no DynamoDB.
// Chaves:
// - Perfil usuario: PK = USER#<id>,    SK = PROFILE
// - Unicidade email: PK = EMAIL#<email>, SK = USER
// - Alarme:         PK = USER#<id>,    SK = ALARM#<alarme_id>
type DynamoDBStore struct {
	client *dynamodb.Client
	table  string
}

type dynamoUsuarioItem struct {
	PK string `dynamodbav:"PK"`
	SK string `dynamodbav:"SK"`
	model.Usuario
}

type dynamoEmailIndexItem struct {
	PK        string `dynamodbav:"PK"`
	SK        string `dynamodbav:"SK"`
	UsuarioID string `dynamodbav:"usuario_id"`
}

type dynamoAlarmeItem struct {
	PK string `dynamodbav:"PK"`
	SK string `dynamodbav:"SK"`
	model.Alarme
}

// NovoDynamoDBStore inicializa o cliente AWS SDK v2 usando as credenciais da IAM Role da Lambda.
func NovoDynamoDBStore(ctx context.Context, tableName string) (*DynamoDBStore, error) {
	cfg, err := awsconfig.LoadDefaultConfig(ctx)
	if err != nil {
		return nil, err
	}
	return &DynamoDBStore{
		client: dynamodb.NewFromConfig(cfg),
		table:  tableName,
	}, nil
}

func (s *DynamoDBStore) CriarUsuario(ctx context.Context, u model.Usuario) error {
	emailNorm := strings.ToLower(strings.TrimSpace(u.Email))
	u.Email = emailNorm

	usuarioItem, err := attributevalue.MarshalMap(dynamoUsuarioItem{
		PK:      "USER#" + u.ID,
		SK:      "PROFILE",
		Usuario: u,
	})
	if err != nil {
		return err
	}

	emailItem, err := attributevalue.MarshalMap(dynamoEmailIndexItem{
		PK:        "EMAIL#" + emailNorm,
		SK:        "USER",
		UsuarioID: u.ID,
	})
	if err != nil {
		return err
	}

	_, err = s.client.TransactWriteItems(ctx, &dynamodb.TransactWriteItemsInput{
		TransactItems: []types.TransactWriteItem{
			{
				Put: &types.Put{
					TableName:           aws.String(s.table),
					Item:                emailItem,
					ConditionExpression: aws.String("attribute_not_exists(PK)"),
				},
			},
			{
				Put: &types.Put{
					TableName:           aws.String(s.table),
					Item:                usuarioItem,
					ConditionExpression: aws.String("attribute_not_exists(PK)"),
				},
			},
		},
	})
	if err != nil {
		var canceled *types.TransactionCanceledException
		if errors.As(err, &canceled) {
			return ErrConflito
		}
		return err
	}
	return nil
}

func (s *DynamoDBStore) BuscarUsuarioPorEmail(ctx context.Context, email string) (model.Usuario, error) {
	emailNorm := strings.ToLower(strings.TrimSpace(email))
	out, err := s.client.GetItem(ctx, &dynamodb.GetItemInput{
		TableName: aws.String(s.table),
		Key: map[string]types.AttributeValue{
			"PK": &types.AttributeValueMemberS{Value: "EMAIL#" + emailNorm},
			"SK": &types.AttributeValueMemberS{Value: "USER"},
		},
	})
	if err != nil {
		return model.Usuario{}, err
	}
	if len(out.Item) == 0 {
		return model.Usuario{}, ErrNaoEncontrado
	}

	var idx dynamoEmailIndexItem
	if err := attributevalue.UnmarshalMap(out.Item, &idx); err != nil {
		return model.Usuario{}, err
	}
	return s.BuscarUsuarioPorID(ctx, idx.UsuarioID)
}

func (s *DynamoDBStore) BuscarUsuarioPorID(ctx context.Context, id string) (model.Usuario, error) {
	out, err := s.client.GetItem(ctx, &dynamodb.GetItemInput{
		TableName: aws.String(s.table),
		Key: map[string]types.AttributeValue{
			"PK": &types.AttributeValueMemberS{Value: "USER#" + id},
			"SK": &types.AttributeValueMemberS{Value: "PROFILE"},
		},
	})
	if err != nil {
		return model.Usuario{}, err
	}
	if len(out.Item) == 0 {
		return model.Usuario{}, ErrNaoEncontrado
	}

	var item dynamoUsuarioItem
	if err := attributevalue.UnmarshalMap(out.Item, &item); err != nil {
		return model.Usuario{}, err
	}
	return item.Usuario, nil
}

func (s *DynamoDBStore) ListarAlarmes(ctx context.Context, usuarioID string) ([]model.Alarme, error) {
	// Query devolve no maximo 1 MB por pagina; sem paginar, uma conta com
	// historico grande receberia uma lista truncada em silencio (e o total
	// seria subcontado). Pagina ate esgotar LastEvaluatedKey.
	var (
		lista  []model.Alarme
		inicio map[string]types.AttributeValue
	)
	for {
		out, err := s.client.Query(ctx, &dynamodb.QueryInput{
			TableName:              aws.String(s.table),
			KeyConditionExpression: aws.String("PK = :pk AND begins_with(SK, :prefix)"),
			ExpressionAttributeValues: map[string]types.AttributeValue{
				":pk":     &types.AttributeValueMemberS{Value: "USER#" + usuarioID},
				":prefix": &types.AttributeValueMemberS{Value: "ALARM#"},
			},
			ExclusiveStartKey: inicio,
		})
		if err != nil {
			return nil, err
		}

		for _, raw := range out.Items {
			var item dynamoAlarmeItem
			if err := attributevalue.UnmarshalMap(raw, &item); err != nil {
				return nil, err
			}
			if !item.Excluido {
				lista = append(lista, item.Alarme)
			}
		}

		if len(out.LastEvaluatedKey) == 0 {
			break
		}
		inicio = out.LastEvaluatedKey
	}

	sort.Slice(lista, func(i, j int) bool {
		if lista[i].Horario != lista[j].Horario {
			return lista[i].Horario < lista[j].Horario
		}
		return lista[i].CriadoEm < lista[j].CriadoEm
	})
	return lista, nil
}

func (s *DynamoDBStore) BuscarAlarme(ctx context.Context, usuarioID, alarmeID string) (model.Alarme, error) {
	out, err := s.client.GetItem(ctx, &dynamodb.GetItemInput{
		TableName: aws.String(s.table),
		Key: map[string]types.AttributeValue{
			"PK": &types.AttributeValueMemberS{Value: "USER#" + usuarioID},
			"SK": &types.AttributeValueMemberS{Value: "ALARM#" + alarmeID},
		},
	})
	if err != nil {
		return model.Alarme{}, err
	}
	if len(out.Item) == 0 {
		return model.Alarme{}, ErrNaoEncontrado
	}

	var item dynamoAlarmeItem
	if err := attributevalue.UnmarshalMap(out.Item, &item); err != nil {
		return model.Alarme{}, err
	}
	return item.Alarme, nil
}

// CriarAlarmeComLimite grava o alarme e incrementa o contador atomico do usuario
// (USER#<id> / META, atributo `total_alarmes`) na MESMA transacao, com condicao
// de limite no incremento. Isso fecha o TOCTOU que existia quando o handler
// listava antes de criar: duas criacoes concorrentes disputam a mesma condicao
// e apenas uma passa quando o contador esta no limite.
//
// PRE-CONDICAO DE OPERACAO: contas criadas antes deste contador existir precisam
// de backfill unico (ver backend/README.md, secao "Limite de 30 alarmes"), pois
// a condicao `attribute_not_exists(total_alarmes)` libera contas sem contador
// para nao bloquea-las — sem backfill, essas contas continuam sujeitas ao
// overrun do bug 01.
func (s *DynamoDBStore) CriarAlarmeComLimite(ctx context.Context, alarme model.Alarme, limite int) error {
	item, err := attributevalue.MarshalMap(dynamoAlarmeItem{
		PK:     "USER#" + alarme.UsuarioID,
		SK:     "ALARM#" + alarme.ID,
		Alarme: alarme,
	})
	if err != nil {
		return err
	}

	_, err = s.client.TransactWriteItems(ctx, &dynamodb.TransactWriteItemsInput{
		TransactItems: []types.TransactWriteItem{
			{
				Put: &types.Put{
					TableName:           aws.String(s.table),
					Item:                item,
					ConditionExpression: aws.String("attribute_not_exists(PK)"),
				},
			},
			{
				Update: &types.Update{
					TableName: aws.String(s.table),
					Key: map[string]types.AttributeValue{
						"PK": &types.AttributeValueMemberS{Value: "USER#" + alarme.UsuarioID},
						"SK": &types.AttributeValueMemberS{Value: "META"},
					},
					UpdateExpression:    aws.String("ADD total_alarmes :um"),
					ConditionExpression: aws.String("attribute_not_exists(total_alarmes) OR total_alarmes < :limite"),
					ExpressionAttributeValues: map[string]types.AttributeValue{
						":um":     &types.AttributeValueMemberN{Value: "1"},
						":limite": &types.AttributeValueMemberN{Value: strconv.Itoa(limite)},
					},
				},
			},
		},
	})
	if err != nil {
		var canceled *types.TransactionCanceledException
		if errors.As(err, &canceled) {
			// TransactItems na ordem: [0]=Put do alarme, [1]=Update do contador.
			// Limite atingido = Put liberou (Code "None") e o contador recusou.
			motivos := canceled.CancellationReasons
			if len(motivos) == 2 &&
				motivos[1].Code != nil && *motivos[1].Code == "ConditionalCheckFailed" &&
				motivos[0].Code != nil && *motivos[0].Code == "None" {
				return ErrLimiteAtingido
			}
			for _, motivo := range motivos {
				if motivo.Code != nil && *motivo.Code == "ConditionalCheckFailed" &&
					motivo.Message != nil && strings.Contains(*motivo.Message, "total_alarmes") {
					return ErrLimiteAtingido
				}
			}
		}
		return err
	}
	return nil
}

func (s *DynamoDBStore) AtualizarAlarme(ctx context.Context, alarme model.Alarme) error {
	item, err := attributevalue.MarshalMap(dynamoAlarmeItem{
		PK:     "USER#" + alarme.UsuarioID,
		SK:     "ALARM#" + alarme.ID,
		Alarme: alarme,
	})
	if err != nil {
		return err
	}

	_, err = s.client.PutItem(ctx, &dynamodb.PutItemInput{
		TableName:           aws.String(s.table),
		Item:                item,
		ConditionExpression: aws.String("attribute_exists(PK) AND excluido = :falso"),
		ExpressionAttributeValues: map[string]types.AttributeValue{
			":falso": &types.AttributeValueMemberBOOL{Value: false},
		},
	})
	if err != nil {
		var condErr *types.ConditionalCheckFailedException
		if errors.As(err, &condErr) {
			return ErrNaoEncontrado
		}
		return err
	}
	return nil
}

// InativarAlarme marca o alarme como excluido e decrementa o contador atomico
// do usuario na MESMA transacao.
//
// O decremento e o que mantem o limite utilizavel: sem ele, criar e remover 30
// vezes deixava a conta bloqueada para sempre, porque o contador so crescia e a
// remocao nao devolvia a vaga. A condicao do alarme garante que so decrementa
// uma vez mesmo com DELETEs concorrentes.
//
// Duas armadilhas que ja custaram uma regressao (QA R1):
//   - o Update do contador TEM de apontar para PK=USER#<id> / SK=META. Quando
//     ele foi anexado ao Update do proprio alarme (SK=ALARM#<id>), o SET caiu no
//     item errado: o META ficava parado em 30 para sempre e cada alarme excluido
//     ganhava um atributo total_alarmes espurio. O FileStore nao reproduz isso
//     porque conta alarmes varrendo o mapa em vez de manter contador.
//   - o Update do contador NAO pode ter ConditionExpression que possa falhar:
//     no TransactWriteItems uma condicao que falha cancela a transacao INTEIRA,
//     entao conta legada sem `total_alarmes` (sem backfill) respondia 200 sem
//     gravar `excluido`. Por isso o decremento usa if_not_exists: conta sem
//     contador vira 0 (segue permissiva, como o README ja documenta para o
//     periodo sem backfill) em vez de abortar a exclusao.
func (s *DynamoDBStore) InativarAlarme(ctx context.Context, usuarioID, alarmeID, atualizadoEm string) error {
	_, err := s.client.TransactWriteItems(ctx, &dynamodb.TransactWriteItemsInput{
		TransactItems: []types.TransactWriteItem{
			{
				Update: &types.Update{
					TableName: aws.String(s.table),
					Key: map[string]types.AttributeValue{
						"PK": &types.AttributeValueMemberS{Value: "USER#" + usuarioID},
						"SK": &types.AttributeValueMemberS{Value: "ALARM#" + alarmeID},
					},
					ConditionExpression: aws.String("attribute_exists(PK) AND excluido = :falso"),
					UpdateExpression:    aws.String("SET excluido = :verdadeiro, ativo = :falso, atualizado_em = :agora"),
					ExpressionAttributeValues: map[string]types.AttributeValue{
						":falso":      &types.AttributeValueMemberBOOL{Value: false},
						":verdadeiro": &types.AttributeValueMemberBOOL{Value: true},
						":agora":      &types.AttributeValueMemberS{Value: atualizadoEm},
					},
				},
			},
			{
				// Sem ConditionExpression de proposito (ver comentario da funcao):
				// uma condicao que falha aqui cancelaria a exclusao do alarme.
				// if_not_exists(:um) - :um evita contador negativo em conta
				// legada sem backfill: o valor cai para 0 e a conta continua
				// sujeita ao overrun documentado, nunca a uma exclusao perdida.
				Update: &types.Update{
					TableName: aws.String(s.table),
					Key: map[string]types.AttributeValue{
						"PK": &types.AttributeValueMemberS{Value: "USER#" + usuarioID},
						"SK": &types.AttributeValueMemberS{Value: "META"},
					},
					UpdateExpression: aws.String("SET total_alarmes = if_not_exists(total_alarmes, :um) - :um"),
					ExpressionAttributeValues: map[string]types.AttributeValue{
						":um": &types.AttributeValueMemberN{Value: "1"},
					},
				},
			},
		},
	})
	if err != nil {
		var canceled *types.TransactionCanceledException
		if errors.As(err, &canceled) {
			// TransactItems na ordem: [0]=Update do alarme, [1]=Update do META.
			// O contador nao tem condicao, entao o unico cancelamento legitimo
			// e o alarme inexistente/ja excluido ([0]) -> 404. Qualquer outro
			// motivo e falha real e sobe, em vez de virar 200 mentiroso.
			motivos := canceled.CancellationReasons
			if len(motivos) > 0 && motivos[0].Code != nil && *motivos[0].Code == "ConditionalCheckFailed" {
				return ErrNaoEncontrado
			}
		}
		return err
	}
	return nil
}
