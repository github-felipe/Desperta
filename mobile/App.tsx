import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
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
import { aoExpirarSessao } from './src/servicos/http';
import { tokenExpirado } from './src/servicos/jwt';
import { useTema } from './src/tema';
import { TelaAlarmes } from './src/telas/TelaAlarmes';
import { TelaDesafioAlarme } from './src/telas/TelaDesafioAlarme';
import { TelaLogin } from './src/telas/TelaLogin';
import { Alarme, Sessao } from './src/tipos';

export default function App() {
  const tema = useTema();
  const [sessao, setSessao] = useState<Sessao | null>(null);
  const [verificando, setVerificando] = useState(true);
  const [alarmeTocando, setAlarmeTocando] = useState<Alarme | null>(null);

  useEffect(() => {
    async function restaurar() {
      const salva = await lerSessao();
      if (salva) {
        try {
          const anterior = JSON.parse(salva) as Sessao;
          if (!tokenExpirado(anterior.token)) {
            // Sem `.catch` mascarando: se o perfil não puder ser lido, a
            // sessão não é restaurada — antes um token inválido virava sessão
            // zumbi, com a UI logada e toda chamada falhando em 401.
            const usuarioAtual = await buscarPerfil(anterior);
            setSessao({ token: anterior.token, usuario: usuarioAtual });
            return;
          }
          await apagarSessao();
        } catch {
          await apagarSessao();
        }
      }
    }

    restaurar().finally(() => setVerificando(false));
  }, []);

  // 401 em qualquer chamada autenticada derruba a sessão aqui, num ponto só.
  useEffect(() => {
    return aoExpirarSessao(() => {
      setAlarmeTocando(null);
      setSessao(null);
      apagarSessao().catch(() => {});
    });
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web') {
      return;
    }

    const aoReceber = Notifications.addNotificationReceivedListener((notificacao) => {
      const { alarmeId, tipo } = notificacao.request.content.data ?? {};
      if (typeof alarmeId !== 'string') return;
      if (tipo === 'soneca') {
        // A soneca tocou: o trigger já foi consumido. Não zera o contador do
        // dia — o ciclo novo é do disparo do despertador, não da soneca; zerar
        // aqui devolveria o limite cheio a cada soneca e o limite viraria
        // decorativo (sonecas infinitas).
        cancelarSonecasDoAlarme(alarmeId).catch(() => {});
        return;
      }
      // Disparo real = ciclo novo: o limite de sonecas volta a valer inteiro.
      zerarSonecas(alarmeId).catch(() => {});
    });

    const aoResponder = Notifications.addNotificationResponseReceivedListener(
      async (resposta) => {
        const alarmeId = resposta.notification.request.content.data?.alarmeId;
        if (typeof alarmeId !== 'string') return;
        const emCache = await lerCacheAlarmes();
        const encontrado = emCache.find((a) => a.id === alarmeId);
        if (encontrado) {
          setAlarmeTocando(encontrado);
        }
      },
    );

    return () => {
      aoReceber.remove();
      aoResponder.remove();
    };
  }, []);

  async function entrou(nova: Sessao) {
    await salvarSessao(JSON.stringify(nova));
    setSessao(nova);
  }

  async function concluirAlarme() {
    const atual = alarmeTocando;
    setAlarmeTocando(null);
    if (!atual) return;
    await Promise.all([
      limparNotificacaoDoAlarme(atual.id),
      // Alarme de ocorrência única não tem trigger repetido: sem reagendar
      // aqui ele fica "ativo" na UI e morto no aparelho.
      reagendarAlarmeUnico(atual),
      // Soneca ainda pendente morre com o encerramento: o ciclo acabou.
      cancelarSonecasDoAlarme(atual.id),
    ]);
  }

  async function sair() {
    // Sair não pode deixar o despertador do usuário deslogado agendado no
    // aparelho — nem notificações pendentes nem a apresentada na central.
    await cancelarTodaAgendaLocal();
    if (alarmeTocando) {
      await limparNotificacaoDoAlarme(alarmeTocando.id);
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
            // Trocar de alarme com o desafio aberto precisa remontar a tela:
            // sem `key`, índice/questão/sonecas ficavam do alarme anterior.
            key={alarmeTocando.id}
            alarme={alarmeTocando}
            aoConcluir={concluirAlarme}
          />
        ) : !sessao ? (
          <TelaLogin aoEntrar={entrou} />
        ) : (
          <TelaAlarmes
            sessao={sessao}
            aoTestarAlarme={(alarme) => setAlarmeTocando(alarme)}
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
