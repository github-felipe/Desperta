import { Ionicons } from '@expo/vector-icons';
import { setAudioModeAsync, useAudioPlayer } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { Botao } from '../componentes/Botao';
import { gerarQuestao, Questao } from '../desafios/gerador';
import { agendarSonecaLocal, cancelarSonecasDoAlarme, limparNotificacaoDoAlarme } from '../servicos/agendaLocal';
import { lerSonecasUsadas, limparSonecas, registrarSonecaUsada } from '../servicos/armazenamento';
import { resolverFonteAudio } from '../servicos/sons';
import { ALVO, FATOR_REFLOW, raio, tipografia, useTema } from '../tema';
import { Alarme, DesafioConfig } from '../tipos';
import { inverterSinal, normalizarEntradaNumerica, paraNumero } from '../utils/numero';

interface TelaDesafioAlarmeProps {
  alarme: Alarme;
  /** true quando aberto pelo "Testar"; false quando é o despertador de verdade. */
  modoTeste: boolean;
  aoConcluir: () => void;
}

export function TelaDesafioAlarme({ alarme, modoTeste, aoConcluir }: TelaDesafioAlarmeProps) {
  const tema = useTema();
  const { fontScale } = useWindowDimensions();
  const compacto = fontScale > FATOR_REFLOW;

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
  const [sonecasRestantes, setSonecasRestantes] = useState(alarme.limite_sonecas);
  const [mensagemErro, setMensagemErro] = useState('');
  const [concluido, setConcluido] = useState(false);
  const [sonecasCarregadas, setSonecasCarregadas] = useState(false);

  const player = useAudioPlayer(resolverFonteAudio(alarme.audio));

  // Sonecas já usadas hoje vêm do armazenamento local (ver armazenamento.ts).
  useEffect(() => {
    let ativo = true;
    lerSonecasUsadas(alarme.id).then((usadas) => {
      if (!ativo) return;
      setSonecasRestantes(Math.max(0, alarme.limite_sonecas - usadas));
      setSonecasCarregadas(true);
    });
    return () => {
      ativo = false;
    };
  }, [alarme.id, alarme.limite_sonecas]);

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
        // Segue mesmo se a plataforma web não suportar modo de áudio nativo.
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

  const encerrar = useCallback(() => {
    player.pause();
    if (Platform.OS !== 'web') {
      // A notificação é sticky (autoDismiss:false): sem isso o alarme segue na
      // central mesmo depois de resolvido.
      limparNotificacaoDoAlarme(alarme.id).catch(() => {});
    }
    aoConcluir();
  }, [alarme.id, aoConcluir, player]);

  function pararSomEFinalizar() {
    player.pause();
    // Desligar encerra o CICLO do alarme: a soneca pendente de um toque
    // anterior acordaria o usuário depois de ele já ter resolvido os desafios,
    // e o contador do dia volta ao cheio no próximo disparo real.
    cancelarSonecasDoAlarme(alarme.id).catch(() => {});
    limparSonecas(alarme.id).catch(() => {});
    setConcluido(true);
  }

  const desistir = useCallback(() => {
    if (modoTeste) {
      encerrar();
      return;
    }
    // No alarme real o escape existe, mas exige confirmação: não pode ser um
    // toque acidental às 6h, e "Cancelar teste" não faz sentido aqui.
    Alert.alert('Desistir do alarme?', 'O despertador será encerrado sem resolver os desafios.', [
      { text: 'Continuar resolvendo', style: 'cancel' },
      { text: 'Desistir', style: 'destructive', onPress: encerrar },
    ]);
  }, [encerrar, modoTeste]);

  // Back do Android: nunca fecha o app no meio do desafio.
  useEffect(() => {
    if (Platform.OS !== 'android') {
      return;
    }
    const inscricao = BackHandler.addEventListener('hardwareBackPress', () => {
      if (concluido) {
        encerrar();
      } else {
        desistir();
      }
      return true;
    });
    return () => inscricao.remove();
  }, [concluido, desistir, encerrar]);

  async function verificarResposta() {
    if (!questao) return;
    const valor = paraNumero(respostaTexto);
    if (valor === null) {
      setMensagemErro(
        questao.aceitaNegativo
          ? 'Digite o número (o botão ± troca o sinal).'
          : 'Digite um número válido.',
      );
      return;
    }

    if (valor === questao.resposta) {
      if (Platform.OS !== 'web') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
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
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    }
    setMensagemErro('Resposta incorreta. Tente novamente.');
  }

  async function acionarSoneca() {
    if (sonecasRestantes <= 0) return;
    player.pause();
    const agendada = await agendarSonecaLocal(alarme, alarme.soneca_minutos);
    if (!agendada) {
      setMensagemErro('Não foi possível agendar a soneca. Resolva os desafios para desligar.');
      return;
    }
    await registrarSonecaUsada(alarme.id);
    setSonecasRestantes((prev) => Math.max(0, prev - 1));
    encerrar();
  }

  if (concluido) {
    return (
      <View style={[styles.centro, { backgroundColor: tema.fundo }]}>
        <View style={[styles.circuloOk, { borderColor: tema.borda }]}>
          <Ionicons name="checkmark" size={28} color={tema.sucesso} />
        </View>
        <Text style={[styles.tituloOk, { color: tema.texto }]}>Alarme desligado</Text>
        <Text style={[styles.subOk, { color: tema.textoSecundario }]}>
          {fila.length > 0
            ? `Todos os ${fila.length} desafios concluídos.`
            : 'Despertador encerrado.'}
        </Text>
        <View style={styles.botaoVoltar}>
          <Botao rotulo="Voltar" variante="secundario" aoTocar={encerrar} />
        </View>
      </View>
    );
  }

  const rodapeSoneca =
    sonecasRestantes > 0 ? (
      <Botao
        rotulo={`Soneca · ${alarme.soneca_minutos} min · ${sonecasRestantes} restante${
          sonecasRestantes === 1 ? '' : 's'
        }`}
        acessibilidadeRotulo={`Adiar por ${alarme.soneca_minutos} minutos. Restam ${sonecasRestantes} sonecas.`}
        variante="secundario"
        aoTocar={acionarSoneca}
      />
    ) : (
      <Text style={[styles.sonecaEsgotada, { color: tema.textoSecundario }]}>
        Limite de sonecas esgotado — resolva para desligar
      </Text>
    );

  const escape = (
    <Pressable
      onPress={desistir}
      accessibilityRole="button"
      accessibilityLabel={modoTeste ? 'Encerrar teste' : 'Desistir do alarme'}
      style={({ pressed }) => [styles.alvoTexto, { opacity: pressed ? 0.6 : 1 }]}
    >
      <Text style={[styles.textoDiscreto, { color: tema.textoSecundario }]}>
        {modoTeste ? 'Encerrar teste' : 'Desistir'}
      </Text>
    </Pressable>
  );

  if (!questao) {
    return (
      <View style={[styles.tela, { backgroundColor: tema.fundo }]}>
        <View style={styles.topoSemDesafio}>
          <Text style={[styles.tagTocando, { color: tema.acentoTextoPlano }]}>TOCANDO</Text>
          <Text style={[styles.horarioGrande, { color: tema.texto }]}>{alarme.horario}</Text>
          <Text style={[styles.rotuloAlarme, { color: tema.textoSecundario }]}>
            {alarme.rotulo}
          </Text>
        </View>

        <View style={styles.rodape}>
          <Botao rotulo="Desligar" aoTocar={pararSomEFinalizar} />
          {rodapeSoneca}
          {escape}
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={[styles.tela, { backgroundColor: tema.fundo }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={[styles.cabecalho, { borderBottomColor: tema.borda }]}>
        <View style={styles.topoInfo}>
          <Text style={[styles.horarioTopo, { color: tema.texto }]}>{alarme.horario}</Text>
          <Text style={[styles.rotuloTopo, { color: tema.textoSecundario }]} numberOfLines={1}>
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

      <ScrollView
        contentContainerStyle={[styles.miolo, compacto && styles.mioloCompacto]}
        keyboardShouldPersistTaps="handled"
      >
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
          <Text style={[styles.equacao, { color: tema.texto }]}>{questao.enunciado}</Text>
        </View>

        <View style={styles.linhaResposta}>
          {questao.aceitaNegativo ? (
            <Pressable
              onPress={() => setRespostaTexto((atual) => inverterSinal(atual))}
              accessibilityRole="button"
              accessibilityLabel="Trocar o sinal da resposta"
              style={({ pressed }) => [
                styles.botaoSinal,
                { backgroundColor: tema.superficieSecundaria, opacity: pressed ? 0.7 : 1 },
              ]}
            >
              <Text style={[styles.textoSinal, { color: tema.texto }]}>±</Text>
            </Pressable>
          ) : null}

          <TextInput
            value={respostaTexto}
            onChangeText={(texto) => setRespostaTexto(normalizarEntradaNumerica(texto))}
            placeholder="Resposta"
            placeholderTextColor={tema.textoSecundario}
            // No Android o teclado `numeric` não tem tecla de sinal; o teclado
            // padrão tem. Questões sem negativos continuam no number-pad.
            keyboardType={questao.aceitaNegativo ? 'default' : 'number-pad'}
            autoCorrect={false}
            autoCapitalize="none"
            accessibilityLabel={
              questao.aceitaNegativo
                ? 'Sua resposta. Para negativa, use o botão de sinal.'
                : 'Sua resposta'
            }
            returnKeyType="done"
            onSubmitEditing={verificarResposta}
            autoFocus
            style={[
              styles.inputResposta,
              {
                backgroundColor: tema.superficie,
                borderColor: mensagemErro ? tema.perigoTexto : tema.bordaControle,
                color: tema.texto,
              },
            ]}
          />
        </View>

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
      </ScrollView>

      <View style={[styles.rodape, { borderTopColor: tema.borda, borderTopWidth: 1 }]}>
        {sonecasCarregadas ? rodapeSoneca : <View style={styles.espacoRodape} />}
        {escape}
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
    borderRadius: raio.full,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  tituloOk: { fontSize: tipografia.subtituloSecao, fontWeight: '600' },
  subOk: { fontSize: tipografia.corpoMenor, marginTop: 6 },
  botaoVoltar: { marginTop: 28, width: 160 },
  topoSemDesafio: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  tagTocando: {
    fontSize: tipografia.micro,
    fontWeight: '600',
    letterSpacing: 1.5,
  },
  horarioGrande: {
    fontSize: tipografia.display,
    fontWeight: '300',
    fontVariant: ['tabular-nums'],
    marginTop: 8,
  },
  rotuloAlarme: { fontSize: tipografia.entrada, marginTop: 6 },
  cabecalho: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: 1,
    gap: 12,
  },
  topoInfo: { flexDirection: 'row', alignItems: 'baseline', gap: 10, flexShrink: 1 },
  horarioTopo: {
    fontSize: tipografia.valorGrande,
    fontWeight: '300',
    fontVariant: ['tabular-nums'],
  },
  rotuloTopo: { fontSize: tipografia.corpoMenor, flexShrink: 1 },
  progresso: { fontSize: tipografia.apoio, fontVariant: ['tabular-nums'] },
  miolo: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 20,
    gap: 12,
  },
  // Acima de 1,3× o conteúdo encosta no topo e rola, em vez de comprimir.
  mioloCompacto: { justifyContent: 'flex-start' },
  categoriaTag: { fontSize: tipografia.apoio, fontWeight: '600' },
  subQuestao: { fontSize: tipografia.corpo, marginTop: -6 },
  caixaEquacao: {
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 26,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  // Sem numberOfLines: equação que não couber quebra em vez de truncar.
  equacao: {
    fontSize: tipografia.equacao,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  linhaResposta: { flexDirection: 'row', alignItems: 'stretch', gap: 10 },
  botaoSinal: {
    width: ALVO,
    minHeight: ALVO,
    borderRadius: raio.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textoSinal: { fontSize: 26, fontWeight: '500' },
  inputResposta: {
    flex: 1,
    borderWidth: 1,
    borderRadius: raio.md,
    paddingVertical: 14,
    paddingHorizontal: 16,
    minHeight: ALVO,
    fontSize: 20,
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  erro: { fontSize: tipografia.apoio, textAlign: 'center' },
  rodape: {
    padding: 20,
    gap: 10,
  },
  sonecaEsgotada: {
    fontSize: tipografia.micro,
    textAlign: 'center',
    paddingVertical: 6,
  },
  espacoRodape: { minHeight: ALVO },
  alvoTexto: {
    minHeight: ALVO,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textoDiscreto: { fontSize: tipografia.apoio },
});
