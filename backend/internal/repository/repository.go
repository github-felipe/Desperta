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
	CriarAlarmeComLimite(ctx context.Context, alarme model.Alarme, limite int) error

	AtualizarAlarme(ctx context.Context, alarme model.Alarme) error
	InativarAlarme(ctx context.Context, usuarioID, alarmeID, atualizadoEm string) error
}
