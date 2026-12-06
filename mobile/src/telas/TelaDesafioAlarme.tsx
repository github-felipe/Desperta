import { Ionicons } from '@expo/vector-icons';
import { setAudioModeAsync, useAudioPlayer } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Botao } from '../componentes/Botao';
import { gerarQuestao, Questao } from '../desafios/gerador';
import { agendarSonecaLocal, cancelarSonecasDoAlarme } from '../servicos/agendaLocal';
import { lerSonecasUsadas, registrarSonecaUsada } from '../servicos/armazenamento';
import { resolverFonteAudio } from '../servicos/sons';
import { useTema } from '../tema';
import { Alarme, DesafioConfig } from '../tipos';

interface TelaDesafioAlarmeProps {
  alarme: Alarme;
  aoConcluir: () => void;
}

export function TelaDesafioAlarme({ alarme, aoConcluir }: TelaDesafioAlarmeProps) {
  const tema = useTema();

  const fila = useMemo(() => {
    const lista: DesafioConfig[] = [];
    for (const ch of alarme.desafios) {
      for (let i = 0; i < ch.quantidade; i++) {
        lista.push(ch);
      }
    }
    return lista;
  }, [alarme]);

  const [indice, setIndice] = useState(0);
  const [questao, setQuestao] = useState<Questao | null>(() =>
    fila.length > 0 ? gerarQuestao(fila[0]) : null,
  );
  const [respostaTexto, setRespostaTexto] = useState('');
  // `null` enquanto o valor persistido não foi lido: mostrar 0 e depois o valor
  // real faria o botão de soneca piscar. O limite efetivo é limitado ao
  // configurado, então um contador maior que o limite (alarme editado no meio
  // do mês) não esconde o botão nem libera sonecas extras.
  const [sonecasUsadas, setSonecasUsadas] = useState<number | null>(null);
  const [mensagemErro, setMensagemErro] = useState('');
  const [concluido, setConcluido] = useState(false);

  const player = useAudioPlayer(resolverFonteAudio(alarme.audio));

  useEffect(() => {
    let ativo = true;
    lerSonecasUsadas(alarme.id)
      .then((usadas) => {
        if (ativo) setSonecasUsadas(usadas);
      })
      .catch(() => {
        if (ativo) setSonecasUsadas(0);
      });
    return () => {
      ativo = false;
    };
  }, [alarme.id]);

  const sonecasRestantes =
    sonecasUsadas === null
      ? alarme.limite_sonecas
      : Math.max(0, alarme.limite_sonecas - sonecasUsadas);

  useEffect(() => {
    let montado = true;

    async function iniciarAudio() {
      try {
        await setAudioModeAsync({
          playsInSilentMode: true,
          shouldPlayInBackground: true,
          interruptionMode: 'doNotMix',
          allowsRecording: false,
          shouldRouteThroughEarpiece: false,
        });
      } catch {
        // Segue mesmo se a plataforma web nao suportar modo de audio nativo.
      }
      if (!montado) return;
      player.loop = true;
      player.volume = 1.0;
      player.play();
    }

    iniciarAudio();
    return () => {
      montado = false;
      player.pause();
    };
  }, [player]);

  function pararSomEFinalizar() {
    player.pause();
    // Desligar encerra o ciclo do alarme: uma soneca pendente de um toque
    // anterior acordaria o usuário depois de ele já ter resolvido os desafios.
    cancelarSonecasDoAlarme(alarme.id).catch(() => {});
    setConcluido(true);
  }

  async function verificarResposta() {
    if (!questao) return;
    const limpo = respostaTexto.trim().replace(',', '.');
    if (limpo === '' || Number.isNaN(Number(limpo))) {
      setMensagemErro('Digite um número válido.');
      return;
    }

    if (Number(limpo) === questao.resposta) {
      if (Platform.OS !== 'web') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
          () => {},
        );
      }
      setMensagemErro('');
      setRespostaTexto('');

      if (indice + 1 >= fila.length) {
        pararSomEFinalizar();
        return;
      }

      const proximo = indice + 1;
      setIndice(proximo);
      setQuestao(gerarQuestao(fila[proximo]));
      return;
    }

    if (Platform.OS !== 'web') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(
        () => {},
      );
    }
    setMensagemErro('Resposta incorreta. Tente novamente.');
  }

  async function acionarSoneca() {
    if (sonecasRestantes <= 0) return;
    player.pause();
    const agendada = await agendarSonecaLocal(alarme, alarme.soneca_minutos);
    if (!agendada) {
      // Sem trigger não há soneca: descontar do limite aqui gastaria uma das
      // sonecas do dia sem nada tocar. Melhor avisar e deixar o usuário na tela.
      setMensagemErro('Não foi possível agendar a soneca. Verifique as notificações do aparelho.');
      return;
    }
    // Persistido: a tela desmonta logo depois e o contador precisa sobreviver,
    // senão cada reabertura devolve o limite cheio (sonecas infinitas).
    await registrarSonecaUsada(alarme.id);
    aoConcluir();
  }

  if (concluido) {
    return (
      <View style={[styles.centro, { backgroundColor: tema.fundo }]}>
        <View style={[styles.circuloOk, { borderColor: tema.borda }]}>
          <Ionicons name="checkmark" size={28} color={tema.sucesso} />
        </View>
        <Text accessibilityRole="header" style={[styles.tituloOk, { color: tema.texto }]}>
          Alarme desligado
        </Text>
        <Text style={[styles.subOk, { color: tema.textoSecundario }]}>
          {fila.length > 0
            ? `Todos os ${fila.length} desafios concluídos.`
            : 'Despertador encerrado.'}
        </Text>
        <View style={styles.botaoVoltar}>
          <Botao rotulo="Voltar" variante="secundario" aoTocar={aoConcluir} />
        </View>
      </View>
    );
  }

  if (!questao) {
    return (
      <View style={[styles.tela, { backgroundColor: tema.fundo }]}>
        <View style={styles.topoSemDesafio}>
          <Text style={[styles.tagTocando, { color: tema.acentoTextoPlano }]}>TOCANDO</Text>
          <Text style={[styles.horarioGrande, { color: tema.texto }]}>
            {alarme.horario}
          </Text>
          <Text style={[styles.rotuloAlarme, { color: tema.textoSecundario }]}>
            {alarme.rotulo}
          </Text>
        </View>

        <View style={styles.rodape}>
          <Botao rotulo="Desligar" aoTocar={pararSomEFinalizar} />
          {sonecasRestantes > 0 ? (
            <Botao
              rotulo={`Soneca (+${alarme.soneca_minutos} min · ${sonecasRestantes}x)`}
              variante="secundario"
              aoTocar={acionarSoneca}
            />
          ) : null}
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={[styles.tela, { backgroundColor: tema.fundo }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {/* Cabeçalho */}
      <View style={[styles.cabecalho, { borderBottomColor: tema.borda }]}>
        <View style={styles.topoInfo}>
          <Text style={[styles.horarioTopo, { color: tema.texto }]}>{alarme.horario}</Text>
          <Text style={[styles.rotuloTopo, { color: tema.textoSecundario }]}>
            {alarme.rotulo}
          </Text>
        </View>
        <Text
          accessibilityLabel={`Desafio ${indice + 1} de ${fila.length}`}
          style={[styles.progresso, { color: tema.textoSecundario }]}
        >
          {indice + 1} / {fila.length}
        </Text>
      </View>

      {/* Questão */}
      <View style={styles.miolo}>
        <Text style={[styles.categoriaTag, { color: tema.acentoTextoPlano }]}>
          {questao.titulo}
        </Text>
        <Text style={[styles.subQuestao, { color: tema.textoSecundario }]}>
          {questao.subtitulo}
        </Text>

        <View
          style={[
            styles.caixaEquacao,
            { backgroundColor: tema.superficie, borderColor: tema.bordaControle },
          ]}
        >
          <Text style={[styles.equacao, { color: tema.texto }]}>
            {questao.enunciado}
          </Text>
        </View>

        <TextInput
          value={respostaTexto}
          onChangeText={(texto) => {
            // O teclado `default` do Android (necessário para o sinal de menos)
            // aceita qualquer caractere: filtra aqui para a resposta continuar
            // sendo um número — dígitos, um separador decimal e um sinal.
            const apenasNumero = texto.replace(/[^0-9,.\-]/g, '');
            setRespostaTexto(apenasNumero);
          }}
          placeholder="Resposta"
          placeholderTextColor={tema.textoSecundario}
          accessibilityLabel="Resposta do desafio"
          keyboardType={
            questao.aceitaNegativo
              ? Platform.OS === 'ios'
                ? 'numbers-and-punctuation'
                : // `numeric` no Android não oferece tecla de menos no teclado
                  // virtual (TYPE_CLASS_NUMBER | SIGNED não põe o sinal), o que
                  // tornava toda resposta negativa indigitável. Em Android o
                  // teclado alfabético é o único que expõe o "-": o filtro de
                  // caracteres abaixo mantém a entrada numérica.
                  'default'
              : 'number-pad'
          }
          onSubmitEditing={verificarResposta}
          autoFocus
          style={[
            styles.inputResposta,
            {
              backgroundColor: tema.superficie,
              borderColor: tema.bordaControle,
              color: tema.texto,
            },
          ]}
        />

        {mensagemErro ? (
          <Text
            accessibilityLiveRegion="polite"
            accessibilityRole="alert"
            style={[styles.erro, { color: tema.perigoTexto }]}
          >
            {mensagemErro}
          </Text>
        ) : null}

        <Botao rotulo="Responder" aoTocar={verificarResposta} />
      </View>

      {/* Rodapé com Soneca */}
      <View style={[styles.rodape, { borderTopColor: tema.borda, borderTopWidth: 1 }]}>
        {sonecasRestantes > 0 ? (
          <Botao
            rotulo={`Soneca (${alarme.soneca_minutos} min) · ${sonecasRestantes} restante${
              sonecasRestantes === 1 ? '' : 's'
            }`}
            variante="secundario"
            aoTocar={acionarSoneca}
          />
        ) : (
          <Text style={[styles.sonecaEsgotada, { color: tema.textoSecundario }]}>
            Limite de sonecas esgotado — resolva para desligar
          </Text>
        )}

        <Pressable
          onPress={() => {
            player.pause();
            aoConcluir();
          }}
          accessibilityRole="button"
          style={styles.sairSim}
        >
          <Text style={[styles.sairSimTexto, { color: tema.textoSecundario }]}>
            Cancelar teste
          </Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  tela: { flex: 1, justifyContent: 'space-between' },
  centro: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  circuloOk: {
    width: 60,
    height: 60,
    borderRadius: 30,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  tituloOk: { fontSize: 22, fontWeight: '600' },
  subOk: { fontSize: 14, marginTop: 6 },
  botaoVoltar: { marginTop: 28, width: 160 },
  topoSemDesafio: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  tagTocando: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 1.5,
  },
  horarioGrande: {
    fontSize: 64,
    fontWeight: '300',
    fontVariant: ['tabular-nums'],
    marginTop: 8,
  },
  rotuloAlarme: { fontSize: 16, marginTop: 6 },
  cabecalho: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  topoInfo: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  horarioTopo: {
    fontSize: 24,
    fontWeight: '300',
    fontVariant: ['tabular-nums'],
  },
  rotuloTopo: { fontSize: 14 },
  progresso: { fontSize: 13, fontVariant: ['tabular-nums'] },
  miolo: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    gap: 12,
  },
  categoriaTag: { fontSize: 13, fontWeight: '600' },
  subQuestao: { fontSize: 15, marginTop: -6 },
  caixaEquacao: {
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 26,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  equacao: {
    fontSize: 28,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  inputResposta: {
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    fontSize: 20,
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
    minHeight: 48,
  },
  erro: { fontSize: 13, textAlign: 'center' },
  rodape: {
    padding: 20,
    gap: 10,
  },
  sonecaEsgotada: {
    fontSize: 12,
    textAlign: 'center',
    paddingVertical: 6,
  },
  sairSim: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: 16,
  },
  sairSimTexto: { fontSize: 13 },
});
