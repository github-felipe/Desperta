package repository

import (
	"context"
	"errors"
	"sort"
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
	out, err := s.client.Query(ctx, &dynamodb.QueryInput{
		TableName:              aws.String(s.table),
		KeyConditionExpression: aws.String("PK = :pk AND begins_with(SK, :prefix)"),
		ExpressionAttributeValues: map[string]types.AttributeValue{
			":pk":     &types.AttributeValueMemberS{Value: "USER#" + usuarioID},
			":prefix": &types.AttributeValueMemberS{Value: "ALARM#"},
		},
	})
	if err != nil {
		return nil, err
	}

	lista := make([]model.Alarme, 0, len(out.Items))
	for _, raw := range out.Items {
		var item dynamoAlarmeItem
		if err := attributevalue.UnmarshalMap(raw, &item); err != nil {
			return nil, err
		}
		if !item.Excluido {
			lista = append(lista, item.Alarme)
		}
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

func (s *DynamoDBStore) CriarAlarme(ctx context.Context, alarme model.Alarme) error {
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
		ConditionExpression: aws.String("attribute_not_exists(PK)"),
	})
	return err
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

func (s *DynamoDBStore) InativarAlarme(ctx context.Context, usuarioID, alarmeID, atualizadoEm string) error {
	_, err := s.client.UpdateItem(ctx, &dynamodb.UpdateItemInput{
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
