import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  findNodeHandle,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  type TextInputInstance,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { entrar, registrar } from '../api/auth';
import { contarPendentesPara } from '../servicos/alarmesLocal';
import { mensagemDe } from '../servicos/http';
import { Sessao } from '../tipos';
import { ALVO, raio, tipografia, useTema } from '../tema';
import { Botao } from './Botao';
import { Campo } from './Campo';

/**
 * Sheet de sincronização — a única porta para "ter conta".
 *
 * Fala a gramática do `SeletorAudioModal`: `pageSheet`, barra
 * "Fechar / título / espaço 48", `ScrollView` com `padding 16 / gap 10`, grupo
 * de linhas com separador `borderTopWidth: 1` a partir da segunda.
 *
 * Duas decisões que não são cosméticas:
 *
 * 1. Abre em **cadastro**, não em login. O convidado é, por definição, alguém
 *    sem conta; abrir em "Entrar" faz a primeira pergunta ser uma que ele
 *    provavelmente não sabe responder.
 * 2. O botão **carrega a contagem** de alarmes locais ("Criar conta e enviar 3
 *    alarmes"). O consentimento do upload está no rótulo, antes do envio
 *    acontecer — não há checkbox nem letra miúda.
 */
interface SheetSincronizacaoProps {
  visivel: boolean;
  /**
   * Id da conta em que o usuário já está (null = convidado).
   *
   * Decide o que o rótulo conta: só o que **falta** naquela conta. No relogin
   * a cópia adotada no logout está carimbada com o mesmo id e não entra na
   * conta — antes ela entrava, o botão dizia "entrar e enviar 2 alarmes" para
   * dois alarmes que já estavam na nuvem, e o envio criava dois duplicados.
   */
  contaAtual: string | null;
  /** Quantos alarmes locais serão enviados ao entrar; 0 esconde a contagem. */
  aoFechar: () => void;
  /**
   * Recebe a sessão nova, quantos alarmes devem subir e um repórter de
   * progresso. O `aoProgredir` existe para o upload NÃO ser silencioso: a spec
   * exige "{feitos} de {total}" enquanto os dados saem do aparelho.
   */
  aoEntrar: (
    sessao: Sessao,
    enviarQuantos: number,
    aoProgredir: (feitos: number, total: number) => void,
  ) => Promise<void>;
}

const BENEFICIOS: { icone: keyof typeof Ionicons.glyphMap; texto: string }[] = [
  { icone: 'cloud-upload-outline', texto: 'Seus alarmes ficam salvos na nuvem.' },
  { icone: 'phone-portrait-outline', texto: 'Você recupera tudo em outro aparelho.' },
  { icone: 'alarm-outline', texto: 'Com ou sem conta, o despertador toca igual.' },
];

