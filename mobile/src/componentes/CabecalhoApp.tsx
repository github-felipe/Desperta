import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { ALVO, FATOR_REFLOW, raio, tipografia, useTema } from '../tema';
import { ProximoAlarme, rotuloDiaRelativo } from '../utils/formatar';

/**
 * Estado de conta do cabeçalho.
 *
 * O slot à esquerda das ações é **o mesmo** nos dois modos — nunca fica vazio e
 * nunca muda de posição. Convidado: "Sincronizar" em `acentoTextoPlano`
 * (convite, não alerta). Logado: "Sair" em `textoSecundario` (ação neutra).
 * Hierarquia da tela: círculo laranja preenchido > texto laranja > texto cinza.
 */
export type ContaCabecalho = { modo: 'convidado' } | { modo: 'logado'; nome: string };

interface CabecalhoAppProps {
  conta: ContaCabecalho;
  proximo: ProximoAlarme | null;
  aoAdicionar: () => void;
  aoSincronizar: () => void;
  aoSair: () => void;
}

export function CabecalhoApp({
  conta,
  proximo,
  aoAdicionar,
  aoSincronizar,
  aoSair,
}: CabecalhoAppProps) {
  const tema = useTema();
  const { fontScale } = useWindowDimensions();
  const empilhado = fontScale > FATOR_REFLOW;

  const convidado = conta.modo === 'convidado';

  // "Convidado" entra no lugar exato onde entra o nome do usuário: é o badge
  // inteiro, de graça, porque o slot já existia e já era lido. A palavra só
  // aparece quando não há alarme agendado — com alarme marcado, a informação
  // útil vence.
  const subtitulo = proximo
    ? `Próximo: ${rotuloDiaRelativo(proximo.quando)} ${proximo.alarme.horario} · ${proximo.alarme.rotulo}`
    : `${convidado ? 'Convidado' : conta.nome} · Todos desligados`;

  return (
    <View style={styles.container}>
      <View style={[styles.esquerda, empilhado && styles.esquerdaEmpilhada]}>
        <Text
          accessibilityRole="header"
          style={[styles.titulo, { color: tema.texto }]}
        >
          Alarmes
        </Text>
        <Text
          style={[styles.subtitulo, { color: tema.textoSecundario }]}
          // Duas linhas SEMPRE, não só acima de 1,3× de fonte. Medido: em
          // 320 dp a coluna esquerda fica com ~120 dp (280 úteis − slot
          // "Sincronizar" de 96 − gap 4 − "+" 48 − gap 12) e "Convidado · Todos
          // desligados" a 13 pt mede 174 dp. Com 1 linha, o `ellipsizeMode`
          // comia justamente a palavra "Convidado", que é o badge do modo.
          // A linha de baixo é metadado: pode ocupar duas linhas em 320 dp sem
          // mexer na hierarquia, e o título continua em 1.
          numberOfLines={2}
        >
          {subtitulo}
        </Text>
      </View>

      <View style={styles.acoes}>
        <Pressable
          onPress={convidado ? aoSincronizar : aoSair}
          accessibilityRole="button"
          accessibilityLabel={convidado ? 'Sincronizar alarmes' : 'Sair da conta'}
          style={({ pressed }) => [styles.botaoConta, { opacity: pressed ? 0.6 : 1 }]}
        >
          <Text
            style={[
              styles.textoConta,
              { color: convidado ? tema.acentoTextoPlano : tema.textoSecundario },
            ]}
          >
            {convidado ? 'Sincronizar' : 'Sair'}
          </Text>
        </Pressable>

        <Pressable
          onPress={aoAdicionar}
          accessibilityRole="button"
          accessibilityLabel="Novo despertador"
          style={({ pressed }) => [styles.alvoMais, { opacity: pressed ? 0.75 : 1 }]}
        >
          <View style={[styles.botaoMais, { backgroundColor: tema.acento }]}>
            <Ionicons name="add" size={22} color={tema.acentoTexto} />
          </View>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  esquerda: {
    flex: 1,
  },
  esquerdaEmpilhada: {
    flexBasis: '100%',
  },
  titulo: {
    fontSize: tipografia.tituloTela,
    fontWeight: '600',
    letterSpacing: -0.5,
  },
  subtitulo: {
    fontSize: tipografia.apoio,
    marginTop: 2,
  },
  acoes: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  // O alvo é 48; o texto não muda de tamanho, só a área ao redor. Vale para
  // "Sincronizar" e "Sair" — é o mesmo slot nos dois modos.
  botaoConta: {
    minHeight: ALVO,
    minWidth: ALVO,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textoConta: {
    fontSize: tipografia.corpoMenor,
    fontWeight: '500',
  },
  // Alvo 48 com a pílula visual de 38 centralizada — desenho idêntico, só maior.
  alvoMais: {
    width: ALVO,
    height: ALVO,
    alignItems: 'center',
    justifyContent: 'center',
  },
  botaoMais: {
    width: 38,
    height: 38,
    borderRadius: raio.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
