import { Ionicons } from '@expo/vector-icons';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CATALOGO_DESAFIOS, ItemCatalogo } from '../desafios/catalogo';
import { ALVO, raio, tipografia, useTema } from '../tema';
import { DesafioConfig } from '../tipos';

interface AdicionarDesafioModalProps {
  visivel: boolean;
  aoSelecionar: (novoDesafio: DesafioConfig) => void;
  aoFechar: () => void;
}

export function AdicionarDesafioModal({
  visivel,
  aoSelecionar,
  aoFechar,
}: AdicionarDesafioModalProps) {
  const tema = useTema();

  function escolherItem(item: ItemCatalogo) {
    if (!item.disponivel || !item.padrao) {
      return;
    }
    const novo: DesafioConfig = {
      ...item.padrao,
      opcoes: item.padrao.opcoes ? { ...item.padrao.opcoes } : undefined,
      id: `ch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    };
    aoSelecionar(novo);
  }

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
            Adicionar desafio
          </Text>
          <View style={styles.espacoBarra} />
        </View>

        <ScrollView contentContainerStyle={styles.conteudo}>
          {CATALOGO_DESAFIOS.map((grupo) => (
            <View key={grupo.titulo} style={styles.blocoGrupo}>
              <Text style={[styles.secao, { color: tema.textoSecundario }]}>
                {grupo.titulo.toUpperCase()}
              </Text>

              <View
                style={[
                  styles.grupo,
                  { backgroundColor: tema.superficie, borderColor: tema.borda },
                ]}
              >
                {grupo.itens.map((item, idx) => (
                  <Pressable
                    key={item.tipo}
                    disabled={!item.disponivel}
                    onPress={() => escolherItem(item)}
                    accessibilityRole="button"
                    accessibilityLabel={`${item.nome}. ${item.resumo}`}
                    accessibilityState={{ disabled: !item.disponivel }}
                    style={({ pressed }) => [
                      styles.linha,
                      idx > 0 && { borderTopWidth: 1, borderTopColor: tema.borda },
                      // Indisponível não muda opacidade: o selo "Em breve" já diz,
                      // e opacidade derruba o contraste do nome junto.
                      { opacity: pressed ? 0.7 : 1 },
                    ]}
                  >
                    <View style={styles.textos}>
                      <Text style={[styles.nome, { color: tema.texto }]}>{item.nome}</Text>
                      <Text style={[styles.resumo, { color: tema.textoSecundario }]}>
                        {item.resumo}
                      </Text>
                    </View>

                    {item.disponivel ? (
                      <Ionicons
                        name="add-circle-outline"
                        size={22}
                        color={tema.acentoTextoPlano}
                      />
                    ) : (
                      <View
                        style={[
                          styles.badgeEmBreve,
                          { backgroundColor: tema.superficieSecundaria },
                        ]}
                      >
                        <Text style={[styles.textoEmBreve, { color: tema.textoSecundario }]}>
                          Em breve
                        </Text>
                      </View>
                    )}
                  </Pressable>
                ))}
              </View>
            </View>
          ))}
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
  conteudo: { padding: 16, gap: 18 },
  blocoGrupo: { gap: 6 },
  secao: {
    fontSize: tipografia.rotuloSecao,
    fontWeight: '600',
    letterSpacing: 0.6,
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
    paddingVertical: 13,
    gap: 12,
  },
  textos: { flex: 1 },
  nome: { fontSize: tipografia.corpo, fontWeight: '500' },
  resumo: { fontSize: tipografia.micro, marginTop: 2 },
  badgeEmBreve: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    // Era 6 — degrau inexistente na escala (8/12/16/999). Vira o vizinho
    // `raio.sm` (8): o chip tem ~19 dp de altura, então 8 já arredonda quase
    // como pílula, que é o desenho de chip de status; 12 (raio.md) estouraria a
    // altura e viraria pílula de verdade.
    borderRadius: raio.sm,
  },
  textoEmBreve: { fontSize: tipografia.rotuloSecao, fontWeight: '500' },
});
