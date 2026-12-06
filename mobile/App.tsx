import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Alert, Platform, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { buscarAlarme } from './src/api/alarmes';
import { buscarPerfil } from './src/api/auth';
import { SheetSincronizacao } from './src/componentes/SheetSincronizacao';
import {
  apagarSessao,
  lerCacheAlarmes,
  lerSessao,
  salvarSessao,
  zerarSonecas,
} from './src/servicos/armazenamento';
import {
  cancelarSonecasDoAlarme,
  limparNotificacaoDoAlarme,
  reagendarAlarmeUnico,
  sincronizarAgendaLocal,
} from './src/servicos/agendaLocal';
import { adotarComoLocais, contarAlarmesLocais, lerAlarmesLocais } from './src/servicos/alarmesLocal';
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
  const [verificando, setVerificando] = useState(true);
  const [alarmeTocando, setAlarmeTocando] = useState<AlarmeTocando | null>(null);
  const [sheetAberto, setSheetAberto] = useState(false);
  const [avisoConta, setAvisoConta] = useState('');
  const [pendentesEnvio, setPendentesEnvio] = useState(0);
  const sessaoRef = useRef<Sessao | null>(null);
  // Sinaliza que o 401 global já derrubou a sessão: o restore não pode
  // ressuscitar a sessão antiga com o usuário do cache.
  const sessaoInvalidada = useRef(false);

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
  // conta existir: lê do cache local (e, com sessão, revalida pela API).
  const abrirDoAlarme = useCallback(async (alarmeId: string) => {
    const atual = sessaoRef.current;
    if (atual) {
      try {
        const fresco = await buscarAlarme(atual, alarmeId);
        if (fresco && !fresco.excluido) {
          setAlarmeTocando({ alarme: fresco, modoTeste: false });
          return;
        }
      } catch {
        // segue para o cache
      }
    }
    const emCache = await lerCacheAlarmes();
    const encontrado = emCache.find((a) => a.id === alarmeId);
    if (encontrado) {
      setAlarmeTocando({ alarme: encontrado, modoTeste: false });
    }
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web') {
      return;
    }

    // Ciclo de vida da soneca: ao TOCAR, o trigger já foi consumido; o
    // contador do dia NÃO é zerado aqui — o ciclo novo é do disparo do
    // despertador. Zerar na soneca devolveria o limite cheio a cada toque.
    const aoReceber = Notifications.addNotificationReceivedListener((notificacao) => {
      const { alarmeId, tipo } = notificacao.request.content.data ?? {};
      if (typeof alarmeId !== 'string') return;
      if (tipo === 'soneca') {
        cancelarSonecasDoAlarme(alarmeId).catch(() => {});
        return;
      }
      // Disparo real = ciclo novo.
      zerarSonecas(alarmeId).catch(() => {});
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
      await apagarSessao();

      // Os alarmes que vieram da conta passam a ser do aparelho. Sem esta
      // adoção a tela do convidado abriria vazia depois da queda de sessão, e
      // o usuário veria o despertador de amanhã "sumir" — mesmo com o trigger
      // ainda agendado.
      await adotarComoLocais(await lerCacheAlarmes());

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

    if (enviarQuantos > 0) {
      const resultado = await enviarParaConta(nova, aoProgredir);
      setPendentesEnvio(resultado.pendentes);
      // O sheet fecha sozinho ao terminar — com sucesso (o cabeçalho muda para
      // o nome + "Sair") ou com pendências (que aparecem na faixa da lista).
      // Sem "Sincronizado ✓": o app não comemora o que já era o esperado.
      setSheetAberto(false);
      if (resultado.pendentes === 0) {
        // No relogin em que tudo já estava na conta, `enviados` é 0 — anunciar
        // "Seus 0 alarmes estão na nuvem" seria falso e humilhante. O que o
        // usuário quer ouvir é quantos dos seus alarmes estão lá: os criados
        // nesta rodada mais os que já estavam.
        const naNuvem = resultado.enviados + resultado.jaNaConta;
        AccessibilityInfo.announceForAccessibility(
          `Sincronizado. Seus ${naNuvem} ${
            naNuvem === 1 ? 'alarme está' : 'alarmes estão'
          } na nuvem.`,
        );
      }
    } else {
      setSheetAberto(false);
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
  useEffect(() => {
    contarAlarmesLocais().then((n) => {
      if (n > 0 && sessaoRef.current) {
        setPendentesEnvio(n);
      }
    });
  }, []);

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
