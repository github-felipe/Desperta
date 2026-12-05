import { Ionicons } from '@expo/vector-icons';
import { useAudioPlayer } from 'expo-audio';
import * as DocumentPicker from 'expo-document-picker';
import { useEffect, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { resolverFonteAudio, SONS_PADRAO } from '../servicos/sons';
import { ALVO, raio, tipografia, useTema } from '../tema';

interface SeletorAudioModalProps {
  visivel: boolean;
  audioAtual: string;
  audioNomeAtual?: string;
  aoSelecionar: (audio: string, audioNome?: string) => void;
  aoFechar: () => void;
}

export function SeletorAudioModal({
  visivel,
  audioAtual,
  audioNomeAtual,
  aoSelecionar,
  aoFechar,
}: SeletorAudioModalProps) {
  const tema = useTema();
  const [tocandoId, setTocandoId] = useState<string | null>(null);
  const [erro, setErro] = useState('');
  const player = useAudioPlayer(resolverFonteAudio(audioAtual));

  useEffect(() => {
    if (!visivel) {
      player.pause();
      setTocandoId(null);
      setErro('');
    }
  }, [visivel, player]);

  function alternarPrevia(audioId: string) {
    setErro('');
    if (tocandoId === audioId) {
      player.pause();
      setTocandoId(null);
      return;
    }
    player.replace(resolverFonteAudio(audioId));
    player.loop = false;
    player.seekTo(0).then(() => player.play());
    setTocandoId(audioId);
  }

  async function escolherDoAparelho() {
    setErro('');
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: 'audio/*',
        copyToCacheDirectory: true,
      });
      if (res.canceled || res.assets.length === 0) {
        return;
      }
      const arquivo = res.assets[0];
      player.pause();
      setTocandoId(null);
      aoSelecionar(arquivo.uri, arquivo.name);
      aoFechar();
    } catch {
      setErro('Não foi possível acessar os áudios do aparelho.');
    }
  }

  const personalizadoSelecionado =
    !SONS_PADRAO.some((s) => s.id === audioAtual) && Boolean(audioAtual);

  return (
    <Modal
      visible={visivel}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={aoFechar}
    >
      <SafeAreaView
        style={[styles.tela, { backgroundColor: tema.fundo }]}
        accessibilityViewIsModal
      >
        <View style={[styles.barra, { borderBottomColor: tema.borda }]}>
          <Pressable
            onPress={aoFechar}
            accessibilityRole="button"
            accessibilityLabel="Fechar"
            style={({ pressed }) => [styles.acaoAlvo, { opacity: pressed ? 0.6 : 1 }]}
          >
            <Text style={[styles.acaoBarra, { color: tema.textoSecundario }]}>Fechar</Text>
          </Pressable>
          <Text
            accessibilityRole="header"
            style={[styles.tituloBarra, { color: tema.texto }]}
            numberOfLines={1}
          >
            Som do despertador
          </Text>
          <View style={styles.espacoBarra} />
        </View>

        <ScrollView contentContainerStyle={styles.conteudo}>
          <Text style={[styles.secao, { color: tema.textoSecundario }]}>
            TOQUES DO SISTEMA / EMBUTIDOS
          </Text>

          <View
            style={[
              styles.grupo,
              { backgroundColor: tema.superficie, borderColor: tema.borda },
            ]}
          >
            {SONS_PADRAO.map((som, idx) => {
              const ativo = audioAtual === som.id;
              const tocando = tocandoId === som.id;
              return (
                <View
                  key={som.id}
                  style={[
                    styles.linha,
                    idx > 0 && { borderTopWidth: 1, borderTopColor: tema.borda },
                  ]}
                >
                  <Pressable
                    onPress={() => {
                      player.pause();
                      setTocandoId(null);
                      aoSelecionar(som.id, som.nome);
                      aoFechar();
                    }}
                    accessibilityRole="radio"
                    accessibilityLabel={`${som.nome}. ${som.descricao}`}
                    accessibilityState={{ selected: ativo }}
                    style={styles.linhaEsquerda}
                  >
                    <Ionicons
                      name={ativo ? 'checkmark-circle' : 'ellipse-outline'}
                      size={20}
                      color={ativo ? tema.acento : tema.iconeDiscreto}
                    />
                    <View style={styles.textos}>
                      <Text style={[styles.nomeSom, { color: tema.texto }]}>{som.nome}</Text>
                      <Text style={[styles.descSom, { color: tema.textoSecundario }]}>
                        {som.descricao}
                      </Text>
                    </View>
                  </Pressable>

                  <Pressable
                    onPress={() => alternarPrevia(som.id)}
                    accessibilityRole="button"
                    accessibilityLabel={
                      tocando ? `Parar prévia de ${som.nome}` : `Ouvir prévia de ${som.nome}`
                    }
                    style={({ pressed }) => [styles.alvoPrevia, { opacity: pressed ? 0.7 : 1 }]}
                  >
                    <View
                      style={[styles.botaoPrevia, { backgroundColor: tema.superficieSecundaria }]}
                    >
                      <Ionicons name={tocando ? 'stop' : 'play'} size={14} color={tema.texto} />
                    </View>
                  </Pressable>
                </View>
              );
            })}
          </View>

          <Text style={[styles.secao, { color: tema.textoSecundario }]}>
            ÁUDIO PERSONALIZADO
          </Text>

          <View
            style={[
              styles.grupo,
              { backgroundColor: tema.superficie, borderColor: tema.borda },
            ]}
          >
            {personalizadoSelecionado ? (
              <View style={[styles.linha, { borderBottomWidth: 1, borderBottomColor: tema.borda }]}>
                <View style={styles.linhaEsquerda}>
                  <Ionicons name="checkmark-circle" size={20} color={tema.acentoTextoPlano} />
                  <View style={styles.textos}>
                    <Text style={[styles.nomeSom, { color: tema.texto }]} numberOfLines={1}>
                      {audioNomeAtual || 'Áudio do aparelho'}
                    </Text>
                    <Text style={[styles.descSom, { color: tema.textoSecundario }]}>
                      Selecionado localmente neste aparelho
                    </Text>
                  </View>
                </View>
                <Pressable
                  onPress={() => alternarPrevia(audioAtual)}
                  accessibilityRole="button"
                  accessibilityLabel={
                    tocandoId === audioAtual ? 'Parar prévia do áudio' : 'Ouvir prévia do áudio'
                  }
                  style={({ pressed }) => [styles.alvoPrevia, { opacity: pressed ? 0.7 : 1 }]}
                >
                  <View
                    style={[styles.botaoPrevia, { backgroundColor: tema.superficieSecundaria }]}
                  >
                    <Ionicons
                      name={tocandoId === audioAtual ? 'stop' : 'play'}
                      size={14}
                      color={tema.texto}
                    />
                  </View>
                </Pressable>
              </View>
            ) : null}

            <Pressable
              onPress={escolherDoAparelho}
              accessibilityRole="button"
              accessibilityLabel="Escolher áudio do aparelho"
              style={styles.linhaArquivo}
            >
              <Ionicons name="folder-open-outline" size={18} color={tema.acentoTextoPlano} />
              <Text style={[styles.textoArquivo, { color: tema.acentoTextoPlano }]}>
                Escolher áudio do aparelho...
              </Text>
            </Pressable>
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
        </ScrollView>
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
  tituloBarra: { fontSize: tipografia.tituloComponente, fontWeight: '600', flexShrink: 1 },
  espacoBarra: { width: ALVO },
  conteudo: { padding: 16, gap: 10 },
  secao: {
    fontSize: tipografia.rotuloSecao,
    fontWeight: '600',
    letterSpacing: 0.6,
    marginTop: 8,
    marginLeft: 4,
  },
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
    paddingVertical: 6,
    gap: 12,
  },
  linhaEsquerda: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  textos: { flex: 1 },
  nomeSom: { fontSize: tipografia.corpo, fontWeight: '500' },
  descSom: { fontSize: tipografia.micro, marginTop: 2 },
  alvoPrevia: {
    width: ALVO,
    height: ALVO,
    alignItems: 'center',
    justifyContent: 'center',
  },
  botaoPrevia: {
    width: 32,
    height: 32,
    borderRadius: raio.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linhaArquivo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  textoArquivo: { fontSize: tipografia.corpo, fontWeight: '500' },
  erro: { fontSize: tipografia.apoio, textAlign: 'center', marginTop: 8 },
});
