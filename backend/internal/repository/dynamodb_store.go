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
// A criacao e IDEMPOTENTE POR CONTEUDO, e a idempotencia e resolvida na mesma
// transacao do limite. Cada conteudo tem um item proprio —
// PK = USER#<id>, SK = ALARM_IDEM#<assinatura> — que aponta para o alarme que o
// criou. A transacao tenta gravar (a) o alarme, (b) o item de identidade e (c) o
// incremento do contador; se o item de identidade ja existir, a transacao inteira
// e cancelada e o alarme apontado volta como resultado, sem gravar nada.
//
// Por que item dedicado e nao um atributo consultado por GSI: a transacao ja
// oferece a garantia "so um passa" de graca (attribute_not_exists), enquanto um
// indice secundario nao participa de transacao — duas requisicoes concorrentes
// consultariam o GSI antes de qualquer escrita e ambas veriam "nao existe".
//
// O item de identidade sobrevive ao DELETE do alarme. Consertar isso no DELETE
// custaria uma transacao a mais em todo delete; em vez disso, quem reencontra um
// ponteiro para alarme excluido/inexistente o remove (com condicao no
// alarme_id, para nao apagar um ponteiro recem-criado por outra requisicao) e
// repete a transacao. E o caso real de apagar e recriar o mesmo despertador.
//
// PRE-CONDICAO DE OPERACAO: contas criadas antes deste contador existir precisam
// de backfill unico (ver backend/README.md, secao "Limite de 30 alarmes"), pois
// a condicao `attribute_not_exists(total_alarmes)` libera contas sem contador
// para nao bloquea-las — sem backfill, essas contas continuam sujeitas ao
// overrun do bug 01. A idempotencia nao depende de backfill: o item de
// identidade e criado no primeiro POST de cada conteudo. Alarmes duplicados
// gravados ANTES desta correcao continuam na conta (nao se apaga dado do
// usuario para "arrumar" o indice); a partir daqui nao nasce outro.
func (s *DynamoDBStore) CriarAlarmeComLimite(ctx context.Context, alarme model.Alarme, limite int) (ResultadoCriacao, error) {
	assinatura := alarme.AssinaturaConteudo()

	// Duas tentativas: a segunda existe so para o caso de o ponteiro de
	// identidade apontar para um alarme ja excluido (apagar e recriar o mesmo
	// despertador). Um terceiro giro indicaria disputa patologica e e melhor
	// devolver o erro do que girar.
	for tentativa := 0; tentativa < 2; tentativa++ {
		resultado, repetir, err := s.tentarCriarIdempotente(ctx, alarme, assinatura, limite)
		if err != nil {
			return ResultadoCriacao{}, err
		}
		if !repetir {
			return resultado, nil
		}
	}
	return ResultadoCriacao{}, errors.New("nao foi possivel criar alarme: identidade de conteudo em disputa")
}

