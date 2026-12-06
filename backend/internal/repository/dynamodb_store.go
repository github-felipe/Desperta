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

// BuscarAlarme le com ConsistentRead: o PUT deriva a assinatura ANTIGA do
// registro por esta leitura, e uma versao atrasada faria a transacao remover o
// item de identidade errado (ou deixar de remover o certo). GetItem consistente
// custa 2x RCU e nao tem downside de correcao.
func (s *DynamoDBStore) BuscarAlarme(ctx context.Context, usuarioID, alarmeID string) (model.Alarme, error) {
	out, err := s.client.GetItem(ctx, &dynamodb.GetItemInput{
		TableName: aws.String(s.table),
		Key: map[string]types.AttributeValue{
			"PK": &types.AttributeValueMemberS{Value: "USER#" + usuarioID},
			"SK": &types.AttributeValueMemberS{Value: "ALARM#" + alarmeID},
		},
		ConsistentRead: aws.Bool(true),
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
// A criacao e IDEMPOTENTE POR CONTEUDO. A identidade de um conteudo e o proprio
// indice: PK = USER#<id>, SK = ALARM_IDEM#<assinatura do conteudo>. Um alarme
// nasce junto com a escrita desse item, na mesma transacao — logo duas
// requisicoes concorrentes do mesmo payload nao podem ambas ver "nao existe".
//
// Por que item dedicado e nao um atributo consultado por GSI: a transacao ja
// oferece a garantia "so um passa" de graca (attribute_not_exists), enquanto um
// indice secundario nao participa de transacao — duas requisicoes concorrentes
// consultariam o GSI antes de qualquer escrita e ambas veriam "nao existe".
//
// O item de identidade sobrevive ao DELETE do alarme. Apagar o item no DELETE
// seria a alternativa, mas a transacao do DELETE e a do POST nao se enxergam: a
// janela entre "apagou o alarme" e "apagou o item" deixaria um POST concorrente
// recriar o alarme a partir de um item que ainda existia. Entao o DELETE nao
// toca no item, e o proximo POST com aquele conteudo encontra um ponteiro para
// alarme excluido, o remove com condicao no `alarme_id` (para nao apagar o
// ponteiro que outra requisicao acabou de criar) e repete a transacao.
//
// Consequencia assumida, igual nos dois drivers: apagar e depois reenviar o
// MESMO conteudo cria um alarme novo (o usuario pediu o despertador de volta).
// O que nao acontece mais e o reenvio de um conteudo que continua ATIVO criar
// uma segunda linha.
//
// CONTAS JA DUPLICADAS: o item de identidade nasce no primeiro POST de cada
// conteudo, entao alarmes duplicados gravados ANTES desta correcao nao tem item
// nenhum. Para essas contas, a ausencia do item nao prova ausencia de duplicata:
// antes de gravar, a lista de alarmes ativos do usuario e varrida (<= 30
// alarmes, uma Query) e o mais antigo com a mesma assinatura ADOTA a identidade
// em vez de ganhar um irmao. E o mesmo comportamento do FileStore, e e o que
// impede que o deploy conserte o futuro e piore o presente de quem ja tinha 10
// alarmes onde havia 2. Nada e apagado: a duplicata preexistente fica com o
// usuario, o servidor so para de criar mais.
//
// PRE-CONDICAO DE OPERACAO: contas criadas antes deste contador existir precisam
// de backfill unico (ver backend/README.md, secao "Limite de 30 alarmes"), pois
// a condicao `attribute_not_exists(total_alarmes)` libera contas sem contador
// para nao bloquea-las — sem backfill, essas contas continuam sujeitas ao
// overrun do bug 01.
func (s *DynamoDBStore) CriarAlarmeComLimite(ctx context.Context, alarme model.Alarme, limite int) (ResultadoCriacao, error) {
	assinatura := alarme.AssinaturaConteudo()

	// No maximo tres voltas: limpar ponteiro morto, perder a adocao de duplicata
	// legada para outra requisicao e gravar. Mais que isso e disputa patologica e
	// e melhor devolver o erro do que girar.
	for tentativa := 0; tentativa < 3; tentativa++ {
		resultado, repetir, err := s.tentarCriarComIdentidade(ctx, alarme, assinatura, limite)
		if err != nil {
			return ResultadoCriacao{}, err
		}
		if !repetir {
			return resultado, nil
		}
	}
	return ResultadoCriacao{}, errors.New("nao foi possivel criar alarme: identidade de conteudo em disputa")
}

// tentarCriarComIdentidade faz uma tentativa da criacao. O segundo retorno pede
// ao chamador que repita (item de identidade morto foi limpo, ou a adocao de uma
// duplicata legada perdeu a corrida).
func (s *DynamoDBStore) tentarCriarComIdentidade(ctx context.Context, alarme model.Alarme, assinatura string, limite int) (ResultadoCriacao, bool, error) {
	// 1. O item de identidade manda. Se existe e e vivo, o conteudo ja esta na
	// conta — devolve o alarme que ele aponta, sem transacao.
	existente, temItem, err := s.alarmeDaIdentidade(ctx, alarme.UsuarioID, assinatura)
	if err != nil {
		return ResultadoCriacao{}, false, err
	}
	if temItem {
		switch {
		case existente.ID == "":
			// Item morto (alarme removido do banco): limpa e repete.
			if err := s.removerIdentidade(ctx, alarme.UsuarioID, assinatura, ""); err != nil {
				return ResultadoCriacao{}, false, err
			}
			return ResultadoCriacao{}, true, nil
		case existente.Excluido || existente.AssinaturaConteudo() != assinatura:
			// Ponteiro para alarme apagado, ou editado para outro conteudo (um
			// PUT muda a assinatura do alarme sem tocar no item antigo). Confiar
			// so no ponteiro devolveria um registro editado para um POST de
			// conteudo diferente; por isso a assinatura e reconferida.
			if err := s.removerIdentidade(ctx, alarme.UsuarioID, assinatura, existente.ID); err != nil {
				return ResultadoCriacao{}, false, err
			}
			return ResultadoCriacao{}, true, nil
		default:
			return ResultadoCriacao{Alarme: existente, Criado: false}, false, nil
		}
	}

	// 2. Sem item de identidade: pode ser conteudo novo ou duplicata gravada
	// antes desta correcao (ver comentario da funcao). A varredura e uma Query
	// com no maximo 30 itens e so acontece no caminho de criacao.
	legado, err := s.alarmeAtivoComAssinatura(ctx, alarme.UsuarioID, assinatura)
	if err != nil {
		return ResultadoCriacao{}, false, err
	}
	if legado != nil {
		// Adota a identidade apontando para o mais antigo. Condicao de
		// inexistencia: se outra requisicao adotou primeiro, o ponteiro dela
		// vale e esta tentativa repete para ler o resultado.
		_, err := s.client.PutItem(ctx, &dynamodb.PutItemInput{
			TableName: aws.String(s.table),
			Item: map[string]types.AttributeValue{
				"PK":         &types.AttributeValueMemberS{Value: "USER#" + alarme.UsuarioID},
				"SK":         &types.AttributeValueMemberS{Value: chaveIdemAlarme(assinatura)},
				"alarme_id":  &types.AttributeValueMemberS{Value: legado.ID},
				"assinatura": &types.AttributeValueMemberS{Value: assinatura},
				"criado_em":  &types.AttributeValueMemberS{Value: legado.CriadoEm},
			},
			ConditionExpression: aws.String("attribute_not_exists(PK)"),
		})
		if err != nil {
			var condErr *types.ConditionalCheckFailedException
			if errors.As(err, &condErr) {
				return ResultadoCriacao{}, true, nil
			}
			return ResultadoCriacao{}, false, err
		}
		return ResultadoCriacao{Alarme: *legado, Criado: false}, false, nil
	}

	// 3. Conteudo novo: nasce o alarme, a identidade e o incremento juntos.
	return s.transacaoDeCriacao(ctx, alarme, assinatura, limite)
}

// transacaoDeCriacao tenta gravar alarme + identidade + contador como uma coisa
// so. O alarme so existe se a identidade nao existia.
func (s *DynamoDBStore) transacaoDeCriacao(ctx context.Context, alarme model.Alarme, assinatura string, limite int) (ResultadoCriacao, bool, error) {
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
			// [1] A identidade de conteudo. Recusar aqui significa "esse
			// conteudo ja existe nesta conta": nada e gravado.
			{
				Put: &types.Put{
					TableName: aws.String(s.table),
					Item: map[string]types.AttributeValue{
						"PK":         &types.AttributeValueMemberS{Value: "USER#" + alarme.UsuarioID},
						"SK":         &types.AttributeValueMemberS{Value: chaveIdemAlarme(assinatura)},
						"alarme_id":  &types.AttributeValueMemberS{Value: alarme.ID},
						"assinatura": &types.AttributeValueMemberS{Value: assinatura},
						"criado_em":  &types.AttributeValueMemberS{Value: alarme.CriadoEm},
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
		var conflito *types.TransactionConflictException
		if errors.As(err, &conflito) {
			// Outra transacao tocou os mesmos itens: repetir e o que a API
			// recomenda, e o chamador tem voltas de sobra.
			return ResultadoCriacao{}, true, nil
		}
		return ResultadoCriacao{}, false, err
	}

	motivos := cancelado.CancellationReasons

	// O limite e checado primeiro, mas so responde ErrLimiteAtingido quando a
	// identidade nao falhou tambem. Se as duas falharam, o conteudo ja existe e
	// a resposta correta e o registro existente: quem esta no teto reenviando o
	// que ja tem nao pode receber "limite atingido".
	if motivoDoIndice(motivos, 2) && !motivoDoIndice(motivos, 1) {
		return ResultadoCriacao{}, false, ErrLimiteAtingido
	}
	if motivoDoIndice(motivos, 1) {
		// Outra requisicao gravou a identidade entre a leitura e a transacao.
		return ResultadoCriacao{}, true, nil
	}
	return ResultadoCriacao{}, false, err
}

// chaveIdemAlarme devolve o SK do item de identidade de conteudo. O prefixo
// ALARM_IDEM# nao colide com ALARM#: a listagem filtra por begins_with(SK,
// "ALARM#") e "ALARM_IDEM#..." nao casa com esse prefixo (o `_` vem antes do
// `#`).
func chaveIdemAlarme(assinatura string) string {
	return "ALARM_IDEM#" + assinatura
}

// alarmeDaIdentidade le o alarme apontado pelo item de identidade de conteudo.
// `temItem` distingue "nao existe identidade" (criacao livre) de "identidade
// existe mas o alarme sumiu" (ID vazio, para o chamador limpar o ponteiro).
func (s *DynamoDBStore) alarmeDaIdentidade(ctx context.Context, usuarioID, assinatura string) (model.Alarme, bool, error) {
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
	if len(out.Item) == 0 {
		return model.Alarme{}, false, nil
	}
	bruto, ok := out.Item["alarme_id"]
	if !ok {
		return model.Alarme{}, true, nil
	}
	id, ok := bruto.(*types.AttributeValueMemberS)
	if !ok || id.Value == "" {
		return model.Alarme{}, true, nil
	}

	alarme, err := s.BuscarAlarme(ctx, usuarioID, id.Value)
	if err != nil {
		if errors.Is(err, ErrNaoEncontrado) {
			return model.Alarme{ID: id.Value}, true, nil
		}
		return model.Alarme{}, true, err
	}
	return alarme, true, nil
}

// alarmeAtivoComAssinatura devolve o alarme ativo mais antigo do usuario com a
// assinatura dada, ou nil. E a rede de seguranca para contas duplicadas antes
// desta correcao, que nao tem item de identidade.
func (s *DynamoDBStore) alarmeAtivoComAssinatura(ctx context.Context, usuarioID, assinatura string) (*model.Alarme, error) {
	lista, err := s.ListarAlarmes(ctx, usuarioID)
	if err != nil {
		return nil, err
	}
	var escolhido *model.Alarme
	for i := range lista {
		if lista[i].AssinaturaConteudo() != assinatura {
			continue
		}
		if escolhido == nil ||
			lista[i].CriadoEm < escolhido.CriadoEm ||
			(lista[i].CriadoEm == escolhido.CriadoEm && lista[i].ID < escolhido.ID) {
			copia := lista[i]
			escolhido = &copia
		}
	}
	return escolhido, nil
}

// removerIdentidade apaga um item de identidade que aponta para alarme morto.
// A condicao no alarme_id garante que so remove o ponteiro daquele alarme: se
// outra requisicao ja escreveu outro, o ponteiro dela fica intacto. alarmeID
// vazio significa "apaga o item morto, seja qual for o id que ele carrega".
func (s *DynamoDBStore) removerIdentidade(ctx context.Context, usuarioID, assinatura, alarmeID string) error {
	entrada := &dynamodb.DeleteItemInput{
		TableName: aws.String(s.table),
		Key: map[string]types.AttributeValue{
			"PK": &types.AttributeValueMemberS{Value: "USER#" + usuarioID},
			"SK": &types.AttributeValueMemberS{Value: chaveIdemAlarme(assinatura)},
		},
	}
	if alarmeID != "" {
		entrada.ConditionExpression = aws.String("alarme_id = :id")
		entrada.ExpressionAttributeValues = map[string]types.AttributeValue{
			":id": &types.AttributeValueMemberS{Value: alarmeID},
		}
	}
	_, err := s.client.DeleteItem(ctx, entrada)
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

// motivoDoIndice diz se a transacao cancelou por causa do item naquela posicao.
func motivoDoIndice(motivos []types.CancellationReason, i int) bool {
	return i < len(motivos) && motivos[i].Code != nil && *motivos[i].Code == "ConditionalCheckFailed"
}

// AtualizarAlarme grava o alarme e mantem o item de identidade de conteudo em
// dia na MESMA transacao.
//
// Sem isso a idempotencia do POST divergiria entre os drivers. No FileStore a
// identidade e derivada por varredura, entao editar o horario "move" o alarme de
// conteudo de graca. Aqui a identidade e um item: depois de um PUT que troca o
// conteudo de A para B, o item de A ficaria apontando para um alarme que ja nao
// tem o conteudo A (a leitura do POST reconfere a assinatura e limpa o ponteiro),
// mas NAO existiria item para B — um POST de B criaria uma duplicata do alarme
// que o usuario acabou de editar.
//
// Regra de posse do item, igual a do FileStore: o item pertence ao alarme ATIVO
// mais antigo com aquele conteudo. Daí a condicao `criado_em > :meu` — um alarme
// mais novo nao rouba a identidade de um mais velho com o mesmo conteudo. E o
// caso de dois alarmes distintos que o PUT tornou iguais: o POST devolve o mais
// antigo, deterministicamente, sem depender da ordem de chegada.
//
// QUEM PODE FALHAR, E O QUE ACONTECE: o item de identidade e o unico conserto
// com auto-recuperacao — se o PUT nao conseguir escreve-lo (disputa com outra
// requisicao), o indice fica atrasado e o proximo POST o reescreve. A gravacao
// do ALARME nao tem segunda chance: se ela falhar, a edicao do usuario se perde
// com 500. Por isso a transacao inclui os dois, e o fallback cobre exatamente o
// caso "alarme gravado, indice nao" — nunca o inverso.
func (s *DynamoDBStore) AtualizarAlarme(ctx context.Context, alarme model.Alarme) error {
	anterior, err := s.BuscarAlarme(ctx, alarme.UsuarioID, alarme.ID)
	if err != nil {
		return err
	}
	if anterior.Excluido {
		return ErrNaoEncontrado
	}

	item, err := attributevalue.MarshalMap(dynamoAlarmeItem{
		PK:     "USER#" + alarme.UsuarioID,
		SK:     "ALARM#" + alarme.ID,
		Alarme: alarme,
	})
	if err != nil {
		return err
	}

	assinaturaNova := alarme.AssinaturaConteudo()
	assinaturaAntiga := anterior.AssinaturaConteudo()

	// Ordem: o Put da assinatura nova vem antes do Delete da antiga. Quando as
	// assinaturas coincidem — o caso comum, PUT que so muda `ativo` — o Delete
	// nem entra, e o indice nao tem trabalho extra.
	transacao := []types.TransactWriteItem{
		{
			Put: &types.Put{
				TableName:           aws.String(s.table),
				Item:                item,
				ConditionExpression: aws.String("attribute_exists(PK) AND excluido = :falso"),
				ExpressionAttributeValues: map[string]types.AttributeValue{
					":falso": &types.AttributeValueMemberBOOL{Value: false},
				},
			},
		},
		{
			// Posse do conteudo novo: livre, meu, ou de um alarme mais novo.
			Put: &types.Put{
				TableName: aws.String(s.table),
				Item: map[string]types.AttributeValue{
					"PK":         &types.AttributeValueMemberS{Value: "USER#" + alarme.UsuarioID},
					"SK":         &types.AttributeValueMemberS{Value: chaveIdemAlarme(assinaturaNova)},
					"alarme_id":  &types.AttributeValueMemberS{Value: alarme.ID},
					"assinatura": &types.AttributeValueMemberS{Value: assinaturaNova},
					"criado_em":  &types.AttributeValueMemberS{Value: alarme.CriadoEm},
				},
				ConditionExpression: aws.String("attribute_not_exists(PK) OR alarme_id = :eu OR criado_em > :meu"),
				ExpressionAttributeValues: map[string]types.AttributeValue{
					":eu":  &types.AttributeValueMemberS{Value: alarme.ID},
					":meu": &types.AttributeValueMemberS{Value: alarme.CriadoEm},
				},
			},
		},
	}

	if assinaturaAntiga != assinaturaNova {
		transacao = append(transacao, types.TransactWriteItem{
			Delete: &types.Delete{
				TableName: aws.String(s.table),
				Key: map[string]types.AttributeValue{
					"PK": &types.AttributeValueMemberS{Value: "USER#" + alarme.UsuarioID},
					"SK": &types.AttributeValueMemberS{Value: chaveIdemAlarme(assinaturaAntiga)},
				},
				// A condicao exige as duas coisas: o item ainda aponta para
				// mim E ainda carrega a assinatura antiga. So `alarme_id` nao
				// basta — se uma leitura atrasada me fez achar que a
				// assinatura mudou, o item pode ja ser o NOVO, e apaga-lo
				// reabriria a duplicata.
				ConditionExpression: aws.String("alarme_id = :eu AND assinatura = :antiga"),
				ExpressionAttributeValues: map[string]types.AttributeValue{
					":eu":     &types.AttributeValueMemberS{Value: alarme.ID},
					":antiga": &types.AttributeValueMemberS{Value: assinaturaAntiga},
				},
			},
		})
	}

	_, err = s.client.TransactWriteItems(ctx, &dynamodb.TransactWriteItemsInput{TransactItems: transacao})
	if err == nil {
		return nil
	}

	var cancelado *types.TransactionCanceledException
	if !errors.As(err, &cancelado) {
		return err
	}
	motivos := cancelado.CancellationReasons
	if motivoDoIndice(motivos, 0) {
		// [0] falhou: alarme inexistente ou ja excluido (corrida com DELETE).
		return ErrNaoEncontrado
	}
	if motivoDoIndice(motivos, 1) || motivoDoIndice(motivos, 2) {
		// O alarme nao falhou; quem recusou foi o indice. Grava a edicao e
		// deixa o indice para o proximo POST — ele se autocorrige, a edicao nao.
		return s.gravarAlarmeSemIndice(ctx, item)
	}
	return err
}

// gravarAlarmeSemIndice e o fallback do PUT quando o item de identidade e
// recusado (outro alarme mais antigo detem aquele conteudo, ou disputa entre
// transacoes). A edicao do usuario nao pode se perder por causa de um indice que
// se reconstroi sozinho: o alarme e gravado, e o proximo POST reavalia a posse.
func (s *DynamoDBStore) gravarAlarmeSemIndice(ctx context.Context, item map[string]types.AttributeValue) error {
	_, err := s.client.PutItem(ctx, &dynamodb.PutItemInput{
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
//
// O item ALARM_IDEM# NAO e tocado aqui, de proposito: ver o comentario de
// CriarAlarmeComLimite (janela entre D de alarme e D de identidade).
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
