import { Ionicons } from '@expo/vector-icons';
import DateTimePicker, {
  DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import { useState } from 'react';
import {
  AccessibilityInfo,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { obterMetaDesafio, resumoDesafio } from '../desafios/catalogo';
import { mensagemDe } from '../servicos/http';
import { nomeDoAudio } from '../servicos/sons';
import { ALVO, raio, TETO_DISPLAY, tipografia, useTema } from '../tema';
import { DadosAlarme, DesafioConfig, DiaSemana } from '../tipos';
import { dateParaHorario, DIAS_EXTENSO, DIAS_ORDENADOS, horarioParaDate } from '../utils/formatar';
import { AdicionarDesafioModal } from './AdicionarDesafioModal';
import { ConfigurarDesafioModal } from './ConfigurarDesafioModal';
import { ConfirmarExclusao } from './ConfirmarExclusao';
import { SeletorAudioModal } from './SeletorAudioModal';

interface FormularioAlarmeProps {
  titulo: string;
  inicial: DadosAlarme;
  podeExcluir: boolean;
  aoSalvar: (dados: DadosAlarme) => Promise<void>;
  aoExcluir?: () => Promise<void>;
  aoCancelar: () => void;
}

export function FormularioAlarme({
  titulo,
  inicial,
  podeExcluir,
  aoSalvar,
  aoExcluir,
  aoCancelar,
}: FormularioAlarmeProps) {
  const tema = useTema();
  const [dados, setDados] = useState<DadosAlarme>(() => ({
    ...inicial,
    dias_semana: [...inicial.dias_semana],
    desafios: inicial.desafios.map((d) => ({
      ...d,
      opcoes: d.opcoes ? { ...d.opcoes } : undefined,
    })),
  }));
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const [mostrarPickerAndroid, setMostrarPickerAndroid] = useState(false);
  const [seletorAudioAberto, setSeletorAudioAberto] = useState(false);
  const [adicionarAberto, setAdicionarAberto] = useState(false);
  const [desafioEmEdicao, setDesafioEmEdicao] = useState<DesafioConfig | null>(null);
  const [confirmandoExclusao, setConfirmandoExclusao] = useState(false);

  function aoTrocarHorario(_evento: DateTimePickerEvent, data?: Date) {
    if (Platform.OS === 'android') {
      setMostrarPickerAndroid(false);
    }
    if (data) {
      setDados((prev) => ({ ...prev, horario: dateParaHorario(data) }));
    }
  }

  function alternarDia(dia: DiaSemana) {
    setDados((prev) => {
      const jaTem = prev.dias_semana.includes(dia);
      return {
        ...prev,
        dias_semana: jaTem
          ? prev.dias_semana.filter((d) => d !== dia)
          : [...prev.dias_semana, dia],
      };
    });
  }

  function alterarPasso(
    campo: 'soneca_minutos' | 'limite_sonecas',
    delta: number,
    min: number,
    max: number,
  ) {
    setDados((prev) => ({
      ...prev,
      [campo]: Math.min(max, Math.max(min, prev[campo] + delta)),
    }));
  }

  /**
   * Um stepper vira UMA parada de leitor de tela, não duas.
   *
   * Sem isto o TalkBack/VoiceOver lê "−" e "+" como dois botões separados (duas
   * paradas por campo, oito por formulário) e o usuário nunca ouve o valor
   * junto do controle. Com `accessible` no container, os filhos colapsam num só
   * elemento `adjustable`: o valor é lido no foco (`accessibilityValue`) e as
   * ações `increment`/`decrement` carregam a mesma função do toque.
   *
   * A ação respeita o limite: em `min` o decremento não dispara, em `max` o
   * incremento não dispara — mesma regra do `disabled` dos botões, para que o
   * gesto e o toque não possam divergir.
   */
  function acoesDoPasso(
    campo: 'soneca_minutos' | 'limite_sonecas',
    min: number,
    max: number,
    rotulo: string,
    valorAtual: number,
  ) {
    return {
      accessible: true,
      accessibilityRole: 'adjustable' as const,
      accessibilityLabel: rotulo,
      accessibilityActions: [{ name: 'increment' }, { name: 'decrement' }],
      onAccessibilityAction: (evento: { nativeEvent: { actionName: string } }) => {
        if (evento.nativeEvent.actionName === 'increment') {
          if (valorAtual < max) alterarPasso(campo, 1, min, max);
          return;
        }
        if (evento.nativeEvent.actionName === 'decrement') {
          if (valorAtual > min) alterarPasso(campo, -1, min, max);
        }
      },
    };
  }

  /**
   * O `liveRegion` do texto de erro só vale no Android. No iOS a validação
   * falhava em silêncio para quem usa VoiceOver. Anunciar no instante em que a
   * mensagem é setada é o par do `liveRegion` — mesmo remédio já usado no `App`.
   */
  function mostrarErro(mensagem: string) {
    setErro(mensagem);
    if (mensagem) {
      AccessibilityInfo.announceForAccessibility(mensagem);
    }
  }

  async function salvar() {
    if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(dados.horario)) {
      mostrarErro('Informe o horário no formato HH:MM (ex: 06:30).');
      return;
    }
    setSalvando(true);
    setErro('');
    try {
      await aoSalvar({
        ...dados,
        rotulo: dados.rotulo.trim() || 'Despertador',
      });
    } catch (e) {
      mostrarErro(mensagemDe(e));
      setSalvando(false);
    }
  }

  return (
    <Modal visible animationType="slide" onRequestClose={aoCancelar}>
      <SafeAreaView
        style={[styles.tela, { backgroundColor: tema.fundo }]}
        accessibilityViewIsModal
      >
        {/* Barra superior estilo relógio nativo */}
        <View style={[styles.barra, { borderBottomColor: tema.borda }]}>
          <Pressable
            onPress={aoCancelar}
            accessibilityRole="button"
            accessibilityLabel="Cancelar"
            style={({ pressed }) => [styles.acaoAlvo, { opacity: pressed ? 0.6 : 1 }]}
          >
            <Text style={[styles.acaoBarra, { color: tema.textoSecundario }]}>
              Cancelar
            </Text>
          </Pressable>
          <Text
            accessibilityRole="header"
            style={[styles.tituloBarra, { color: tema.texto }]}
            numberOfLines={1}
          >
            {titulo}
          </Text>
          <Pressable
            onPress={salvar}
            disabled={salvando}
            accessibilityRole="button"
            accessibilityLabel={salvando ? 'Salvando' : 'Salvar alarme'}
            accessibilityState={{ disabled: salvando, busy: salvando }}
            style={({ pressed }) => [styles.acaoAlvo, { opacity: pressed ? 0.6 : 1 }]}
          >
            {/* Travado troca a cor, não a opacidade: laranja a 50% sobre o fundo
                cai abaixo de 4,5:1. */}
            <Text
              style={[
                styles.acaoSalvar,
                { color: salvando ? tema.textoSecundario : tema.acentoTextoPlano },
              ]}
            >
              {salvando ? 'Salvando...' : 'Salvar'}
            </Text>
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={styles.conteudo}
          keyboardShouldPersistTaps="handled"
        >
          {/* Seletor padrão de horário */}
          <View style={styles.blocoHorario}>
            {Platform.OS === 'ios' ? (
              <DateTimePicker
                value={horarioParaDate(dados.horario)}
                mode="time"
                display="spinner"
                is24Hour
                onChange={aoTrocarHorario}
                themeVariant={tema.escuro ? 'dark' : 'light'}
              />
            ) : Platform.OS === 'android' ? (
              <>
                <Pressable
                  onPress={() => setMostrarPickerAndroid(true)}
                  accessibilityRole="button"
                  accessibilityLabel={`Horário do alarme: ${dados.horario}`}
                  accessibilityHint="Abre o seletor de horário"
                  style={styles.horarioBotao}
                >
                  <Text
                    style={[styles.horarioGrande, { color: tema.texto }]}
                    maxFontSizeMultiplier={TETO_DISPLAY}
                  >
                    {dados.horario}
                  </Text>
                  <Text style={[styles.horarioDica, { color: tema.textoSecundario }]}>
                    Toque para escolher o horário
                  </Text>
                </Pressable>
                {mostrarPickerAndroid ? (
                  <DateTimePicker
                    value={horarioParaDate(dados.horario)}
                    mode="time"
                    display="default"
                    is24Hour
                    onChange={aoTrocarHorario}
                  />
                ) : null}
              </>
            ) : (
              <View style={styles.horarioBotao}>
                <TextInput
                  value={dados.horario}
                  onChangeText={(v) => setDados((prev) => ({ ...prev, horario: v }))}
                  placeholder="07:00"
                  placeholderTextColor={tema.textoSecundario}
                  maxLength={5}
                  maxFontSizeMultiplier={TETO_DISPLAY}
                  accessibilityLabel="Horário do alarme, formato 24 horas"
                  style={[
                    styles.horarioWebInput,
                    { color: tema.texto, borderColor: tema.bordaControle },
                  ]}
                />
                <Text style={[styles.horarioDica, { color: tema.textoSecundario }]}>
                  Formato 24h (HH:MM)
                </Text>
              </View>
            )}

            {/* Dias da semana */}
            <View style={styles.diasLinha}>
              {DIAS_ORDENADOS.map((d) => {
                const ativo = dados.dias_semana.includes(d.chave);
                return (
                  <Pressable
                    key={d.chave}
                    onPress={() => alternarDia(d.chave)}
                    accessibilityRole="button"
                    accessibilityLabel={DIAS_EXTENSO[d.chave]}
                    accessibilityHint="Liga ou desliga este dia"
                    accessibilityState={{ selected: ativo }}
                    style={({ pressed }) => [styles.diaAlvo, { opacity: pressed ? 0.75 : 1 }]}
                  >
                    <View
                      style={[
                        styles.diaCirculo,
                        {
                          backgroundColor: ativo
                            ? tema.acento
                            : tema.superficieSecundaria,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.diaTexto,
                          { color: ativo ? tema.acentoTexto : tema.textoSecundario },
                        ]}
                      >
                        {d.curto}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {erro ? (
            <Text
              accessibilityLiveRegion="polite"
              accessibilityRole="alert"
              style={[styles.erro, { color: tema.perigoTexto }]}
            >
              {erro}
            </Text>
          ) : null}

          {/* Nome e Som */}
          <View
            style={[
              styles.grupo,
              { backgroundColor: tema.superficie, borderColor: tema.borda },
            ]}
          >
            <View style={styles.linha}>
              <Text style={[styles.rotuloLinha, { color: tema.texto }]}>Nome</Text>
              <TextInput
                value={dados.rotulo}
                onChangeText={(rotulo) => setDados((prev) => ({ ...prev, rotulo }))}
                placeholder="Despertador"
                placeholderTextColor={tema.textoSecundario}
                accessibilityLabel="Nome do alarme"
                returnKeyType="done"
                style={[styles.inputInline, { color: tema.textoSecundario }]}
              />
            </View>

            <Pressable
              onPress={() => setSeletorAudioAberto(true)}
              accessibilityRole="button"
              accessibilityLabel={`Som do despertador: ${nomeDoAudio(dados.audio, dados.audio_nome)}`}
              accessibilityHint="Abre a lista de sons"
              style={[styles.linha, { borderTopWidth: 1, borderTopColor: tema.borda }]}
            >
              <Text style={[styles.rotuloLinha, { color: tema.texto }]}>Som</Text>
              <View style={styles.valorComSeta}>
                <Text
                  style={[styles.valorLinha, { color: tema.textoSecundario }]}
                  numberOfLines={1}
                >
                  {nomeDoAudio(dados.audio, dados.audio_nome)}
                </Text>
                <Ionicons name="chevron-forward" size={16} color={tema.iconeDiscreto} />
              </View>
            </Pressable>
          </View>

          {/* Seção Desafios Modulares */}
          <View style={styles.blocoSecao}>
            <View style={styles.cabecalhoSecao}>
              <Text style={[styles.secao, { color: tema.textoSecundario }]}>DESAFIOS</Text>
              <Text style={[styles.secaoDica, { color: tema.textoSecundario }]}>
                Toque para configurar
              </Text>
            </View>

            <View
              style={[
                styles.grupo,
                { backgroundColor: tema.superficie, borderColor: tema.borda },
              ]}
            >
              {dados.desafios.length === 0 ? (
                <Text style={[styles.semDesafios, { color: tema.textoSecundario }]}>
                  Nenhum desafio. O alarme desligará com um toque.
                </Text>
              ) : (
                dados.desafios.map((ch, idx) => {
                  const meta = obterMetaDesafio(ch.tipo);
                  return (
                    <Pressable
                      key={ch.id}
                      onPress={() => setDesafioEmEdicao(ch)}
                      accessibilityRole="button"
                      accessibilityLabel={`Editar desafio ${meta.nome}`}
                      accessibilityHint="Abre as opções deste desafio"
                      style={[
                        styles.linha,
                        idx > 0 && { borderTopWidth: 1, borderTopColor: tema.borda },
                      ]}
                    >
                      <View style={styles.flex1}>
                        <Text style={[styles.rotuloLinha, { color: tema.texto }]}>
                          {meta.nome}
                        </Text>
                        <Text style={[styles.subDesafio, { color: tema.textoSecundario }]}>
                          {resumoDesafio(ch)}
                        </Text>
                      </View>
                      <Ionicons name="chevron-forward" size={16} color={tema.iconeDiscreto} />
                    </Pressable>
                  );
                })
              )}

              <Pressable
                onPress={() => setAdicionarAberto(true)}
                accessibilityRole="button"
                accessibilityLabel="Adicionar desafio"
                style={[
                  styles.linhaAdicionar,
                  { borderTopWidth: 1, borderTopColor: tema.borda },
                ]}
              >
                <Ionicons name="add" size={18} color={tema.acentoTextoPlano} />
                <Text style={[styles.textoAdicionar, { color: tema.acentoTextoPlano }]}>
                  Adicionar desafio
                </Text>
              </Pressable>
            </View>
          </View>

          {/* Seção Soneca */}
          <View style={styles.blocoSecao}>
            <Text style={[styles.secao, { color: tema.textoSecundario }]}>SONECA</Text>
            <View
              style={[
                styles.grupo,
                { backgroundColor: tema.superficie, borderColor: tema.borda },
              ]}
            >
              <View style={styles.linha}>
                <Text style={[styles.rotuloLinha, { color: tema.texto }]}>Intervalo</Text>
                <View
                  style={styles.stepper}
                  accessibilityValue={{
                    min: 1,
                    max: 30,
                    now: dados.soneca_minutos,
                    text: `${dados.soneca_minutos} minutos`,
                  }}
                  {...acoesDoPasso('soneca_minutos', 1, 30, 'Intervalo de soneca', dados.soneca_minutos)}
                >
                  <Pressable
                    onPress={() => alterarPasso('soneca_minutos', -1, 1, 30)}
                    disabled={dados.soneca_minutos <= 1}
                    accessibilityRole="button"
                    accessibilityLabel="Diminuir intervalo de soneca"
                    accessibilityState={{ disabled: dados.soneca_minutos <= 1 }}
                    style={styles.passoAlvo}
                  >
                    <View style={[styles.stepBtn, { backgroundColor: tema.superficieSecundaria }]}>
                      <Text
                        style={[
                          styles.stepTxt,
                          {
                            color:
                              dados.soneca_minutos <= 1
                                ? tema.textoSecundario
                                : tema.texto,
                          },
                        ]}
                      >
                        −
                      </Text>
                    </View>
                  </Pressable>
                  <Text style={[styles.stepValor, { color: tema.textoSecundario }]}>
                    {dados.soneca_minutos} min
                  </Text>
                  <Pressable
                    onPress={() => alterarPasso('soneca_minutos', 1, 1, 30)}
                    disabled={dados.soneca_minutos >= 30}
                    accessibilityRole="button"
                    accessibilityLabel="Aumentar intervalo de soneca"
                    accessibilityState={{ disabled: dados.soneca_minutos >= 30 }}
                    style={styles.passoAlvo}
                  >
                    <View style={[styles.stepBtn, { backgroundColor: tema.superficieSecundaria }]}>
                      <Text
                        style={[
                          styles.stepTxt,
                          {
                            color:
                              dados.soneca_minutos >= 30
                                ? tema.textoSecundario
                                : tema.texto,
                          },
                        ]}
                      >
                        +
                      </Text>
                    </View>
                  </Pressable>
                </View>
              </View>

              <View
                style={[styles.linha, { borderTopWidth: 1, borderTopColor: tema.borda }]}
              >
                <Text style={[styles.rotuloLinha, { color: tema.texto }]}>
                  Limite de vezes
                </Text>
                <View
                  style={styles.stepper}
                  accessibilityValue={{
                    min: 0,
                    max: 5,
                    now: dados.limite_sonecas,
                    text:
                      dados.limite_sonecas === 0
                        ? 'Desligado'
                        : `${dados.limite_sonecas} vezes`,
                  }}
                  {...acoesDoPasso('limite_sonecas', 0, 5, 'Limite de sonecas', dados.limite_sonecas)}
                >
                  <Pressable
                    onPress={() => alterarPasso('limite_sonecas', -1, 0, 5)}
                    disabled={dados.limite_sonecas <= 0}
                    accessibilityRole="button"
                    accessibilityLabel="Diminuir limite de sonecas"
                    accessibilityState={{ disabled: dados.limite_sonecas <= 0 }}
                    style={styles.passoAlvo}
                  >
                    <View style={[styles.stepBtn, { backgroundColor: tema.superficieSecundaria }]}>
                      <Text
                        style={[
                          styles.stepTxt,
                          {
                            color:
                              dados.limite_sonecas <= 0
                                ? tema.textoSecundario
                                : tema.texto,
                          },
                        ]}
                      >
                        −
                      </Text>
                    </View>
                  </Pressable>
                  <Text style={[styles.stepValor, { color: tema.textoSecundario }]}>
                    {dados.limite_sonecas === 0 ? 'Desligado' : `${dados.limite_sonecas}x`}
                  </Text>
                  <Pressable
                    onPress={() => alterarPasso('limite_sonecas', 1, 0, 5)}
                    disabled={dados.limite_sonecas >= 5}
                    accessibilityRole="button"
                    accessibilityLabel="Aumentar limite de sonecas"
                    accessibilityState={{ disabled: dados.limite_sonecas >= 5 }}
                    style={styles.passoAlvo}
                  >
                    <View style={[styles.stepBtn, { backgroundColor: tema.superficieSecundaria }]}>
                      <Text
                        style={[
                          styles.stepTxt,
                          {
                            color:
                              dados.limite_sonecas >= 5
                                ? tema.textoSecundario
                                : tema.texto,
                          },
                        ]}
                      >
                        +
                      </Text>
                    </View>
                  </Pressable>
                </View>
              </View>
            </View>
          </View>

          {podeExcluir && aoExcluir ? (
            <Pressable
              onPress={() => setConfirmandoExclusao(true)}
              accessibilityRole="button"
              accessibilityLabel="Excluir alarme"
              style={({ pressed }) => [
                styles.botaoExcluir,
                {
                  backgroundColor: tema.superficie,
                  borderColor: tema.borda,
                  opacity: pressed ? 0.7 : 1,
                },
              ]}
            >
              <Text style={[styles.textoExcluir, { color: tema.perigoTexto }]}>
                Excluir alarme
              </Text>
            </Pressable>
          ) : null}
        </ScrollView>

        <SeletorAudioModal
          visivel={seletorAudioAberto}
          audioAtual={dados.audio}
          audioNomeAtual={dados.audio_nome}
          aoSelecionar={(audio, audio_nome) =>
            setDados((prev) => ({ ...prev, audio, audio_nome }))
          }
          aoFechar={() => setSeletorAudioAberto(false)}
        />

        <AdicionarDesafioModal
          visivel={adicionarAberto}
          aoSelecionar={(novo) => {
            setAdicionarAberto(false);
            setDados((prev) => ({ ...prev, desafios: [...prev.desafios, novo] }));
            setDesafioEmEdicao(novo);
          }}
          aoFechar={() => setAdicionarAberto(false)}
        />

        <ConfigurarDesafioModal
          desafio={desafioEmEdicao}
          aoSalvar={(atualizado) => {
            setDados((prev) => ({
              ...prev,
              desafios: prev.desafios.map((d) =>
                d.id === atualizado.id ? atualizado : d,
              ),
            }));
            setDesafioEmEdicao(null);
          }}
          aoRemover={(id) => {
            setDados((prev) => ({
              ...prev,
              desafios: prev.desafios.filter((d) => d.id !== id),
            }));
            setDesafioEmEdicao(null);
          }}
          aoFechar={() => setDesafioEmEdicao(null)}
        />

        {confirmandoExclusao && aoExcluir ? (
          <ConfirmarExclusao
            tituloAlarme={`${dados.horario} (${dados.rotulo.trim() || 'Despertador'})`}
            aoConfirmar={aoExcluir}
            aoCancelar={() => setConfirmandoExclusao(false)}
          />
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  tela: { flex: 1 },
  barra: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  acaoAlvo: {
    minHeight: ALVO,
    minWidth: ALVO,
    alignItems: 'center',
    justifyContent: 'center',
  },
  acaoBarra: { fontSize: tipografia.corpo },
  tituloBarra: { fontSize: tipografia.tituloComponente, fontWeight: '600' },
  acaoSalvar: { fontSize: tipografia.corpo, fontWeight: '600' },
  conteudo: { padding: 16, paddingBottom: 40, gap: 18 },
  blocoHorario: { alignItems: 'center', paddingVertical: 8 },
  horarioBotao: { alignItems: 'center', paddingVertical: 10 },
  horarioGrande: {
    fontSize: tipografia.relogio,
    fontWeight: '300',
    fontVariant: ['tabular-nums'],
    letterSpacing: -1,
  },
  horarioWebInput: {
    fontSize: tipografia.numero,
    fontWeight: '300',
    fontVariant: ['tabular-nums'],
    borderWidth: 1,
    borderRadius: raio.md,
    paddingHorizontal: 18,
    paddingVertical: 8,
    textAlign: 'center',
  },
  horarioDica: { fontSize: tipografia.micro, marginTop: 4 },
  // 7 chips dividindo a linha: cada alvo tem flex 1 com altura 48. Em 320dp
  // cada um fica com ~37dp de largura (>= 24 do 2.5.8) e 48 de altura.
  diasLinha: {
    flexDirection: 'row',
    width: '100%',
    gap: 4,
    marginTop: 18,
  },
  // Alvo 48 com o círculo visual de 34 centralizado (padding interno, não hitSlop).
  diaAlvo: {
    flex: 1,
    minHeight: ALVO,
    alignItems: 'center',
    justifyContent: 'center',
  },
  diaCirculo: {
    width: 34,
    height: 34,
    borderRadius: raio.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  diaTexto: { fontSize: tipografia.apoio, fontWeight: '600' },
  erro: { fontSize: tipografia.apoio, textAlign: 'center' },
  grupo: {
    borderRadius: raio.md,
    borderWidth: 1,
    overflow: 'hidden',
  },
  linha: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 13,
    gap: 12,
  },
  rotuloLinha: { fontSize: tipografia.corpo },
  inputInline: {
    flex: 1,
    textAlign: 'right',
    fontSize: tipografia.corpo,
    paddingVertical: 0,
  },
  valorComSeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '62%',
  },
  valorLinha: { fontSize: tipografia.corpo },
  blocoSecao: { gap: 6 },
  cabecalhoSecao: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  secao: { fontSize: tipografia.rotuloSecao, fontWeight: '600', letterSpacing: 0.6 },
  secaoDica: { fontSize: tipografia.rotuloSecao },
  semDesafios: { paddingHorizontal: 14, paddingVertical: 14, fontSize: tipografia.apoio },
  flex1: { flex: 1 },
  subDesafio: { fontSize: tipografia.micro, marginTop: 2 },
  linhaAdicionar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  textoAdicionar: { fontSize: tipografia.corpo, fontWeight: '500' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  // Alvo 48 com a pílula visual de 32 centralizada.
  passoAlvo: {
    width: ALVO,
    height: ALVO,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtn: {
    width: 32,
    height: 32,
    borderRadius: raio.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepTxt: { fontSize: tipografia.corpoForte, fontWeight: '500' },
  stepValor: {
    minWidth: 52,
    textAlign: 'center',
    fontSize: tipografia.corpoMenor,
    fontVariant: ['tabular-nums'],
  },
  botaoExcluir: {
    borderRadius: raio.md,
    borderWidth: 1,
    paddingVertical: 14,
    alignItems: 'center',
  },
  textoExcluir: { fontSize: tipografia.corpo, fontWeight: '600' },
});