func (s *DynamoDBStore) tentarCriarIdempotente(ctx context.Context, alarme model.Alarme, assinatura string, limite int) (ResultadoCriacao, bool, error) {
	item, err := attributevalue.MarshalMap(dynamoAlarmeItem{
		PK:     "USER#" + alarme.UsuarioID,
		SK:     "ALARM#" + alarme.ID,
		Alarme: alarme,
	})
	if err != nil {
		return ResultadoCriacao{}, false, err
	}

	_, err = s.client.TransactWriteItems(ctx, &dynamodb.TransactWriteItemsInput{
		TransactItems: []types.TransactWriteItem{
			// [0] O alarme em si.
			{
				Put: &types.Put{
					TableName:           aws.String(s.table),
					Item:                item,
					ConditionExpression: aws.String("attribute_not_exists(PK)"),
				},
			},
			// [1] A identidade de conteudo. Falhar aqui significa "esse
			// conteudo ja existe nesta conta" -> devolve o alarme apontado.
			{
				Put: &types.Put{
					TableName: aws.String(s.table),
					Item: map[string]types.AttributeValue{
						"PK":         &types.AttributeValueMemberS{Value: "USER#" + alarme.UsuarioID},
						"SK":         &types.AttributeValueMemberS{Value: chaveIdemAlarme(assinatura)},
						"alarme_id":  &types.AttributeValueMemberS{Value: alarme.ID},
						"assinatura": &types.AttributeValueMemberS{Value: assinatura},
					},
					ConditionExpression: aws.String("attribute_not_exists(PK)"),
				},
			},
			// [2] O contador do limite.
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
	if err == nil {
		return ResultadoCriacao{Alarme: alarme, Criado: true}, false, nil
	}

	var cancelado *types.TransactionCanceledException
	if !errors.As(err, &cancelado) {
		return ResultadoCriacao{}, false, err
	}
	motivos := cancelado.CancellationReasons
	falhou := func(i int) bool {
		return i < len(motivos) && motivos[i].Code != nil && *motivos[i].Code == "ConditionalCheckFailed"
	}

	// Identidade ja existente: devolve o alarme que ela aponta.
	if falhou(1) {
		existente, achou, err := s.buscarAlarmeDaIdentidade(ctx, alarme.UsuarioID, assinatura)
		if err != nil {
			return ResultadoCriacao{}, false, err
		}
		if achou {
			return ResultadoCriacao{Alarme: existente, Criado: false}, false, nil
		}
		// Ponteiro orfao (alarme excluido ou removido): limpa com condicao no
		// alarme_id lido, para nao apagar um ponteiro novo de outra requisicao.
		if existente.ID == "" {
			// O item desapareceu entre o cancelamento e a leitura: outra
			// requisicao ja limpou. Repete e a transacao decide de novo.
			return ResultadoCriacao{}, true, nil
		}
		if err := s.removerIdentidadeOrfa(ctx, alarme.UsuarioID, assinatura, existente.ID); err != nil {
			return ResultadoCriacao{}, false, err
		}
		return ResultadoCriacao{}, true, nil
	}

	// Limite atingido = alarme e identidade liberaram (indices 0 e 1 sem
	// falha) e o contador recusou.
	if falhou(2) && !falhou(0) && !falhou(1) {
		return ResultadoCriacao{}, false, ErrLimiteAtingido
	}

	// Qualquer outro cancelamento e falha real: sobe em vez de virar 200/400
	// mentiroso.
	return ResultadoCriacao{}, false, err
}

// chaveIdemAlarme devolve o SK do item de identidade de conteudo. O prefixo
// ALARM_IDEM# nao colide com ALARM# (o begins_with da listagem filtra por
// "ALARM#" e "ALARM_IDEM#..." nao casa com esse prefixo por causa do `_`).
func chaveIdemAlarme(assinatura string) string {
	return "ALARM_IDEM#" + assinatura
}

// buscarAlarmeDaIdentidade le o alarme apontado pelo item de identidade. O
// terceiro retorno e false quando o ponteiro aponta para um alarme excluido
// (ou inexistente) — nesse caso o segundo retorno traz o ponteiro orfao para a
// limpeza condicional.
func (s *DynamoDBStore) buscarAlarmeDaIdentidade(ctx context.Context, usuarioID, assinatura string) (model.Alarme, bool, error) {
	out, err := s.client.GetItem(ctx, &dynamodb.GetItemInput{
		TableName: aws.String(s.table),
		Key: map[string]types.AttributeValue{
			"PK": &types.AttributeValueMemberS{Value: "USER#" + usuarioID},
			"SK": &types.AttributeValueMemberS{Value: chaveIdemAlarme(assinatura)},
		},
		ConsistentRead: aws.Bool(true),
	})
	if err != nil {
		return model.Alarme{}, false, err
	}
	idBruto, ok := out.Item["alarme_id"]
	if !ok {
		// Item sumiu entre o cancelamento e a leitura (outra requisicao limpou
		// o orfao): o chamador repete e a transacao decide de novo.
		return model.Alarme{}, false, nil
	}
	id, ok := idBruto.(*types.AttributeValueMemberS)
	if !ok || id.Value == "" {
		return model.Alarme{}, false, nil
	}

	alarme, err := s.BuscarAlarme(ctx, usuarioID, id.Value)
	if err != nil {
		if errors.Is(err, ErrNaoEncontrado) {
			return model.Alarme{ID: id.Value}, false, nil
		}
		return model.Alarme{}, false, err
	}
	if alarme.Excluido {
		return model.Alarme{ID: id.Value}, false, nil
	}
	return alarme, true, nil
}

// removerIdentidadeOrfa apaga o ponteiro que aponta para um alarme excluido.
// A condicao no alarme_id garante que so remove o ponteiro daquele alarme: se
// outra requisicao ja criou um alarme novo para a mesma assinatura, o ponteiro
// dela fica intacto.
func (s *DynamoDBStore) removerIdentidadeOrfa(ctx context.Context, usuarioID, assinatura, alarmeID string) error {
	_, err := s.client.DeleteItem(ctx, &dynamodb.DeleteItemInput{
		TableName: aws.String(s.table),
		Key: map[string]types.AttributeValue{
			"PK": &types.AttributeValueMemberS{Value: "USER#" + usuarioID},
			"SK": &types.AttributeValueMemberS{Value: chaveIdemAlarme(assinatura)},
		},
		ConditionExpression: aws.String("alarme_id = :id"),
		ExpressionAttributeValues: map[string]types.AttributeValue{
			":id": &types.AttributeValueMemberS{Value: alarmeID},
		},
	})
	if err != nil {
		var condErr *types.ConditionalCheckFailedException
		if errors.As(err, &condErr) {
			// Outra requisicao ja trocou/removeu o ponteiro: nada a fazer.
			return nil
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
