import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { obterMetaDesafio, ROTULOS_DIFICULDADE } from '../desafios/catalogo';
import { gerarQuestao, Questao } from '../desafios/gerador';
import { useTema } from '../tema';
import { DesafioConfig, Dificuldade } from '../tipos';
import { Botao } from './Botao';

interface ConfigurarDesafioModalProps {
  desafio: DesafioConfig | null;
  aoSalvar: (atualizado: DesafioConfig) => void;
  aoRemover: (id: string) => void;
  aoFechar: () => void;
}

const DIFICULDADES: Dificuldade[] = ['facil', 'medio', 'dificil'];

/**
 * Botão de passo (alvo 48, pílula visual 32) — mesma regra do formulário de
 * alarme. Nos limites fica de fato desabilitado, não apenas sem efeito.
 */
function PassoDesafio({
  rotulo,
  sinal,
  desabilitado,
  aoTocar,
  tema,
}: {
  rotulo: string;
  sinal: string;
  desabilitado: boolean;
  aoTocar: () => void;
  tema: ReturnType<typeof useTema>;
}) {
  return (
    <Pressable
      onPress={aoTocar}
      disabled={desabilitado}
      accessibilityRole="button"
      accessibilityLabel={rotulo}
      accessibilityState={{ disabled: desabilitado }}
      style={({ pressed }) => [
        styles.stepAlvo,
        { opacity: pressed && !desabilitado ? 0.7 : 1 },
      ]}
    >
      <View style={[styles.stepBtn, { backgroundColor: tema.superficieSecundaria }]}>
        <Text
          style={[
            styles.stepTxt,
            { color: desabilitado ? tema.textoSecundario : tema.texto },
          ]}
        >
          {sinal}
        </Text>
      </View>
    </Pressable>
  );
}

export function ConfigurarDesafioModal({
  desafio,
  aoSalvar,
  aoRemover,
  aoFechar,
}: ConfigurarDesafioModalProps) {
  const tema = useTema();
  const [rascunho, setRascunho] = useState<DesafioConfig | null>(desafio);
  const [exemplo, setExemplo] = useState<Questao | null>(null);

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
  }, [desafio]);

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
      <SafeAreaView style={[styles.tela, { backgroundColor: tema.fundo }]}>
        <View style={[styles.barra, { borderBottomColor: tema.borda }]}>
          <Pressable
            onPress={aoFechar}
            accessibilityRole="button"
            accessibilityLabel="Cancelar e fechar"
            style={styles.acaoBarraAlvo}
          >
            <Text style={[styles.acaoBarra, { color: tema.textoSecundario }]}>Cancelar</Text>
          </Pressable>
          <Text accessibilityRole="header" style={[styles.tituloBarra, { color: tema.texto }]}>
            {meta.nome}
          </Text>
          <Pressable
            onPress={() => aoSalvar(rascunho)}
            accessibilityRole="button"
            accessibilityLabel="Concluir e salvar o desafio"
            style={styles.acaoBarraAlvo}
          >
            <Text style={[styles.acaoSalvar, { color: tema.acentoTextoPlano }]}>Concluir</Text>
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={styles.conteudo}>
          {/* Cartão de prévia real */}
          {exemplo ? (
            <View
              style={[
                styles.previa,
                { backgroundColor: tema.superficie, borderColor: tema.borda },
              ]}
            >
              <View style={styles.previaTopo}>
                <Text style={[styles.previaTag, { color: tema.textoSecundario }]}>
                  EXEMPLO GERADO
                </Text>
                <Pressable
                  onPress={() => setExemplo(gerarQuestao(rascunho))}
                  hitSlop={8}
                >
                  <Ionicons name="refresh" size={16} color={tema.textoSecundario} />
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

          {/* Configurações comuns + específicas */}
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
                accessibilityLabel="Quantidade de questões"
                accessibilityValue={{ min: 1, max: 10, now: rascunho.quantidade }}
              >
                <PassoDesafio
                  rotulo="Diminuir quantidade de questões"
                  sinal="−"
                  desabilitado={rascunho.quantidade <= 1}
                  aoTocar={() => alterarQuantidade(-1)}
                  tema={tema}
                />
                <Text style={[styles.stepValor, { color: tema.texto }]}>
                  {rascunho.quantidade}
                </Text>
                <PassoDesafio
                  rotulo="Aumentar quantidade de questões"
                  sinal="+"
                  desabilitado={rascunho.quantidade >= 10}
                  aoTocar={() => alterarQuantidade(1)}
                  tema={tema}
                />
              </View>
            </View>

            {/* Dificuldade */}
            <View style={[styles.blocoSegmentado, { borderTopColor: tema.borda }]}>
              <Text style={[styles.rotuloLinha, { color: tema.texto }]}>Dificuldade</Text>
              <View
                accessibilityRole="tablist"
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
                      accessibilityRole="tab"
                      accessibilityLabel={ROTULOS_DIFICULDADE[dif]}
                      accessibilityState={{ selected: ativo }}
                      // Ativo = superficie + bordaControle (3,14:1), não laranja:
                      // é escolha dentro de um campo, não a ação da tela. O
                      // laranja aqui dava ao seletor mais peso que o "Concluir".
                      style={[
                        styles.segmento,
                        ativo && {
                          backgroundColor: tema.superficie,
                          borderColor: tema.bordaControle,
                          borderWidth: 1,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.textoSegmento,
                          { color: ativo ? tema.texto : tema.textoSecundario },
                        ]}
                      >
                        {ROTULOS_DIFICULDADE[dif]}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* Opção específica por tipo de desafio */}
            {rascunho.tipo === 'aritmetica' ? (
              <View style={[styles.linha, { borderTopWidth: 1, borderTopColor: tema.borda }]}>
                <Text style={[styles.rotuloLinha, { color: tema.texto }]}>
                  Incluir subtração (−)
                </Text>
                <Switch
                  value={rascunho.opcoes?.incluir_subtracao ?? true}
                  onValueChange={(v) => alterarOpcao('incluir_subtracao', v)}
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
                        accessibilityRole="tab"
                        accessibilityLabel={opt.label}
                        accessibilityState={{ selected: ativo }}
                        style={[
                          styles.segmento,
                          ativo && {
                            backgroundColor: tema.superficie,
                            borderColor: tema.bordaControle,
                            borderWidth: 1,
                          },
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
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  acaoBarra: { fontSize: 15 },
  acaoBarraAlvo: {
    minHeight: 48,
    minWidth: 48,
    justifyContent: 'center',
  },
  tituloBarra: { fontSize: 16, fontWeight: '600' },
  acaoSalvar: { fontSize: 15, fontWeight: '600' },
  conteudo: { padding: 16, gap: 16 },
  previa: {
    borderRadius: 12,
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
  previaTag: { fontSize: 11, fontWeight: '600', letterSpacing: 0.6 },
  previaEquacao: {
    fontSize: 22,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
    marginVertical: 4,
  },
  previaDetalhe: { fontSize: 12, marginTop: 4 },
  grupo: {
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
  },
  linha: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  rotuloLinha: { fontSize: 15 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepAlvo: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepTxt: { fontSize: 18, fontWeight: '500' },
  stepValor: {
    width: 28,
    textAlign: 'center',
    fontSize: 15,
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
    borderRadius: 10,
    gap: 4,
  },
  segmento: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
  },
  textoSegmento: { fontSize: 13, fontWeight: '600' },
});
