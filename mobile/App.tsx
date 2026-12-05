import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { buscarPerfil, entrar } from './src/api/auth';
import {
  apagarSessao,
  lerCacheAlarmes,
  lerSessao,
  salvarSessao,
} from './src/servicos/armazenamento';
import { tokenExpirado } from './src/servicos/jwt';
import { useTema } from './src/tema';
import { TelaAlarmes } from './src/telas/TelaAlarmes';
import { TelaDesafioAlarme } from './src/telas/TelaDesafioAlarme';
import { TelaLogin } from './src/telas/TelaLogin';
import { Alarme, Sessao } from './src/tipos';

export default function App() {
  const tema = useTema();3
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
            const usuarioAtual = await buscarPerfil(anterior).catch(
              () => anterior.usuario,
            );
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

  useEffect(() => {
    if (Platform.OS === 'web') {
      return;
    }
    const sub = Notifications.addNotificationResponseReceivedListener(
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
    return () => sub.remove();
  }, []);

  async function entrou(nova: Sessao) {
    await salvarSessao(JSON.stringify(nova));
    setSessao(nova);
  }

  async function sair() {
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
            alarme={alarmeTocando}
            aoConcluir={() => setAlarmeTocando(null)}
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