export function SheetSincronizacao({
  visivel,
  contaAtual,
  aoFechar,
  aoEntrar,
}: SheetSincronizacaoProps) {
  const tema = useTema();
  const [modoCadastro, setModoCadastro] = useState(true);
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [quantosLocais, setQuantosLocais] = useState(0);
  /** `null` = não está enviando. `{feitos,total}` = envio em curso. */
  const [progresso, setProgresso] = useState<{ feitos: number; total: number } | null>(null);
  const nomeRef = useRef<TextInputInstance>(null);
  const emailRef = useRef<TextInputInstance>(null);
  const senhaRef = useRef<TextInputInstance>(null);
  // `ComponentRef` é o tipo público da instância de host no RN 0.88; `View`
  // sozinho seria o tipo do componente, não da instância que o `findNodeHandle`
  // consome.
  const tituloRef = useRef<ComponentRef<typeof View>>(null);

  // Dois efeitos, não um: o de reset e o de contagem têm RELÓGIOS diferentes.
  //
  // Reset (depende só de `visivel`): a sessão de envio é zerada ao ABRIR o
  // sheet — volta ao cadastro, limpa erro e progresso da abertura anterior.
  // Ao FECHAR, só o `carregando` cai (senão a próxima abertura nascia com
  // spinner); `progresso` NÃO é zerado no fechamento de propósito: zerar ali
  // repintava o formulário dentro do `Modal` já invisível e fazia uma sonda que
  // lê a árvore sem olhar `visible` ver "formulário durante o upload" no
  // instante seguinte ao sucesso.
  //
  // Contagem (depende de `visivel` e `contaAtual`): o número muda quando a
  // conta muda — no relogin o que está carimbado com a conta de destino já
  // está na nuvem. Ela NÃO pode mexer em `modoCadastro`/`progresso`: fazer isso
  // no mesmo efeito significava que, ao entrar com alarmes locais, `contaAtual`
  // virava `u1` no meio do upload, o efeito re-executava e o formulário
  // reaparecia (quem estava em "Entrar" via o título virar "Criar conta") até o
  // primeiro `aoProgredir` chegar — a spec §3.7 exige o progresso desde o toque.
  useEffect(() => {
    if (!visivel) {
      setCarregando(false);
      return;
    }
    setModoCadastro(true);
    setErro('');
    setProgresso(null);
  }, [visivel]);

  // Só conta quando o sheet abre ou a conta muda: a contagem é do que existe
  // AGORA e não pode mudar no meio da digitação.
  useEffect(() => {
    if (!visivel) return;
    let ativo = true;
    // Convidado criando a conta NOVA: o rótulo conta o que essa conta vai
    // receber de FATO — o que ainda não está em NENHUMA conta. Logado: só o
    // que falta naquela conta. `contarPendentesPara(null)` já cobre os dois
    // casos e é a MESMA função que o harness mede.
    const contagem = contarPendentesPara(contaAtual);
    contagem.then((n) => {
      if (ativo) setQuantosLocais(n);
    });
    return () => {
      ativo = false;
    };
  }, [visivel, contaAtual]);

  // Foco programático no título ao abrir: sem isso o VoiceOver abre o sheet
  // lendo o primeiro controle, e o usuário não sabe em que contexto está.
  useEffect(() => {
    if (!visivel) return;
    const alvo = findNodeHandle(tituloRef.current);
    if (alvo) {
      const t = setTimeout(() => AccessibilityInfo.setAccessibilityFocus(alvo), 350);
      return () => clearTimeout(t);
    }
  }, [visivel]);

  async function enviar() {
    if (modoCadastro && nome.trim().length < 2) {
      await anunciar('Digite seu nome para continuar.');
      setErro('Digite seu nome para continuar.');
      nomeRef.current?.focus();
      return;
    }
    if (!email.trim()) {
      await anunciar('Digite seu e-mail para continuar.');
      setErro('Digite seu e-mail para continuar.');
      emailRef.current?.focus();
      return;
    }
    if (!senha) {
      await anunciar('Digite sua senha para continuar.');
      setErro('Digite sua senha para continuar.');
      senhaRef.current?.focus();
      return;
    }

    setCarregando(true);
    setErro('');
    try {
      const sessao = modoCadastro
        ? await registrar(nome.trim(), email.trim(), senha)
        : await entrar(email.trim(), senha);
      // O formulário sai de cena no TOQUE e dá lugar ao progresso — sem esperar
      // o primeiro POST. Quando o rótulo contou 0 mas o envio ainda tem o que
      // mandar (alarmes carimbados com outra conta), o total verdadeiro chega
      // no primeiro `aoProgredir` e substitui este 0.
      setProgresso({ feitos: 0, total: quantosLocais });
      await aoEntrar(sessao, quantosLocais, (feitos, total) => {
        setProgresso({ feitos, total });
      });
    } catch (e) {
      setProgresso(null);
      const mensagem = mensagemDe(e);
      setErro(mensagem);
      await anunciar(mensagem);
    } finally {
      setCarregando(false);
    }
  }

  const n = quantosLocais;
  const sufixo = n >= 1 ? ` e enviar ${n} ${n === 1 ? 'alarme' : 'alarmes'}` : '';
  const rotuloPrimario = modoCadastro ? `Criar conta${sufixo}` : `Entrar${sufixo}`;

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
          <View ref={tituloRef} style={styles.tituloWrap}>
            <Text
              accessible
              accessibilityRole="header"
              // O foco programático sai do `findNodeHandle` neste container:
              // sem ele o VoiceOver abre o sheet lendo o primeiro campo e o
              // usuário não sabe em que contexto está.
              style={[styles.tituloBarra, { color: tema.texto }]}
              numberOfLines={1}
            >
              Sincronizar
            </Text>
          </View>
          <View style={styles.espacoBarra} />
        </View>

        <KeyboardAvoidingView
          style={styles.corpo}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView
            contentContainerStyle={styles.conteudo}
            keyboardShouldPersistTaps="handled"
          >
            <Text style={[styles.secao, { color: tema.textoSecundario }]}>
              POR QUE SINCRONIZAR
            </Text>

            <View
              style={[
                styles.grupo,
                { backgroundColor: tema.superficie, borderColor: tema.borda },
              ]}
            >
              {BENEFICIOS.map((b, idx) => (
                <View
                  key={b.icone}
                  accessible
                  accessibilityLabel={b.texto}
                  style={[
                    styles.linhaBeneficio,
                    idx > 0 && { borderTopWidth: 1, borderTopColor: tema.borda },
                  ]}
                >
                  <Ionicons name={b.icone} size={18} color={tema.iconeDiscreto} />
                  <Text style={[styles.textoBeneficio, { color: tema.texto }]}>{b.texto}</Text>
                </View>
              ))}
            </View>

            {(progresso && progresso.total > 0) ? (
              // Envio em curso: o formulário sai de cena, o card de benefício
              // fica (sem salto de layout). "Fechar" continua ativo — fechar
              // não cancela o envio, o resultado vai para a faixa da lista.
              <View style={styles.progresso}>
                <ActivityIndicator color={tema.acento} />
                <Text
                  accessibilityLiveRegion="polite"
                  style={[styles.textoProgresso, { color: tema.textoSecundario }]}
                >
                  {`Enviando ${progresso.feitos} de ${progresso.total}…`}
                </Text>
              </View>
            ) : (
              <>
                <Text
                  accessibilityRole="header"
                  style={[styles.tituloFormulario, { color: tema.texto }]}
                >
                  {modoCadastro ? 'Criar conta' : 'Entrar'}
                </Text>

                <View style={styles.campos}>
                  {modoCadastro ? (
                    <Campo
                      ref={nomeRef}
                      rotulo="Nome"
                      value={nome}
                      onChangeText={setNome}
                      placeholder="Seu nome"
                      autoComplete="name"
                      textContentType="name"
                      returnKeyType="next"
                      onSubmitEditing={() => emailRef.current?.focus()}
                    />
                  ) : null}

                  <Campo
                    ref={emailRef}
                    rotulo="E-mail"
                    value={email}
                    onChangeText={setEmail}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="email-address"
                    autoComplete="email"
                    textContentType="emailAddress"
                    returnKeyType="next"
                    onSubmitEditing={() => senhaRef.current?.focus()}
                    placeholder="voce@exemplo.com"
                  />

                  <Campo
                    ref={senhaRef}
                    rotulo="Senha"
                    value={senha}
                    onChangeText={setSenha}
                    secureTextEntry
                    autoComplete={modoCadastro ? 'new-password' : 'current-password'}
                    textContentType={modoCadastro ? 'newPassword' : 'password'}
                    returnKeyType="go"
                    onSubmitEditing={enviar}
                    placeholder="Mínimo 6 caracteres"
                  />
                </View>

                {erro ? (
                  <Text
                    accessibilityRole="alert"
                    accessibilityLiveRegion="polite"
                    style={[styles.erro, { color: tema.perigoTexto }]}
                  >
                    {erro}
                  </Text>
                ) : null}

                <View style={styles.espacoBotao}>
                  <Botao rotulo={rotuloPrimario} aoTocar={enviar} carregando={carregando} />
                </View>

                <Pressable
                  onPress={() => {
                    setModoCadastro(!modoCadastro);
                    setErro('');
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={
                    modoCadastro ? 'Já tem uma conta? Entrar' : 'Não tem conta? Criar uma agora'
                  }
                  style={({ pressed }) => [styles.alternar, { opacity: pressed ? 0.6 : 1 }]}
                >
                  <Text style={[styles.alternarTexto, { color: tema.textoSecundario }]}>
                    {modoCadastro ? 'Já tem uma conta? Entrar' : 'Não tem conta? Criar uma agora'}
                  </Text>
                </Pressable>
              </>
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

/** `liveRegion` só vale no Android; no iOS o anúncio é explícito. */
async function anunciar(mensagem: string): Promise<void> {
  if (Platform.OS === 'ios') {
    AccessibilityInfo.announceForAccessibility(mensagem);
  }
}

const styles = StyleSheet.create({
  tela: { flex: 1 },
  corpo: { flex: 1 },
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
  tituloWrap: { flexShrink: 1 },
  tituloBarra: { fontSize: tipografia.tituloComponente, fontWeight: '600' },
  espacoBarra: { width: ALVO },
  conteudo: { padding: 16, paddingBottom: 40, gap: 10 },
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
  linhaBeneficio: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  textoBeneficio: {
    fontSize: tipografia.apoio,
    lineHeight: 19,
    flex: 1,
  },
  tituloFormulario: {
    fontSize: tipografia.corpoForte,
    fontWeight: '600',
    marginTop: 16,
  },
  campos: { gap: 14 },
  progresso: { alignItems: 'center', marginTop: 24, gap: 10 },
  textoProgresso: { fontSize: tipografia.apoio, textAlign: 'center' },
  erro: {
    fontSize: tipografia.apoio,
    textAlign: 'center',
  },
  espacoBotao: { marginTop: 8 },
  alternar: {
    marginTop: 8,
    minHeight: ALVO,
    alignItems: 'center',
    justifyContent: 'center',
  },
  alternarTexto: {
    fontSize: tipografia.corpoMenor,
  },
});
