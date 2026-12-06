import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { Botao } from '../componentes/Botao';
import { CabecalhoApp, type ContaCabecalho } from '../componentes/CabecalhoApp';
import { FormularioAlarme } from '../componentes/FormularioAlarme';
import {
  estadoAlarmeExato,
  solicitarAlarmeExato,
  sincronizarAgendaLocal,
} from '../servicos/agendaLocal';
import type { EstadoAlarmeExato, ResultadoAgenda } from '../servicos/agendaLocal';
import { lerCacheAlarmes, salvarCacheAlarmes } from '../servicos/armazenamento';
import { ehAborto, mensagemDe } from '../servicos/http';
import { criar, editar, excluir, listar } from '../servicos/repositorioAlarmes';
import { comAtivo, reverterAtivo } from '../utils/listaAlarmes';
import { ALVO, espaco, FATOR_REFLOW, raio, tipografia, useTema } from '../tema';
import { Alarme, criarAlarmePadrao, DadosAlarme, Sessao } from '../tipos';
import { formatarDiasResumo, proximoAlarme } from '../utils/formatar';

interface TelaAlarmesProps {
  /** `null` = modo convidado. A tela funciona igual; só a fonte de dados muda. */
  sessao: Sessao | null;
  aoTestarAlarme: (alarme: Alarme) => void;
  aoAdicionarConta: () => void;
  aoSair: () => void;
  /** Faixa de conta (401 / logout): motivo já resolvido pelo App. */
  avisoConta?: string;
  aoDispensarAvisoConta?: () => void;
  /** Alarmes que ficaram no aparelho porque o envio para a conta falhou. */
  pendentesEnvio?: number;
  aoReenviarPendentes?: () => void;
}

function textoDesafios(alarme: Alarme): string {
  const total = alarme.desafios.reduce((acc, ch) => acc + ch.quantidade, 0);
  if (total === 0) {
    return 'Sem desafios';
  }
  return `${total} ${total === 1 ? 'desafio' : 'desafios'}`;
}

function metaDoAlarme(alarme: Alarme): string {
  const partes = [formatarDiasResumo(alarme.dias_semana), textoDesafios(alarme)];
  if (alarme.limite_sonecas > 0) {
    partes.push(`Soneca ${alarme.soneca_minutos}m`);
  }
  return partes.join(' · ');
}

