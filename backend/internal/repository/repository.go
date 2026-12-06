package repository

import (
	"context"
	"errors"

	"github.com/seu-usuario/desperta/backend/internal/model"
)

var (
	// ErrNaoEncontrado indica registro inexistente ou pertencente a outro usuario.
	ErrNaoEncontrado = errors.New("registro nao encontrado")
	// ErrConflito indica violacao de unicidade (ex: email ja cadastrado).
	ErrConflito = errors.New("registro ja existe")
	// ErrLimiteAtingido indica que o usuario ja possui o maximo de alarmes ativos.
	// E devolvido por CriarAlarmeComLimite, que decide e grava sob a mesma
	// operacao atomica (sem janela entre contar e inserir).
	ErrLimiteAtingido = errors.New("limite de alarmes por usuario atingido")
)

// ResultadoCriacao descreve o desfecho de CriarAlarmeComLimite.
//
// Criar alarme e idempotente por conteudo: o mesmo payload enviado duas vezes
// nao gera dois registros. Por isso a operacao devolve o registro que representa
// o pedido e um sinal de se ele acabou de nascer:
//
//   - Criado=true  -> registro novo, resposta 201;
//   - Criado=false -> ja existia um alarme ativo com a mesma assinatura de
//     conteudo, resposta 200 com o registro existente (id identico ao da
//     primeira chamada).
//
// O sinal existe para o cliente poder rotular o resultado com honestidade ("2
// enviados" vs "2 ja estavam na conta") — o corpo do POST traz `criado` com
// esse valor.
type ResultadoCriacao struct {
	// Alarme e o registro resultante: o novo quando Criado=true, ou o que ja
	// existia quando Criado=false (nunca um esqueleto: todos os campos vem da
	// leitura do registro existente).
	Alarme model.Alarme
	// Criado distingue 201 de 200 no handler.
	Criado bool
}

// Store abstrai a persistencia local (arquivo/memoria) e nuvem (DynamoDB).
type Store interface {
	CriarUsuario(ctx context.Context, u model.Usuario) error
	BuscarUsuarioPorEmail(ctx context.Context, email string) (model.Usuario, error)
	BuscarUsuarioPorID(ctx context.Context, id string) (model.Usuario, error)

	ListarAlarmes(ctx context.Context, usuarioID string) ([]model.Alarme, error)
	BuscarAlarme(ctx context.Context, usuarioID, alarmeID string) (model.Alarme, error)

	// CriarAlarmeComLimite grava o alarme somente se o usuario ainda tiver
	// menos de `limite` alarmes ativos, checando o limite e escrevendo na
	// mesma operacao atomica. Devolve ErrLimiteAtingido quando o limite ja
	// foi atingido. Nao existe variante sem limite: um criar "listar, decidir,
	// gravar" fora da transacao reabre a corrida (TOCTOU) que este contrato
	// existe para fechar.
	//
	// A criacao tambem e IDEMPOTENTE POR CONTEUDO: se ja existe um alarme ativo
	// do mesmo usuario com a mesma assinatura (model.Alarme.AssinaturaConteudo),
	// nada e gravado e o registro existente volta com Criado=false. Essa
	// checagem vem ANTES do limite: reenviar um alarme que a conta ja tem nao
	// pode responder "limite atingido" — era exatamente o que acontecia com
	// quem tinha 2 despertadores e reentrava na conta varias vezes.
	CriarAlarmeComLimite(ctx context.Context, alarme model.Alarme, limite int) (ResultadoCriacao, error)

	AtualizarAlarme(ctx context.Context, alarme model.Alarme) error
	InativarAlarme(ctx context.Context, usuarioID, alarmeID, atualizadoEm string) error
}
