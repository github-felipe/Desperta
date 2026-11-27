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
)

// Store abstrai a persistencia local (arquivo/memoria) e nuvem (DynamoDB).
type Store interface {
	CriarUsuario(ctx context.Context, u model.Usuario) error
	BuscarUsuarioPorEmail(ctx context.Context, email string) (model.Usuario, error)
	BuscarUsuarioPorID(ctx context.Context, id string) (model.Usuario, error)

	ListarAlarmes(ctx context.Context, usuarioID string) ([]model.Alarme, error)
	BuscarAlarme(ctx context.Context, usuarioID, alarmeID string) (model.Alarme, error)
	CriarAlarme(ctx context.Context, alarme model.Alarme) error
	AtualizarAlarme(ctx context.Context, alarme model.Alarme) error
	InativarAlarme(ctx context.Context, usuarioID, alarmeID, atualizadoEm string) error
}