export function TelaAlarmes({
  sessao,
  aoTestarAlarme,
  aoAdicionarConta,
  aoSair,
  avisoConta,
  aoDispensarAvisoConta,
  pendentesEnvio = 0,
  aoReenviarPendentes,
}: TelaAlarmesProps) {
  const tema = useTema();
  const { fontScale } = useWindowDimensions();
  const empilhado = fontScale > FATOR_REFLOW;
  const convidado = sessao === null;

  const [alarmes, setAlarmes] = useState<Alarme[]>([]);
  // Convidado lê do aparelho: não há o que buscar, então não há spinner de
  // abertura. A lista (ou o vazio) já está pintada no primeiro frame.
  const [carregando, setCarregando] = useState(!convidado);
  const [erro, setErro] = useState('');
  const [alarmeExato, setAlarmeExato] = useState<EstadoAlarmeExato | null>(null);
  const [pedindoExato, setPedindoExato] = useState(false);
  /** Resultado da última sincronização da agenda local (null = ainda não rodou). */
  const [agenda, setAgenda] = useState<ResultadoAgenda | null>(null);
  const [resincronizando, setResincronizando] = useState(false);
  const [cadastrando, setCadastrando] = useState(false);
  const [editando, setEditando] = useState<Alarme | null>(null);

  // Carimbo da requisição mais recente: resposta de requisição antiga
  // (pull-to-refresh lento, toggles em sequência, troca de conta) não pode mais
  // sobrescrever a lista atual — é a corrida de fetch clássica.
  const requisicaoAtual = useRef(0);
  const emVoo = useRef<AbortController | null>(null);
  /** Última lista recebida — o retry da agenda não precisa de nova request. */
  const ultimaLista = useRef<Alarme[]>([]);
  /**
   * Espelho da lista visível: o guarda de cache precisa saber se a tela já tem
   * conteúdo AGORA, não no fechamento do render em que `carregar` nasceu.
   */
  const naTela = useRef<Alarme[]>([]);

  function aplicarLista(lista: Alarme[]) {
    naTela.current = lista;
    ultimaLista.current = lista;
    setAlarmes(lista);
  }

  async function tentarNovamenteAgenda() {
    setResincronizando(true);
    try {
      setAgenda(await sincronizarAgendaLocal(ultimaLista.current));
    } finally {
      setResincronizando(false);
    }
  }

  const carregar = useCallback(async () => {
    const minha = ++requisicaoAtual.current;
    emVoo.current?.abort();
    const controlador = new AbortController();
    emVoo.current = controlador;

    // No convidado não existe estado de carregamento: a leitura é local.
    if (!convidado) {
      setCarregando(true);
    }
    setErro('');
    try {
      const lista = await listar(sessao, controlador.signal);
      if (minha !== requisicaoAtual.current) {
        return; // resposta obsoleta
      }
      aplicarLista(lista);
      if (!convidado) {
        await salvarCacheAlarmes(lista);
      }
      setAgenda(await sincronizarAgendaLocal(lista));
    } catch (e) {
      if (ehAborto(e) || minha !== requisicaoAtual.current) {
        return;
      }
      // "Erro de rede" não existe no convidado: não há requisição a falhar.
      if (convidado) {
        return;
      }
      setErro(mensagemDe(e));
      const cache = await lerCacheAlarmes();
      if (minha !== requisicaoAtual.current) {
        return;
      }
      // Só cai para o cache quando não há nada na tela; um erro de refresh não
      // pode substituir a lista boa que já está visível pelo retrato offline.
      if (cache.length > 0 && naTela.current.length === 0) {
        aplicarLista(cache);
      }
    } finally {
      if (minha === requisicaoAtual.current && !convidado) {
        setCarregando(false);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessao]);

  useEffect(() => {
    carregar();
    // Invalida qualquer resposta pendente ao desmontar ou trocar de sessão.
    return () => {
      requisicaoAtual.current += 1;
      emVoo.current?.abort();
    };
  }, [carregar]);

  async function alternarAtivo(alarme: Alarme) {
    const novoAtivo = !alarme.ativo;
    // Funcional sobre a lista ATUAL, não sobre o fechamento: se outra mutação
    // já foi aplicada, esta escrita otimista desfaria o trabalho dela.
    aplicarLista(comAtivo(naTela.current, alarme.id, novoAtivo));
    try {
      await editar(sessao, alarme, {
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
      aplicarLista(reverterAtivo(naTela.current, alarme.id, novoAtivo, alarme.ativo));
    }
  }

  async function salvarNovo(dados: DadosAlarme) {
    await criar(sessao, dados);
    setCadastrando(false);
    await carregar();
  }

  async function salvarEdicao(dados: DadosAlarme) {
    if (!editando) return;
    await editar(sessao, editando, dados);
    setEditando(null);
    await carregar();
  }

  async function removerEditado() {
    if (!editando) return;
    await excluir(sessao, editando);
    setEditando(null);
    await carregar();
  }

  // Android 14+ deixa o usuário revogar "Alarmes e lembretes". Sem a permissão
  // o sistema entrega o trigger como inexato (`bestEffort`) e o toque atrasa sob
  // Doze — e a API **não** falha, só degrada. Daí o estado ser lido e exibido
  // com ação, em vez de assumir que `delivery: 'alarmClock'` basta. Vale nos
  // dois modos: é do APARELHO, não da conta.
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

  const conta: ContaCabecalho = convidado
    ? { modo: 'convidado' }
    : { modo: 'logado', nome: sessao.usuario.nome };
  const proximo = proximoAlarme(alarmes);
  const erroSemDados = !convidado && Boolean(erro) && alarmes.length === 0;
  // Regra de coexistência do card 4: R3 e R6 não empilham. R6 é falha
  // consumada; R3 é degradação reversível com ação — quando os dois estão
  // ativos, R3 desce para uma linha discreta em vez de duas caixas iguais.
  const agendaComProblema = Boolean(
    agenda && agenda.suportado && (agenda.falhas > 0 || agenda.cortados > 0),
  );
  const exatoDegradado = alarmeExato === 'negado' || alarmeExato === 'desconhecido';

  function renderItem(item: Alarme, index: number) {
    const meta = metaDoAlarme(item);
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
          // Agrupa os três textos num foco só: sem isso o leitor de tela faz
          // três paradas por linha e nenhuma anuncia que é tocável.
          accessible
          accessibilityRole="button"
          accessibilityLabel={`${item.horario}, ${item.rotulo}, ${meta}, ${
            item.ativo ? 'ligado' : 'desligado'
          }`}
          accessibilityState={{ selected: item.ativo }}
          accessibilityHint="Abre o editor deste despertador"
          style={styles.linhaConteudo}
        >
          <View style={styles.topoLinha}>
            {/* Desligado: cor, não opacidade. Opacidade derrubava o metadado
                para ~2:1 no tema claro. Quem diz o estado é o Switch. */}
            <Text
              style={[
                styles.horario,
                { color: item.ativo ? tema.texto : tema.textoSecundario },
              ]}
            >
              {item.horario}
            </Text>
            <Text style={[styles.rotulo, { color: tema.textoSecundario }]} numberOfLines={1}>
              {item.rotulo}
            </Text>
          </View>

          <Text style={[styles.meta, { color: tema.textoSecundario }]} numberOfLines={1}>
            {meta}
          </Text>
        </Pressable>

        <View style={[styles.controles, empilhado && styles.controlesEmpilhados]}>
          <Pressable
            onPress={() => aoTestarAlarme(item)}
            accessibilityRole="button"
            accessibilityLabel={`Testar despertador das ${item.horario}`}
            accessibilityHint="Abre a tela de teste do alarme"
            style={({ pressed }) => [styles.alvoTestar, { opacity: pressed ? 0.7 : 1 }]}
          >
            <View style={[styles.botaoTestar, { backgroundColor: tema.superficieSecundaria }]}>
              <Ionicons name="play" size={14} color={tema.textoSecundario} />
            </View>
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
  }

  let vazio: ReactElement | undefined;
  if (!carregando) {
    if (erroSemDados) {
      // Erro de conexão NÃO é o mesmo que "nenhum alarme": estado próprio, com
      // ação explícita de recuperação em vez de um texto vermelho solto.
      vazio = (
        <View style={styles.vazio}>
          <Text style={[styles.vazioTitulo, { color: tema.texto }]}>
            Não foi possível carregar seus alarmes
          </Text>
          <Text style={[styles.vazioSub, { color: tema.textoSecundario }]}>
            Verifique sua conexão e tente de novo.
          </Text>
          <View style={styles.vazioBotao}>
            <Botao rotulo="Tentar de novo" variante="secundario" aoTocar={carregar} />
          </View>
        </View>
      );
    } else {
      // O estado vazio É o onboarding: nenhuma menção a conta, nenhuma
      // promessa. Só o caminho para criar o primeiro despertador — e agora ele
      // está no centro, não só no "+" do canto.
      vazio = (
        <View style={styles.vazio}>
          <Text style={[styles.vazioTitulo, { color: tema.texto }]}>
            Nenhum alarme configurado
          </Text>
          <Text style={[styles.vazioSub, { color: tema.textoSecundario }]}>
            Toque no botão + acima ou no botão abaixo para criar seu primeiro despertador com
            desafios.
          </Text>
          <View style={styles.vazioBotao}>
            <Botao
              rotulo="Criar despertador"
              variante="secundario"
              aoTocar={() => setCadastrando(true)}
            />
          </View>
        </View>
      );
    }
  }

  return (
    <View style={[styles.tela, { backgroundColor: tema.fundo }]}>
      <CabecalhoApp
        conta={conta}
        proximo={proximo}
        aoAdicionar={() => setCadastrando(true)}
        aoSincronizar={aoAdicionarConta}
        aoSair={aoSair}
      />

      {/* R3: permissão de alarme exato negada/desconhecida. Estado degradado
          reversível, com ação — não é erro, o texto fica em `texto` e o peso
          vem do CTA. Quando o R6 também está ativo, vira uma linha discreta
          (regra de coexistência): duas caixas iguais competem e a mais urgente
          — falha consumada — é a que deve carregar o peso. */}
      {exatoDegradado && !agendaComProblema ? (
        <View
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={[
            styles.avisoCaixa,
            { backgroundColor: tema.superficieSecundaria, borderColor: tema.bordaControle },
          ]}
        >
          <Ionicons name="alarm-outline" size={18} color={tema.textoSecundario} />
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
                // O estado `busy` NÃO pode ser opacidade: o pai é
                // `superficieSecundaria`, então `opacity 0.75` mistura fundo e
                // tinta com o cinza e o par desaba para 4,00 (escuro) /
                // 3,03 (claro), abaixo de 4,5 no rótulo 14/600. O `Botao` já
                // faz certo — troca a cor. Aqui é o mesmo remédio: em `busy` o
                // preenchimento vira `superficieSecundaria` e a tinta vira
                // `textoSecundario` (5,05 / 4,98).
                {
                  backgroundColor: pedindoExato ? tema.superficieSecundaria : tema.acento,
                  opacity: pressed ? 0.75 : 1,
                },
              ]}
            >
              <Text
                style={[
                  styles.avisoAcaoTexto,
                  { color: pedindoExato ? tema.textoSecundario : tema.acentoTexto },
                ]}
              >
                {pedindoExato ? 'Abrindo…' : 'Permitir'}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/* R6: falha parcial da agenda. Sem isto o usuário acha que o alarme está
          agendado e ele simplesmente não toca. `assertive`: falha consumada não
          espera a fila de anúncio. Vale nos dois modos — é do aparelho. */}
      {agendaComProblema && agenda ? (
        <View
          accessibilityRole="alert"
          accessibilityLiveRegion="assertive"
          style={[
            styles.avisoCaixa,
            { backgroundColor: tema.superficieSecundaria, borderColor: tema.bordaControle },
          ]}
        >
          <Ionicons name="warning-outline" size={18} color={tema.perigoTexto} />
          <Text style={[styles.avisoTexto, { color: tema.texto }]}>
            {agenda.falhas > 0
              ? `${agenda.falhas} ${
                  agenda.falhas === 1
                    ? 'despertador não foi agendado'
                    : 'despertares não foram agendados'
                } no aparelho.`
              : `${agenda.cortados} ${
                  agenda.cortados === 1 ? 'toque ficou' : 'toques ficaram'
                } de fora pelo limite do sistema.`}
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
              // O rótulo falado é o texto visível. Antes dizia "Tentar agendar
              // novamente" com "Tentar de novo" na tela — e, quando ocupado,
              // dizia "Agendando…" na tela e o rótulo antigo no ouvido. WCAG
              // 2.5.3 (label-in-name): quem usa controle por voz aciona pelo
              // nome que vê.
              accessibilityLabel={resincronizando ? 'Agendando…' : 'Tentar de novo'}
              accessibilityState={{ disabled: resincronizando, busy: resincronizando }}
              style={({ pressed }) => [
                styles.avisoAcao,
                // Mesma regra do R3: nada de `opacity` no `busy`.
                {
                  backgroundColor: resincronizando ? tema.superficieSecundaria : tema.acento,
                  opacity: pressed ? 0.75 : 1,
                },
              ]}
            >
              <Text
                style={[
                  styles.avisoAcaoTexto,
                  { color: resincronizando ? tema.textoSecundario : tema.acentoTexto },
                ]}
              >
                {resincronizando ? 'Agendando…' : 'Tentar de novo'}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/* R3 absorvido pelo R6: uma linha discreta, sem caixa própria, com a
          ação de permissão preservada — a informação não some, só cede o peso
          visual para a falha consumada. */}
      {exatoDegradado && agendaComProblema ? (
        <Pressable
          onPress={alarmeExato === 'negado' ? permitirAlarmeExato : undefined}
          disabled={alarmeExato !== 'negado' || pedindoExato}
          accessibilityRole={alarmeExato === 'negado' ? 'button' : 'text'}
          accessibilityLabel={
            alarmeExato === 'negado'
              ? 'Alarme exato desativado no sistema. Permitir alarmes exatos'
              : 'Este aparelho não informa se o alarme exato está liberado'
          }
          style={[styles.avisoLinha, { paddingHorizontal: 20 }]}
        >
          <Text style={[styles.avisoCacheTexto, { color: tema.textoSecundario }]}>
            {alarmeExato === 'negado'
              ? 'Alarme exato desativado no sistema — os toques podem atrasar.'
              : 'Este aparelho não informa se o alarme exato está liberado.'}
            {alarmeExato === 'negado' ? (
              <Text style={{ color: tema.acentoTextoPlano, fontWeight: '600' }}>
                {pedindoExato ? '  Abrindo…' : '  Permitir'}
              </Text>
            ) : null}
          </Text>
        </Pressable>
      ) : null}

      {/* Faixa de conta: 401 ou logout. Gramática do aviso de cache, sem
          vermelho — sessão expirada é evento de conta, não falha do usuário, e
          nunca pode custar o despertador da manhã seguinte. */}
      {avisoConta ? (
        <View style={styles.avisoCache}>
          <Text
            accessibilityLiveRegion="polite"
            style={[styles.avisoCacheTexto, { color: tema.textoSecundario }]}
          >
            {avisoConta}
          </Text>
          <Pressable
            onPress={aoDispensarAvisoConta}
            accessibilityRole="button"
            // O texto visível é "Sincronizar" e a ação abre o sheet — o rótulo
            // falado dizia "Fechar aviso", a ação oposta (WCAG 2.5.3).
            accessibilityLabel="Sincronizar"
            style={styles.alvoSincronizar}
          >
            <Text style={[styles.avisoLink, { color: tema.acentoTextoPlano }]}>Sincronizar</Text>
          </Pressable>
        </View>
      ) : null}

      {/* Falha parcial do upload: aviso periférico de sync, sem ícone e sem
          `alert` — o dado local está íntegro, só não subiu. */}
      {pendentesEnvio > 0 && !avisoConta ? (
        <View style={styles.avisoCache}>
          <Text
            accessibilityLiveRegion="polite"
            style={[styles.avisoCacheTexto, { color: tema.textoSecundario }]}
          >
            {pendentesEnvio === 1
              ? '1 alarme não foi enviado.'
              : `${pendentesEnvio} alarmes não foram enviados.`}
          </Text>
          <Pressable
            onPress={aoReenviarPendentes}
            accessibilityRole="button"
            accessibilityLabel="Enviar os alarmes que faltam"
            style={styles.alvoSincronizar}
          >
            <Text style={[styles.avisoLink, { color: tema.acentoTextoPlano }]}>
              Tentar de novo
            </Text>
          </Pressable>
        </View>
      ) : null}

      {/* Com dados em cache + falha de rede: a lista continua e o aviso fica
          discreto, sem competir com o conteúdo. */}
      {erro && !erroSemDados ? (
        <View style={styles.avisoCache}>
          <Text
            accessibilityLiveRegion="polite"
            style={[styles.avisoCacheTexto, { color: tema.textoSecundario }]}
          >
            Mostrando alarmes salvos neste aparelho
          </Text>
          <Pressable
            onPress={carregar}
            accessibilityRole="button"
            accessibilityLabel="Sincronizar alarmes agora"
            style={styles.alvoSincronizar}
          >
            <Text style={[styles.avisoLink, { color: tema.acentoTextoPlano }]}>Sincronizar</Text>
          </Pressable>
        </View>
      ) : null}

      <FlatList
        data={alarmes}
        keyExtractor={(item) => item.id}
        refreshing={carregando}
        onRefresh={convidado ? undefined : carregar}
        contentContainerStyle={[styles.lista, alarmes.length === 0 && styles.listaVazia]}
        renderItem={({ item, index }) => renderItem(item, index)}
        ListEmptyComponent={vazio}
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
  avisoCaixa: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: espaco.xl,
    marginBottom: espaco.md,
    paddingVertical: 10,
    paddingHorizontal: espaco.md,
    borderWidth: 1,
    borderRadius: raio.md,
  },
  avisoTexto: { flex: 1, fontSize: tipografia.micro, lineHeight: 17 },
  avisoAcao: {
    // 48 na geometria: `hitSlop` não passa do View pai no RN.
    minHeight: ALVO,
    minWidth: ALVO,
    paddingHorizontal: 14,
    // Era `10` literal — não era nem `raio.sm` (8) nem `raio.md` (12). O
    // degrau que o desenho sempre quis é o do chip/botão secundário, e é o
    // `raio.sm` que os outros alvos pequenos do app usam.
    borderRadius: raio.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avisoAcaoTexto: { fontSize: tipografia.corpoMenor, fontWeight: '600' },
  avisoCache: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: espaco.xl,
    paddingBottom: espaco.sm,
    gap: espaco.sm,
  },
  avisoCacheTexto: { fontSize: tipografia.micro, flexShrink: 1 },
  alvoSincronizar: {
    minHeight: ALVO,
    paddingHorizontal: 8,
    justifyContent: 'center',
  },
  avisoLink: { fontSize: tipografia.micro, fontWeight: '600' },
  // Linha única (R3 absorvido pelo R6): alvo de toque, sem caixa.
  avisoLinha: { minHeight: ALVO, justifyContent: 'center', paddingBottom: 4 },
  lista: { paddingBottom: 32 },
  listaVazia: { flexGrow: 1, justifyContent: 'center' },
  linha: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: espaco.xl,
    paddingVertical: espaco.lg,
    gap: espaco.md,
  },
  // Acima de 1,3×: conteúdo em cima, controles embaixo à esquerda.
  linhaEmpilhada: { flexDirection: 'column', alignItems: 'stretch' },
  linhaConteudo: { flex: 1 },
  topoLinha: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 10,
  },
  horario: {
    fontSize: tipografia.horarioLista,
    fontWeight: '300',
    fontVariant: ['tabular-nums'],
    letterSpacing: -0.8,
  },
  rotulo: { fontSize: tipografia.corpoMenor, fontWeight: '500', flex: 1 },
  meta: { fontSize: tipografia.micro, marginTop: 4 },
  controles: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  controlesEmpilhados: { justifyContent: 'flex-start', paddingTop: 8 },
  // Alvo de 48 com a pílula visual de 32 centralizada.
  alvoTestar: {
    width: ALVO,
    height: ALVO,
    alignItems: 'center',
    justifyContent: 'center',
  },
  botaoTestar: {
    width: 32,
    height: 32,
    borderRadius: raio.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  vazio: {
    alignItems: 'center',
    paddingHorizontal: 32,
    gap: 6,
  },
  vazioTitulo: {
    fontSize: tipografia.tituloComponente,
    fontWeight: '600',
    textAlign: 'center',
  },
  vazioSub: { fontSize: tipografia.apoio, textAlign: 'center', lineHeight: 19 },
  vazioBotao: { marginTop: 12, width: 176 },
});
