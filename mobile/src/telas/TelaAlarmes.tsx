import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import {
  criarAlarme,
  editarAlarme,
  excluirAlarme,
  listarAlarmes,
} from '../api/alarmes';
import { CabecalhoApp } from '../componentes/CabecalhoApp';
import { FormularioAlarme } from '../componentes/FormularioAlarme';
import { sincronizarAgendaLocal } from '../servicos/agendaLocal';
import { lerCacheAlarmes, salvarCacheAlarmes } from '../servicos/armazenamento';
import { mensagemDe } from '../servicos/http';
import { useTema } from '../tema';
import { Alarme, criarAlarmePadrao, DadosAlarme, Sessao } from '../tipos';
import { formatarDiasResumo, proximoAlarme } from '../utils/formatar';

interface TelaAlarmesProps {
  sessao: Sessao;
  aoTestarAlarme: (alarme: Alarme) => void;
  aoSair: () => void;
}

export function TelaAlarmes({
  sessao,
  aoTestarAlarme,
  aoSair,
}: TelaAlarmesProps) {
  const tema = useTema();
  const [alarmes, setAlarmes] = useState<Alarme[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [cadastrando, setCadastrando] = useState(false);
  const [editando, setEditando] = useState<Alarme | null>(null);

  async function aplicarESincronizar(lista: Alarme[]) {
    setAlarmes(lista);
    await salvarCacheAlarmes(lista);
    await sincronizarAgendaLocal(lista);
  }

  async function carregar() {
    setCarregando(true);
    setErro('');
    try {
      const lista = await listarAlarmes(sessao);
      await aplicarESincronizar(lista);
    } catch (e) {
      setErro(mensagemDe(e));
      const cache = await lerCacheAlarmes();
      if (cache.length > 0 && alarmes.length === 0) {
        setAlarmes(cache);
      }
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => {
    carregar();
  }, [sessao.token]);

  async function alternarAtivo(alarme: Alarme) {
    const novoAtivo = !alarme.ativo;
    const otimista = alarmes.map((a) =>
      a.id === alarme.id ? { ...a, ativo: novoAtivo } : a,
    );
    setAlarmes(otimista);
    try {
      await editarAlarme(sessao, alarme.id, {
        rotulo: alarme.rotulo,
        horario: alarme.horario,
        dias_semana: alarme.dias_semana,
        ativo: novoAtivo,
        soneca_minutos: alarme.soneca_minutos,
        limite_sonecas: alarme.limite_sonecas,
        audio: alarme.audio,
        audio_nome: alarme.audio_nome,
        desafios: alarme.desafios,
      });
      await carregar();
    } catch (e) {
      setErro(mensagemDe(e));
      setAlarmes(alarmes);
    }
  }

  async function salvarNovo(dados: DadosAlarme) {
    await criarAlarme(sessao, dados);
    setCadastrando(false);
    await carregar();
  }

  async function salvarEdicao(dados: DadosAlarme) {
    if (!editando) return;
    await editarAlarme(sessao, editando.id, dados);
    setEditando(null);
    await carregar();
  }

  async function removerEditado() {
    if (!editando) return;
    await excluirAlarme(sessao, editando.id);
    setEditando(null);
    await carregar();
  }

  return (
    <View style={[styles.tela, { backgroundColor: tema.fundo }]}>
      <CabecalhoApp
        nomeUsuario={sessao.usuario.nome}
        proximo={proximoAlarme(alarmes)}
        aoAdicionar={() => setCadastrando(true)}
        aoSair={aoSair}
      />

      {erro ? <Text style={[styles.erro, { color: tema.perigo }]}>{erro}</Text> : null}

      <FlatList
        data={alarmes}
        keyExtractor={(item) => item.id}
        refreshing={carregando}
        onRefresh={carregar}
        contentContainerStyle={[
          styles.lista,
          alarmes.length === 0 && styles.listaVazia,
        ]}
        renderItem={({ item, index }) => {
          const totalQuestoes = item.desafios.reduce(
            (acc, ch) => acc + ch.quantidade,
            0,
          );
          const textoDesafios =
            totalQuestoes === 0
              ? 'Sem desafios'
              : `${totalQuestoes} ${totalQuestoes === 1 ? 'desafio' : 'desafios'}`;

          return (
            <View
              style={[
                styles.linha,
                {
                  backgroundColor: tema.superficie,
                  borderTopWidth: index === 0 ? 1 : 0,
                  borderBottomWidth: 1,
                  borderColor: tema.borda,
                  opacity: item.ativo ? 1 : 0.48,
                },
              ]}
            >
              <Pressable
                onPress={() => setEditando(item)}
                style={styles.linhaConteudo}
              >
                <View style={styles.topoLinha}>
                  <Text style={[styles.horario, { color: tema.texto }]}>
                    {item.horario}
                  </Text>
                  <Text
                    style={[styles.rotulo, { color: tema.textoSecundario }]}
                    numberOfLines={1}
                  >
                    {item.rotulo}
                  </Text>
                </View>

                <Text
                  style={[styles.meta, { color: tema.textoSecundario }]}
                  numberOfLines={1}
                >
                  {formatarDiasResumo(item.dias_semana)} · {textoDesafios}
                  {item.limite_sonecas > 0 ? ` · Soneca ${item.soneca_minutos}m` : ''}
                </Text>
              </Pressable>

              <View style={styles.controles}>
                <Pressable
                  onPress={() => aoTestarAlarme(item)}
                  hitSlop={8}
                  accessibilityLabel="Testar despertador"
                  style={[
                    styles.botaoTestar,
                    { backgroundColor: tema.superficieSecundaria },
                  ]}
                >
                  <Ionicons name="play" size={14} color={tema.textoSecundario} />
                </Pressable>

                <Switch
                  value={item.ativo}
                  onValueChange={() => alternarAtivo(item)}
                  trackColor={{ false: tema.switchDesligado, true: tema.acento }}
                  thumbColor="#FFFFFF"
                />
              </View>
            </View>
          );
        }}
        ListEmptyComponent={
          carregando ? undefined : (
            <View style={styles.vazio}>
              <Text style={[styles.vazioTitulo, { color: tema.texto }]}>
                Nenhum alarme configurado
              </Text>
              <Text style={[styles.vazioSub, { color: tema.textoSecundario }]}>
                Toque no botão + acima para criar seu primeiro despertador com desafios.
              </Text>
            </View>
          )
        }
      />

      {cadastrando ? (
        <FormularioAlarme
          titulo="Novo alarme"
          inicial={criarAlarmePadrao()}
          podeExcluir={false}
          aoSalvar={salvarNovo}
          aoCancelar={() => setCadastrando(false)}
        />
      ) : null}

      {editando ? (
        <FormularioAlarme
          titulo="Editar alarme"
          inicial={{
            rotulo: editando.rotulo,
            horario: editando.horario,
            dias_semana: editando.dias_semana,
            ativo: editando.ativo,
            soneca_minutos: editando.soneca_minutos,
            limite_sonecas: editando.limite_sonecas,
            audio: editando.audio,
            audio_nome: editando.audio_nome,
            desafios: editando.desafios,
          }}
          podeExcluir
          aoSalvar={salvarEdicao}
          aoExcluir={removerEditado}
          aoCancelar={() => setEditando(null)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  tela: { flex: 1 },
  erro: {
    fontSize: 13,
    paddingHorizontal: 20,
    paddingBottom: 10,
  },
  lista: { paddingBottom: 32 },
  listaVazia: { flexGrow: 1, justifyContent: 'center' },
  linha: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 16,
    gap: 12,
  },
  linhaConteudo: { flex: 1 },
  topoLinha: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 10,
  },
  horario: {
    fontSize: 36,
    fontWeight: '300',
    fontVariant: ['tabular-nums'],
    letterSpacing: -0.8,
  },
  rotulo: { fontSize: 14, fontWeight: '500', flex: 1 },
  meta: { fontSize: 12, marginTop: 4 },
  controles: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  botaoTestar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  vazio: {
    alignItems: 'center',
    paddingHorizontal: 32,
    gap: 6,
  },
  vazioTitulo: { fontSize: 16, fontWeight: '600' },
  vazioSub: { fontSize: 13, textAlign: 'center', lineHeight: 19 },
});
