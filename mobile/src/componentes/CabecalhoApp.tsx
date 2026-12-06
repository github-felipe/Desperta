import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { ALVO, FATOR_REFLOW, raio, TETO_DISPLAY, tipografia, useTema } from '../tema';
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

/**
 * Geometria da linha do cabeçalho, medida com métrica de fonte real
 * (600 em `tituloTela`, 500 em `corpoMenor`) numa tela de 320 dp.
 *
 * `LARGURA_FIXA` é o que NÃO escala com a fonte: padding 20×2 + gap 4 entre as
 * ações + pílula "+" 48 + gap 12 entre a coluna esquerda e as ações.
 * `AVANCO_POR_FONTE` é o que escala: "Alarmes" (110,5 dp) + "Sincronizar"
 * (76,2 dp) em 1,00×. Somados, dizem a largura mínima para o cabeçalho caber
 * lado a lado na fonte atual — é a conta que decide o empilhamento.
 */
const LARGURA_FIXA = 124;
const AVANCO_POR_FONTE = 187;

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
  const { fontScale, width } = useWindowDimensions();
  // Lado a lado, título e slot crescem JUNTOS com a fonte e a linha não tem
  // para onde ir. O limiar fixo em `FATOR_REFLOW` (1,3) não protege: com a
  // métrica real das duas palavras, a linha deixa de caber antes disso.
  //   largura 320 dp -> cabe até 1,05x   (folga +9,2 dp em 1,00)
  //   largura 360 dp -> cabe até 1,26x
  //   largura 393 dp -> cabe até 1,44x
  // Então o limiar é derivado da largura, não fixo: empilha quando o par
  // título+slot, na fonte atual, não cabe nos úteis. `FATOR_REFLOW` continua
  // valendo como piso (telas largas com fonte muito grande também empilham).
  const empilhado =
    fontScale > FATOR_REFLOW || width < LARGURA_FIXA + AVANCO_POR_FONTE * fontScale;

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
          // O empilhamento acima já decide a largura da coluna; o teto aqui é a
          // segunda metade da proteção: em 1,40×+ o cabeçalho está empilhado e
          // o título tem os 280 dp inteiros, e o teto impede que uma fonte de
          // 200% leve o display de 28 pt a 56 pt dentro de uma coluna de 280.
          // Sozinho ele NÃO resolveria o defeito medido: `maxFontSizeMultiplier`
          // só clampa ACIMA de 1,4, e a faixa que transborda é 1,05×–1,30×, onde
          // o multiplicador efetivo continua sendo o do sistema.
          maxFontSizeMultiplier={TETO_DISPLAY}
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
    // `flexWrap` é o que faz o empilhamento EXISTIR: a coluna esquerda vira
    // `flexBasis: '100%'` e, sem quebra de linha, ela só encolheria de volta em
    // vez de empurrar as ações para a linha de baixo — o título continuaria
    // transbordando com o layout "resolvido" no papel.
    flexWrap: 'wrap',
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
