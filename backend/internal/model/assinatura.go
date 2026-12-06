package model

import (
	"crypto/sha256"
	"encoding/hex"
	"io"
	"sort"
	"strconv"
)

// AssinaturaConteudo devolve um hash SHA-256 estavel do que o usuario reconhece
// como identidade de um despertador: horario, rotulo, dias, desafios (com as
// opcoes), audio, soneca e limite.
//
// E a contraparte no servidor da assinatura que o app calcula para deduplicar a
// lista; o cliente compara local x remoto, o servidor compara remoto x remoto.
// Sem ela, o POST de todos os locais no relogin criava um registro novo a cada
// ciclo (+2 por ciclo no caso medido pela QA) e o teto de 30 da conta ficava
// atingivel por quem so tinha 2 alarmes.
//
// Ficam FORA, de proposito:
//   - `id`, `usuario_id`, `criado_em`, `atualizado_em`: sao do servidor, e o
//     relogin reenvia o alarme com id local novo — se o id contasse, dois POSTs
//     do mesmo conteudo nunca coincidiriam e o dedupe nao serviria para o caso
//     que o originou;
//   - `ativo`, `excluido`: sao ESTADO, nao identidade. Desligar o alarme na
//     tela e reenvia-lo depois nao pode virar um segundo alarme na conta;
//   - o `id` de cada desafio: o servidor o gera no POST (`ch_<uuid>`), entao
//     ele nunca se repete entre duas requisicoes do mesmo conteudo.
//
// A ordem de `dias_semana` e de `desafios` e irrelevante: o usuario nao
// distingue, e dois clientes serializam a mesma lista em ordens diferentes.
//
// A codificacao e por campo com prefixo de tamanho (`rotulo:5:Foo`) em vez de
// JSON: o hash nao tem caminho de erro (nenhum Marshal para falhar), e o
// tamanho em bytes fecha a fronteira entre campos — o rotulo pode conter
// qualquer texto, inclusive o separador, sem ambiguidade.
func (a Alarme) AssinaturaConteudo() string {
	h := sha256.New()

	escreverCampo(h, "horario", a.Horario)
	escreverCampo(h, "rotulo", a.Rotulo)
	escreverCampo(h, "soneca_minutos", strconv.Itoa(a.SonecaMinutos))
	escreverCampo(h, "limite_sonecas", strconv.Itoa(a.LimiteSonecas))
	escreverCampo(h, "audio", a.Audio)
	escreverCampo(h, "audio_nome", a.AudioNome)

	dias := append([]string(nil), a.DiasSemana...)
	sort.Strings(dias)
	escreverCampo(h, "dias_semana", strconv.Itoa(len(dias)))
	for _, dia := range dias {
		escreverCampo(h, "dia", dia)
	}

	desafios := desafiosCanonicos(a.Desafios)
	escreverCampo(h, "desafios", strconv.Itoa(len(desafios)))
	for _, desafio := range desafios {
		escreverCampo(h, "desafio", desafio)
	}

	return hex.EncodeToString(h.Sum(nil))
}

// desafiosCanonicos devolve uma linha por desafio, ordenada, para que a ordem
// da lista nao mude a identidade.
func desafiosCanonicos(desafios []DesafioConfig) []string {
	linhas := make([]string, len(desafios))
	for i, d := range desafios {
		chaves := make([]string, 0, len(d.Opcoes))
		for chave := range d.Opcoes {
			chaves = append(chaves, chave)
		}
		sort.Strings(chaves)

		linha := d.Categoria + "|" + d.Tipo + "|" + strconv.Itoa(d.Quantidade) + "|" + d.Dificuldade
		for _, chave := range chaves {
			// O tipo entra junto do valor para que `true` (bool) e "true"
			// (string) nao colidam — validarOpcoes ja rejeita os dois casos
			// errados, mas a assinatura nao deve depender disso.
			linha += "|" + chave + "=" + tipoEValor(d.Opcoes[chave])
		}
		linhas[i] = linha
	}
	sort.Strings(linhas)
	return linhas
}

func tipoEValor(valor any) string {
	switch v := valor.(type) {
	case bool:
		return "bool:" + strconv.FormatBool(v)
	case string:
		return "string:" + v
	default:
		// Nao acontece com o que passou pela validacao; formatar o valor em vez
		// de omiti-lo evita que dois mapas diferentes gerem a mesma assinatura.
		return "outro:" + strconv.FormatBool(valor != nil)
	}
}

// escreverCampo escreve `rotulo:<tamanho em bytes>:<valor>` no hash.
func escreverCampo(w io.Writer, rotulo, valor string) {
	io.WriteString(w, rotulo)
	io.WriteString(w, ":")
	io.WriteString(w, strconv.Itoa(len(valor)))
	io.WriteString(w, ":")
	io.WriteString(w, valor)
}
