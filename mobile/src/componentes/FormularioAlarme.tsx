import { Ionicons } from '@expo/vector-icons';
import DateTimePicker, {
  DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import { useState } from 'react';
import {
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
import { useTema } from '../tema';
import { DadosAlarme, DesafioConfig, DiaSemana } from '../tipos';
import { dateParaHorario, DIAS_ORDENADOS, horarioParaDate } from '../utils/formatar';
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

  async function salvar() {
    if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(dados.horario)) {
      setErro('Informe o horário no formato HH:MM (ex: 06:30).');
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
      setErro(mensagemDe(e));
      setSalvando(false);
    }
  }

  return (
    <Modal visible animationType="slide" onRequestClose={aoCancelar}>
      <SafeAreaView style={[styles.tela, { backgroundColor: tema.fundo }]}>
        {/* Barra superior estilo relógio nativo */}
        <View style={[styles.barra, { borderBottomColor: tema.borda }]}>
          <Pressable onPress={aoCancelar} hitSlop={8}>
            <Text style={[styles.acaoBarra, { color: tema.textoSecundario }]}>
              Cancelar
            </Text>
          </Pressable>
          <Text style={[styles.tituloBarra, { color: tema.texto }]}>{titulo}</Text>
          <Pressable onPress={salvar} disabled={salvando} hitSlop={8}>
            <Text
              style={[
                styles.acaoSalvar,
                { color: tema.acento, opacity: salvando ? 0.5 : 1 },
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
                  style={styles.horarioBotao}
                >
                  <Text style={[styles.horarioGrande, { color: tema.texto }]}>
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
                  placeholderTextColor={tema.textoSuave}
                  maxLength={5}
                  style={[
                    styles.horarioWebInput,
                    { color: tema.texto, borderColor: tema.borda },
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
                  </Pressable>
                );
              })}
            </View>
          </View>

          {erro ? <Text style={[styles.erro, { color: tema.perigo }]}>{erro}</Text> : null}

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
                placeholderTextColor={tema.textoSuave}
                style={[styles.inputInline, { color: tema.textoSecundario }]}
              />
            </View>

            <Pressable
              onPress={() => setSeletorAudioAberto(true)}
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
                <Ionicons name="chevron-forward" size={16} color={tema.textoSuave} />
              </View>
            </Pressable>
          </View>

          {/* Seção Desafios Modulares */}
          <View style={styles.blocoSecao}>
            <View style={styles.cabecalhoSecao}>
              <Text style={[styles.secao, { color: tema.textoSecundario }]}>DESAFIOS</Text>
              <Text style={[styles.secaoDica, { color: tema.textoSuave }]}>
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
                      <Ionicons name="chevron-forward" size={16} color={tema.textoSuave} />
                    </Pressable>
                  );
                })
              )}

              <Pressable
                onPress={() => setAdicionarAberto(true)}
                style={[
                  styles.linhaAdicionar,
                  { borderTopWidth: 1, borderTopColor: tema.borda },
                ]}
              >
                <Ionicons name="add" size={18} color={tema.acento} />
                <Text style={[styles.textoAdicionar, { color: tema.acento }]}>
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
                <View style={styles.stepper}>
                  <Pressable
                    onPress={() => alterarPasso('soneca_minutos', -1, 1, 30)}
                    style={[styles.stepBtn, { backgroundColor: tema.superficieSecundaria }]}
                  >
                    <Text style={[styles.stepTxt, { color: tema.texto }]}>−</Text>
                  </Pressable>
                  <Text style={[styles.stepValor, { color: tema.textoSecundario }]}>
                    {dados.soneca_minutos} min
                  </Text>
                  <Pressable
                    onPress={() => alterarPasso('soneca_minutos', 1, 1, 30)}
                    style={[styles.stepBtn, { backgroundColor: tema.superficieSecundaria }]}
                  >
                    <Text style={[styles.stepTxt, { color: tema.texto }]}>+</Text>
                  </Pressable>
                </View>
              </View>

              <View
                style={[styles.linha, { borderTopWidth: 1, borderTopColor: tema.borda }]}
              >
                <Text style={[styles.rotuloLinha, { color: tema.texto }]}>
                  Limite de vezes
                </Text>
                <View style={styles.stepper}>
                  <Pressable
                    onPress={() => alterarPasso('limite_sonecas', -1, 0, 5)}
                    style={[styles.stepBtn, { backgroundColor: tema.superficieSecundaria }]}
                  >
                    <Text style={[styles.stepTxt, { color: tema.texto }]}>−</Text>
                  </Pressable>
                  <Text style={[styles.stepValor, { color: tema.textoSecundario }]}>
                    {dados.limite_sonecas === 0 ? 'Off' : `${dados.limite_sonecas}x`}
                  </Text>
                  <Pressable
                    onPress={() => alterarPasso('limite_sonecas', 1, 0, 5)}
                    style={[styles.stepBtn, { backgroundColor: tema.superficieSecundaria }]}
                  >
                    <Text style={[styles.stepTxt, { color: tema.texto }]}>+</Text>
                  </Pressable>
                </View>
              </View>
            </View>
          </View>

          {podeExcluir && aoExcluir ? (
            <Pressable
              onPress={() => setConfirmandoExclusao(true)}
              style={[
                styles.botaoExcluir,
                { backgroundColor: tema.superficie, borderColor: tema.borda },
              ]}
            >
              <Text style={[styles.textoExcluir, { color: tema.perigo }]}>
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
  acaoBarra: { fontSize: 15 },
  tituloBarra: { fontSize: 16, fontWeight: '600' },
  acaoSalvar: { fontSize: 15, fontWeight: '600' },
  conteudo: { padding: 16, paddingBottom: 40, gap: 18 },
  blocoHorario: { alignItems: 'center', paddingVertical: 8 },
  horarioBotao: { alignItems: 'center', paddingVertical: 10 },
  horarioGrande: {
    fontSize: 56,
    fontWeight: '300',
    fontVariant: ['tabular-nums'],
    letterSpacing: -1,
  },
  horarioWebInput: {
    fontSize: 44,
    fontWeight: '300',
    fontVariant: ['tabular-nums'],
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 18,
    paddingVertical: 8,
    textAlign: 'center',
  },
  horarioDica: { fontSize: 12, marginTop: 4 },
  diasLinha: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: '100%',
    maxWidth: 300,
    marginTop: 18,
  },
  diaCirculo: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  diaTexto: { fontSize: 13, fontWeight: '600' },
  erro: { fontSize: 13, textAlign: 'center' },
  grupo: {
    borderRadius: 12,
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
  rotuloLinha: { fontSize: 15 },
  inputInline: {
    flex: 1,
    textAlign: 'right',
    fontSize: 15,
    paddingVertical: 0,
  },
  valorComSeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '62%',
  },
  valorLinha: { fontSize: 15 },
  blocoSecao: { gap: 6 },
  cabecalhoSecao: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  secao: { fontSize: 11, fontWeight: '600', letterSpacing: 0.6 },
  secaoDica: { fontSize: 11 },
  semDesafios: { paddingHorizontal: 14, paddingVertical: 14, fontSize: 13 },
  flex1: { flex: 1 },
  subDesafio: { fontSize: 12, marginTop: 2 },
  linhaAdicionar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  textoAdicionar: { fontSize: 15, fontWeight: '500' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepBtn: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepTxt: { fontSize: 18, fontWeight: '500' },
  stepValor: {
    minWidth: 52,
    textAlign: 'center',
    fontSize: 14,
    fontVariant: ['tabular-nums'],
  },
  botaoExcluir: {
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 14,
    alignItems: 'center',
  },
  textoExcluir: { fontSize: 15, fontWeight: '600' },
});
