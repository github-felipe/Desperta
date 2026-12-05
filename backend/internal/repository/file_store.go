package repository

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"

	"github.com/seu-usuario/desperta/backend/internal/model"
)

type snapshot struct {
	Usuarios map[string]model.Usuario `json:"usuarios"`
	Alarmes  map[string]model.Alarme  `json:"alarmes"`
}

// FileStore implementa Store em memoria e persiste em JSON quando path != "".
type FileStore struct {
	mu       sync.RWMutex
	path     string
	usuarios map[string]model.Usuario
	porEmail map[string]string
	alarmes  map[string]model.Alarme
}

// NovoFileStore carrega dados existentes do disco (ou inicia vazio).
func NovoFileStore(path string) (*FileStore, error) {
	s := &FileStore{
		path:     path,
		usuarios: make(map[string]model.Usuario),
		porEmail: make(map[string]string),
		alarmes:  make(map[string]model.Alarme),
	}
	if path == "" {
		return s, nil
	}

	dados, err := os.ReadFile(path)
	if err != nil {
		if os.IsNotExist(err) {
			return s, nil
		}
		return nil, err
	}
	var snap snapshot
	if err := json.Unmarshal(dados, &snap); err != nil {
		return nil, err
	}
	for id, u := range snap.Usuarios {
		s.usuarios[id] = u
		s.porEmail[strings.ToLower(u.Email)] = id
	}
	for id, a := range snap.Alarmes {
		s.alarmes[id] = a
	}
	return s, nil
}

func (s *FileStore) salvarLocked() error {
	if s.path == "" {
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(s.path), 0o755); err != nil {
		return err
	}
	raw, err := json.MarshalIndent(snapshot{
		Usuarios: s.usuarios,
		Alarmes:  s.alarmes,
	}, "", "  ")
	if err != nil {
		return err
	}
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, raw, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, s.path)
}

func (s *FileStore) CriarUsuario(_ context.Context, u model.Usuario) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	chaveEmail := strings.ToLower(strings.TrimSpace(u.Email))
	if _, existe := s.porEmail[chaveEmail]; existe {
		return ErrConflito
	}
	u.Email = chaveEmail
	s.usuarios[u.ID] = u
	s.porEmail[chaveEmail] = u.ID
	return s.salvarLocked()
}

func (s *FileStore) BuscarUsuarioPorEmail(_ context.Context, email string) (model.Usuario, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	id, ok := s.porEmail[strings.ToLower(strings.TrimSpace(email))]
	if !ok {
		return model.Usuario{}, ErrNaoEncontrado
	}
	u, ok := s.usuarios[id]
	if !ok {
		return model.Usuario{}, ErrNaoEncontrado
	}
	return u, nil
}

func (s *FileStore) BuscarUsuarioPorID(_ context.Context, id string) (model.Usuario, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	u, ok := s.usuarios[id]
	if !ok {
		return model.Usuario{}, ErrNaoEncontrado
	}
	return u, nil
}

func (s *FileStore) ListarAlarmes(_ context.Context, usuarioID string) ([]model.Alarme, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	lista := make([]model.Alarme, 0)
	for _, a := range s.alarmes {
		if a.UsuarioID == usuarioID && !a.Excluido {
			lista = append(lista, clonarAlarme(a))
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

func (s *FileStore) BuscarAlarme(_ context.Context, usuarioID, alarmeID string) (model.Alarme, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	a, ok := s.alarmes[alarmeID]
	if !ok || a.UsuarioID != usuarioID {
		return model.Alarme{}, ErrNaoEncontrado
	}
	return clonarAlarme(a), nil
}

// CriarAlarmeComLimite conta os alarmes ativos e grava sob o MESMO lock, fechando
// a janela TOCTOU que existia quando o handler listava antes de criar: duas
// requisicoes concorrentes nao conseguem mais ambas passar do limite.
func (s *FileStore) CriarAlarmeComLimite(_ context.Context, alarme model.Alarme, limite int) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	ativos := 0
	for _, a := range s.alarmes {
		if a.UsuarioID == alarme.UsuarioID && !a.Excluido {
			ativos++
		}
	}
	if ativos >= limite {
		return ErrLimiteAtingido
	}

	s.alarmes[alarme.ID] = clonarAlarme(alarme)
	return s.salvarLocked()
}

func (s *FileStore) AtualizarAlarme(_ context.Context, alarme model.Alarme) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	atual, ok := s.alarmes[alarme.ID]
	if !ok || atual.UsuarioID != alarme.UsuarioID || atual.Excluido {
		return ErrNaoEncontrado
	}
	s.alarmes[alarme.ID] = clonarAlarme(alarme)
	return s.salvarLocked()
}

func (s *FileStore) InativarAlarme(_ context.Context, usuarioID, alarmeID, atualizadoEm string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	atual, ok := s.alarmes[alarmeID]
	if !ok || atual.UsuarioID != usuarioID || atual.Excluido {
		return ErrNaoEncontrado
	}
	atual.Excluido = true
	atual.Ativo = false
	atual.AtualizadoEm = atualizadoEm
	s.alarmes[alarmeID] = atual
	return s.salvarLocked()
}

func clonarAlarme(a model.Alarme) model.Alarme {
	dias := make([]string, len(a.DiasSemana))
	copy(dias, a.DiasSemana)
	a.DiasSemana = dias

	desafios := make([]model.DesafioConfig, len(a.Desafios))
	copy(desafios, a.Desafios)
	a.Desafios = desafios
	return a
}
