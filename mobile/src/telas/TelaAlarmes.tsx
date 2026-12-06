import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Switch, Text, useWindowDimensions, View } from 'react-native';
import {
  criarAlarme,
  editarAlarme,
  excluirAlarme,
  listarAlarmes,
} from '../api/alarmes';
import { CabecalhoApp } from '../componentes/CabecalhoApp';
import { FormularioAlarme } from '../componentes/FormularioAlarme';
import {
  estadoAlarmeExato,
  solicitarAlarmeExato,
  sincronizarAgendaLocal,
} from '../servicos/agendaLocal';
import type { EstadoAlarmeExato, ResultadoAgenda } from '../servicos/agendaLocal';
import { lerCacheAlarmes, salvarCacheAlarmes } from '../servicos/armazenamento';
import { ehAborto, mensagemDe } from '../servicos/http';
import { comAtivo, reverterAtivo } from '../utils/listaAlarmes';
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
  const { fontScale } = useWindowDimensions();
  // Acima de 1,3x a linha não cabe na horizontal: horário + rótulo + controles
  // passam de 154 dp de conteúdo, o que não existe em 360 dp de largura.
  const empilhado = fontScale > 1.3;

  const [alarmes, setAlarmes] = useState<Alarme[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [alarmeExato, setAlarmeExato] = useState<EstadoAlarmeExato | null>(null);
  const [pedindoExato, setPedindoExato] = useState(false);
  /** Resultado da última sincronização da agenda local (null = ainda não rodou). */
  const [agenda, setAgenda] = useState<ResultadoAgenda | null>(null);
  const [resincronizando, setResincronizando] = useState(false);
  const [cadastrando, setCadastrando] = useState(false);
  const [editando, setEditando] = useState<Alarme | null>(null);

  /**
   * Só a resposta do carregamento mais recente pode escrever o estado.
   *
   * Antes, `carregar()` disparava no mount, no pull-to-refresh e depois de cada
   * mutação sem guarda de sequência: numa rede lenta, a resposta antiga chegava
   * por último e sobrescrevia a nova (alarme recém-apagado reaparecia).
   */
  const sequencia = useRef(0);
  const emVoo = useRef<AbortController | null>(null);
  /** Última lista recebida da API — o retry da agenda não precisa de nova request. */
  const ultimaLista = useRef<Alarme[]>([]);

  async function aplicarESincronizar(lista: Alarme[]) {
    ultimaLista.current = lista;
    setAlarmes(lista);
    await salvarCacheAlarmes(lista);
    // O retorno é a única forma de a tela saber que parte da agenda não foi
    // agendada; descartá-lo (como era) escondia a falha parcial do usuário.
    setAgenda(await sincronizarAgendaLocal(lista));
  }

  async function tentarNovamenteAgenda() {
    setResincronizando(true);
    try {
      setAgenda(await sincronizarAgendaLocal(ultimaLista.current));
    } finally {
      setResincronizando(false);
    }
  }

  async function carregar() {
    const minha = ++sequencia.current;
    emVoo.current?.abort();
    const controlador = new AbortController();
    emVoo.current = controlador;

    setCarregando(true);
    setErro('');
    try {
      const lista = await listarAlarmes(sessao, controlador.signal);
      if (minha !== sequencia.current) return;
      await aplicarESincronizar(lista);
    } catch (e) {
      if (ehAborto(e) || minha !== sequencia.current) return;
      setErro(mensagemDe(e));
      const cache = await lerCacheAlarmes();
      if (minha !== sequencia.current) return;
      // Só cai para o cache quando não há nada na tela; um erro de refresh não
      // pode substituir a lista boa que já está visível pelo retrato offline.
      if (cache.length > 0 && alarmes.length === 0) {
        setAlarmes(cache);
      }
    } finally {
      if (minha === sequencia.current) {
        setCarregando(false);
      }
    }
  }

  useEffect(() => {
    carregar();
    return () => {
      emVoo.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessao.token]);

  async function alternarAtivo(alarme: Alarme) {
    const novoAtivo = !alarme.ativo;
    // Funcional, não `setAlarmes(alarmes.map(...))`: o fechamento do render pode
    // estar defasado se outra mutação já foi aplicada, e aí esta escrita
    // otimista desfaria o trabalho dela.
    setAlarmes((atual) => comAtivo(atual, alarme.id, novoAtivo));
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
      // Rollback cirúrgico: só este alarme, e só se ele ainda estiver no valor
      // otimista — restaurar a lista inteira desfaria mutação alheia já
      // confirmada (era o resíduo R5 da QA).
      setAlarmes((atual) => reverterAtivo(atual, alarme.id, novoAtivo, alarme.ativo));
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

  // Android 14+ deixa o usuário revogar "Alarmes e lembretes". Sem a permissão
  // o sistema entrega o trigger como inexato (`bestEffort`) e o toque atrasa sob
  // Doze — e a API **não** falha, só degrada. Daí o estado ser lido e exibido
  // com ação, em vez de assumir que `delivery: 'alarmClock'` basta.
  useEffect(() => {
    let ativo = true;
    estadoAlarmeExato()
      .then((estado) => {
        if (ativo) setAlarmeExato(estado);
      })
      .catch(() => {});
    return () => {
      ativo = false;
    };
  }, []);

  async function permitirAlarmeExato() {
    setPedindoExato(true);
    try {
      setAlarmeExato(await solicitarAlarmeExato());
      // A permissão mudou o tipo de entrega: reagenda para que os triggers
      // existentes passem a usar `alarmClock` (ou deixem de prometer).
      await carregar();
    } finally {
      setPedindoExato(false);
    }
  }

  return (
    <View style={[styles.tela, { backgroundColor: tema.fundo }]}>
      <CabecalhoApp
        nomeUsuario={sessao.usuario.nome}
        proximo={proximoAlarme(alarmes)}
        aoAdicionar={() => setCadastrando(true)}
        aoSair={aoSair}
      />

      {alarmeExato === 'negado' || alarmeExato === 'desconhecido' ? (
        <View
          style={[
            styles.avisoCaixa,
            { backgroundColor: tema.superficieSecundaria, borderColor: tema.bordaControle },
          ]}
        >
          <Ionicons name="alarm-outline" size={18} color={tema.perigoTexto} />
          <Text style={[styles.avisoTexto, { color: tema.texto }]}>
            {alarmeExato === 'negado'
              ? 'Alarme exato desativado no sistema — os toques podem atrasar alguns minutos.'
              : 'Este aparelho não informa se o alarme exato está liberado — os toques podem atrasar.'}
          </Text>
          {alarmeExato === 'negado' ? (
            <Pressable
              onPress={permitirAlarmeExato}
              disabled={pedindoExato}
              accessibilityRole="button"
              accessibilityLabel="Permitir alarmes exatos"
              accessibilityState={{ disabled: pedindoExato, busy: pedindoExato }}
              style={({ pressed }) => [
                styles.avisoAcao,
                {
                  backgroundColor: tema.acento,
                  opacity: pressed || pedindoExato ? 0.75 : 1,
                },
              ]}
            >
              <Text style={[styles.avisoAcaoTexto, { color: tema.acentoTexto }]}>
                {pedindoExato ? 'Abrindo…' : 'Permitir'}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {agenda && agenda.suportado && (agenda.falhas > 0 || agenda.cortados > 0) ? (
        <View
          accessibilityLiveRegion="polite"
          accessibilityRole="alert"
          style={[
            styles.avisoCaixa,
            { backgroundColor: tema.superficieSecundaria, borderColor: tema.bordaControle },
          ]}
        >
          <Ionicons name="warning-outline" size={18} color={tema.perigoTexto} />
          <Text style={[styles.avisoTexto, { color: tema.texto }]}>
            {agenda.falhas > 0
              ? `${agenda.falhas} ${agenda.falhas === 1 ? 'despertador não foi agendado' : 'despertares não foram agendados'} no aparelho.`
              : `${agenda.cortados} ${agenda.cortados === 1 ? 'toque ficou' : 'toques ficaram'} de fora pelo limite do sistema.`}
            {agenda.alarmesIncompletos.length > 0 &&
            agenda.alarmesIncompletos.length < alarmes.length
              ? ` ${agenda.alarmesIncompletos.length} de ${alarmes.length} alarmes afetados.`
              : ''}
          </Text>
          {agenda.falhas > 0 ? (
            <Pressable
              onPress={tentarNovamenteAgenda}
              disabled={resincronizando}
              accessibilityRole="button"
              accessibilityLabel="Tentar agendar novamente"
              accessibilityState={{ disabled: resincronizando, busy: resincronizando }}
              style={({ pressed }) => [
                styles.avisoAcao,
                {
                  backgroundColor: tema.acento,
                  opacity: pressed || resincronizando ? 0.75 : 1,
                },
              ]}
            >
              <Text style={[styles.avisoAcaoTexto, { color: tema.acentoTexto }]}>
                {resincronizando ? 'Agendando…' : 'Tentar de novo'}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {erro ? (
        <Text
          accessibilityLiveRegion="polite"
          accessibilityRole="alert"
          style={[styles.erro, { color: tema.perigoTexto }]}
        >
          {erro}
        </Text>
      ) : null}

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
          const resumoDias = formatarDiasResumo(item.dias_semana);
          const estado = item.ativo ? 'ligado' : 'desligado';

          return (
            <View
              style={[
                styles.linha,
                empilhado && styles.linhaEmpilhada,
                {
                  backgroundColor: tema.superficie,
                  borderTopWidth: index === 0 ? 1 : 0,
                  borderBottomWidth: 1,
                  borderColor: tema.borda,
                },
              ]}
            >
              <Pressable
                onPress={() => setEditando(item)}
                // Agrupa os três textos num foco só: sem isso o leitor de tela
                // faz três paradas por linha e nenhuma anuncia que é tocável.
                accessible
                accessibilityRole="button"
                accessibilityLabel={`${item.horario}, ${item.rotulo}, ${resumoDias}, ${textoDesafios}, ${estado}`}
                accessibilityState={{ selected: item.ativo }}
                accessibilityHint="Abre o editor deste despertador"
                style={styles.linhaConteudo}
              >
                <View style={styles.topoLinha}>
                  <Text
                    // Desligado muda a COR, não a opacidade da linha: opacidade
                    // derruba o metadado de 13 pt para ~2:1, ilegível.
                    style={[
                      styles.horario,
                      { color: item.ativo ? tema.texto : tema.textoSecundario },
                    ]}
                  >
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
                  {resumoDias} · {textoDesafios}
                  {item.limite_sonecas > 0 ? ` · Soneca ${item.soneca_minutos}m` : ''}
                </Text>
              </Pressable>

              <View style={[styles.controles, empilhado && styles.controlesEmpilhados]}>
                <Pressable
                  onPress={() => aoTestarAlarme(item)}
                  accessibilityRole="button"
                  accessibilityLabel={`Testar despertador das ${item.horario}`}
                  accessibilityHint="Abre a tela de teste do alarme"
                  style={({ pressed }) => [
                    styles.botaoTestar,
                    {
                      backgroundColor: tema.superficieSecundaria,
                      opacity: pressed ? 0.75 : 1,
                    },
                  ]}
                >
                  <Ionicons name="play" size={14} color={tema.iconeDiscreto} />
                </Pressable>

                <Switch
                  value={item.ativo}
                  onValueChange={() => alternarAtivo(item)}
                  accessibilityLabel={`Alarme das ${item.horario}`}
                  accessibilityState={{ checked: item.ativo }}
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
  avisoCaixa: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 20,
    marginBottom: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderRadius: 12,
  },
  avisoTexto: { flex: 1, fontSize: 12, lineHeight: 17 },
  avisoAcao: {
    // 48 na geometria: `hitSlop` não passa do View pai no RN.
    minHeight: 48,
    minWidth: 48,
    paddingHorizontal: 14,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avisoAcaoTexto: { fontSize: 14, fontWeight: '600' },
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
  linhaEmpilhada: {
    flexDirection: 'column',
    alignItems: 'stretch',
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
  controlesEmpilhados: {
    justifyContent: 'flex-start',
  },
  botaoTestar: {
    // Alvo de 48 com a pílula visual de 32 centrada dentro: no RN o `hitSlop`
    // nunca ultrapassa o View pai, então o aumento tem de estar na geometria.
    width: 48,
    height: 48,
    borderRadius: 24,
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
