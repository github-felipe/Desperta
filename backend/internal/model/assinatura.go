package model

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"sort"
)

// assinaturaDesafio e a forma canonica de um desafio para efeito de identidade.
//
// O campo `id` fica FORA de proposito: no POST o cliente manda os desafios sem
// id e o servidor gera `ch_<uuid>`. Se o id entrasse na assinatura, dois POSTs
// do mesmo corpo nunca coincidiriam e o dedupe por conteudo nao serviria para o
// caso que o originou — o relogin do modo convidado reenvia o alarme sem os ids
// que o servidor inventou.
type assinaturaDesafio struct {
	Categoria   string         `json:"categoria"`
	Tipo        string         `json:"tipo"`
	Quantidade  int            `json:"quantidade"`
	Dificuldade string         `json:"dificuldade"`
	Opcoes      map[string]any `json:"opcoes,omitempty"`
}

// assinaturaConteudo lista os campos que fazem dois despertadores serem "o
// mesmo despertador" do ponto de vista do usuario.
//
// `ativo` e `excluido` ficam fora porque sao ESTADO, nao identidade: desligar
// um alarme na tela e reenvia-lo depois nao pode virar um segundo alarme na
// conta. `id`, `usuario_id`, `criado_em` e `atualizado_em` sao do servidor.
//
// `rotulo` e `audio_nome` entram porque o usuario os ve e os edita: dois
// despertadores com o mesmo horario e desafio mas rotulos diferentes
// ("Academia" e "Trabalho") sao linhas distintas na tela, e colapsa-los
// apagaria um deles da visao do usuario. Qualquer campo configuravel diferente
// muda o hash, entao a assinatura nunca junta o que o usuario distingue.
type assinaturaConteudo struct {
	Rotulo        string            `json:"rotulo"`
	Horario       string            `json:"horario"`
	DiasSemana    []string          `json:"dias_semana"`
	SonecaMinutos int               `json:"soneca_minutos"`
	LimiteSonecas int               `json:"limite_sonecas"`
	Audio         string            `json:"audio"`
	AudioNome     string            `json:"audio_nome,omitempty"`
	Desafios      []json.RawMessage `json:"desafios"`
}

// AssinaturaConteudo devolve um hash SHA-256 estavel dos campos que o usuario
// reconhece como identidade do despertador.
//
// E a contraparte no servidor da assinatura que o app ja calcula
// (`rotulo#horario#dias_ordenados#desafios`): o cliente compara local x remoto,
// o servidor compara remoto x remoto. Sem ela, o POST de todos os locais no
// relogin criava um registro novo a cada ciclo (+2 por ciclo no caso medido pela
// QA) e o teto de 30 da conta ficava atingivel por quem so tinha 2 alarmes.
//
// Ordem e irrelevante em `dias_semana` e em `desafios` — o usuario nao
// distingue, e dois clientes serializam a mesma lista em ordens diferentes. O
// hash sai de JSON canonico: o encoder do Go ordena chaves de mapa, entao
// `opcoes` produz os mesmos bytes independentemente da ordem de insercao. O
// resultado e hexadecimal (64 chars), sem risco de colidir com outro prefixo de
// chave ao ser usado como chave de item no DynamoDB.
func (a Alarme) AssinaturaConteudo() string {
	dias := make([]string, len(a.DiasSemana))
	copy(dias, a.DiasSemana)
	sort.Strings(dias)

	brutos := make([]string, 0, len(a.Desafios))
	for _, d := range a.Desafios {
		raw, err := json.Marshal(assinaturaDesafio{
			Categoria:   d.Categoria,
			Tipo:        d.Tipo,
			Quantidade:  d.Quantidade,
			Dificuldade: d.Dificuldade,
			Opcoes:      d.Opcoes,
		})
		if err != nil {
			// Opcoes e um conjunto fechado de bool/string validado na escrita,
			// entao o erro e praticamente inalcancavel. O fallback existe para
			// o hash NUNCA virar constante (todos os alarmes colidiriam e o
			// servidor passaria a recusar criacoes legitimas).
			raw, _ = json.Marshal(assinaturaDesafio{
				Categoria:   d.Categoria,
				Tipo:        d.Tipo,
				Quantidade:  d.Quantidade,
				Dificuldade: d.Dificuldade,
			})
		}
		brutos = append(brutos, string(raw))
	}
	sort.Strings(brutos)

	desafios := make([]json.RawMessage, 0, len(brutos))
	for _, bruto := range brutos {
		desafios = append(desafios, json.RawMessage(bruto))
	}

	raw, err := json.Marshal(assinaturaConteudo{
		Rotulo:        a.Rotulo,
		Horario:       a.Horario,
		DiasSemana:    dias,
		SonecaMinutos: a.SonecaMinutos,
		LimiteSonecas: a.LimiteSonecas,
		Audio:         a.Audio,
		AudioNome:     a.AudioNome,
		Desafios:      desafios,
	})
	if err != nil {
		return ""
	}
	soma := sha256.Sum256(raw)
	return hex.EncodeToString(soma[:])
}
