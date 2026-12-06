import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Alert,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInputInstance,
  useWindowDimensions,
  View,
} from 'react-native';
import { Botao } from '../componentes/Botao';
import { gerarQuestao, Questao } from '../desafios/gerador';
import { agendarSonecaLocal, cancelarSonecasDoAlarme, limparNotificacaoDoAlarme } from '../servicos/agendaLocal';
import { iniciarSomDoAlarme, pararSomDoAlarme } from '../servicos/alarmeSonoro';
import { lerSonecasUsadas, limparSonecas, registrarSonecaUsada } from '../servicos/armazenamento';
import { ALVO, FATOR_REFLOW, raio, TETO_DISPLAY, tipografia, useTema } from '../tema';
import { Alarme, DesafioConfig } from '../tipos';
import { inverterSinal, normalizarEntradaNumerica, paraNumero } from '../utils/numero';

/**
 * Piso do encolhimento automático do horário central: com o teto de 1,4 a
 * fonte chega a 89,6 pt; se ainda não couber na largura útil (320 dp em tela
 * pequena), o `adjustsFontSizeToFit` reduz até 70% — 62,7 pt, que ainda é o
 * maior texto da tela.
 */
const MINIMO_HORARIO = 0.7;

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
  const entradaResposta = useRef<TextInputInstance | null>(null);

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

  /**
   * A tela NÃO é dona do som — ela garante que ele esteja tocando.
   *
   * O som nasce no disparo (`App.tsx` → `alarmeSonoro.iniciarSomDoAlarme`), que
   * é o único caminho que roda sem o usuário tocar em nada. Aqui só fechamos a
   * corrida: no modo "Testar" não houve disparo, e no alarme real o toque pode
   * chegar antes de a Promise de resolução terminar. `iniciarSomDoAlarme` é
   * idempotente, então chamar de novo não reinicia o áudio nem cria um segundo
   * player sobre o primeiro.
   *
   * O `pararSomDoAlarme` no desmonte é o que impede o caso pior: o usuário
   * desliga o alarme, a tela desmonta e o som do disparo continua tocando
   * porque quem o criou foi outro módulo.
   */
  useEffect(() => {
    iniciarSomDoAlarme(alarme.audio).catch(() => {});
    return () => {
      pararSomDoAlarme();
    };
  }, [alarme.audio]);

  const encerrar = useCallback(() => {
    pararSomDoAlarme();
    if (Platform.OS !== 'web') {
      // A notificação é sticky (autoDismiss:false): sem isso o alarme segue na
      // central mesmo depois de resolvido.
      limparNotificacaoDoAlarme(alarme.id).catch(() => {});
    }
    aoConcluir();
  }, [alarme.id, aoConcluir]);

  function pararSomEFinalizar() {
    pararSomDoAlarme();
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

  /**
   * `liveRegion`/`role="alert"` só valem no Android. No iOS o erro aparecia
   * MUDO: o usuário de VoiceOver digitava errado e não ouvia nada. Anunciar na
   * hora em que a mensagem é setada é o par do `liveRegion` — mesmo padrão que o
   * `App` já usa no logout e no progresso do envio.
   */
  function mostrarErro(mensagem: string) {
    setMensagemErro(mensagem);
    if (mensagem) {
      AccessibilityInfo.announceForAccessibility(mensagem);
    }
  }

  async function verificarResposta() {
    if (!questao) return;
    const valor = paraNumero(respostaTexto);
    if (valor === null) {
      mostrarErro(
        questao.aceitaNegativo
          ? 'Digite o número (o botão ± troca o sinal).'
          : 'Digite um número válido.',
      );
      // Devolve o foco ao campo de resposta: o erro é sobre o que ele acabou de
      // digitar, e sem o foco o cursor fica fora da tela para o leitor de tela.
      entradaResposta.current?.focus();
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
    AccessibilityInfo.announceForAccessibility('Resposta incorreta. Tente novamente.');
    entradaResposta.current?.focus();
  }

  async function acionarSoneca() {
    if (sonecasRestantes <= 0) return;
    pararSomDoAlarme();
    const agendada = await agendarSonecaLocal(alarme, alarme.soneca_minutos);
    if (!agendada) {
      // A soneca falhou: o alarme continua ligado e o usuário continua de
      // frente com a tela do desafio. Deixar o som parado aqui é o mesmo
      // defeito que este card existe para matar — um alarme que emudece. Volta
      // a tocar; o erro na tela continua explicando o que fazer.
      iniciarSomDoAlarme(alarme.audio).catch(() => {});
      mostrarErro('Não foi possível agendar a soneca. Resolva os desafios para desligar.');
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
        {/* O ramo sem desafio era `View` fixo: com Dynamic Type grande o
            horário central transbordava e não havia para onde rolar (o ramo
            com questão já usa `ScrollView`). Agora o miolo rola — o rodapé
            (Desligar / soneca / desistir) continua fixo, que é o que precisa
            estar alcançável de qualquer forma.
            NÃO usar `allowFontScaling={false}`: a proibição é da spec. */}
        <ScrollView contentContainerStyle={styles.topoSemDesafioRolavel}>
          <View style={styles.topoSemDesafio}>
            <Text style={[styles.tagTocando, { color: tema.acentoTextoPlano }]}>TOCANDO</Text>
            <Text
              style={[styles.horarioGrande, { color: tema.texto }]}
              maxFontSizeMultiplier={TETO_DISPLAY}
              adjustsFontSizeToFit
              minimumFontScale={MINIMO_HORARIO}
            >
              {alarme.horario}
            </Text>
            <Text style={[styles.rotuloAlarme, { color: tema.textoSecundario }]}>
              {alarme.rotulo}
            </Text>
          </View>
        </ScrollView>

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
          <Text style={[styles.horarioTopo, { color: tema.texto }]} maxFontSizeMultiplier={TETO_DISPLAY}>
            {alarme.horario}
          </Text>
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
          <Text style={[styles.equacao, { color: tema.texto }]} maxFontSizeMultiplier={TETO_DISPLAY}>
            {questao.enunciado}
          </Text>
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
            ref={entradaResposta}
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
  topoSemDesafioRolavel: {
    flexGrow: 1,
    justifyContent: 'center',
  },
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
    // Era 14, um degrau que não existe em `raio` (8/12/16/999). Degrau vizinho
    // para baixo: raio.md (12) é o raio de TODO contêiner com borda do app
    // (`grupo` do FormularioAlarme, do AdicionarDesafioModal, do
    // SeletorAudioModal). Corner 2 dp menor num box de 26 dp de padding
    // vertical, com borda de 1: subsensorial, e some a divergência.
    borderRadius: raio.md,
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
  textoSinal: { fontSize: tipografia.tituloPagina, fontWeight: '500' },
  inputResposta: {
    flex: 1,
    borderWidth: 1,
    borderRadius: raio.md,
    paddingVertical: 14,
    paddingHorizontal: 16,
    minHeight: ALVO,
    fontSize: tipografia.entradaGrande,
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
