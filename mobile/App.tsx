import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { buscarAlarme } from './src/api/alarmes';
import { buscarPerfil } from './src/api/auth';
import {
  apagarSessao,
  lerCacheAlarmes,
  lerSessao,
  salvarSessao,
  zerarSonecas,
} from './src/servicos/armazenamento';
import {
  cancelarSonecasDoAlarme,
  cancelarTodaAgendaLocal,
  limparNotificacaoDoAlarme,
  reagendarAlarmeUnico,
} from './src/servicos/agendaLocal';
import { registrarExpiraSessao } from './src/servicos/http';
import { tokenExpirado } from './src/servicos/jwt';
import { useTema } from './src/tema';
import { TelaAlarmes } from './src/telas/TelaAlarmes';
import { TelaDesafioAlarme } from './src/telas/TelaDesafioAlarme';
import { TelaLogin } from './src/telas/TelaLogin';
import { Alarme, Sessao } from './src/tipos';

interface AlarmeTocando {
  alarme: Alarme;
  /** true quando aberto pelo "Testar" da lista; false quando é o alarme de verdade. */
  modoTeste: boolean;
}

export default function App() {
  const tema = useTema();
  const [sessao, setSessao] = useState<Sessao | null>(null);
  const [verificando, setVerificando] = useState(true);
  const [alarmeTocando, setAlarmeTocando] = useState<AlarmeTocando | null>(null);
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

      setVerificando(false);
    }
    restaurar();
  }, []);

  // 401 em qualquer requisição autenticada → limpa a sessão e volta ao login.
  useEffect(() => {
    registrarExpiraSessao(() => {
      sessaoInvalidada.current = true;
      apagarSessao().catch(() => {});
      setAlarmeTocando(null);
      setSessao(null);
    });
    return () => registrarExpiraSessao(null);
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web') {
      return;
    }

    // Ciclo de vida da soneca: ao TOCAR, o trigger já foi consumido; o
    // contador do dia NÃO é zerado aqui — o ciclo novo é do disparo do
    // despertador. Zerar na soneca devolveria o limite cheio a cada toque e o
    // limite viraria decorativo.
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

    async function abrirDoAlarme(alarmeId: string) {
      const atual = sessaoRef.current;
      // Revalida pela API antes de abrir o desafio: o cache pode estar velho
      // (horário/desafios editados em outro aparelho, alarme desativado). Se a
      // rede falhar, usa o cache — melhor abrir com dados antigos do que não tocar.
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
    }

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
  }, []);

  async function entrou(nova: Sessao) {
    await salvarSessao(JSON.stringify(nova));
    setSessao(nova);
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

  async function sair() {
    // Sair não pode deixar o despertador do usuário deslogado agendado no
    // aparelho — nem notificações pendentes nem a apresentada na central.
    await cancelarTodaAgendaLocal();
    if (alarmeTocando) {
      await limparNotificacaoDoAlarme(alarmeTocando.alarme.id);
    }
    await apagarSessao();
    setAlarmeTocando(null);
    setSessao(null);
  }

  return (
    <SafeAreaProvider>
      <SafeAreaView style={[styles.raiz, { backgroundColor: tema.fundo }]}>
        <StatusBar style={tema.escuro ? 'light' : 'dark'} />

        {verificando ? (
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
        ) : !sessao ? (
          <TelaLogin aoEntrar={entrou} />
        ) : (
          <TelaAlarmes
            sessao={sessao}
            aoTestarAlarme={(alarme) => setAlarmeTocando({ alarme, modoTeste: true })}
            aoSair={sair}
          />
        )}
      </SafeAreaView>
    </SafeAreaProvider>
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
