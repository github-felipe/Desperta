import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  type AccessibilityActionEvent,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { obterMetaDesafio, ROTULOS_DIFICULDADE } from '../desafios/catalogo';
import { gerarQuestao, Questao } from '../desafios/gerador';
import { ALVO, raio, tipografia, useTema } from '../tema';
import { DesafioConfig, Dificuldade } from '../tipos';
import { Botao } from './Botao';

interface ConfigurarDesafioModalProps {
  desafio: DesafioConfig | null;
  aoSalvar: (atualizado: DesafioConfig) => void;
  aoRemover: (id: string) => void;
  aoFechar: () => void;
}

const DIFICULDADES: Dificuldade[] = ['facil', 'medio', 'dificil'];

export function ConfigurarDesafioModal({
  desafio,
  aoSalvar,
  aoRemover,
  aoFechar,
}: ConfigurarDesafioModalProps) {
  const tema = useTema();
  const [rascunho, setRascunho] = useState<DesafioConfig | null>(desafio);
  const [exemplo, setExemplo] = useState<Questao | null>(null);

  // Sincroniza o rascunho quando o modal abre para OUTRO desafio. A condição
  // por id evita regenerar o exemplo a cada re-render do pai.
  useEffect(() => {
    if (desafio) {
      const copia: DesafioConfig = {
        ...desafio,
        opcoes: desafio.opcoes ? { ...desafio.opcoes } : undefined,
      };
      setRascunho(copia);
      setExemplo(gerarQuestao(copia));
    } else {
      setRascunho(null);
      setExemplo(null);
    }
  }, [desafio?.id]);

  if (!rascunho) {
    return null;
  }

  const meta = obterMetaDesafio(rascunho.tipo);

  function atualizar(proximo: DesafioConfig) {
    setRascunho(proximo);
    setExemplo(gerarQuestao(proximo));
  }

  function alterarQuantidade(delta: number) {
    if (!rascunho) return;
    const novaQtd = Math.min(10, Math.max(1, rascunho.quantidade + delta));
    atualizar({ ...rascunho, quantidade: novaQtd });
  }

  /**
   * O stepper é UMA parada de leitor de tela, não duas (`−` e `+` como botões
   * separados). `accessible` no container colapsa os filhos num só elemento
   * `adjustable`; as ações `increment`/`decrement` chamam a mesma função do
   * toque e respeitam o limite — em 1 o decremento não dispara, em 10 o
   * incremento não dispara, igual ao `disabled` dos botões.
   */
  function acoesDoPasso(rotulo: string, valorAtual: number, min: number, max: number) {
    return {
      accessible: true,
      accessibilityRole: 'adjustable' as const,
      accessibilityLabel: rotulo,
      accessibilityActions: [{ name: 'increment' }, { name: 'decrement' }],
      onAccessibilityAction: (evento: AccessibilityActionEvent) => {
        if (evento.nativeEvent.actionName === 'increment') {
          if (valorAtual < max) alterarQuantidade(1);
          return;
        }
        if (evento.nativeEvent.actionName === 'decrement') {
          if (valorAtual > min) alterarQuantidade(-1);
        }
      },
    };
  }

  function alterarDificuldade(dificuldade: Dificuldade) {
    if (!rascunho) return;
    atualizar({ ...rascunho, dificuldade });
  }

  function alterarOpcao(chave: string, valor: boolean | string) {
    if (!rascunho) return;
    atualizar({
      ...rascunho,
      opcoes: { ...(rascunho.opcoes ?? {}), [chave]: valor },
    });
  }

  return (
    <Modal
      visible={Boolean(desafio)}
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
            accessibilityLabel="Cancelar"
            style={({ pressed }) => [styles.acaoAlvo, { opacity: pressed ? 0.6 : 1 }]}
          >
            <Text style={[styles.acaoBarra, { color: tema.textoSecundario }]}>Cancelar</Text>
          </Pressable>
          <Text
            accessibilityRole="header"
            style={[styles.tituloBarra, { color: tema.texto }]}
            numberOfLines={1}
          >
            {meta.nome}
          </Text>
          <Pressable
            onPress={() => aoSalvar(rascunho)}
            accessibilityRole="button"
            accessibilityLabel="Concluir configuração do desafio"
            style={({ pressed }) => [styles.acaoAlvo, { opacity: pressed ? 0.6 : 1 }]}
          >
            <Text style={[styles.acaoSalvar, { color: tema.acentoTextoPlano }]}>Concluir</Text>
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={styles.conteudo}>
          {exemplo ? (
            <View
              style={[
                styles.previa,
                { backgroundColor: tema.superficie, borderColor: tema.bordaControle },
              ]}
            >
              <View style={styles.previaTopo}>
                <Text style={[styles.previaTag, { color: tema.textoSecundario }]}>
                  EXEMPLO GERADO
                </Text>
                <Pressable
                  onPress={() => setExemplo(gerarQuestao(rascunho))}
                  accessibilityRole="button"
                  accessibilityLabel="Gerar outro exemplo"
                  style={({ pressed }) => [styles.alvoIcone, { opacity: pressed ? 0.6 : 1 }]}
                >
                  <Ionicons name="refresh" size={16} color={tema.iconeDiscreto} />
                </Pressable>
              </View>
              <Text style={[styles.previaEquacao, { color: tema.texto }]}>
                {exemplo.enunciado}
              </Text>
              <Text style={[styles.previaDetalhe, { color: tema.textoSecundario }]}>
                {exemplo.subtitulo} · Resposta: {exemplo.resposta}
              </Text>
            </View>
          ) : null}

          <View
            style={[
              styles.grupo,
              { backgroundColor: tema.superficie, borderColor: tema.borda },
            ]}
          >
            {/* Quantidade */}
            <View style={styles.linha}>
              <Text style={[styles.rotuloLinha, { color: tema.texto }]}>Quantidade</Text>
              <View
                style={styles.stepper}
                accessibilityValue={{
                  min: 1,
                  max: 10,
                  now: rascunho.quantidade,
                  text: `${rascunho.quantidade} questões`,
                }}
                {...acoesDoPasso('Quantidade de questões', rascunho.quantidade, 1, 10)}
              >
                <Pressable
                  onPress={() => alterarQuantidade(-1)}
                  disabled={rascunho.quantidade <= 1}
                  accessibilityRole="button"
                  accessibilityLabel="Diminuir quantidade"
                  accessibilityState={{ disabled: rascunho.quantidade <= 1 }}
                  style={styles.passoAlvo}
                >
                  <View style={[styles.stepBtn, { backgroundColor: tema.superficieSecundaria }]}>
                    <Text
                      style={[
                        styles.stepTxt,
                        {
                          color:
                            rascunho.quantidade <= 1 ? tema.textoSecundario : tema.texto,
                        },
                      ]}
                    >
                      −
                    </Text>
                  </View>
                </Pressable>
                <Text style={[styles.stepValor, { color: tema.texto }]}>
                  {rascunho.quantidade}
                </Text>
                <Pressable
                  onPress={() => alterarQuantidade(1)}
                  disabled={rascunho.quantidade >= 10}
                  accessibilityRole="button"
                  accessibilityLabel="Aumentar quantidade"
                  accessibilityState={{ disabled: rascunho.quantidade >= 10 }}
                  style={styles.passoAlvo}
                >
                  <View style={[styles.stepBtn, { backgroundColor: tema.superficieSecundaria }]}>
                    <Text
                      style={[
                        styles.stepTxt,
                        {
                          color:
                            rascunho.quantidade >= 10 ? tema.textoSecundario : tema.texto,
                        },
                      ]}
                    >
                      +
                    </Text>
                  </View>
                </Pressable>
              </View>
            </View>

            {/* Dificuldade — segmentado com acento (ação de destaque da tela) */}
            <View style={[styles.blocoSegmentado, { borderTopColor: tema.borda }]}>
              <Text style={[styles.rotuloLinha, { color: tema.texto }]}>Dificuldade</Text>
              <View
                accessibilityRole="radiogroup"
                style={[
                  styles.trilhoSegmento,
                  { backgroundColor: tema.superficieSecundaria },
                ]}
              >
                {DIFICULDADES.map((dif) => {
                  const ativo = rascunho.dificuldade === dif;
                  return (
                    <Pressable
                      key={dif}
                      onPress={() => alterarDificuldade(dif)}
                      accessibilityRole="radio"
                      accessibilityLabel={ROTULOS_DIFICULDADE[dif]}
                      accessibilityState={{ selected: ativo }}
                      style={({ pressed }) => [
                        styles.segmento,
                        ativo && { backgroundColor: tema.acento },
                        { opacity: pressed ? 0.8 : 1 },
                      ]}
                    >
                      <Text
                        style={[
                          styles.textoSegmento,
                          { color: ativo ? tema.acentoTexto : tema.textoSecundario },
                        ]}
                      >
                        {ROTULOS_DIFICULDADE[dif]}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* Opção por tipo */}
            {rascunho.tipo === 'aritmetica' ? (
              <View style={[styles.linha, { borderTopWidth: 1, borderTopColor: tema.borda }]}>
                <Text style={[styles.rotuloLinha, { color: tema.texto }]}>
                  Incluir subtração (−)
                </Text>
                <Switch
                  value={rascunho.opcoes?.incluir_subtracao ?? true}
                  onValueChange={(v) => alterarOpcao('incluir_subtracao', v)}
                  accessibilityLabel="Incluir subtração"
                  trackColor={{ false: tema.switchDesligado, true: tema.acento }}
                  thumbColor="#FFFFFF"
                />
              </View>
            ) : null}

            {rascunho.tipo === 'equacao_1_grau' ? (
              <View style={[styles.linha, { borderTopWidth: 1, borderTopColor: tema.borda }]}>
                <Text style={[styles.rotuloLinha, { color: tema.texto }]}>
                  Permitir resultados negativos
                </Text>
                <Switch
                  value={rascunho.opcoes?.permitir_negativos ?? false}
                  onValueChange={(v) => alterarOpcao('permitir_negativos', v)}
                  accessibilityLabel="Permitir resultados negativos"
                  trackColor={{ false: tema.switchDesligado, true: tema.acento }}
                  thumbColor="#FFFFFF"
                />
              </View>
            ) : null}

            {rascunho.tipo === 'equacao_2_grau' ? (
              <View style={[styles.blocoSegmentado, { borderTopColor: tema.borda }]}>
                <Text style={[styles.rotuloLinha, { color: tema.texto }]}>
                  O que pedir na resposta
                </Text>
                <View
                  accessibilityRole="radiogroup"
                  style={[
                    styles.trilhoSegmento,
                    { backgroundColor: tema.superficieSecundaria },
                  ]}
                >
                  {[
                    { valor: 'maior_raiz', label: 'Maior raiz' },
                    { valor: 'soma_raizes', label: 'Soma das raízes' },
                  ].map((opt) => {
                    const objetivoAtual = rascunho.opcoes?.objetivo ?? 'maior_raiz';
                    const ativo = objetivoAtual === opt.valor;
                    return (
                      <Pressable
                        key={opt.valor}
                        onPress={() => alterarOpcao('objetivo', opt.valor)}
                        accessibilityRole="radio"
                        accessibilityLabel={opt.label}
                        accessibilityState={{ selected: ativo }}
                        style={({ pressed }) => [
                          styles.segmento,
                          // Ativo por superfície + borda de controle: 1,08:1 de
                          // superfície sozinho era praticamente invisível.
                          ativo && {
                            backgroundColor: tema.superficie,
                            borderWidth: 1,
                            borderColor: tema.bordaControle,
                          },
                          { opacity: pressed ? 0.8 : 1 },
                        ]}
                      >
                        <Text
                          style={[
                            styles.textoSegmento,
                            { color: ativo ? tema.texto : tema.textoSecundario },
                          ]}
                        >
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}
          </View>

          <Botao
            rotulo="Remover este desafio"
            variante="perigo"
            aoTocar={() => aoRemover(rascunho.id)}
          />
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
    paddingVertical: 6,
    borderBottomWidth: 1,
    gap: 8,
  },
  acaoAlvo: {
    minHeight: ALVO,
    minWidth: ALVO,
    alignItems: 'center',
    justifyContent: 'center',
  },
  acaoBarra: { fontSize: tipografia.corpo },
  tituloBarra: { fontSize: tipografia.tituloComponente, fontWeight: '600', flexShrink: 1 },
  acaoSalvar: { fontSize: tipografia.corpo, fontWeight: '600' },
  conteudo: { padding: 16, gap: 16 },
  previa: {
    borderRadius: raio.md,
    borderWidth: 1,
    padding: 16,
    alignItems: 'center',
  },
  previaTopo: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  alvoIcone: {
    width: ALVO,
    height: ALVO,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previaTag: { fontSize: tipografia.rotuloSecao, fontWeight: '600', letterSpacing: 0.6 },
  previaEquacao: {
    fontSize: tipografia.subtituloSecao,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
    marginVertical: 4,
    textAlign: 'center',
  },
  previaDetalhe: { fontSize: tipografia.micro, marginTop: 4, textAlign: 'center' },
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
    paddingVertical: 4,
    gap: 8,
  },
  rotuloLinha: { fontSize: tipografia.corpo, flexShrink: 1 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  passoAlvo: {
    width: ALVO,
    height: ALVO,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtn: {
    width: 32,
    height: 32,
    borderRadius: raio.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepTxt: { fontSize: tipografia.corpoForte, fontWeight: '500' },
  stepValor: {
    minWidth: 28,
    textAlign: 'center',
    fontSize: tipografia.corpo,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  blocoSegmentado: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderTopWidth: 1,
    gap: 10,
  },
  trilhoSegmento: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: raio.sm,
    gap: 4,
  },
  segmento: {
    flex: 1,
    minHeight: ALVO,
    paddingVertical: 8,
    borderRadius: raio.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textoSegmento: { fontSize: tipografia.apoio, fontWeight: '600' },
});
