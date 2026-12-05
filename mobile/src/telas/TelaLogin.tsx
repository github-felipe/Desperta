import { useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  type TextInputInstance,
  View,
} from 'react-native';
import { entrar, registrar } from '../api/auth';
import { Botao } from '../componentes/Botao';
import { Campo } from '../componentes/Campo';
import { mensagemDe } from '../servicos/http';
import { ALVO, raio, tipografia, useTema } from '../tema';
import { Sessao } from '../tipos';

interface TelaLoginProps {
  aoEntrar: (sessao: Sessao) => Promise<void>;
}

export function TelaLogin({ aoEntrar }: TelaLoginProps) {
  const tema = useTema();
  const [modoCadastro, setModoCadastro] = useState(false);
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const nomeRef = useRef<TextInputInstance>(null);
  const emailRef = useRef<TextInputInstance>(null);
  const senhaRef = useRef<TextInputInstance>(null);

  async function enviar() {
    if (modoCadastro && nome.trim().length < 2) {
      setErro('Digite seu nome para continuar.');
      nomeRef.current?.focus();
      return;
    }
    if (!email.trim()) {
      setErro('Digite seu e-mail para continuar.');
      emailRef.current?.focus();
      return;
    }
    if (!senha) {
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
      await aoEntrar(sessao);
    } catch (e) {
      setErro(mensagemDe(e));
    } finally {
      setCarregando(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={[styles.tela, { backgroundColor: tema.fundo }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.conteudo}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.marcaLinha}>
          <View style={[styles.pontoExten, { borderColor: tema.acento }]}>
            <View style={[styles.pontoInterno, { backgroundColor: tema.acento }]} />
          </View>
          <Text style={[styles.marca, { color: tema.texto }]}>Desperta</Text>
        </View>

        <Text style={[styles.titulo, { color: tema.texto }]}>
          {modoCadastro ? 'Criar conta' : 'Entrar'}
        </Text>
        <Text style={[styles.subtitulo, { color: tema.textoSecundario }]}>
          Sincronize seus despertadores e desafios na nuvem.
        </Text>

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

        {erro ? (
          <Text
            accessibilityLiveRegion="polite"
            accessibilityRole="alert"
            style={[styles.erro, { color: tema.perigoTexto }]}
          >
            {erro}
          </Text>
        ) : null}

        <View style={styles.espacoBotao}>
          <Botao
            rotulo={modoCadastro ? 'Cadastrar e entrar' : 'Continuar'}
            aoTocar={enviar}
            carregando={carregando}
          />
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
            {modoCadastro
              ? 'Já tem uma conta? Entrar'
              : 'Não tem conta? Criar uma agora'}
          </Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  tela: { flex: 1 },
  conteudo: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 24,
  },
  marcaLinha: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 28,
  },
  pontoExten: {
    width: 28,
    height: 28,
    borderRadius: raio.full,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pontoInterno: {
    width: 8,
    height: 8,
    borderRadius: raio.full,
  },
  marca: {
    fontSize: 20,
    fontWeight: '600',
    letterSpacing: -0.3,
  },
  titulo: {
    fontSize: tipografia.tituloPagina,
    fontWeight: '600',
    letterSpacing: -0.4,
  },
  subtitulo: {
    fontSize: tipografia.corpoMenor,
    marginTop: 6,
    marginBottom: 24,
    lineHeight: 20,
  },
  erro: {
    fontSize: tipografia.apoio,
    textAlign: 'center',
    marginBottom: 12,
  },
  espacoBotao: {
    marginTop: 4,
  },
  // Alvo de 48: antes era uma linha de 17dp, abaixo até do piso AA de 24.
  alternar: {
    marginTop: 10,
    minHeight: ALVO,
    alignItems: 'center',
    justifyContent: 'center',
  },
  alternarTexto: {
    fontSize: tipografia.corpoMenor,
  },
});
