package repository

import (
	"context"
	"encoding/json"
	"log"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"

	"github.com/seu-usuario/desperta/backend/internal/model"
)

// usuarioEmDisco e a forma como o usuario vai para o arquivo local.
//
// O model.Usuario marca SenhaHash com `json:"-"` para que o hash NUNCA apareca
// em resposta HTTP (register/login/me serializam mapas a mao, mas o campo fica
// protegido em qualquer caminho que serialize o model inteiro). O efeito
// colateral era o arquivo: salvar o model direto gravava o usuario sem hash e
// TODO login falhava depois de reiniciar o processo no driver file — bug que
// nao atinge producao (DynamoDB usa dynamodbav, nao json) mas quebra quem clona
// o projeto e roda local.
//
// A heranca anonima achata os campos do model no JSON e o SenhaHash entra num
// campo proprio (senha_hash). Assim o hash e gravado sem reabrir a resposta
// HTTP e qualquer campo novo do model continua sendo persistido sozinho.
type usuarioEmDisco struct {
	model.Usuario
	// omitempty: conta gravada por versao sem persistencia de hash nao tem
	// senha_hash e nao deve ganhar um `senha_hash: ""` ao regravar o arquivo —
	// o campo vazio pareceria intencional e esconderia que a conta perdeu a
	// senha.
	SenhaHash string `json:"senha_hash,omitempty"`
}

func (u usuarioEmDisco) paraModel() model.Usuario {
	usuario := u.Usuario
	usuario.SenhaHash = u.SenhaHash
	return usuario
}

func usuarioParaDisco(u model.Usuario) usuarioEmDisco {
	return usuarioEmDisco{Usuario: u, SenhaHash: u.SenhaHash}
}

type snapshot struct {
	Usuarios map[string]usuarioEmDisco `json:"usuarios"`
	Alarmes  map[string]model.Alarme   `json:"alarmes"`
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
	semHash := 0
	for id, u := range snap.Usuarios {
		usuario := u.paraModel()
		s.usuarios[id] = usuario
		s.porEmail[strings.ToLower(usuario.Email)] = id
		if usuario.SenhaHash == "" {
			semHash++
		}
	}
	// Arquivo gravado pela versao que perdia o hash: essas contas nao tem como
	// autenticar (o hash se perdeu, nao ha o que recuperar) e continuam
	// ocupando o e-mail. Avisar na subida e o minimo; a decisao de limpar fica
	// com quem opera o ambiente de dev.
	if semHash > 0 {
		log.Printf("aviso: %d conta(s) em %s sem senha_hash (gravadas por versao sem persistencia de hash) e sem como autenticar; remova essas entradas do arquivo e cadastre de novo",
			semHash, path)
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
	usuarios := make(map[string]usuarioEmDisco, len(s.usuarios))
	for id, u := range s.usuarios {
		usuarios[id] = usuarioParaDisco(u)
	}
	raw, err := json.MarshalIndent(snapshot{
		Usuarios: usuarios,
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
	if err := s.salvarLocked(); err != nil {
		// Reverte a mutacao em memoria: sem o rollback o registro existia na
		// memoria mas nao no disco, e a segunda tentativa do usuario batia em
		// 409 para sempre — um usuario fantasma que nunca consegue logar.
		delete(s.usuarios, u.ID)
		delete(s.porEmail, chaveEmail)
		return err
	}
	return nil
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
//
// E IDEMPOTENTE POR CONTEUDO: antes de contar, procura um alarme ativo do mesmo
// usuario com a mesma assinatura de conteudo (model.Alarme.AssinaturaConteudo).
// Achando, nada e gravado e o registro existente volta com Criado=false. A
// checagem roda no mesmo lock da gravacao, entao N reenvios simultaneos do mesmo
// payload produzem um registro so — a corrida que o limite ja fechava nao pode
// reaparecer pelo caminho da idempotencia.
//
// A ordem importa: idempotencia ANTES do limite. O cliente reenvia o que ja
// existe; reenviar nao pode consumir vaga nem falhar com "limite atingido".
//
// A busca varre os alarmes do usuario em vez de manter um indice assinatura->id.
// O teto e 30 alarmes ativos por conta: a varredura custa nada e nao cria uma
// segunda fonte de verdade que possa divergir do mapa (indice velho recusaria
// criacao legitima ou deixaria passar duplicata).
func (s *FileStore) CriarAlarmeComLimite(_ context.Context, alarme model.Alarme, limite int) (ResultadoCriacao, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	assinatura := alarme.AssinaturaConteudo()

	// Duplicatas preexistentes (gravadas antes desta correcao) ficam na lista:
	// apagar dado do usuario para "consertar" seria pior. A escolha e
	// deterministica — o mais antigo — para que dois POSTs seguidos do mesmo
	// conteudo devolvam sempre o MESMO id.
	var existente *model.Alarme
	for _, a := range s.alarmes {
		if a.UsuarioID != alarme.UsuarioID || a.Excluido {
			continue
		}
		if a.AssinaturaConteudo() != assinatura {
			continue
		}
		copia := a
		if existente == nil ||
			copia.CriadoEm < existente.CriadoEm ||
			(copia.CriadoEm == existente.CriadoEm && copia.ID < existente.ID) {
			existente = &copia
		}
	}
	if existente != nil {
		return ResultadoCriacao{Alarme: clonarAlarme(*existente), Criado: false}, nil
	}

	ativos := 0
	for _, a := range s.alarmes {
		if a.UsuarioID == alarme.UsuarioID && !a.Excluido {
			ativos++
		}
	}
	if ativos >= limite {
		return ResultadoCriacao{}, ErrLimiteAtingido
	}

	s.alarmes[alarme.ID] = clonarAlarme(alarme)
	if err := s.salvarLocked(); err != nil {
		// Mesmo motivo do CriarUsuario: sem rollback o alarme aparecia na
		// listagem depois de um 500, e o usuario nao conseguia recriar.
		delete(s.alarmes, alarme.ID)
		return ResultadoCriacao{}, err
	}
	return ResultadoCriacao{Alarme: clonarAlarme(alarme), Criado: true}, nil
}

func (s *FileStore) AtualizarAlarme(_ context.Context, alarme model.Alarme) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	anterior, ok := s.alarmes[alarme.ID]
	if !ok || anterior.UsuarioID != alarme.UsuarioID || anterior.Excluido {
		return ErrNaoEncontrado
	}
	s.alarmes[alarme.ID] = clonarAlarme(alarme)
	if err := s.salvarLocked(); err != nil {
		s.alarmes[alarme.ID] = anterior
		return err
	}
	return nil
}

func (s *FileStore) InativarAlarme(_ context.Context, usuarioID, alarmeID, atualizadoEm string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	anterior, ok := s.alarmes[alarmeID]
	if !ok || anterior.UsuarioID != usuarioID || anterior.Excluido {
		return ErrNaoEncontrado
	}
	atual := anterior
	atual.Excluido = true
	atual.Ativo = false
	atual.AtualizadoEm = atualizadoEm
	s.alarmes[alarmeID] = atual
	if err := s.salvarLocked(); err != nil {
		s.alarmes[alarmeID] = anterior
		return err
	}
	return nil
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
