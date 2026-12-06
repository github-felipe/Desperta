import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Alert, Platform, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { buscarPerfil } from './src/api/auth';
import { SheetSincronizacao } from './src/componentes/SheetSincronizacao';
import { resolverAlarmeParaToque } from './src/servicos/resolverAlarme';
import {
  apagarSessao,
  existeSessaoSalva,
  lerCacheAlarmes,
  lerSessao,
  salvarSessao,
  zerarSonecas,
} from './src/servicos/armazenamento';
import {
  cancelarSonecasDoAlarme,
  CATEGORIA_ALARME,
  limparNotificacaoDoAlarme,
  reagendarAlarmeUnico,
  sincronizarAgendaLocal,
} from './src/servicos/agendaLocal';
import { iniciarSomDoAlarme, pararSomDoAlarme } from './src/servicos/alarmeSonoro';
import { alarmeTocandoNoNativo, donoDoAgendamento } from './src/servicos/despertadorNativo';
import {
  adotarComoLocais,
  contarPendentesPara,
  lerAlarmesLocais,
} from './src/servicos/alarmesLocal';
import {
  enviarParaConta,
  listar as listarAlarmesDe,
} from './src/servicos/repositorioAlarmes';
import { registrarExpiraSessao } from './src/servicos/http';
import { tokenExpirado } from './src/servicos/jwt';
import { useTema } from './src/tema';
import { TelaAlarmes } from './src/telas/TelaAlarmes';
import { TelaDesafioAlarme } from './src/telas/TelaDesafioAlarme';
import { Alarme, Sessao } from './src/tipos';

interface AlarmeTocando {
  alarme: Alarme;
  /** true quando aberto pelo "Testar" da lista; false quando é o alarme de verdade. */
  modoTeste: boolean;
}

const AVISO_SAIU = 'Você saiu da conta. Seus alarmes continuam neste aparelho.';
/**
 * Anúncio do logout PEDIDO. A faixa (`AVISO_SAIU`) não aparece nesse caso: o
 * usuário agiu, o cabeçalho já muda de nome para "Convidado" — repetir a
 * explicação na tela seria ruído. Para o leitor de tela, porém, a mudança
 * silenciosa precisa de voz: daí o anúncio existir nos dois caminhos.
 */
const ANUNCIO_SAIU = 'Você saiu. Seus alarmes continuam neste aparelho.';

/**
 * O app é local-first: abre em `TelaAlarmes` sem login.
 *
 * `sessao === null` é o modo convidado — o estado NORMAL, não um estado
 * degradado. Login é opcional e vive num sheet, alcançado pelo slot
 * "Sincronizar" do cabeçalho. Consequências que este arquivo assume:
 *
 * - não há `TelaLogin` em tela cheia nem gate: a única rota é a lista;
 * - `verificando` só existe quando há token salvo a restaurar, então o convidado
 *   pinta o primeiro frame direto (sem `ActivityIndicator`);
 * - `sair()` NÃO cancela a agenda local — com login opcional, sair desligaria o
 *   despertador de amanhã, que é o único bug que o usuário não perdoaria.
 */
export default function App() {
  const tema = useTema();
  const [sessao, setSessao] = useState<Sessao | null>(null);
  const [alarmeTocando, setAlarmeTocando] = useState<AlarmeTocando | null>(null);
  const [sheetAberto, setSheetAberto] = useState(false);
  const [avisoConta, setAvisoConta] = useState('');
  const [pendentesEnvio, setPendentesEnvio] = useState(0);
  const sessaoRef = useRef<Sessao | null>(null);
  // Sinaliza que o 401 global já derrubou a sessão: o restore não pode
  // ressuscitar a sessão antiga com o usuário do cache.
  const sessaoInvalidada = useRef(false);
  /**
   * Lido no INICIALIZADOR do `useState` (síncrono, antes do primeiro commit):
   * o convidado — sem token salvo — nunca vê o gate `verificando`, porque o
   * primeiro frame já é a lista. A leitura assíncrona continua no efeito de
   * restore; ela só confirma/invalida o que este sinal indicou.
   */
  const [verificando, setVerificando] = useState(existeSessaoSalva);

  useEffect(() => {
    sessaoRef.current = sessao;
  }, [sessao]);

  useEffect(() => {
    async function restaurar() {
      const salva = await lerSessao();
      if (salva) {
        try {
          const anterior = JSON.parse(salva) as Sessao;
          if (!tokenExpirado(anterior.token)) {
            let usuarioAtual = anterior.usuario;
            try {
              usuarioAtual = await buscarPerfil(anterior);
            } catch {
              // 401 já limpou a sessão pelo callback global: não ressuscitar.
              if (sessaoInvalidada.current) {
                setVerificando(false);
                return;
              }
              // Falha de rede: mantém o usuário do cache para abrir offline.
            }
            setSessao({ token: anterior.token, usuario: usuarioAtual });
            setVerificando(false);
            return;
          }
          await apagarSessao();
        } catch {
          await apagarSessao();
        }
      }

      // Sem token: convidado. A lista local já pode ser pintada — este
      // `setVerificando(false)` é o que evita o spinner de abertura.
      setVerificando(false);
    }
    restaurar();
  }, []);

  // Alarme do modo convidado precisa do desafio funcionando antes de qualquer
  // conta existir: a resolução (servidor → cache → locais) vive em
  // `servicos/resolverAlarme` para o harness poder afirmá-la — o handler morava
  // só aqui e nenhuma asserção chegava nele, por isso 34 verdes num app em que o
  // alarme do convidado tocava sem abrir a tela de desligar.
  const abrirDoAlarme = useCallback(async (alarmeId: string) => {
    const resolvido = await resolverAlarmeParaToque(alarmeId, sessaoRef.current);
    if (resolvido) {
      setAlarmeTocando({ alarme: resolvido.alarme, modoTeste: false });
    }
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web') {
      return;
    }

    /**
     * O DESPERTADOR toca AQUI.
     *
     * Este listener é o único caminho que roda quando a notificação é
     * entregue sem ninguém tocar na tela — que é o caso normal de um
     * despertador. Antes ele só zerava sonecas, e o som (o `player.loop` da
     * tela de desafio) nascia no listener de TOQUE: quem não pegasse o celular
     * nos 1–2 s do toque padrão do sistema não era acordado.
     *
     * Os três efeitos, na ordem em que importam:
     *   1. som contínuo (`iniciarSomDoAlarme`) — o despertador de verdade;
     *   2. alarme de ocorrência única recriado — a sonda reclamava, com razão,
     *      que `reagendarAlarmeUnico` só era chamado em `concluirAlarme`: no
     *      caminho "tocou → Desistir" o alarme ficava ativo na UI e morto no
     *      aparelho;
     *   3. zera o contador de sonecas — disparo real é ciclo novo.
     *
     * A soneca cai no ramo próprio: ela é um toque curto que o usuário pediu
     * DE DENTRO da tela de desafio, então o som dela não é assunto deste
     * listener (a tela ainda está montada). Só o cancelamento do trigger.
     */
    const aoReceber = Notifications.addNotificationReceivedListener((notificacao) => {
      const { alarmeId, tipo } = notificacao.request.content.data ?? {};
      if (typeof alarmeId !== 'string') return;
      if (tipo === 'soneca') {
        cancelarSonecasDoAlarme(alarmeId).catch(() => {});
        return;
      }

      // Disparo real = ciclo novo.
      zerarSonecas(alarmeId).catch(() => {});

      // O som precisa do alarme inteiro (áudio escolhido), não só do id — daí
      // resolver pela mesma porta do toque: servidor → cache → locais.
      //
      // `somPeloNativo`: com o módulo no binário, quem toca é o serviço
      // `mediaPlayback` (Android) ou o `AlarmKit` (iOS 26+). Criar um player em
      // JS daria DOIS toques sobre o mesmo alarme, e o "Desligar" da tela só
      // silenciaria um deles.
      resolverAlarmeParaToque(alarmeId, sessaoRef.current)
        .then((resolvido) => {
          if (!resolvido) return;
          iniciarSomDoAlarme(
            resolvido.alarme.audio,
            donoDoAgendamento() === 'nativo',
          ).catch(() => {});
          reagendarAlarmeUnico(resolvido.alarme).catch(() => {});
        })
        .catch(() => {});
    });

    const sub = Notifications.addNotificationResponseReceivedListener((resposta) => {
      const alarmeId = resposta.notification.request.content.data?.alarmeId;
      if (typeof alarmeId === 'string') {
        abrirDoAlarme(alarmeId);
      }
    });

    // App aberto a partir de uma notificação com o processo frio.
    Notifications.getLastNotificationResponseAsync()
      .then((resposta) => {
        const alarmeId = resposta?.notification.request.content.data?.alarmeId;
        if (typeof alarmeId === 'string') {
          abrirDoAlarme(alarmeId);
        }
      })
      .catch(() => {});

    return () => {
      aoReceber.remove();
      sub.remove();
    };
  }, [abrirDoAlarme]);

  /**
   * Registro da categoria do despertador.
   *
   * Deliberadamente **sem ações** ("Soneca"/"Desligar" na gaveta): o
   * `addNotificationResponseReceivedListener` abre a tela do desafio para
   * qualquer `actionIdentifier`, então um botão "Desligar" que abre o desafio
   * — ou um "Soneca" que não soneca — seria um botão que mente no pior momento
   * possível. Registrar a categoria mesmo assim mantém o identificador
   * resolvível no sistema (é ele que `content.categoryIdentifier` referencia)
   * e é o gancho que um build com serviço de alarme nativo consome. Quando
   * houver tratamento por `actionIdentifier`, as ações entram aqui.
   */
  useEffect(() => {
    if (Platform.OS === 'web') {
      return;
    }
    Notifications.setNotificationCategoryAsync(CATEGORIA_ALARME, []).catch(() => {
      // Categoria é metadado da notificação; sem ela o alarme ainda toca e
      // ainda abre no toque. Falhar aqui não pode derrubar o boot.
    });
  }, []);

  /**
   * A ÚNICA porta para o modo convidado.
   *
   * `sair()` e o 401 global usam esta função. Antes eram duas sequências
   * escritas à mão, e a do 401 esqueceu exatamente o passo que impede o
   * despertador de amanhã de morrer: adotar o cache da conta como alarmes
   * locais. Dois caminhos que zeram a sessão não podem divergir de novo.
   *
   * A ordem não é estilo: **adotar antes de `setSessao(null)`**. A tela relê
   * `lerAlarmesLocais()` no efeito disparado pela troca de sessão; se o
   * `setSessao(null)` viesse primeiro, ela leria a gaveta do convidado ainda
   * vazia e `sincronizarAgendaLocal([])` cancelaria todos os triggers — com
   * `falhas: 0`, então sem nem o banner de falha para avisar.
   */
  const virarConvidado = useCallback(
    async (opcoes: { aviso: string; anuncio?: string; invalidarRestore?: boolean }) => {
      if (opcoes.invalidarRestore) {
        sessaoInvalidada.current = true;
      }
      // A conta de onde os alarmes vêm, lida ANTES de zerar a sessão. É ela que
      // carimba a origem das cópias: sem o carimbo, o próximo login não tem
      // como saber que estes alarmes já estão na nuvem e os reenvia.
      const contaId = sessaoRef.current?.usuario.id;
      await apagarSessao();

      // Os alarmes que vieram da conta passam a ser do aparelho. Sem esta
      // adoção a tela do convidado abriria vazia depois da queda de sessão, e
      // o usuário veria o despertador de amanhã "sumir" — mesmo com o trigger
      // ainda agendado.
      await adotarComoLocais(await lerCacheAlarmes(), contaId);

      setAlarmeTocando(null);
      setSessao(null);
      setSheetAberto(false);
      setAvisoConta(opcoes.aviso);

      // Reagenda a partir do que está no aparelho: mesma lista visível, mesmos
      // triggers, fonte nova.
      const locais = await lerAlarmesLocais();
      if (locais.length > 0) {
        await sincronizarAgendaLocal(locais);
      }
      if (opcoes.anuncio) {
        AccessibilityInfo.announceForAccessibility(opcoes.anuncio);
      }
    },
    [],
  );

  // 401 em qualquer requisição autenticada → CONVIDADO, não "login
  // obrigatório". A sessão morreu, os alarmes do aparelho não; a faixa explica
  // e o despertador de amanhã segue agendado. Mesmo caminho do logout: se o
  // 401 tivesse sequência própria, ela voltaria a divergir do `sair()`.
  useEffect(() => {
    registrarExpiraSessao(() => {
      void virarConvidado({ aviso: AVISO_SAIU, invalidarRestore: true });
    });
    return () => registrarExpiraSessao(null);
  }, [virarConvidado]);

  async function reenviarPendentes(para: Sessao | null) {
    if (!para) return;
    const resultado = await enviarParaConta(para);
    setPendentesEnvio(resultado.pendentes);
  }

  async function entrou(
    nova: Sessao,
    enviarQuantos: number,
    aoProgredir?: (feitos: number, total: number) => void,
  ) {
    await salvarSessao(JSON.stringify(nova));
    sessaoInvalidada.current = false;
    setSessao(nova);
    setAvisoConta('');

    // O envio NÃO é decidido pelo número do rótulo.
    //
    // O rótulo conta só a pendência CERTA para uma conta desconhecida — o que
    // nasceu no aparelho sem carimbo. Mas `enviarParaConta` trata como pendente
    // também o que está carimbado com OUTRA conta (troca de conta no mesmo
    // aparelho) e o carimbo velho que o retrato do servidor não confirma. Com
    // `if (enviarQuantos > 0)` esses dois casos não subiam: o usuário criava a
    // conta e os alarmes ficavam presos no aparelho, recuperáveis só pelo
    // "Tentar de novo" da faixa.
    //
    // Então o envio é sempre tentado. Ele é barato quando não há nada a mandar
    // (um GET do retrato e nenhum POST) e é ele — não o rótulo — que sabe a
    // verdade sobre o que falta em `nova`. `enviarQuantos` fica só para o sheet
    // saber se já pode pintar o progresso antes do primeiro POST.
    const resultado = await enviarParaConta(nova, aoProgredir);
    setPendentesEnvio(resultado.pendentes);
    setSheetAberto(false);
    if (resultado.pendentes === 0) {
      // No relogin em que tudo já estava na conta, `enviados` é 0 — anunciar
      // "Seus 0 alarmes estão na nuvem" seria falso e humilhante. O que o
      // usuário quer ouvir é quantos dos seus alarmes estão lá: os criados
      // nesta rodada mais os que já estavam.
      //
      // `jaNaConta` conta as cópias carimbadas que o retrato confirmou. Se o
      // relogin não encontrou nada para confirmar (conta vazia, carimbo
      // ausente), o total na nuvem é só o que subiu — e um "Seus 0 alarmes
      // estão na nuvem" aqui seria um anúncio de sucesso vazio, então ele
      // simplesmente não acontece: o fato de o sheet fechar é a resposta.
      const naNuvem = resultado.enviados + resultado.jaNaConta;
      if (naNuvem > 0) {
        AccessibilityInfo.announceForAccessibility(
          `Sincronizado. Seus ${naNuvem} ${
            naNuvem === 1 ? 'alarme está' : 'alarmes estão'
          } na nuvem.`,
        );
      }
    }
    // Re-sincroniza a agenda com a lista unificada (remotos + o que ficou
    // local) para nenhum alarme ficar sem trigger depois da troca de fonte.
    const lista = await listarAlarmesDe(nova).catch(() => null);
    if (lista) {
      await sincronizarAgendaLocal(lista);
    }
  }

  function pedirSair() {
    AlertConfirmarSaida(() => {
      void sair();
    });
  }

  async function sair() {
    // Sair NÃO cancela a agenda local. A lista do aparelho continua e os
    // triggers seguem; sem isso o despertador de amanhã morreria porque o
    // usuário trocou de conta. A adoção, a troca de fonte e a reagenda vivem
    // em `virarConvidado()` — a mesma porta do 401, para os dois caminhos não
    // poderem divergir.
    await virarConvidado({ aviso: '', anuncio: ANUNCIO_SAIU });
  }

  async function concluirAlarme() {
    const atual = alarmeTocando;
    setAlarmeTocando(null);
    if (!atual || atual.modoTeste) return;
    await Promise.all([
      limparNotificacaoDoAlarme(atual.alarme.id),
      // Alarme de ocorrência única não tem trigger repetido: sem reagendar
      // aqui ele fica "ativo" na UI e morto no aparelho.
      reagendarAlarmeUnico(atual.alarme),
      // Soneca ainda pendente morre com o encerramento: o ciclo acabou.
      cancelarSonecasDoAlarme(atual.alarme.id),
    ]);
  }

  // Pendência de envio sobrevive a fechar o app: reavalia na abertura.
  //
  // A dependência é `[sessao]`, não `[]`. Com `[]` o efeito lia `sessaoRef`,
  // que só é preenchido pelo efeito de `[sessao]` — e esse roda DEPOIS do
  // `await lerSessao()`. No boot com sessão salva o ref ainda era `null`, a faixa
  // "N alarmes não foram enviados" nunca reaparecia e o usuário ficava sem
  // caminho na UI para reenviar. Amarrado à sessão, o efeito roda de novo
  // quando o restore resolve — e também depois de um login, o que é o mesmo
  // requisito.
  //
  // Conta o que falta NAQUELA conta, não todos os locais: a cópia carimbada no
  // logout já está na nuvem e anunciá-la como "não enviada" seria a mesma
  // mentira que o rótulo do sheet contava.
  useEffect(() => {
    if (!sessao) {
      setPendentesEnvio(0);
      return;
    }
    let cancelado = false;
    contarPendentesPara(sessao.usuario.id).then((n) => {
      if (!cancelado) {
        setPendentesEnvio(n);
      }
    });
    return () => {
      cancelado = true;
    };
  }, [sessao]);

  return (
    <SafeAreaProvider>
      <SafeAreaView style={[styles.raiz, { backgroundColor: tema.fundo }]}>
        <StatusBar style={tema.escuro ? 'light' : 'dark'} />

        {verificando ? (
          // Só chega aqui quem TEM token salvo. O convidado cai direto na lista.
          <View style={styles.centro}>
            <ActivityIndicator size="large" color={tema.acento} />
          </View>
        ) : alarmeTocando ? (
          <TelaDesafioAlarme
            // Muda o alarme (teste A → alarme real B) ou alterna real/teste:
            // remonta o componente e zera índice, questão e sonecas de uma vez.
            key={`${alarmeTocando.alarme.id}-${alarmeTocando.modoTeste ? 'teste' : 'real'}`}
            alarme={alarmeTocando.alarme}
            modoTeste={alarmeTocando.modoTeste}
            aoConcluir={concluirAlarme}
          />
        ) : (
          <TelaAlarmes
            sessao={sessao}
            aoTestarAlarme={(alarme) => setAlarmeTocando({ alarme, modoTeste: true })}
            aoAdicionarConta={() => setSheetAberto(true)}
            aoSair={pedirSair}
            avisoConta={avisoConta}
            aoDispensarAvisoConta={() => {
              setAvisoConta('');
              setSheetAberto(true);
            }}
            pendentesEnvio={pendentesEnvio}
            aoReenviarPendentes={() => void reenviarPendentes(sessaoRef.current)}
          />
        )}

        <SheetSincronizacao
          visivel={sheetAberto}
          contaAtual={sessao ? sessao.usuario.id : null}
          aoFechar={() => setSheetAberto(false)}
          aoEntrar={entrou}
        />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

/** Alert nativo do logout — "Sair" não é destrutivo e não é pintado de vermelho. */
function AlertConfirmarSaida(aoConfirmar: () => void): void {
  Alert.alert(
    'Sair da conta?',
    'Seus alarmes continuam neste aparelho. O despertador segue funcionando.',
    [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Sair', onPress: aoConfirmar },
    ],
  );
}

const styles = StyleSheet.create({
  raiz: { flex: 1 },
  centro: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
